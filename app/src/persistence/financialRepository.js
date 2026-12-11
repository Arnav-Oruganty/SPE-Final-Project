const fs = require('node:fs/promises');
const path = require('node:path');

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

const fields = [
  ['price', 'market.price'],
  ['price_as_of', 'market.priceAsOf'],
  ['shares_outstanding', 'market.sharesOutstanding'],
  ['revenue', 'income.revenue'],
  ['previous_revenue', 'income.previousRevenue'],
  ['cost_of_revenue', 'income.costOfRevenue'],
  ['operating_income', 'income.operatingIncome'],
  ['net_income', 'income.netIncome'],
  ['interest_expense', 'income.interestExpense'],
  ['current_assets', 'balanceSheet.currentAssets'],
  ['current_liabilities', 'balanceSheet.currentLiabilities'],
  ['inventory', 'balanceSheet.inventory'],
  ['total_debt', 'balanceSheet.totalDebt'],
  ['shareholders_equity', 'balanceSheet.shareholdersEquity'],
  ['operating_cash_flow', 'cashFlow.operatingCashFlow'],
  ['capital_expenditure', 'cashFlow.capitalExpenditure']
];

function nestedValue(value, pathParts) {
  return pathParts.split('.').reduce((current, key) => current?.[key], value);
}

