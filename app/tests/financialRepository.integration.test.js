const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');
const { createFinancialRepository } = require('../src/persistence/financialRepository');
const { companies } = require('../src/data');

test('migrates PostgreSQL and round-trips financial data with cache expiry', {
  skip: !process.env.TEST_DATABASE_URL
}, async () => {
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  const ticker = `T${randomUUID().replaceAll('-', '').slice(0, 7).toUpperCase()}`;
  const repository = createFinancialRepository(pool);
  const company = structuredClone(companies[0]);
  company.identity.ticker = ticker;
  company.dataContext = {
    source: 'Integration test',
    reportingPeriod: 'FY 2024',
    currency: 'USD',
    units: 'millions',
    retrievedAt: new Date().toISOString()
  };
  const priorFinancials = structuredClone(company.financials);
  priorFinancials.income.revenue = company.financials.income.previousRevenue;
  company.history = [
    {
      reportingPeriod: 'FY 2024',
      fiscalDateEnding: '2024-12-31',
      currency: 'USD',
      units: 'millions',
      financials: company.financials
    },
    {
      reportingPeriod: 'FY 2023',
      fiscalDateEnding: '2023-12-31',
      currency: 'USD',
      units: 'millions',
      financials: priorFinancials
    }
  ];

  try {
    await repository.initialize();
    await repository.saveCompany(company);
    const restored = await repository.getFreshCompany(ticker);

    assert.equal(restored.identity.ticker, ticker);
    assert.equal(restored.dataContext.source, 'Integration test');
    assert.equal(restored.financials.income.revenue, company.financials.income.revenue);
    assert.equal(restored.market.price, company.market.price);
    assert.deepEqual(restored.history.map((period) => period.reportingPeriod), ['FY 2024', 'FY 2023']);
    assert.equal(restored.history[1].financials.income.revenue, company.financials.income.previousRevenue);

    const expiredRepository = createFinancialRepository(pool, {
      now: () => Date.now() + 25 * 60 * 60 * 1000
    });
    assert.equal(await expiredRepository.getFreshCompany(ticker), null);
  } finally {
    await pool.query('DELETE FROM companies WHERE ticker = $1', [ticker]);
    await pool.end();
  }
});
