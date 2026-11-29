const express = require('express');
const path = require('path');
const { companies } = require('./data');
const { calculateMetrics } = require('./analytics');

const app = express();
const port = process.env.PORT || 3000;
app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));

function enriched(company) { return { ...company, metrics: calculateMetrics(company.financials, company.market) }; }

app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'research-api', timestamp: new Date().toISOString() }));
app.get('/api/companies', (_req, res) => res.json(companies.map(enriched)));
app.get('/api/companies/:ticker', (req, res) => {
  const company = companies.find((c) => c.identity.ticker === req.params.ticker.toUpperCase());
  if (!company) return res.status(404).json({ error: 'Company not found' });
  res.json(enriched(company));
});
app.get('/api/compare', (req, res) => {
  const requested = (req.query.tickers || '').split(',').filter(Boolean).map((x) => x.toUpperCase());
  const result = companies.filter((c) => requested.includes(c.identity.ticker)).map(enriched);
  res.json(result);
});
app.listen(port, () => console.log(JSON.stringify({ level: 'info', message: 'Research API started', port })));
module.exports = app;
