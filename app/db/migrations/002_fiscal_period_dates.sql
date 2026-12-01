ALTER TABLE financial_statements
  ADD COLUMN fiscal_date_ending DATE;

CREATE INDEX financial_statements_period_lookup
  ON financial_statements (ticker, fiscal_date_ending DESC, expires_at DESC);
