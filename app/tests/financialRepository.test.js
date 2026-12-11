const test = require('node:test');
const assert = require('node:assert/strict');
const { createFinancialRepository, PersistenceError } = require('../src/persistence/financialRepository');
const { company: fixtureCompany } = require('./fixtures/company');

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
  const company = structuredClone(fixtureCompany);
  company.dataContext.retrievedAt = '2025-01-01T00:00:00.000Z';

  await repository.initialize();
  await repository.saveCompany(company);

  assert.ok(pool.statements.some(({ sql }) => sql.includes('CREATE TABLE companies')));
  const insert = pool.statements.find(({ sql }) => sql.includes('INSERT INTO financial_statements'));
  assert.ok(insert);
  const periodInserts = pool.statements.filter(({ sql }) => sql.includes('INSERT INTO financial_statements'));
  assert.equal(periodInserts.length, 2);
  assert.equal(insert.values[0], 'RELIANCE');
  assert.equal(insert.values[1], 'FY 2025');
  assert.equal(insert.values[8], 1234.5);
  assert.equal(insert.values[11], 1000);
  assert.equal(periodInserts[1].values[1], 'FY 2024');
  assert.ok(pool.statements.some(({ sql }) => sql === 'COMMIT'));
});

test('maps fresh database rows back to the API schema and returns null for misses', async () => {
  const row = {
    ticker: 'RELIANCE',
    name: 'Reliance Industries Limited',
    sector: 'Energy',
    source: 'BharatStock',
    reporting_period: 'FY 2025',
    fiscal_date_ending: new Date(2025, 2, 31),
    currency: 'INR',
    units: 'crores',
    retrieved_at: new Date('2025-01-01T00:00:00.000Z'),
    price: '1234.50',
    price_as_of: new Date(2025, 4, 1),
    shares_outstanding: '100',
    revenue: '1000',
    previous_revenue: '900',
    cost_of_revenue: null,
    operating_income: '150',
    net_income: '100',
    interest_expense: '10',
    current_assets: '500',
    current_liabilities: '300',
    inventory: '50',
    total_debt: '200',
    shareholders_equity: '400',
    operating_cash_flow: '120',
    capital_expenditure: '30'
  };
  const repository = createFinancialRepository(fakePool(row), { now: () => Date.parse('2025-01-02T00:00:00.000Z') });
  const result = await repository.getFreshCompany('RELIANCE');

  assert.equal(result.identity.ticker, 'RELIANCE');
  assert.equal(result.dataContext.retrievedAt, '2025-01-01T00:00:00.000Z');
  assert.equal(result.financials.income.revenue, 1000);
  assert.equal(result.financials.income.previousRevenue, 900);
  assert.equal(result.market.price, 1234.5);
  assert.equal(result.market.priceAsOf, '2025-05-01');
  assert.equal(result.history.length, 1);
  assert.equal(result.history[0].fiscalDateEnding, '2025-03-31');

  const emptyRepository = createFinancialRepository(fakePool(), { now: () => Date.now() });
  assert.equal(await emptyRepository.getFreshCompany('TCS'), null);
});

test('rejects records without required provenance before writing', async () => {
  const pool = fakePool();
  const repository = createFinancialRepository(pool);
  const incompleteCompany = structuredClone(fixtureCompany);
  incompleteCompany.dataContext.retrievedAt = null;
  await assert.rejects(repository.saveCompany(incompleteCompany), PersistenceError);
  assert.equal(pool.statements.length, 0);
});