function finiteNumber(value) {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function dateOnly(value) {
  if (!value) return null;
  if (value instanceof Date) {
    const year = value.getFullYear();
    const month = String(value.getMonth() + 1).padStart(2, '0');
    const day = String(value.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  return String(value).slice(0, 10);
}

class PersistenceError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = 'PersistenceError';
    this.code = 'PERSISTENCE_ERROR';
  }
}

function fromRow(row) {
  const numeric = Object.fromEntries(
    fields.filter(([, pathParts]) => pathParts !== 'market.priceAsOf')
      .map(([column]) => [column, finiteNumber(row[column])])
  );
  const financialValue = (column) => numeric[column];
  const financials = {
    income: {
      revenue: financialValue('revenue'),
      previousRevenue: financialValue('previous_revenue'),
      costOfRevenue: financialValue('cost_of_revenue'),
      operatingIncome: financialValue('operating_income'),
      netIncome: financialValue('net_income'),
      interestExpense: financialValue('interest_expense')
    },
    balanceSheet: {
      currentAssets: financialValue('current_assets'),
      currentLiabilities: financialValue('current_liabilities'),
      inventory: financialValue('inventory'),
      totalDebt: financialValue('total_debt'),
      shareholdersEquity: financialValue('shareholders_equity')
    },
    cashFlow: {
      operatingCashFlow: financialValue('operating_cash_flow'),
      capitalExpenditure: financialValue('capital_expenditure')
    }
  };
  return {
    identity: { ticker: row.ticker, name: row.name, sector: row.sector },
    dataContext: {
      source: row.source,
      reportingPeriod: row.reporting_period,
      currency: row.currency.trim(),
      units: row.units,
      retrievedAt: new Date(row.retrieved_at).toISOString()
    },
    market: {
      price: financialValue('price'),
      priceAsOf: dateOnly(row.price_as_of),
      sharesOutstanding: financialValue('shares_outstanding')
    },
    financials
  };
}

function createFinancialRepository(pool, { now = () => Date.now(), cacheTtlMs = CACHE_TTL_MS } = {}) {
  const migrationDirectory = path.join(__dirname, '../../db/migrations');

  async function initialize() {
    try {
      const migrations = (await fs.readdir(migrationDirectory))
        .filter((name) => /^\d+_[\w-]+\.sql$/.test(name))
        .sort();
      for (const name of migrations) {
        const sql = await fs.readFile(path.join(migrationDirectory, name), 'utf8');
        let client;
        let transactionStarted = false;
        try {
          client = await pool.connect();
          await client.query('BEGIN');
          transactionStarted = true;
          await client.query('SELECT pg_advisory_xact_lock($1)', [617021]);
          await client.query(`
            CREATE TABLE IF NOT EXISTS schema_migrations (
              name TEXT PRIMARY KEY,
              applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
          `);
          const result = await client.query('SELECT 1 FROM schema_migrations WHERE name = $1', [name]);
          if (result.rowCount === 0) {
            await client.query(sql);
            await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
          }
          await client.query('COMMIT');
          transactionStarted = false;
        } catch (error) {
          if (client && transactionStarted) {
            try {
              await client.query('ROLLBACK');
            } catch (rollbackError) {
              throw new PersistenceError('Unable to roll back financial data store migration', {
                cause: new AggregateError([error, rollbackError])
              });
            }
          }
          throw error;
        } finally {
          client?.release();
        }
      }
    } catch (error) {
      throw new PersistenceError('Unable to initialize the financial data store', { cause: error });
    }
  }

  async function getFreshCompany(ticker) {
    try {
      const result = await pool.query(`
        SELECT c.ticker, c.name, c.sector, f.source, f.reporting_period,
          f.fiscal_date_ending, f.currency, f.units, f.retrieved_at, f.price, f.price_as_of,
          f.shares_outstanding, f.revenue, f.previous_revenue, f.cost_of_revenue,
          f.operating_income, f.net_income, f.interest_expense, f.current_assets,
          f.current_liabilities, f.inventory, f.total_debt, f.shareholders_equity,
          f.operating_cash_flow, f.capital_expenditure
        FROM companies c
        JOIN financial_statements f ON f.ticker = c.ticker
        WHERE c.ticker = $1 AND f.expires_at > $2
        ORDER BY f.fiscal_date_ending DESC NULLS LAST, f.retrieved_at DESC
      `, [ticker, new Date(now())]);
      if (!result.rows.length) return null;
      const company = fromRow(result.rows[0]);
      company.history = result.rows.map((row) => ({
        reportingPeriod: row.reporting_period,
        fiscalDateEnding: dateOnly(row.fiscal_date_ending),
        currency: row.currency.trim(),
        units: row.units,
        financials: fromRow(row).financials
      }));
      return company;
    } catch (error) {
      throw new PersistenceError('Unable to read cached financial data', { cause: error });
    }
  }

  async function checkHealth() {
    try {
      await pool.query('SELECT 1');
    } catch (error) {
      throw new PersistenceError('Unable to reach the financial data store', { cause: error });
    }
  }

  async function saveCompany(company) {
    const { identity, dataContext, market, financials } = company;
    const retrievedAt = Date.parse(dataContext?.retrievedAt);
    if (!identity?.ticker || !dataContext?.reportingPeriod || !dataContext?.source
      || !dataContext?.currency || !dataContext?.units || !Number.isFinite(retrievedAt)) {
      throw new PersistenceError('Financial data is missing required identity or provenance metadata');
    }

    const snapshots = company.history?.length ? [...company.history].sort((left, right) => (
      String(right.fiscalDateEnding || right.reportingPeriod)
        .localeCompare(String(left.fiscalDateEnding || left.reportingPeriod))
    )) : [{
      reportingPeriod: dataContext.reportingPeriod,
      fiscalDateEnding: null,
      currency: dataContext.currency,
      units: dataContext.units,
      financials,
      market
    }];
    const expiresAt = new Date(now() + cacheTtlMs);
    let client;
    let transactionStarted = false;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      transactionStarted = true;
      await client.query(`
        INSERT INTO companies (ticker, name, sector)
        VALUES ($1, $2, $3)
        ON CONFLICT (ticker) DO UPDATE SET
          name = EXCLUDED.name, sector = EXCLUDED.sector, updated_at = NOW()
      `, [identity.ticker, identity.name, identity.sector]);

      for (const snapshot of snapshots) {
        const snapshotMarket = snapshot.reportingPeriod === dataContext.reportingPeriod ? market : {};
        const values = fields.map(([, pathParts]) => nestedValue({
          market: snapshotMarket,
          ...snapshot.financials
        }, pathParts));
        await client.query(`
          INSERT INTO financial_statements (
            ticker, reporting_period, fiscal_date_ending, source, currency, units, retrieved_at, expires_at,
            price, price_as_of, shares_outstanding, revenue, previous_revenue,
            cost_of_revenue, operating_income, net_income, interest_expense,
            current_assets, current_liabilities, inventory, total_debt,
            shareholders_equity, operating_cash_flow, capital_expenditure
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12,
            $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24
          )
          ON CONFLICT (ticker, reporting_period) DO UPDATE SET
            fiscal_date_ending = EXCLUDED.fiscal_date_ending,
            source = EXCLUDED.source, currency = EXCLUDED.currency, units = EXCLUDED.units,
            retrieved_at = EXCLUDED.retrieved_at, expires_at = EXCLUDED.expires_at,
            price = EXCLUDED.price, price_as_of = EXCLUDED.price_as_of,
            shares_outstanding = EXCLUDED.shares_outstanding, revenue = EXCLUDED.revenue,
            previous_revenue = EXCLUDED.previous_revenue, cost_of_revenue = EXCLUDED.cost_of_revenue,
            operating_income = EXCLUDED.operating_income, net_income = EXCLUDED.net_income,
            interest_expense = EXCLUDED.interest_expense, current_assets = EXCLUDED.current_assets,
            current_liabilities = EXCLUDED.current_liabilities, inventory = EXCLUDED.inventory,
            total_debt = EXCLUDED.total_debt, shareholders_equity = EXCLUDED.shareholders_equity,
            operating_cash_flow = EXCLUDED.operating_cash_flow,
            capital_expenditure = EXCLUDED.capital_expenditure
        `, [
          identity.ticker,
          snapshot.reportingPeriod,
          snapshot.fiscalDateEnding ? new Date(snapshot.fiscalDateEnding) : null,
          dataContext.source,
          snapshot.currency || dataContext.currency,
          snapshot.units || dataContext.units,
          new Date(retrievedAt),
          expiresAt,
          ...values
        ]);
      }
      await client.query('COMMIT');
      transactionStarted = false;
    } catch (error) {
      if (client && transactionStarted) {
        try {
          await client.query('ROLLBACK');
        } catch (rollbackError) {
          throw new PersistenceError('Unable to roll back normalized financial data write', {
            cause: new AggregateError([error, rollbackError])
          });
        }
      }
      throw new PersistenceError('Unable to persist normalized financial data', { cause: error });
    } finally {
      client?.release();
    }
  }

  return { initialize, getFreshCompany, saveCompany, checkHealth };
}

module.exports = { createFinancialRepository, PersistenceError };
