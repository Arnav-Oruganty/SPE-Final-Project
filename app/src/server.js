const express = require('express');
const path = require('path');
const { randomUUID } = require('node:crypto');
const { calculateMetrics } = require('./analytics');
const { BharatStockProvider } = require('./providers/bharatStock');
const { createLogger } = require('./logger');
const { Pool } = require('pg');
const { createFinancialRepository, PersistenceError } = require('./persistence/financialRepository');

const app = express();
const port = process.env.PORT || 3000;
const logger = createLogger();
const dataProvider = process.env.BHARATSTOCK_API_KEY
  ? new BharatStockProvider(process.env.BHARATSTOCK_API_KEY)
  : null;
app.locals.dataProvider = dataProvider;
app.locals.financialRepository = null;
app.use(express.json());
app.use((req, res, next) => {
  req.requestId = randomUUID();
  res.setHeader('X-Request-Id', req.requestId);
  next();
});
app.use((req, res, next) => {
  const startedAt = Date.now();
  res.on('finish', () => {
    logger.info({
      level: res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
      timestamp: new Date().toISOString(),
      service: 'research-api',
      event: 'http_request',
      requestId: req.requestId,
      method: req.method,
      path: req.path,
      statusCode: res.statusCode,
      durationMs: Date.now() - startedAt
    });
  });
  next();
});
app.use(express.static(path.join(__dirname, '../public')));

function unavailableMetrics(metrics, sector) {
  const isFinancialSector = /financial|finance|bank/i.test(sector || '');
  const ignored = isFinancialSector
    ? new Set(['profitability.grossMargin', 'liquidity.currentRatio', 'liquidity.quickRatio',
      'leverage.debtToEquity', 'leverage.interestCoverage'])
    : new Set();
  return Object.entries(metrics).flatMap(([category, values]) => Object.entries(values)
    .filter(([name, value]) => value === null && !ignored.has(`${category}.${name}`))
    .map(([name]) => `${category}.${name}`));
}

function enriched(company, requestId) {
  const metrics = calculateMetrics(company.financials, company.market, company.identity.sector);
  const unavailable = unavailableMetrics(metrics, company.identity.sector);
  if (unavailable.length) {
    logger.warn({
      level: 'warn',
      timestamp: new Date().toISOString(),
      service: 'research-api',
      event: 'metric_calculation_warning',
      requestId,
      ticker: company.identity.ticker,
      reportingPeriod: company.dataContext.reportingPeriod,
      unavailableMetrics: unavailable
    });
  }
  return {
    ...company,
    metrics
  };
}

function providerFailure(res, error, requestId) {
  const message = error instanceof Error ? error.message : 'Unexpected provider error';
  logger.error({
    level: 'error',
    timestamp: new Date().toISOString(),
    service: 'research-api',
    event: 'provider_request_failure',
    requestId,
    errorCode: error?.code || 'PROVIDER_ERROR',
    retryable: Boolean(error?.retryable),
    attempts: Number.isInteger(error?.attempts) ? error.attempts : 1,
    ...(Number.isInteger(error?.statusCode) ? { statusCode: error.statusCode } : {}),
    message
  });
  return res.status(502).json({ error: 'Financial data provider request failed', details: message });
}

function persistenceFailure(res, error, requestId) {
  const message = error instanceof Error ? error.message : 'Unexpected financial data store error';
  logger.error({
    level: 'error',
    timestamp: new Date().toISOString(),
    service: 'research-api',
    event: 'financial_data_store_failure',
    requestId,
    message
  });
  return res.status(503).json({ error: 'Financial data store request failed', details: message });
}

