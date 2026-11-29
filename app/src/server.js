const express = require('express');
const path = require('path');
const { companies } = require('./data');
const { calculateMetrics } = require('./analytics');
const { AlphaVantageProvider } = require('./providers/alphaVantage');

const app = express();
const port = process.env.PORT || 3000;
const dataProvider = process.env.ALPHA_VANTAGE_API_KEY
  ? new AlphaVantageProvider(process.env.ALPHA_VANTAGE_API_KEY)
  : null;
app.locals.dataProvider = dataProvider;
app.use(express.json());
app.use((req, res, next) => {
  const startedAt = Date.now();
  res.on('finish', () => {
    console.log(JSON.stringify({
      level: res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
      timestamp: new Date().toISOString(),
      service: 'research-api',
      event: 'http_request',
      method: req.method,
      path: req.path,
      statusCode: res.statusCode,
      durationMs: Date.now() - startedAt
    }));
  });
  next();
});
app.use(express.static(path.join(__dirname, '../public')));

function enriched(company) {
  return {
    ...company,
    metrics: calculateMetrics(company.financials, company.market, company.identity.sector)
  };
}

function providerFailure(res, error) {
  const message = error instanceof Error ? error.message : 'Unexpected provider error';
  console.error(JSON.stringify({
    level: 'error',
    timestamp: new Date().toISOString(),
    service: 'research-api',
    event: 'provider_request_failure',
    message
  }));
  return res.status(502).json({ error: 'Financial data provider request failed', details: message });
}

async function resolveCompany(company) {
  const provider = app.locals.dataProvider;
  return provider ? provider.getCompany(company.identity.ticker) : company;
}

app.get('/health', (_req, res) => res.json({
  status: 'ok',
  service: 'research-api',
  dataSource: app.locals.dataProvider ? 'Alpha Vantage' : 'Static demonstration fixture',
  timestamp: new Date().toISOString()
}));
app.get('/api/companies', async (_req, res) => {
  try {
    const resolved = await Promise.all(companies.map(resolveCompany));
    res.json(resolved.map(enriched));
  } catch (error) {
    providerFailure(res, error);
  }
});
app.get('/api/companies/:ticker', async (req, res) => {
  const company = companies.find((c) => c.identity.ticker === req.params.ticker.toUpperCase());
  if (!company) return res.status(404).json({ error: 'Company not found' });
  try {
    res.json(enriched(await resolveCompany(company)));
  } catch (error) {
    providerFailure(res, error);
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
  if (unsupported.length) {
    return res.status(400).json({ error: 'Unsupported ticker(s)', tickers: unsupported });
  }

  try {
    const resolved = await Promise.all(uniqueTickers.map((ticker) => resolveCompany(
      companies.find((company) => company.identity.ticker === ticker)
    )));
    res.json(resolved.map(enriched));
  } catch (error) {
    providerFailure(res, error);
  }
});
if (require.main === module) {
  app.listen(port, () => console.log(JSON.stringify({ level: 'info', message: 'Research API started', port })));
}

module.exports = app;
