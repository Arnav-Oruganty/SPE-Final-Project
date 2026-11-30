CREATE TABLE companies (
  ticker TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sector TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE financial_statements (
  ticker TEXT NOT NULL REFERENCES companies(ticker) ON DELETE CASCADE,
  reporting_period TEXT NOT NULL,
  source TEXT NOT NULL,
  currency CHAR(3) NOT NULL,
  units TEXT NOT NULL,
  retrieved_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  price NUMERIC,
  price_as_of DATE,
  shares_outstanding NUMERIC,
  revenue NUMERIC,
  previous_revenue NUMERIC,
  cost_of_revenue NUMERIC,
  operating_income NUMERIC,
  net_income NUMERIC,
  interest_expense NUMERIC,
  current_assets NUMERIC,
  current_liabilities NUMERIC,
  inventory NUMERIC,
  total_debt NUMERIC,
  shareholders_equity NUMERIC,
  operating_cash_flow NUMERIC,
  capital_expenditure NUMERIC,
  PRIMARY KEY (ticker, reporting_period),
  CHECK (expires_at >= retrieved_at)
);

CREATE INDEX financial_statements_cache_lookup
  ON financial_statements (ticker, expires_at DESC, retrieved_at DESC);
