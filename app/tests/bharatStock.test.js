const test = require('node:test');
const assert = require('node:assert/strict');
const { BharatStockProvider } = require('../src/providers/bharatStock');
const { calculateMetrics } = require('../src/analytics');

test('maps Indian annual statements, preserves missing values and caches responses', async () => {
  let calls = 0;
  const provider = new BharatStockProvider('secret', { fetchImpl: async (url, options) => {
    calls += 1;
    assert.equal(options.headers['X-API-Key'], 'secret');
    return { ok: true, json: async () => url.includes('/financials?') ? { data: [
      { period_end_date: '2025-03-31', consolidation_type: 'consolidated', revenue: 10000000000, net_profit: 1000000000, cash_flow_operating: 2000000000, capex: 500000000, total_equity: 5000000000 },
      { period_end_date: '2024-03-31', consolidation_type: 'consolidated', revenue: 8000000000 }
    ] } : { company_name: 'Reliance', sector: 'Energy', shares_outstanding: 100000000, latest_price: { close: 100, trade_date: '2025-05-01' } } };
  } });
  const company = await provider.getCompany('RELIANCE');
  await provider.getCompany('RELIANCE');
  assert.equal(calls, 2);
  assert.equal(company.dataContext.currency, 'INR');
  assert.equal(company.market.sharesOutstanding, 10);
  assert.equal(company.financials.income.previousRevenue, 800);
  assert.equal(company.financials.income.costOfRevenue, null);
  const metrics = calculateMetrics(company.financials, company.market, company.identity.sector);
  assert.equal(metrics.valuation.marketCap, 1000);
  assert.equal(metrics.growth.freeCashFlow, 150);
  assert.equal(metrics.growth.revenueGrowth, 25);
});

test('rejects quota errors without exposing the key', async () => {
  const provider = new BharatStockProvider('secret', { fetchImpl: async () => ({ ok: false, status: 429 }) });
  await assert.rejects(provider.searchCompanies('TCS'), (error) => error.statusCode === 429 && !error.message.includes('secret'));
});
