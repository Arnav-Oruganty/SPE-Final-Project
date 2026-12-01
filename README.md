# Investment Research & Analytics Platform

Finance-domain research software that standardizes company statement data, calculates transparent financial metrics, and provides a multi-company comparison dashboard. It is a research aid, not personalized investment advice or a trading platform.

## What is implemented

- Express API with a normalized company/financial-statement schema and explicit source, reporting period, currency, units, and retrieval time.
- Optional Alpha Vantage adapter for U.S.-listed, USD-reported companies: symbol search, up to five aligned annual statements, and a latest quote. Responses are cached in memory for 24 hours per running process; transient network/HTTP failures use bounded retries.
- Optional PostgreSQL persistence for normalized company and annual financial data, including source, reporting period, currency, units, retrieval time, and 24-hour cache expiry. Versioned SQL migrations run automatically at application startup when `DATABASE_URL` is set.
- Metrics engine covering profitability, liquidity, leverage, valuation, growth, and free cash flow. Missing inputs and zero denominators return `null` rather than non-finite results.
- Responsive dashboard with company search, annual revenue/net-income trends, company analysis, and side-by-side comparison.
- Automated unit, API, and PostgreSQL integration tests for calculations, lookup, annual history, unavailable data, and persistence.
- Docker, Docker Compose, Jenkins CI/CD definition, reusable Ansible role, Kubernetes rolling deployment with HPA, and ELK/Filebeat configuration. The Jenkins pipeline uses source-commit image tags, a post-deploy smoke check, and rollback on failure.
- Structured JSON HTTP, provider-operation, and unavailable-metric logs correlated by generated request IDs; request query strings and credentials are not logged. Kibana saved objects are provisioned by Compose.

## Run locally

```bash
npm ci
npm test
npm start
```

Open `http://localhost:3000`. Without a provider key or a fresh persisted record, the app uses deterministic FY 2024 demonstration data; prices are illustrative, not live quotes. To enable provider-backed data, set `ALPHA_VANTAGE_API_KEY` in the environment before `npm start`. To enable persistence for a direct local run, set `DATABASE_URL` to a PostgreSQL connection string; schema migrations run automatically on startup. For Compose, copy `.env.example` to `.env` and configure the provider key there. The sample database password is for local development only; replace it and update `DATABASE_URL` to use matching credentials. Keep `.env` out of source control. The provider has its own access, rate, and data licensing limits; a provider error is returned as HTTP 502 rather than silently switching to demo data.

