const express = require('express');
const path = require('path');
const { randomUUID } = require('node:crypto');
const { companies } = require('./data');
const { calculateMetrics } = require('./analytics');
const { AlphaVantageProvider } = require('./providers/alphaVantage');
const { Pool } = require('pg');
const { createFinancialRepository, PersistenceError } = require('./persistence/financialRepository');

const app = express();
const port = process.env.PORT || 3000;
const dataProvider = process.env.ALPHA_VANTAGE_API_KEY
  ? new AlphaVantageProvider(process.env.ALPHA_VANTAGE_API_KEY)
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
    console.log(JSON.stringify({
      level: res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
      timestamp: new Date().toISOString(),
      service: 'research-api',
      event: 'http_request',
      requestId: req.requestId,
      method: req.method,
      path: req.path,
      statusCode: res.statusCode,
      durationMs: Date.now() - startedAt
    }));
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
    console.warn(JSON.stringify({
      level: 'warn',
      timestamp: new Date().toISOString(),
      service: 'research-api',
      event: 'metric_calculation_warning',
      requestId,
      ticker: company.identity.ticker,
      reportingPeriod: company.dataContext.reportingPeriod,
      unavailableMetrics: unavailable
    }));
  }
  return {
    ...company,
    metrics
  };
}

function providerFailure(res, error, requestId) {
  const message = error instanceof Error ? error.message : 'Unexpected provider error';
  console.error(JSON.stringify({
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
  }));
  return res.status(502).json({ error: 'Financial data provider request failed', details: message });
}

function persistenceFailure(res, error, requestId) {
  const message = error instanceof Error ? error.message : 'Unexpected financial data store error';
  console.error(JSON.stringify({
    level: 'error',
    timestamp: new Date().toISOString(),
    service: 'research-api',
    event: 'financial_data_store_failure',
    requestId,
    message
  }));
  return res.status(503).json({ error: 'Financial data store request failed', details: message });
}

async function resolveCompany(ticker, fallback = null, requestId) {
  const repository = app.locals.financialRepository;
  if (repository) {
    const cached = await repository.getFreshCompany(ticker);
    if (cached) return cached;
  }

  const provider = app.locals.dataProvider;
  if (!provider) return fallback;

  const startedAt = Date.now();
  let resolved;
  try {
    resolved = await provider.getCompany(ticker);
  } catch (error) {
    console.error(JSON.stringify({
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
    }));
    throw error;
  }
  if (repository) await repository.saveCompany(resolved);
  console.log(JSON.stringify({
    level: 'info',
    timestamp: new Date().toISOString(),
    service: 'research-api',
    event: 'provider_refresh_success',
    requestId,
    ticker,
    durationMs: Date.now() - startedAt,
    annualPeriodCount: Array.isArray(resolved.history) ? resolved.history.length : 1
  }));
  return resolved;
}

app.get('/health', (_req, res) => res.json({
  status: 'ok',
  service: 'research-api',
  dataSource: app.locals.dataProvider ? 'Alpha Vantage' : 'Static demonstration fixture',
  persistenceEnabled: Boolean(app.locals.financialRepository),
  timestamp: new Date().toISOString()
}));
app.get('/api/search', async (req, res) => {
  const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (query.length < 2 || query.length > 80 || /[\u0000-\u001f\u007f]/.test(query)) {
    return res.status(400).json({ error: 'Search query must contain 2 to 80 printable characters' });
  }

  const provider = app.locals.dataProvider;
  if (!provider) {
    const normalizedQuery = query.toLowerCase();
    return res.json(companies
      .filter(({ identity }) => identity.ticker.toLowerCase().includes(normalizedQuery)
        || identity.name.toLowerCase().includes(normalizedQuery))
      .map(({ identity }) => ({
        ticker: identity.ticker,
        name: identity.name,
        region: 'United States',
        currency: 'USD'
      })));
  }

  try {
    const results = await provider.searchCompanies(query);
    console.log(JSON.stringify({
      level: 'info',
      timestamp: new Date().toISOString(),
      service: 'research-api',
      event: 'provider_search_success',
      requestId: req.requestId,
      resultCount: results.length
    }));
    return res.json(results);
  } catch (error) {
    return providerFailure(res, error, req.requestId);
  }
});
app.get('/api/companies', async (_req, res) => {
  try {
    const resolved = await Promise.all(companies.map((company) => resolveCompany(
      company.identity.ticker,
      company,
      _req.requestId
    )));
    res.json(resolved.map((company) => enriched(company, _req.requestId)));
  } catch (error) {
    if (error instanceof PersistenceError) return persistenceFailure(res, error, _req.requestId);
    providerFailure(res, error, _req.requestId);
  }
});
app.get('/api/companies/:ticker', async (req, res) => {
  const ticker = req.params.ticker.toUpperCase();
  if (!/^[A-Z0-9.-]{1,15}$/.test(ticker)) {
    return res.status(400).json({ error: 'Ticker is malformed' });
  }

  const fallback = companies.find((company) => company.identity.ticker === ticker) || null;
  try {
    const company = await resolveCompany(ticker, fallback, req.requestId);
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
  const supportedTickers = new Set(companies.map((company) => company.identity.ticker));
  const unsupported = uniqueTickers.filter((ticker) => !supportedTickers.has(ticker));
  if (unsupported.length && !app.locals.dataProvider && !app.locals.financialRepository) {
    return res.status(400).json({ error: 'Unsupported ticker(s)', tickers: unsupported });
  }

  try {
    const resolved = await Promise.all(uniqueTickers.map((ticker) => resolveCompany(
      ticker,
      companies.find((company) => company.identity.ticker === ticker) || null,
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

    app.listen(port, () => console.log(JSON.stringify({
      level: 'info',
      message: 'Research API started',
      port,
      persistenceEnabled: Boolean(app.locals.financialRepository)
    })));
  }

  start().catch((error) => {
    console.error(JSON.stringify({
      level: 'error',
      message: 'Research API startup failed',
      details: error.message
    }));
    process.exitCode = 1;
  });
}

module.exports = app;