async function resolveCompany(ticker, requestId) {
  const provider = app.locals.dataProvider;
  // L1 cache: this pod's in-memory provider cache avoids a database round trip.
  const memoryCached = provider?.getCachedCompany?.(ticker);
  if (memoryCached) return memoryCached;

  // L2 cache: PostgreSQL is durable and shared by all application replicas.
  const repository = app.locals.financialRepository;
  if (repository) {
    const cached = await repository.getFreshCompany(ticker);
    if (cached && cached.dataContext.source === 'BharatStock' && cached.dataContext.currency === 'INR') {
      provider?.cacheCompany?.(ticker, cached);
      return cached;
    }
  }

  if (!provider) throw new Error('BharatStock API key is not configured');

  const startedAt = Date.now();
  let resolved;
  try {
    resolved = await provider.getCompany(ticker);
  } catch (error) {
    logger.error({
      level: 'error',
      timestamp: new Date().toISOString(),
      service: 'research-api',
      event: 'provider_refresh_failure',
      requestId,
      ticker,
      durationMs: Date.now() - startedAt,
      errorCode: error?.code || 'PROVIDER_ERROR',
      retryable: Boolean(error?.retryable),
      attempts: Number.isInteger(error?.attempts) ? error.attempts : 1
    });
    throw error;
  }
  if (repository) await repository.saveCompany(resolved);
  logger.info({
    level: 'info',
    timestamp: new Date().toISOString(),
    service: 'research-api',
    event: 'provider_refresh_success',
    requestId,
    ticker,
    durationMs: Date.now() - startedAt,
    annualPeriodCount: Array.isArray(resolved.history) ? resolved.history.length : 1
  });
  return resolved;
}

