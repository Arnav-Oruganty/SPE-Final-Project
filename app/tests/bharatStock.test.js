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
  assert.equal(provider.getCachedCompany('RELIANCE'), company);
  assert.equal(company.dataContext.currency, 'INR');
  assert.equal(company.market.sharesOutstanding, 10);
  assert.equal(company.financials.income.previousRevenue, 800);
  assert.equal(company.financials.income.costOfRevenue, null);
  const metrics = calculateMetrics(company.financials, company.market, company.identity.sector);
  assert.equal(metrics.valuation.marketCap, 1000);
  assert.equal(metrics.growth.freeCashFlow, 150);
  assert.equal(metrics.growth.revenueGrowth, 25);
});

test('can warm and expire the in-memory company cache without calling the provider', () => {
  let now = 1000;
  const provider = new BharatStockProvider('secret', { now: () => now });
  const company = { identity: { ticker: 'TCS' } };

  provider.cacheCompany('TCS', company);
  assert.equal(provider.getCachedCompany('TCS'), company);

  now += 24 * 60 * 60 * 1000;
  assert.equal(provider.getCachedCompany('TCS'), null);
});

test('rejects quota errors without exposing the key', async () => {
  const provider = new BharatStockProvider('secret', { fetchImpl: async () => ({ ok: false, status: 429 }) });
  await assert.rejects(provider.searchCompanies('TCS'), (error) => error.statusCode === 429 && !error.message.includes('secret'));
});

test('screens the market with combined provider filters and preserves pagination', async () => {
  let requestUrl;
  const provider = new BharatStockProvider('secret', { fetchImpl: async (url) => {
    requestUrl = new URL(url);
    return { ok: true, json: async () => ({ data: [{ symbol: 'ICICIBANK', company_name: 'ICICI Bank', sector: 'Financial Services', roe: 15, pe_ratio: 20, revenue_growth_yoy: 5 }], pagination: { total_pages: 3, total_items: 45 } }) };
  } });
  const result = await provider.screenStocks({ sector: 'Financial Services', minRevenueGrowth: 4, minReturnOnEquity: 10, maxPeRatio: 25 }, 2);
  assert.deepEqual(requestUrl.searchParams.getAll('filter'), ['revenue_growth_yoy.gte.4', 'roe.gte.10', 'pe_ratio.lte.25']);
  assert.equal(requestUrl.searchParams.get('sector'), 'Financial Services');
  assert.equal(requestUrl.searchParams.get('page'), '2');
  assert.equal(result.data[0].ticker, 'ICICIBANK');
  assert.deepEqual(result.pagination, { page: 2, totalPages: 3, totalItems: 45 });
  for (const sector of ['financial services', 'FINANCIAL SERVICES', 'fInAnCiAl SeRvIcEs']) {
    await provider.screenStocks({ sector, minRevenueGrowth: null, minReturnOnEquity: null, maxPeRatio: null });
    assert.equal(requestUrl.searchParams.get('sector'), 'Financial Services');
  }
});
