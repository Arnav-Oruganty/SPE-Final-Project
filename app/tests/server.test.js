const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const app = require('../src/server');
const { companies } = require('../src/data');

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

test('serves company data with explicit demo provenance and unavailable metrics', async () => {
  const response = await fetch(`${baseUrl}/api/companies/JPM`);
  const company = await response.json();

  assert.equal(response.status, 200);
  assert.equal(company.dataContext.source, 'Static demonstration fixture');
  assert.equal(company.dataContext.reportingPeriod, 'FY 2024');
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
