const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateMetrics } = require('../src/analytics');

test('calculates financial ratios from normalized statements', () => {
  const data = { financials: { income: { revenue: 200, previousRevenue: 160, costOfRevenue: 80, operatingIncome: 50, netIncome: 30, interestExpense: 5 }, balanceSheet: { currentAssets: 150, currentLiabilities: 75, inventory: 30, totalDebt: 90, shareholdersEquity: 150 }, cashFlow: { operatingCashFlow: 45, capitalExpenditure: 10 } }, market: { price: 20, sharesOutstanding: 10 } };
  const m = calculateMetrics(data.financials, data.market);
  assert.equal(m.profitability.netMargin, 15);
  assert.equal(m.liquidity.currentRatio, 2);
  assert.equal(m.leverage.debtToEquity, 0.6);
  assert.equal(m.valuation.peRatio, 6.67);
  assert.equal(m.growth.freeCashFlow, 35);
});