app.get('/health', (_req, res) => res.json({
  status: 'ok',
  service: 'research-api',
  dataSource: app.locals.dataProvider ? 'BharatStock' : 'Not configured',
  persistenceEnabled: Boolean(app.locals.financialRepository),
  timestamp: new Date().toISOString()
}));
app.get('/readyz', async (req, res) => {
  const repository = app.locals.financialRepository;
  try {
    // Persistence is optional; the provider is checked when a company is requested.
    if (repository?.checkHealth) await repository.checkHealth();
    return res.json({
      status: 'ready',
      persistenceEnabled: Boolean(repository),
      providerConfigured: Boolean(app.locals.dataProvider)
    });
  } catch (error) {
    logger.error({
      level: 'error',
      timestamp: new Date().toISOString(),
      service: 'research-api',
      event: 'readiness_check_failure',
      requestId: req.requestId,
      errorCode: error?.code || 'READINESS_ERROR'
    });
    return res.status(503).json({
      status: 'not_ready',
      error: 'Financial data store is unavailable'
    });
  }
});
app.get('/api/search', async (req, res) => {
  const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (query.length < 2 || query.length > 80 || /[\u0000-\u001f\u007f]/.test(query)) {
    return res.status(400).json({ error: 'Search query must contain 2 to 80 printable characters' });
  }

  const provider = app.locals.dataProvider;
  if (!provider) return res.status(503).json({ error: 'BharatStock API key is not configured' });

  try {
    const results = await provider.searchCompanies(query);
    logger.info({
      level: 'info',
      timestamp: new Date().toISOString(),
      service: 'research-api',
      event: 'provider_search_success',
      requestId: req.requestId,
      resultCount: results.length
    });
    return res.json(results);
  } catch (error) {
    return providerFailure(res, error, req.requestId);
  }
});
app.get('/api/companies', (_req, res) => res.json([]));
app.get('/api/screener', async (req, res) => {
  const allowed = new Set(['sector', 'minRevenueGrowth', 'minReturnOnEquity', 'maxPeRatio', 'page']);
  if (Object.keys(req.query).some((key) => !allowed.has(key)) || Object.values(req.query).some((value) => typeof value !== 'string')) {
    return res.status(400).json({ error: 'Invalid screening parameters' });
  }
  const sector = (req.query.sector || '').trim();
  if (sector.length > 80 || /[\u0000-\u001f\u007f]/.test(sector)) return res.status(400).json({ error: 'Invalid sector' });
  const values = {};
  for (const name of ['minRevenueGrowth', 'minReturnOnEquity', 'maxPeRatio']) {
    const raw = req.query[name];
    if (raw === undefined || raw === '') { values[name] = null; continue; }
    if (!/^-?\d+(?:\.\d+)?$/.test(raw) || !Number.isFinite(Number(raw)) || Math.abs(Number(raw)) > 1000000 || (name === 'maxPeRatio' && Number(raw) <= 0)) {
      return res.status(400).json({ error: `Invalid ${name}` });
    }
    values[name] = Number(raw);
  }
  if (!sector && Object.values(values).every((value) => value === null)) return res.status(400).json({ error: 'Enter at least one screening requirement' });
  const page = Number(req.query.page || 1);
  if (!Number.isInteger(page) || page < 1 || page > 1000) return res.status(400).json({ error: 'Invalid page' });
  if (!app.locals.dataProvider) return res.status(503).json({ error: 'BharatStock API key is not configured' });
  try {
    return res.json(await app.locals.dataProvider.screenStocks({ sector, ...values }, page));
  } catch (error) {
    return providerFailure(res, error, req.requestId);
  }
});
app.get('/api/companies/:ticker', async (req, res) => {
  const ticker = req.params.ticker.toUpperCase();
  if (!/^[A-Z0-9.-]{1,15}$/.test(ticker)) {
    return res.status(400).json({ error: 'Ticker is malformed' });
  }

  try {
    const company = await resolveCompany(ticker, req.requestId);
    if (!company) return res.status(404).json({ error: 'Company not found' });
    return res.json(enriched(company, req.requestId));
  } catch (error) {
    if (error instanceof PersistenceError) return persistenceFailure(res, error, req.requestId);
    providerFailure(res, error, req.requestId);
  }
});
app.get('/api/compare', async (req, res) => {
  if (typeof req.query.tickers !== 'string') {
    return res.status(400).json({ error: 'Provide tickers as a comma-separated list' });
  }

  const requested = req.query.tickers.split(',').map((ticker) => ticker.trim().toUpperCase());
  if (!requested.length || requested.some((ticker) => !/^[A-Z0-9.-]+$/.test(ticker))) {
    return res.status(400).json({ error: 'Ticker list contains an empty or invalid ticker' });
  }

  const uniqueTickers = [...new Set(requested)];
  if (uniqueTickers.length > 10 || uniqueTickers.some((ticker) => ticker.length > 15)) {
    return res.status(400).json({ error: 'Compare up to 10 valid tickers' });
  }

  try {
    const resolved = await Promise.all(uniqueTickers.map((ticker) => resolveCompany(
      ticker,
      req.requestId
    )));
    const missing = resolved
      .map((company, index) => company ? null : uniqueTickers[index])
      .filter(Boolean);
    if (missing.length) {
      return res.status(404).json({ error: 'Company not found', tickers: missing });
    }
    res.json(resolved.map((company) => enriched(company, req.requestId)));
  } catch (error) {
    if (error instanceof PersistenceError) return persistenceFailure(res, error, req.requestId);
    providerFailure(res, error, req.requestId);
  }
});
if (require.main === module) {
  async function start() {
    if (process.env.DATABASE_URL) {
      const pool = new Pool({ connectionString: process.env.DATABASE_URL });
      const repository = createFinancialRepository(pool);
      try {
        await repository.initialize();
        app.locals.financialRepository = repository;
      } catch (error) {
        await pool.end();
        throw error;
      }
    }

    app.listen(port, () => logger.info({
      level: 'info',
      timestamp: new Date().toISOString(),
      service: 'research-api',
      event: 'server_started',
      message: 'Research API started',
      port,
      persistenceEnabled: Boolean(app.locals.financialRepository)
    }));
  }

  start().catch((error) => {
    logger.error({
      level: 'error',
      timestamp: new Date().toISOString(),
      service: 'research-api',
      event: 'server_startup_failure',
      message: 'Research API startup failed',
      details: error.message
    });
    process.exitCode = 1;
  });
}

module.exports = app;
