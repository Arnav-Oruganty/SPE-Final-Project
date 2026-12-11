const test = require('node:test');
const assert = require('node:assert/strict');
const {
  STORAGE_KEY,
  clearPortfolio,
  loadPortfolio,
  savePortfolio,
  screenCompanies,
  summarizePortfolio,
  upsertHolding
} = require('../public/portfolio');

function company({ ticker, name = ticker, sector = 'Technology', price = 120, revenueGrowth = 12, roe = 18, pe = 15 }) {
  return {
    identity: { ticker, name, sector },
    dataContext: { reportingPeriod: 'FY 2025', currency: 'INR', units: 'crores' },
    market: { price, priceAsOf: price === null ? null : '2025-12-31' },
    financials: { income: {}, balanceSheet: {}, cashFlow: {} },
    metrics: {
      growth: { revenueGrowth },
      profitability: { returnOnEquity: roe },
      valuation: { peRatio: pe },
      liquidity: {},
      leverage: {}
    },
    history: []
  };
}

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key)
  };
}

test('stores validated local holdings and replaces duplicate tickers', () => {
  const storage = memoryStorage();
  const firstCompany = company({ ticker: 'AAA' });
  const first = upsertHolding([], firstCompany, '10', '100');
  const updated = upsertHolding(first.holdings, firstCompany, '12', '105');

  savePortfolio(storage, updated.holdings);

  assert.equal(first.replaced, false);
  assert.equal(updated.replaced, true);
  assert.equal(loadPortfolio(storage).length, 1);
  assert.equal(loadPortfolio(storage)[0].quantity, 12);
  assert.equal(loadPortfolio(storage)[0].averageCost, 105);
});

test('rejects invalid quantities and average costs before saving a holding', () => {
  const selectedCompany = company({ ticker: 'AAA' });

  assert.throws(() => upsertHolding([], selectedCompany, '0', '100'), /Quantity must be a positive number/);
  assert.throws(() => upsertHolding([], selectedCompany, '10', '-1'), /Average cost must be a positive number/);
  assert.throws(() => upsertHolding([], { ...selectedCompany, metrics: {} }, '10', '100'), /Select a loaded company/);
});

test('calculates quoted value and gains without treating missing prices as zero', () => {
  const priced = upsertHolding([], company({ ticker: 'AAA', price: 120 }), 10, 100).holdings[0];
  const unpriced = upsertHolding([priced], company({ ticker: 'BBB', price: null }), 4, 25).holdings[1];
  const summary = summarizePortfolio([priced, unpriced]);

  assert.equal(summary.totalMarketValue, 1200);
  assert.equal(summary.quotedCostBasis, 1000);
  assert.equal(summary.totalUnrealizedGainLoss, 200);
  assert.equal(summary.totalReturnPercent, 20);
  assert.equal(summary.quotedCount, 1);
  assert.equal(summary.missingQuoteCount, 1);
  assert.equal(summary.items[1].currentValue, null);
  assert.equal(summary.items[1].allocationPercent, null);
});

test('omits an unrepresentable percentage while preserving finite quoted value', () => {
  const holding = upsertHolding([], company({ ticker: 'AAA', price: 1e308 }), 1, 1e-300).holdings[0];
  const summary = summarizePortfolio([holding]);

  assert.equal(summary.totalMarketValue, 1e308);
  assert.equal(summary.totalReturnPercent, null);
});

test('screens only loaded companies matching every entered requirement', () => {
  const candidates = [
    company({ ticker: 'AAA', name: 'Alpha Bank', sector: 'Banking', revenueGrowth: 14, roe: 19, pe: 12 }),
    company({ ticker: 'BBB', name: 'Beta Bank', sector: 'Banking', revenueGrowth: null, roe: 22, pe: 10 }),
    company({ ticker: 'CCC', name: 'Gamma Tech', sector: 'Technology', revenueGrowth: 20, roe: 21, pe: 18 })
  ];

  const matches = screenCompanies(candidates, {
    sector: 'bank',
    minRevenueGrowth: '10',
    minReturnOnEquity: '15',
    maxPeRatio: '20'
  });

  assert.deepEqual(matches.map((item) => item.identity.ticker), ['AAA']);
  assert.throws(() => screenCompanies(candidates, {}), /Enter at least one screening requirement/);
});

test('reports malformed saved data and clears only this browser portfolio key', () => {
  const storage = memoryStorage();
  storage.setItem(STORAGE_KEY, '{invalid');
  assert.throws(() => loadPortfolio(storage), /Saved portfolio data is invalid/);

  clearPortfolio(storage);
  assert.deepEqual(loadPortfolio(storage), []);
});
