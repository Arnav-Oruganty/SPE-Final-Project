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
      { fiscalDateEnding: '2023-09-30', totalRevenue: '9000000000' }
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
