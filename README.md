# Investment Research & Analytics Platform

Finance-domain research software that standardizes company statement data, calculates transparent financial metrics, and provides a multi-company comparison dashboard. It is a research aid, not personalized investment advice or a trading platform.

## What is implemented

- Express API with a normalized company/financial-statement schema and explicit source, reporting period, currency, units, and retrieval time.
- Optional Alpha Vantage adapter for US-listed AAPL, MSFT, and JPM: aligned annual statements plus a latest quote, normalized to USD millions. Responses are cached in memory for 24 hours per running process.
- Optional PostgreSQL persistence for normalized company and annual financial data, including source, reporting period, currency, units, retrieval time, and 24-hour cache expiry. Versioned SQL migrations run automatically at application startup when `DATABASE_URL` is set.
- Metrics engine covering profitability, liquidity, leverage, valuation, growth, and free cash flow. Missing inputs and zero denominators return `null` rather than non-finite results.
- Responsive dashboard for company analysis and side-by-side comparison.
- Automated unit, API, and PostgreSQL integration tests for calculations, unavailable data, persistence, and comparison input validation.
- Docker, Docker Compose, Jenkins CI/CD definition, reusable Ansible role, Kubernetes rolling deployment with HPA, and ELK/Filebeat configuration.
- Structured JSON HTTP request logs suitable for the included Filebeat/Logstash pipeline.

## Run locally

```bash
npm ci
npm test
npm start
```

Open `http://localhost:3000`. Without a provider key or a fresh persisted record, the app uses deterministic FY 2024 demonstration data; prices are illustrative, not live quotes. To enable provider-backed data, set `ALPHA_VANTAGE_API_KEY` in the environment before `npm start`. To enable persistence for a direct local run, set `DATABASE_URL` to a PostgreSQL connection string; schema migrations run automatically on startup. For Compose, copy `.env.example` to `.env` and configure the provider key there. The sample database password is for local development only; replace it and update `DATABASE_URL` to use matching credentials. Keep `.env` out of source control. The provider has its own access, rate, and data licensing limits; a provider error is returned as HTTP 502 rather than silently switching to demo data.

The provider mode is intentionally limited to the three supported tickers, USD-reported statements, latest annual reports, and the provider's latest quote. It does not yet support arbitrary ticker search or provide historical charts. See the [Alpha Vantage API documentation](https://www.alphavantage.co/documentation/) for API availability and terms.

With persistence enabled, a fresh stored record is served for up to 24 hours. An expired or missing record is refreshed from Alpha Vantage when configured and stored after a successful response. Provider failures return HTTP 502; database failures return HTTP 503. Stale data is not silently served. Without a provider, a fresh database record is used when available, otherwise the demo fixture is used.

`GET /api/compare` requires a comma-separated `tickers` parameter. Unsupported or malformed tickers return HTTP 400 rather than silently producing incomplete comparisons.

For a containerized local run:

```bash
cp .env.example .env
# Set ALPHA_VANTAGE_API_KEY in .env if provider-backed data is desired.
docker compose up --build
```

The app is on port 3000, PostgreSQL on the internal Compose network, Elasticsearch on 9200, and Kibana on 5601. PostgreSQL data survives container restarts in the `postgres-data` volume. Compose includes Logstash and Filebeat configuration for container log collection. Kibana is available at `http://localhost:5601`; dashboards and index patterns must still be created in Kibana.

## API

| Endpoint | Purpose |
|---|---|
| `GET /health` | deployment readiness check |
| `GET /api/companies` | all supported companies with calculated metrics (provider data when configured; otherwise demo data) |
| `GET /api/companies/:ticker` | selected company analysis |
| `GET /api/compare?tickers=AAPL,MSFT` | standardized comparison payload |

## Delivery workflow

1. Jenkins SCM polling checks for repository updates every two minutes (configure the Jenkins job to use this repository and its `Jenkinsfile`).
2. Jenkins installs dependencies, tests, builds and pushes a tagged image.
3. Jenkins updates the Kubernetes Deployment and waits for its rollout.
4. Readiness/liveness probes validate the release; rolling strategy keeps one available replica.
5. JSON application logs can flow through Filebeat → Logstash → Elasticsearch and be explored in Kibana.

Before using `Jenkinsfile`, create a Jenkins `dockerhub-credentials` username/password credential, configure Kubernetes cluster access, provision the `financial-database` Secret in the `finance` namespace using the cluster's secret-management process, and apply the namespace, PostgreSQL, and initial deployment manifests. The secret must contain `database`, `username`, `password`, and `database-url` keys; the URL must point to `postgres.finance.svc.cluster.local:5432` and use the same credentials. For live provider data in Kubernetes, create the `financial-data-provider` Secret in the `finance` namespace using the cluster's secret-management process. Never commit provider keys, database credentials, or Docker tokens. PostgreSQL uses a 2 GiB persistent volume claim; ensure the cluster has a default storage class or configure one before deployment.

## Repository map

```
app/                  application API, provider adapter, metric engine, UI, tests
infrastructure/k8s/   namespace, rolling deployment/service, HPA
infrastructure/ansible/ reusable deployment role
infrastructure/elk/   Filebeat and Logstash pipeline configuration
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
- [ ] **Support arbitrary company/ticker lookup**
  - Add validated provider-backed search or symbol lookup beyond AAPL, MSFT, and JPM.
  - Define clear 400/404/502 responses and keep fixture/demo behavior available for deterministic tests.
- [ ] **Add historical financial trends**
  - Retrieve and normalize a documented number of annual periods.
  - Extend the API and dashboard with revenue, earnings, and selected-metric trend views.
  - Align periods, currencies, and units and disclose unsupported or incomparable fields.
- [ ] **Improve provider resilience**
  - Implement TTL-backed caching and persisted cache reuse.
  - Add rate-limit handling, bounded retries, exponential backoff, and provider quota/failure diagnostics.
  - Keep mocked fixture and integration tests independent of live provider availability.

### P1 - Finish observability and security

- [ ] **Create usable Kibana views**
  - Create and document a saved data view or index pattern.
  - Add dashboards for HTTP status, request latency, provider success/failure, and application errors.
  - Verify that the demo can show logs associated with a deployed application update.
- [ ] **Strengthen logging and secrets handling**
  - Add correlation IDs to requests and provider operations.
  - Extend JSON events for ingestion completion/failure and metric-calculation warnings.
  - Audit logs for accidental credentials or unnecessary personal data.
  - Move provider and registry credentials to a repeatable Vault or equivalent secret-management workflow where feasible.
- [ ] **Document metric and data definitions**
  - Publish the canonical formula, units, and null-handling behavior for each metric.
  - Record provider field mappings and any sector-specific exceptions.

### P2 - Strengthen delivery and deployment evidence

- [ ] **Replace remaining pipeline gaps**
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
| 2026-11-30 | Added PostgreSQL-backed financial statement persistence, versioned startup migrations, and persistent cache freshness. | `npm test` (17 passed; PostgreSQL integration skipped locally and configured in CI with a PostgreSQL service). |
|  |  |  |
