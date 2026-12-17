const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const app = require('../src/server');
const { company: fixtureCompany } = require('./fixtures/company');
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

test('reports readiness without exposing configuration and checks persistence when enabled', async () => {
  const ready = await fetch(`${baseUrl}/readyz`);
  const readyBody = await ready.json();
  assert.equal(ready.status, 200);
  assert.deepEqual(readyBody, {
    status: 'ready',
    persistenceEnabled: false,
    providerConfigured: false
  });

  app.locals.financialRepository = {
    checkHealth: async () => { throw new PersistenceError('connection refused'); }
  };
  const unavailable = await fetch(`${baseUrl}/readyz`);
  const unavailableBody = await unavailable.json();
  app.locals.financialRepository = null;

  assert.equal(unavailable.status, 503);
  assert.deepEqual(unavailableBody, {
    status: 'not_ready',
    error: 'Financial data store is unavailable'
  });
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

test('does not serve fixture data when the provider is unconfigured', async () => {
  const response = await fetch(`${baseUrl}/api/companies/RELIANCE`);
  const company = await response.json();

  assert.equal(response.status, 502);
  assert.match(company.details, /not configured/);
});

test('rejects missing and malformed comparison ticker lists', async () => {
  const missing = await fetch(`${baseUrl}/api/compare`);
  const malformed = await fetch(`${baseUrl}/api/compare?tickers=RELIANCE,,TCS`);

  assert.equal(missing.status, 400);
  assert.equal(malformed.status, 400);
});

test('deduplicates comparison tickers', async () => {
  app.locals.dataProvider = { getCompany: async () => fixtureCompany };
  const duplicate = await fetch(`${baseUrl}/api/compare?tickers=RELIANCE,RELIANCE`);
  const duplicateResult = await duplicate.json();
  app.locals.dataProvider = null;

  assert.equal(duplicateResult.length, 1);
  assert.equal(duplicateResult[0].identity.ticker, 'RELIANCE');
});

test('uses the configured BharatStock provider for supported companies', async () => {
  const liveCompany = structuredClone(fixtureCompany);
  app.locals.dataProvider = { getCompany: async () => liveCompany };

  const response = await fetch(`${baseUrl}/api/companies/RELIANCE`);
  const company = await response.json();
  app.locals.dataProvider = null;

  assert.equal(response.status, 200);
  assert.equal(company.dataContext.source, 'BharatStock');
  assert.equal(company.dataContext.currency, 'INR');
});

test('returns an explicit gateway error when the provider fails', async () => {
  app.locals.dataProvider = { getCompany: async () => { throw new Error('provider unavailable'); } };

  const response = await fetch(`${baseUrl}/api/companies/RELIANCE`);
  const body = await response.json();
  app.locals.dataProvider = null;

  assert.equal(response.status, 502);
  assert.equal(body.error, 'Financial data provider request failed');
  assert.equal(body.details, 'provider unavailable');
});

test('serves a fresh persisted record before requesting provider data', async () => {
  const cached = structuredClone(fixtureCompany);
  let warmedCompany = null;
  app.locals.financialRepository = {
    getFreshCompany: async () => cached,
    saveCompany: async () => assert.fail('fresh cache should not be written')
  };
  app.locals.dataProvider = {
    getCachedCompany: () => null,
    cacheCompany: (_ticker, company) => { warmedCompany = company; },
    getCompany: async () => assert.fail('fresh cache should avoid provider request')
  };

  const response = await fetch(`${baseUrl}/api/companies/RELIANCE`);
  const result = await response.json();
  app.locals.financialRepository = null;
  app.locals.dataProvider = null;

  assert.equal(response.status, 200);
  assert.equal(result.dataContext.source, 'BharatStock');
  assert.equal(result.dataContext.currency, 'INR');
  assert.equal(warmedCompany, cached);
});

test('serves the in-memory cache before checking PostgreSQL', async () => {
  const memoryCached = structuredClone(fixtureCompany);
  app.locals.financialRepository = {
    getFreshCompany: async () => assert.fail('memory cache should avoid database read')
  };
  app.locals.dataProvider = {
    getCachedCompany: (ticker) => ticker === 'RELIANCE' ? memoryCached : null,
    getCompany: async () => assert.fail('memory cache should avoid provider request')
  };

  const response = await fetch(`${baseUrl}/api/companies/RELIANCE`);
  const result = await response.json();
  app.locals.financialRepository = null;
  app.locals.dataProvider = null;

  assert.equal(response.status, 200);
  assert.equal(result.identity.ticker, 'RELIANCE');
});

test('refreshes expired persisted data and returns a service error for store failures', async () => {
  let saved = false;
  const refreshed = structuredClone(fixtureCompany);
  refreshed.dataContext.retrievedAt = new Date().toISOString();
  app.locals.financialRepository = {
    getFreshCompany: async () => null,
    saveCompany: async () => { saved = true; }
  };
  app.locals.dataProvider = { getCompany: async () => refreshed };

  const refreshResponse = await fetch(`${baseUrl}/api/companies/RELIANCE`);
  assert.equal(refreshResponse.status, 200);
  assert.equal(saved, true);

  app.locals.financialRepository = {
    getFreshCompany: async () => { throw new PersistenceError('database unavailable'); }
  };
  const unavailableResponse = await fetch(`${baseUrl}/api/companies/RELIANCE`);
  const unavailableBody = await unavailableResponse.json();
  app.locals.financialRepository = null;
  app.locals.dataProvider = null;

  assert.equal(unavailableResponse.status, 503);
  assert.equal(unavailableBody.error, 'Financial data store request failed');
});

test('validates company search and requires a provider', async () => {
  const invalid = await fetch(`${baseUrl}/api/search?q=x`);
  const found = await fetch(`${baseUrl}/api/search?q=apple`);
  const results = await found.json();

  assert.equal(invalid.status, 400);
  assert.equal(found.status, 503);
  assert.match(results.error, /not configured/);
});

test('validates screening criteria and forwards bounded filters to the provider', async () => {
  const invalid = await fetch(`${baseUrl}/api/screener?maxPeRatio=-1`);
  const empty = await fetch(`${baseUrl}/api/screener`);
  assert.equal(invalid.status, 400);
  assert.equal(empty.status, 400);
  app.locals.dataProvider = { screenStocks: async (criteria, page) => ({ criteria, page }) };
  try {
    const response = await fetch(`${baseUrl}/api/screener?sector=Financial%20Services&minRevenueGrowth=4&minReturnOnEquity=10&maxPeRatio=25&page=2`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { criteria: { sector: 'Financial Services', minRevenueGrowth: 4, minReturnOnEquity: 10, maxPeRatio: 25 }, page: 2 });
  } finally { app.locals.dataProvider = null; }
});

test('uses provider search results to load companies outside the demo fixture', async () => {
  const dynamicCompany = structuredClone(fixtureCompany);
  dynamicCompany.identity.ticker = 'XYZ';
  dynamicCompany.identity.name = 'Example Corporation';
  dynamicCompany.dataContext.source = 'BharatStock';
  app.locals.dataProvider = {
    searchCompanies: async (query) => [{
      ticker: 'XYZ',
      name: query,
      region: 'India',
      currency: 'INR'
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
