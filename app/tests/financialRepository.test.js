const test = require('node:test');
const assert = require('node:assert/strict');
const { createFinancialRepository, PersistenceError } = require('../src/persistence/financialRepository');
const { companies } = require('../src/data');

function fakePool(row = null) {
  const statements = [];
  const client = {
    async query(sql, values = []) {
      statements.push({ sql, values });
      if (sql.includes('SELECT 1 FROM schema_migrations')) return { rowCount: 0 };
      return { rows: row ? [row] : [], rowCount: 0 };
    },
    release() {}
  };
  return {
    statements,
    async connect() { return client; },
    async query(sql, values) {
      statements.push({ sql, values });
      return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
    }
  };
}

test('persists normalized provider data and applies versioned schema migrations', async () => {
  const pool = fakePool();
  const repository = createFinancialRepository(pool, { now: () => Date.parse('2025-01-02T00:00:00.000Z') });
  const company = structuredClone(companies[0]);
  company.dataContext = {
    source: 'Alpha Vantage',
    reportingPeriod: 'FY 2024',
    currency: 'USD',
    units: 'millions',
    retrievedAt: '2025-01-01T00:00:00.000Z'
  };

  await repository.initialize();
  await repository.saveCompany(company);

  assert.ok(pool.statements.some(({ sql }) => sql.includes('CREATE TABLE companies')));
  const insert = pool.statements.find(({ sql }) => sql.includes('INSERT INTO financial_statements'));
  assert.ok(insert);
  const periodInserts = pool.statements.filter(({ sql }) => sql.includes('INSERT INTO financial_statements'));
  assert.equal(periodInserts.length, 2);
  assert.equal(insert.values[0], 'AAPL');
  assert.equal(insert.values[1], 'FY 2024');
  assert.equal(insert.values[8], 230.1);
  assert.equal(insert.values[11], 391035);
  assert.equal(periodInserts[1].values[1], 'FY 2023');
  assert.ok(pool.statements.some(({ sql }) => sql === 'COMMIT'));
});

test('maps fresh database rows back to the API schema and returns null for misses', async () => {
  const row = {
    ticker: 'AAPL',
    name: 'Apple Inc.',
    sector: 'Technology',
    source: 'Alpha Vantage',
    reporting_period: 'FY 2024',
    fiscal_date_ending: '2024-12-31',
    currency: 'USD',
    units: 'millions',
    retrieved_at: new Date('2025-01-01T00:00:00.000Z'),
    price: '230.10',
    price_as_of: '2025-01-01',
    shares_outstanding: '15200',
    revenue: '391035',
    previous_revenue: null,
    cost_of_revenue: '220960',
    operating_income: '123216',
    net_income: '93736',
    interest_expense: '3933',
    current_assets: '143566',
    current_liabilities: '131624',
    inventory: '7286',
    total_debt: '106629',
    shareholders_equity: '56950',
    operating_cash_flow: '118254',
    capital_expenditure: '9447'
  };
  const repository = createFinancialRepository(fakePool(row), { now: () => Date.parse('2025-01-02T00:00:00.000Z') });
  const result = await repository.getFreshCompany('AAPL');

  assert.equal(result.identity.ticker, 'AAPL');
  assert.equal(result.dataContext.retrievedAt, '2025-01-01T00:00:00.000Z');
  assert.equal(result.financials.income.revenue, 391035);
  assert.equal(result.financials.income.previousRevenue, null);
  assert.equal(result.market.price, 230.1);
  assert.equal(result.history.length, 1);
  assert.equal(result.history[0].fiscalDateEnding, '2024-12-31');

  const emptyRepository = createFinancialRepository(fakePool(), { now: () => Date.now() });
  assert.equal(await emptyRepository.getFreshCompany('MSFT'), null);
});

test('rejects records without required provenance before writing', async () => {
  const pool = fakePool();
  const repository = createFinancialRepository(pool);
  await assert.rejects(repository.saveCompany(companies[0]), PersistenceError);
  assert.equal(pool.statements.length, 0);
});