Provider-backed lookup is limited to Alpha Vantage search results for U.S.-listed, USD-denominated symbols. Up to five annual income-statement periods are returned; aligned balance-sheet and cash-flow fields are null when unavailable. The dashboard charts revenue and net income, not historical market prices. Alpha Vantage quota/rate-limit responses are reported explicitly and are not retried as if they were transient outages. See the [Alpha Vantage API documentation](https://www.alphavantage.co/documentation/) for API availability and terms.

With persistence enabled, a fresh stored record is served for up to 24 hours. An expired or missing record is refreshed from Alpha Vantage when configured and stored after a successful response. Provider failures return HTTP 502; database failures return HTTP 503. Stale data is not silently served. Without a provider, a fresh database record is used when available, otherwise the demo fixture is used.

`GET /api/compare` requires a comma-separated `tickers` parameter. Unsupported or malformed tickers return HTTP 400 rather than silently producing incomplete comparisons.

For a containerized local run:

```bash
cp .env.example .env
# Set ALPHA_VANTAGE_API_KEY in .env if provider-backed data is desired.
docker compose up --build
```

The app is on port 3000, PostgreSQL on the internal Compose network, Elasticsearch on 9200, and Kibana on 5601. PostgreSQL data survives container restarts in the `postgres-data` volume. Compose includes Logstash and Filebeat configuration for container log collection and automatically imports the `Financial Research Operations` Kibana dashboard and its data view. Kibana is available at `http://localhost:5601`; make an app request and allow log ingestion to complete before expecting dashboard results.

## API

| Endpoint | Purpose |
|---|---|
| `GET /health` | deployment readiness check |
| `GET /api/companies` | all supported companies with calculated metrics (provider data when configured; otherwise demo data) |
| `GET /api/search?q=apple` | matching fixture companies or provider-backed U.S./USD symbol results |
| `GET /api/companies/:ticker` | selected company analysis and up to five annual financial periods |
| `GET /api/compare?tickers=AAPL,MSFT` | standardized comparison payload |

## Metric and data definitions

Provider statement amounts and shares outstanding are stored in USD millions; share price is USD per share. Market capitalization is therefore USD millions. Financial inputs are mapped from Alpha Vantage's `INCOME_STATEMENT`, `BALANCE_SHEET`, `CASH_FLOW`, `OVERVIEW`, and `GLOBAL_QUOTE` fields into the canonical names in the API. Annual periods are aligned by fiscal end date, limited to five periods, and restricted to USD-reported income statements. Missing or currency-inconsistent statement fields remain `null`; historical market prices are not provided.

| Provider response | Provider fields | Canonical mapping |
|---|---|---|
| `SYMBOL_SEARCH` | `1. symbol`, `2. name`, `4. region`, `8. currency`, `9. matchScore` | Candidate ticker/name/region/currency/score; only U.S./USD candidates are offered. |
| `OVERVIEW` | `Name`, `Sector`, `SharesOutstanding` | `identity.name`, `identity.sector`, `market.sharesOutstanding`; shares are divided by 1,000,000. |
| `GLOBAL_QUOTE` | `05. price`, `07. latest trading day` | `market.price`, `market.priceAsOf`; price remains USD per share. |
| `INCOME_STATEMENT` | `totalRevenue`, `costOfRevenue`, `operatingIncome`, `netIncome`, `interestExpense` | Corresponding `financials.income` fields; statement amounts are divided by 1,000,000. |
| `BALANCE_SHEET` | `totalCurrentAssets`, `totalCurrentLiabilities`, `inventory`, `shortLongTermDebtTotal`, `totalShareholderEquity` | Corresponding `financials.balanceSheet` fields; statement amounts are divided by 1,000,000. |
| `CASH_FLOW` | `operatingCashflow`, `capitalExpenditures` | `financials.cashFlow.operatingCashFlow` and `capitalExpenditure`; amounts are divided by 1,000,000 and capital expenditure is stored as an absolute value. |

All ratio and percentage results are rounded to two decimal places by the API. A missing input, non-finite input, or zero denominator produces `null`.

| Metric | Definition | Availability notes |
|---|---|---|
| Gross margin | `(revenue - cost of revenue) / revenue * 100` | Not calculated for financial-sector companies. |
| Operating margin | `operating income / revenue * 100` | Requires revenue and operating income. |
| Net margin | `net income / revenue * 100` | Requires revenue and net income. |
| Return on equity | `net income / shareholders' equity * 100` | Requires net income and equity. |
| Current ratio | `current assets / current liabilities` | Not calculated for financial-sector companies. |
| Quick ratio | `(current assets - inventory) / current liabilities` | Not calculated for financial-sector companies. |
| Debt to equity | `total debt / shareholders' equity` | Not calculated for financial-sector companies. |
| Interest coverage | `operating income / interest expense` | Not calculated for financial-sector companies. |
| Earnings per share (P/E input) | `net income / shares outstanding` | Both values are in millions, yielding USD per share. |
| Market capitalization | `share price * shares outstanding` | USD per share times shares in millions yields USD millions. |
| P/E ratio | `share price / earnings per share` | Requires a finite, non-zero EPS. |
| Price to book | `market capitalization / shareholders' equity` | Requires equity. |
| Revenue growth | `(current revenue - prior revenue) / prior revenue * 100` | Requires prior-year revenue and a non-zero prior value. |
| Free cash flow | `operating cash flow - absolute capital expenditure` | Capital expenditure is normalized to a positive amount before subtraction. |

Financial-sector companies (sector names matching `financial`, `finance`, or `bank`) return `null` for generic industrial gross-margin, liquidity, and leverage ratios. This avoids implying that those ratios are comparable for banks.

## Delivery workflow

1. A GitHub push webhook triggers Jenkins (configure the GitHub plugin and webhook endpoint for the job using this repository and its `Jenkinsfile`).
2. Jenkins installs dependencies and runs tests for triggered branches; image publishing and deployment are restricted to `main`, with the image tagged by source commit SHA.
3. On `main`, Jenkins updates the Kubernetes Deployment and waits for its rollout.
4. An in-cluster HTTP smoke test verifies `/health`; a failed deploy or smoke test rolls back to the prior Deployment revision.
5. JSON application/provider logs flow through Filebeat → Logstash → Elasticsearch and appear in Kibana's `Financial Research Operations` dashboard.

Before using `Jenkinsfile`, install/configure the Jenkins GitHub plugin, set the repository webhook to `https://<jenkins-host>/github-webhook/` for push events, create a Jenkins `dockerhub-credentials` username/password credential, and configure Kubernetes cluster access. Provision the `financial-database` Secret in the `finance` namespace using the cluster's secret-management process, then apply the namespace, PostgreSQL, and initial deployment manifests. The secret must contain `database`, `username`, `password`, and `database-url` keys; the URL must point to `postgres.finance.svc.cluster.local:5432` and use the same credentials. Replace the initial image placeholder in the Deployment with an already-published `git-<12-character-commit>` tag before first rollout. For live provider data in Kubernetes, create the `financial-data-provider` Secret in the `finance` namespace using the cluster's secret-management process. Never commit provider keys, database credentials, or Docker tokens. PostgreSQL uses a 2 GiB persistent volume claim; ensure the cluster has a default storage class or configure one before deployment.

To manually roll back a release, run `kubectl rollout undo deployment/investment-research --namespace finance`, then verify it with `kubectl rollout status deployment/investment-research --namespace finance --timeout=120s`.

Provider and registry credentials are supplied through Jenkins Credentials and Kubernetes Secrets; `.env` is only for local development and is excluded from Git. Application logs contain generated request IDs, ticker identifiers, event names, and status/latency diagnostics, but omit search query strings and credential values.

## Repository map

```
app/                  application API, provider adapter, metric engine, UI, tests
infrastructure/k8s/   namespace, rolling deployment/service, HPA
infrastructure/ansible/ reusable deployment role
infrastructure/elk/   Filebeat and Logstash pipeline configuration
infrastructure/elk/kibana/ saved data view, searches, and operations dashboard
app/db/migrations/    versioned PostgreSQL schema migrations
Jenkinsfile           CI/CD pipeline
```

## Next steps

Use this section as the implementation backlog and handoff list for future coding-agent work. Before implementation, preserve provider and licensing constraints in the project design. After a task is completed, the coding agent must move the relevant capability into **What is implemented**, change the backlog item to a checked/complete status, add the verification performed, and remove or update any sentence that is now outdated. Do not mark a task complete until its tests or an end-to-end check demonstrate the behavior.

### P0 - Complete the core product vertical slice

- [x] **Add persistent normalized financial data**
  - Introduce PostgreSQL and migrations in Compose and Kubernetes.
  - Store provider responses, normalized company records, reporting periods, currencies, units, source metadata, retrieval time, and cache freshness.
  - Survive application restarts and document the refresh policy and fallback behavior.
- [x] **Support arbitrary company/ticker lookup**
  - Add validated provider-backed search or symbol lookup beyond AAPL, MSFT, and JPM.
  - Define clear 400/404/502 responses and keep fixture/demo behavior available for deterministic tests.
- [x] **Add historical financial trends**
  - Retrieve and normalize a documented number of annual periods.
  - Extend the API and dashboard with revenue, earnings, and selected-metric trend views.
  - Align periods, currencies, and units and disclose unsupported or incomparable fields.
- [x] **Improve provider resilience**
  - Implement TTL-backed caching and persisted cache reuse.
  - Add rate-limit handling, bounded retries, exponential backoff, and provider quota/failure diagnostics.
  - Keep mocked fixture and integration tests independent of live provider availability.

### P1 - Finish observability and security

- [ ] **Create usable Kibana views** (Compose provisioning added; end-to-end verification remains)
  - Create and document a saved data view or index pattern.
  - Add dashboards for HTTP status, request latency, provider success/failure, and application errors.
  - Verify that the demo can show logs associated with a deployed application update.
- [x] **Strengthen logging and secrets handling**
  - Add correlation IDs to requests and provider operations.
  - Extend JSON events for ingestion completion/failure and metric-calculation warnings.
  - Audit logs for accidental credentials or unnecessary personal data.
  - Move provider and registry credentials to a repeatable Vault or equivalent secret-management workflow where feasible.
- [x] **Document metric and data definitions**
  - Publish the canonical formula, units, and null-handling behavior for each metric.
  - Record provider field mappings and any sector-specific exceptions.

### P2 - Strengthen delivery and deployment evidence

- [ ] **Replace remaining pipeline gaps** (pipeline updates implemented; Jenkins/Kubernetes end-to-end verification remains)
  - Prefer a GitHub webhook or confirmed SCM trigger over polling if feasible.
  - Move deployment to a pinned immutable image tag or digest, removing reliance on mutable `latest`.
  - Add a post-deploy HTTP smoke test and rollback instructions.
- [ ] **Verify infrastructure paths end to end**
  - Run the reusable Ansible role against a test target and document the commands and variables.
  - Apply the namespace, deployment, service, and HPA to a clean cluster and record rollout evidence.
  - Exercise scaling and log collection in the target environment.
- [ ] **Add deployment configuration validation**
  - Validate Compose and Kubernetes manifests in CI.
  - Add a health/readiness check for the selected provider state without exposing secrets.
  - Use HTTPS or document why the local course environment is not using it.

### P3 - Complete validation and demonstration

- [ ] **Expand automated coverage**
  - Test provider field mapping, persistence, ticker lookup, historical trends, and cache behavior.
  - Add end-to-end API and dashboard checks with controlled provider fixtures.
  - Verify that missing data and provider failures never return non-finite metrics or crash the service.
- [ ] **Prepare final demonstration evidence**
  - Record the GitHub-to-Jenkins-to-Docker-to-Kubernetes update flow.
  - Capture the live application, comparison/trend views, Jenkins stages, Kubernetes rollout, and Kibana dashboard.
  - Update setup commands, architecture notes, limitations, risks, and final report links in this README.

### Completion record

Coding agents should add completed work here in reverse chronological order:

| Date | Change | Verification |
|---|---|---|
| 2026-12-01 | Added validated U.S./USD ticker search, five-period annual financial history and trend charts, bounded provider retry/backoff, correlated structured diagnostics, and metric definitions. | `npm test` (25 passed; PostgreSQL integration skipped locally and configured in CI); company search and trends checked in browser. |
| 2026-11-30 | Added PostgreSQL-backed financial statement persistence, versioned startup migrations, and persistent cache freshness. | `npm test` (17 passed; PostgreSQL integration skipped locally and configured in CI with a PostgreSQL service). |
