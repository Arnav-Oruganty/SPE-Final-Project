const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateMetrics } = require('../src/analytics');

function financialData() {
  return {
    financials: {
      income: {
        revenue: 200,
        previousRevenue: 160,
        costOfRevenue: 80,
        operatingIncome: 50,
        netIncome: 30,
        interestExpense: 5
      },
      balanceSheet: {
        currentAssets: 150,
        currentLiabilities: 75,
        inventory: 30,
        totalDebt: 90,
        shareholdersEquity: 150
      },
      cashFlow: { operatingCashFlow: 45, capitalExpenditure: 10 }
    },
    market: { price: 20, sharesOutstanding: 10 }
  };
}

test('calculates financial ratios from normalized statements', () => {
  const data = financialData();
  const metrics = calculateMetrics(data.financials, data.market);

  assert.equal(metrics.profitability.netMargin, 15);
  assert.equal(metrics.liquidity.currentRatio, 2);
  assert.equal(metrics.leverage.debtToEquity, 0.6);
  assert.equal(metrics.valuation.peRatio, 6.67);
  assert.equal(metrics.growth.freeCashFlow, 35);
});

test('returns null for unavailable or undefined ratios instead of non-finite values', () => {
  const data = financialData();
  data.financials.income.revenue = 0;
  data.financials.income.previousRevenue = 0;
  data.financials.income.interestExpense = 0;
  data.financials.balanceSheet.currentLiabilities = 0;
  data.financials.balanceSheet.shareholdersEquity = 0;
  data.financials.cashFlow.capitalExpenditure = null;
  data.market.sharesOutstanding = 0;

  const metrics = calculateMetrics(data.financials, data.market);

  assert.equal(metrics.profitability.grossMargin, null);
  assert.equal(metrics.growth.revenueGrowth, null);
  assert.equal(metrics.growth.freeCashFlow, null);
  assert.equal(metrics.liquidity.currentRatio, null);
  assert.equal(metrics.leverage.interestCoverage, null);
  assert.equal(metrics.valuation.peRatio, null);
  assert.equal(metrics.valuation.priceToBook, null);
});

test('does not calculate gross margin when cost of revenue is unavailable', () => {
  const data = financialData();
  data.financials.income.costOfRevenue = null;

  const metrics = calculateMetrics(data.financials, data.market);

  assert.equal(metrics.profitability.grossMargin, null);
});

test('marks generic industrial ratios not applicable for financial-sector companies', () => {
  const data = financialData();
  const metrics = calculateMetrics(data.financials, data.market, 'Financial Services');

  assert.equal(metrics.profitability.grossMargin, null);
  assert.equal(metrics.liquidity.currentRatio, null);
  assert.equal(metrics.leverage.debtToEquity, null);
});
