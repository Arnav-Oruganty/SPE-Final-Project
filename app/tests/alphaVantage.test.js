const test = require('node:test');
const assert = require('node:assert/strict');
const { AlphaVantageProvider } = require('../src/providers/alphaVantage');

const responses = {
  OVERVIEW: { Name: 'Example Corp', Sector: 'Technology', SharesOutstanding: '1500000000' },
  GLOBAL_QUOTE: { 'Global Quote': { '05. price': '100.25', '07. latest trading day': '2024-12-31' } },
  INCOME_STATEMENT: {
    annualReports: [
      {
        fiscalDateEnding: '2024-09-30',
        reportedCurrency: 'USD',
        totalRevenue: '10000000000',
        costOfRevenue: '4000000000',
        operatingIncome: '2000000000',
        netIncome: '1500000000',
        interestExpense: '100000000'
      },
      { fiscalDateEnding: '2023-09-30', reportedCurrency: 'USD', totalRevenue: '9000000000' }
    ]
  },
  BALANCE_SHEET: {
    annualReports: [{
      fiscalDateEnding: '2024-09-30',
      reportedCurrency: 'USD',
      totalCurrentAssets: '4000000000',
      totalCurrentLiabilities: '2000000000',
      inventory: '500000000',
      shortLongTermDebtTotal: '1000000000',
      totalShareholderEquity: '3000000000'
    }]
  },
  CASH_FLOW: {
    annualReports: [{
      fiscalDateEnding: '2024-09-30',
      reportedCurrency: 'USD',
      operatingCashflow: '2000000000',
      capitalExpenditures: '-500000000'
    }]
  }
};

function createFetch(payloads = responses, requestedFunctions = []) {
  return async (url) => {
    const functionName = new URL(url).searchParams.get('function');
    requestedFunctions.push(functionName);
    return {
      ok: true,
      json: async () => structuredClone(payloads[functionName])
    };
  };
}

test('normalizes Alpha Vantage statements and quote to USD millions', async () => {
  const requestedFunctions = [];
  const provider = new AlphaVantageProvider('test-key', {
    fetchImpl: createFetch(responses, requestedFunctions),
    now: () => Date.parse('2025-01-02T00:00:00.000Z')
  });

  const company = await provider.getCompany('AAPL');

  assert.equal(company.identity.name, 'Example Corp');
  assert.equal(company.dataContext.source, 'Alpha Vantage');
  assert.equal(company.dataContext.reportingPeriod, 'FY 2024');
  assert.equal(company.financials.income.revenue, 10000);
  assert.equal(company.financials.income.previousRevenue, 9000);
  assert.equal(company.financials.cashFlow.capitalExpenditure, 500);
  assert.equal(company.market.sharesOutstanding, 1500);
  assert.equal(company.market.price, 100.25);
  assert.equal(company.market.priceAsOf, '2024-12-31');
  assert.equal(requestedFunctions.length, 5);
  assert.deepEqual(company.history.map((period) => period.reportingPeriod), ['FY 2024', 'FY 2023']);
  assert.equal(company.history[1].financials.income.revenue, 9000);
  assert.equal(company.history[1].financials.balanceSheet.currentAssets, null);
});

test('caches a successful provider response for the configured interval', async () => {
  const requestedFunctions = [];
  const provider = new AlphaVantageProvider('test-key', {
    fetchImpl: createFetch(responses, requestedFunctions),
    now: () => Date.parse('2025-01-02T00:00:00.000Z')
  });

  await provider.getCompany('AAPL');
  await provider.getCompany('AAPL');

  assert.equal(requestedFunctions.length, 5);
});

test('surfaces provider errors and mismatched reporting periods', async () => {
  const providerError = new AlphaVantageProvider('test-key', {
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({ Information: 'API call frequency limit reached' })
    })
  });
  await assert.rejects(providerError.getCompany('AAPL'), /API call frequency limit reached/);

  const mismatched = structuredClone(responses);
  mismatched.BALANCE_SHEET.annualReports[0].fiscalDateEnding = '2023-09-30';
  const mismatchProvider = new AlphaVantageProvider('test-key', {
    fetchImpl: createFetch(mismatched)
  });
  await assert.rejects(mismatchProvider.getCompany('AAPL'), /no aligned annual statements/);
});

test('searches only supported United States dollar-denominated listings', async () => {
  let requestUrl;
  const provider = new AlphaVantageProvider('test-key', {
    fetchImpl: async (url) => {
      requestUrl = new URL(url);
      return {
        ok: true,
        json: async () => ({
          bestMatches: [
            {
              '1. symbol': 'XYZ',
              '2. name': 'Example Corporation',
              '4. region': 'United States',
              '8. currency': 'USD',
              '9. matchScore': '0.95'
            },
            {
              '1. symbol': 'ABC.L',
              '2. name': 'Example London',
              '4. region': 'United Kingdom',
              '8. currency': 'GBP',
              '9. matchScore': '0.90'
            }
          ]
        })
      };
    }
  });

  const results = await provider.searchCompanies('Example');

  assert.equal(requestUrl.searchParams.get('function'), 'SYMBOL_SEARCH');
  assert.equal(requestUrl.searchParams.get('keywords'), 'Example');
  assert.deepEqual(results, [{
    ticker: 'XYZ',
    name: 'Example Corporation',
    region: 'United States',
    currency: 'USD',
    matchScore: 0.95
  }]);
});

test('retries transient provider failures with bounded exponential backoff', async () => {
  let attempts = 0;
  const delays = [];
  const provider = new AlphaVantageProvider('test-key', {
    maxAttempts: 3,
    retryBaseMs: 25,
    sleepImpl: async (delay) => delays.push(delay),
    fetchImpl: async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('temporary network failure');
      if (attempts === 2) return { ok: false, status: 503 };
      return { ok: true, json: async () => ({ bestMatches: [] }) };
    }
  });

  assert.deepEqual(await provider.searchCompanies('Example'), []);
  assert.equal(attempts, 3);
  assert.deepEqual(delays, [25, 50]);
});

test('does not retry provider quota messages and exposes retry diagnostics', async () => {
  let attempts = 0;
  const provider = new AlphaVantageProvider('test-key', {
    fetchImpl: async () => {
      attempts += 1;
      return {
        ok: true,
        json: async () => ({ Information: 'API call frequency limit reached' })
      };
    }
  });

  await assert.rejects(provider.searchCompanies('Example'), (error) => (
    error.code === 'RATE_LIMITED' && error.retryable === false && error.attempts === 1
  ));
  assert.equal(attempts, 1);
});

test('honors Retry-After for HTTP throttling within the configured maximum delay', async () => {
  let attempts = 0;
  const delays = [];
  const provider = new AlphaVantageProvider('test-key', {
    maxAttempts: 2,
    maxRetryDelayMs: 2000,
    sleepImpl: async (delay) => delays.push(delay),
    fetchImpl: async () => {
      attempts += 1;
      return attempts === 1
        ? { ok: false, status: 429, headers: { get: () => '10' } }
        : { ok: true, json: async () => ({ bestMatches: [] }) };
    }
  });

  assert.deepEqual(await provider.searchCompanies('Example'), []);
  assert.deepEqual(delays, [2000]);
});
