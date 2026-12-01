const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const app = require('../src/server');
const { companies } = require('../src/data');
const { PersistenceError } = require('../src/persistence/financialRepository');

let server;
let baseUrl;

test.before(async () => {
  app.locals.dataProvider = null;
  server = app.listen(0);
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
});

test('emits a generated request correlation ID instead of trusting a supplied header', async () => {
  const response = await fetch(`${baseUrl}/health`, {
    headers: { 'x-request-id': 'untrusted-client-value' }
  });
  const requestId = response.headers.get('x-request-id');

  assert.equal(response.status, 200);
  assert.match(requestId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.notEqual(requestId, 'untrusted-client-value');
});

test('correlates HTTP logs without recording query strings', async () => {
  const entries = [];
  const originalLog = console.log;
  console.log = (entry) => entries.push(JSON.parse(entry));

  let response;
  try {
    response = await fetch(`${baseUrl}/api/search?q=log-secret-sentinel`);
    await response.text();
  } finally {
    console.log = originalLog;
  }

  const requestId = response.headers.get('x-request-id');
  const requestLog = entries.find((entry) => entry.event === 'http_request');
  assert.ok(requestLog);
  assert.equal(requestLog.requestId, requestId);
  assert.equal(requestLog.path, '/api/search');
  assert.equal(JSON.stringify(entries).includes('log-secret-sentinel'), false);
});

test('serves company data with explicit demo provenance and unavailable metrics', async () => {
  const response = await fetch(`${baseUrl}/api/companies/JPM`);
  const company = await response.json();

  assert.equal(response.status, 200);
  assert.equal(company.dataContext.source, 'Static demonstration fixture');
  assert.equal(company.dataContext.reportingPeriod, 'FY 2024');
  assert.deepEqual(company.history.map((period) => period.reportingPeriod), ['FY 2023', 'FY 2024']);
  assert.equal(company.history[0].financials.income.revenue, 148724);
  assert.equal(company.history[0].financials.income.netIncome, null);
  assert.equal(company.metrics.profitability.grossMargin, null);
  assert.equal(company.metrics.leverage.interestCoverage, null);
  assert.equal(company.metrics.liquidity.currentRatio, null);
});

test('rejects missing and malformed comparison ticker lists', async () => {
  const missing = await fetch(`${baseUrl}/api/compare`);
  const malformed = await fetch(`${baseUrl}/api/compare?tickers=AAPL,,MSFT`);

  assert.equal(missing.status, 400);
  assert.equal(malformed.status, 400);
});

test('deduplicates supported comparison tickers and rejects unsupported tickers', async () => {
  const duplicate = await fetch(`${baseUrl}/api/compare?tickers=MSFT,MSFT`);
  const duplicateResult = await duplicate.json();
  const unsupported = await fetch(`${baseUrl}/api/compare?tickers=AAPL,UNKNOWN`);
  const unsupportedResult = await unsupported.json();

  assert.equal(duplicateResult.length, 1);
  assert.equal(duplicateResult[0].identity.ticker, 'MSFT');
  assert.equal(unsupported.status, 400);
  assert.deepEqual(unsupportedResult.tickers, ['UNKNOWN']);
});

test('uses the configured financial provider for supported companies', async () => {
  const liveCompany = structuredClone(companies[0]);
  liveCompany.dataContext.source = 'Alpha Vantage';
  app.locals.dataProvider = { getCompany: async () => liveCompany };

  const response = await fetch(`${baseUrl}/api/companies/AAPL`);
  const company = await response.json();
  app.locals.dataProvider = null;

  assert.equal(response.status, 200);
  assert.equal(company.dataContext.source, 'Alpha Vantage');
});

test('returns an explicit gateway error when the provider fails', async () => {
  app.locals.dataProvider = { getCompany: async () => { throw new Error('provider unavailable'); } };

  const response = await fetch(`${baseUrl}/api/companies/AAPL`);
  const body = await response.json();
  app.locals.dataProvider = null;

  assert.equal(response.status, 502);
  assert.equal(body.error, 'Financial data provider request failed');
  assert.equal(body.details, 'provider unavailable');
});

test('serves a fresh persisted record before requesting provider data', async () => {
  const cached = structuredClone(companies[0]);
  cached.dataContext.source = 'Alpha Vantage';
  app.locals.financialRepository = {
    getFreshCompany: async () => cached,
    saveCompany: async () => assert.fail('fresh cache should not be written')
  };
  app.locals.dataProvider = { getCompany: async () => assert.fail('fresh cache should avoid provider request') };

  const response = await fetch(`${baseUrl}/api/companies/AAPL`);
  const result = await response.json();
  app.locals.financialRepository = null;
  app.locals.dataProvider = null;

  assert.equal(response.status, 200);
  assert.equal(result.dataContext.source, 'Alpha Vantage');
});

test('refreshes expired persisted data and returns a service error for store failures', async () => {
  let saved = false;
  const refreshed = structuredClone(companies[0]);
  refreshed.dataContext = {
    source: 'Alpha Vantage',
    reportingPeriod: 'FY 2024',
    currency: 'USD',
    units: 'millions',
    retrievedAt: new Date().toISOString()
  };
  app.locals.financialRepository = {
    getFreshCompany: async () => null,
    saveCompany: async () => { saved = true; }
  };
  app.locals.dataProvider = { getCompany: async () => refreshed };

  const refreshResponse = await fetch(`${baseUrl}/api/companies/AAPL`);
  assert.equal(refreshResponse.status, 200);
  assert.equal(saved, true);

  app.locals.financialRepository = {
    getFreshCompany: async () => { throw new PersistenceError('database unavailable'); }
  };
  const unavailableResponse = await fetch(`${baseUrl}/api/companies/AAPL`);
  const unavailableBody = await unavailableResponse.json();
  app.locals.financialRepository = null;
  app.locals.dataProvider = null;

  assert.equal(unavailableResponse.status, 503);
  assert.equal(unavailableBody.error, 'Financial data store request failed');
});

test('validates company search and serves deterministic fixture matches without a provider', async () => {
  const invalid = await fetch(`${baseUrl}/api/search?q=x`);
  const found = await fetch(`${baseUrl}/api/search?q=apple`);
  const results = await found.json();

  assert.equal(invalid.status, 400);
  assert.equal(found.status, 200);
  assert.deepEqual(results.map(({ ticker }) => ticker), ['AAPL']);
});

test('uses provider search results to load companies outside the demo fixture', async () => {
  const dynamicCompany = structuredClone(companies[0]);
  dynamicCompany.identity.ticker = 'XYZ';
  dynamicCompany.identity.name = 'Example Corporation';
  dynamicCompany.dataContext.source = 'Alpha Vantage';
  app.locals.dataProvider = {
    searchCompanies: async (query) => [{
      ticker: 'XYZ',
      name: query,
      region: 'United States',
      currency: 'USD'
    }],
    getCompany: async (ticker) => ({ ...dynamicCompany, identity: { ...dynamicCompany.identity, ticker } })
  };

  const searchResponse = await fetch(`${baseUrl}/api/search?q=Example`);
  const searchResult = await searchResponse.json();
  const companyResponse = await fetch(`${baseUrl}/api/companies/XYZ`);
  const companyResult = await companyResponse.json();
  const comparisonResponse = await fetch(`${baseUrl}/api/compare?tickers=XYZ`);
  const comparison = await comparisonResponse.json();

  app.locals.dataProvider = null;
  assert.equal(searchResult[0].ticker, 'XYZ');
  assert.equal(companyResponse.status, 200);
  assert.equal(companyResult.identity.ticker, 'XYZ');
  assert.equal(comparisonResponse.status, 200);
  assert.equal(comparison[0].identity.ticker, 'XYZ');
});
