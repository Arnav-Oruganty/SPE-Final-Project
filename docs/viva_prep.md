# FinScope Viva Preparation Guide

This is a speaking and demonstration guide for the Investment Research & Analytics Platform (FinScope). It is based on the code and project report in this repository. Use it as a map to the implementation, not as a script to claim work that has not been demonstrated.

> **Team:** Rakshith Srinivasan (IMT2023544); Arnav Oruganty Anshuman (IMT2023078). Before presenting, revoke any provider key previously shared in chat, use a fresh working key, and bring evidence for the Jenkins run reported by Arnav. Never show, paste, or commit credentials.

## Contents

1. [The project in one minute](#1-the-project-in-one-minute)
2. [What is implemented and what remains unverified](#2-what-is-implemented-and-what-remains-unverified)
3. [Step-by-step user and data flow](#3-step-by-step-user-and-data-flow)
4. [Architecture and important files](#4-architecture-and-important-files)
5. [Data model, units, and financial calculations](#5-data-model-units-and-financial-calculations)
6. [Portfolio and screener behavior](#6-portfolio-and-screener-behavior)
7. [API, errors, persistence, and logging](#7-api-errors-persistence-and-logging)
8. [Docker, CI/CD, Ansible, and Kubernetes](#8-docker-cicd-ansible-and-kubernetes)
9. [ELK observability](#9-elk-observability)
10. [Testing and evidence](#10-testing-and-evidence)
11. [Demo runbook](#11-demo-runbook)
12. [Likely viva questions and concise answers](#12-likely-viva-questions-and-concise-answers)
13. [Troubleshooting](#13-troubleshooting)
14. [Limitations and sensible future work](#14-limitations-and-sensible-future-work)
15. [Final readiness checklist](#15-final-readiness-checklist)

---

## 1. The project in one minute

### 30-second description

FinScope is a finance research web application for Indian listed companies. It searches a market-data provider, normalizes annual statements and the latest available quote, calculates transparent financial metrics, displays historical trends, and compares companies. It also has a browser-local portfolio tracker and a requirement-based screener. The project demonstrates testing, containerization, PostgreSQL persistence, Kubernetes deployment, Ansible configuration, and ELK log observability.

### 60-second description

The browser sends company searches to a Node.js/Express API. The server calls the BharatStock adapter, which requests a company profile and annual financial statements, maps provider fields to a stable internal schema, and preserves source, units, dates, and missing values. A separate analytics module calculates ratios and returns `null` when inputs are missing or invalid. PostgreSQL is optional and caches normalized records for 24 hours. The static browser dashboard presents metrics, annual trends, comparisons, a browser-local portfolio, and an explainable filter-based screener. Docker Compose supports local integration testing and ELK; GitHub Actions runs tests; a Jenkinsfile defines the main-branch publish-and-deploy flow to Kubernetes through Ansible.

### One-line architecture

**Browser → Express API → BharatStock and optional PostgreSQL → normalized company data → metrics → browser; structured server logs → Filebeat → Logstash → Elasticsearch → Kibana.**

### The safest product description

Call it a **financial research aid**, not an investment-advice, trading, brokerage, or portfolio-management product. Screener results are filter matches, not ranked recommendations. The portfolio is a browser-local snapshot, not an authenticated customer account.

---

## 2. What is implemented and what remains unverified

Be precise about the difference between source code existing and a requirement being demonstrated end to end.

| Area | Accurate status to present |
|---|---|
| Search, company detail, metrics, annual trends, and comparison | Implemented in the application. Live search requires a valid provider key and provider coverage. |
| Portfolio and screener | Holdings remain browser-local. The screener queries BharatStock's market-wide provider endpoint; its figures may differ from the app's annual calculations. |
| Portfolio in Minikube | Build #8 deployed the earlier product code; a sample holding and the previous local-only screener were exercised on 13 December. The new market-wide screener needs a fresh deployment check. |
| PostgreSQL persistence | Implemented with versioned migrations, freshness expiry, and integration tests. A direct `npm test` without `TEST_DATABASE_URL` skips the database integration test. |
| Docker Compose and database-backed test path | Implemented. Compose supplies PostgreSQL and a test service; use it for the integration test. |
| Kubernetes and observability | The local Minikube application, PostgreSQL, ELK workloads, indexed HTTP events, and Kibana dashboard were verified previously. The preflight script checks these existing resources; it does not deploy them. |
| HPA | A bounded synthetic CPU test on 14 December 2026 increased the application from two to six ready pods; after stabilization it returned to two. The screenshot records 290% utilization against a 70% target. |
| GitHub Actions | Workflow is configured for pushes and pull requests with PostgreSQL-backed tests. [Run 26](https://github.com/Arnav-Oruganty/SPE-Final-Project/actions/runs/48983436150) passed on `main` at commit `9cf0fb1`. |
| Jenkins | The webhook and pipeline ran successfully. Include the build link/number, tested commit, published image, rollout, and smoke-test evidence with the submission. |
| Submission evidence | Team names/IDs, application screenshots, Kibana, Kubernetes resources, and Jenkins build #8 evidence are included in the report. Confirm the final commit's Jenkins run before submission. |

The implementation report at [`Final-Project-Report.md`](./Final-Project-Report.md) contains the project-status wording and course-criteria mapping. Update it if you complete new verification before the viva.

### Course-criteria summary

The report maps the project to the rubric categories: working project (20 marks), advanced features (3 marks), innovation (2 marks), and domain-specific project (5 marks). Jenkins build #8 verified commit `27d1bff` through rollout and readiness, and the updated product flows were exercised against that deployment. A bounded synthetic CPU test subsequently demonstrated HPA scale-out from two to six pods.

---

## 3. Step-by-step user and data flow

### A. Search and load a company

1. The user enters at least two characters and searches in the browser.
2. The browser calls `GET /api/search?q=...`.
3. The server validates the query and calls the provider search endpoint. Search results are filtered to active, syntactically valid tickers.
4. The user selects a result. The browser calls `GET /api/companies/:ticker`.
5. The server checks its optional PostgreSQL cache for a fresh BharatStock INR record. If there is no fresh cache entry, it asks the provider for a profile and annual statements.
6. The provider adapter normalizes the response. The repository persists it when configured.
7. The server calculates metrics and returns company data plus provenance and history.
8. The browser renders the source, reporting period, price date, metrics, trend, and company selector.

Search and profile/statement retrieval are separate. A search normally costs one provider request. Loading a company requires a profile and annual-statements request. The in-memory provider cache lasts 24 hours and deduplicates concurrent loads of the same ticker. PostgreSQL can independently serve fresh persisted data.

### B. Compare companies

The user loads companies and adds them to the comparison. The API accepts up to ten unique, valid tickers through `GET /api/compare?tickers=...`. The server resolves each company, calculates the same metric definitions for each, and returns comparable results. It rejects malformed or over-limit ticker lists rather than silently truncating them.

### C. Track a portfolio

The user selects a company already loaded in the page, enters the **total** share quantity and average purchase price, and saves it. The browser stores a company snapshot and holding in local storage. Saving the same ticker replaces its saved quantity, cost basis, and company snapshot; it does not increment the position.

### D. Screen the market

The user enters one or more explicit filters: exact sector, minimum revenue growth, minimum ROE, or maximum positive P/E. The API sends the combined conditions to BharatStock's market-wide screener and displays paginated results. Missing metrics do not satisfy active filters. Provider-computed metrics can differ from the app's annual calculations; matches are not personalized recommendations.

### E. Observe a request

Every API request receives a server-generated UUID request ID and `X-Request-Id` response header. The app writes structured events to stdout and, when `APPLICATION_LOG_FILE` is set, to a log file. Filebeat parses JSON, Logstash normalizes application fields, Elasticsearch indexes them, and Kibana displays request and provider activity.

---

## 4. Architecture and important files

| Component | Responsibility | Main file(s) |
|---|---|---|
| Browser | Search, detail view, metrics, trends, comparison, portfolio, screener | [`index.html`](../app/public/index.html), [`app.js`](../app/public/app.js), [`portfolio.js`](../app/public/portfolio.js), [`dashboard-enhancements.css`](../app/public/dashboard-enhancements.css) |
| HTTP API | Routes, validation, provider/repository coordination, readiness, error handling | [`server.js`](../app/src/server.js) |
| Provider adapter | BharatStock calls, response validation, normalization, in-memory cache | [`bharatStock.js`](../app/src/providers/bharatStock.js) |
| Financial calculations | Pure calculation functions for ratios and valuation | [`analytics.js`](../app/src/analytics.js) |
| Persistence | PostgreSQL migrations, cache reads/writes, transactions, provenance | [`financialRepository.js`](../app/src/persistence/financialRepository.js), [`app/db/migrations/`](../app/db/migrations/) |
| Logging | JSON to stdout and optional file | [`logger.js`](../app/src/logger.js) |
| Unit/integration tests | Provider, analytics, persistence, API, logs, portfolio | [`app/tests/`](../app/tests/) |
| GitHub CI | Node 22 test job with PostgreSQL 16 | [`.github/workflows/test.yml`](../.github/workflows/test.yml) |
| Jenkins pipeline | Test, validation, image publish, Ansible deployment, rollout and smoke test | [`Jenkinsfile`](../Jenkinsfile) |
| Container build | Node 22 Alpine, test target, non-root production target | [`Dockerfile`](../Dockerfile) |
| Local stack | App, PostgreSQL, tests, Elasticsearch, Logstash, Filebeat, Kibana | [`docker-compose.yml`](../docker-compose.yml) |
| Configuration management | Namespace/secrets, database, app, service, autoscaler, optional ELK | [`infrastructure/ansible/deploy.yml`](../infrastructure/ansible/deploy.yml), [`infrastructure/ansible/roles/app/tasks/main.yml`](../infrastructure/ansible/roles/app/tasks/main.yml) |
| Kubernetes | App, PostgreSQL, service, HPA, ELK | [`infrastructure/k8s/`](../infrastructure/k8s/) |
| Demo preflight | Checks already deployed resources, data readiness, indexed events, dashboard | [`scripts/demo-preflight.sh`](../scripts/demo-preflight.sh) |

### Why the layers are separated

- The provider adapter isolates vendor-specific fields and API behavior from the rest of the app.
- The analytics module is independent and testable without HTTP, PostgreSQL, or provider access.
- The repository owns persistence, migrations, cache freshness, and conversion back to the API schema.
- The browser uses the API rather than holding the provider key.
- Deployment configuration is separate from application logic and can be validated before deployment.

---

## 5. Data model, units, and financial calculations

### Normalized company shape

A company response includes:

- `identity`: ticker, name, sector.
- `dataContext`: source, reporting period, currency, units, and retrieval time.
- `market`: latest available price, its date, and shares outstanding.
- `financials`: income statement, balance sheet, and cash flow fields for the latest period.
- `history`: annual periods and their financial statement snapshots.
- `metrics`: calculated growth, profitability, liquidity, leverage, and valuation values.

The provider adapter converts statement amounts to **INR crores** and share counts to **crores of shares**. Share price is **INR per share**. Market capitalization is therefore expressed in INR crores. Missing or invalid source values become `null`, not zero.

### Metrics to explain

| Metric | Definition in this project | Important qualification |
|---|---|---|
| Revenue growth | `(current revenue − previous revenue) / previous revenue × 100` | Previous revenue is used only when adjacent periods have the same provider-reported consolidation basis. |
| Gross margin | `(revenue − cost of revenue) / revenue × 100` | Cost of revenue is not mapped by the provider adapter, so this is normally unavailable. |
| Operating margin | `operating income / revenue × 100` | Null if inputs are missing or revenue is zero. |
| Net margin | `net income / revenue × 100` | Null if inputs are missing or revenue is zero. |
| Return on equity (ROE) | `net income / shareholders’ equity × 100` | Null when inputs are missing or equity is zero. |
| Current ratio | `current assets / current liabilities` | Not calculated for financial-sector companies. |
| Quick ratio | `(current assets − inventory) / current liabilities` | Not calculated for financial-sector companies. |
| Debt to equity | `total debt / shareholders’ equity` | Not calculated for financial-sector companies; debt is available only when both current and non-current borrowings are present. |
| Interest coverage | `operating income / interest expense` | Not calculated for financial-sector companies. |
| Free cash flow | `operating cash flow − capital expenditure` | Only available when both fields exist. |
| Market capitalization | `share price × shares outstanding` | INR crores after unit normalization. |
| EPS | `net income / shares outstanding` | Net income is in crores and shares are in crores, yielding rupees per share. |
| P/E | `share price / EPS` | Null if EPS is unavailable or zero. Screener requires a positive P/E. |
| Price to book | `market capitalization / shareholders’ equity` | Null if required data is unavailable or equity is zero. |

Calculations are rounded to two decimal places. Division by zero, non-finite arithmetic, or unavailable inputs produce `null`. The UI shows unavailable values as `N/A`; it does not silently substitute zero.

### Important data caveats

- Provider coverage, licensing, delays, and rate limits apply. A successful response does not imply the dataset is complete or audited.
- The provider request asks for up to five annual periods, but the account tier and company may return fewer.
- Values may represent standalone or consolidated statements. The app keeps period/source context and only computes revenue growth across matching consolidation types.
- The quote is the provider’s latest available quote, not a live feed. Its date is shown where available.
- The company search starts empty intentionally; there is no preloaded universe that consumes provider quota.
- The provider’s default listing is used when a ticker overlaps NSE and BSE.
- Generic industrial liquidity/leverage ratios are not meaningful for all banks/financial firms, so this project marks selected such ratios inapplicable for financial-sector companies.

---

## 6. Portfolio and screener behavior

### Portfolio calculations

For each holding:

- Market value = latest saved quote × share quantity.
- Cost basis = entered average purchase price × share quantity.
- Indicative gain/loss = market value − cost basis.
- Gain/loss percent = gain/loss ÷ cost basis × 100.
- Allocation = holding market value ÷ total quoted portfolio value × 100.

If a quote is unavailable, the holding remains visible but is excluded from quoted value, quoted cost basis, gain/loss, and allocation totals. This avoids treating an unknown price as zero. Totals explicitly identify that they cover quoted holdings.

### Screener logic

- Sector uses the provider's exact sector name, such as `Financial Services`.
- Minimum growth and minimum ROE are inclusive lower bounds.
- Maximum P/E is an inclusive upper bound and must be positive.
- Missing values fail an active numeric criterion.
- Companies do not need to be loaded first; users can open details or add a result to comparison or a portfolio.
- Results use the provider's default ordering; no recommendation engine exists.

### Product boundaries

The portfolio is saved under a versioned key (`finscope.portfolio.v1`) in browser local storage. It is not encrypted by this feature, not sent to the server, not synchronized across browsers, and not associated with an authenticated user. Quote values are snapshots. The feature does not model transaction history, fees, taxes, dividends, cash, corporate actions, or daily portfolio performance. It is deliberately a small privacy-minimizing MVP, not a broker integration.

---

## 7. API, errors, persistence, and logging

### API routes

| Route | Purpose | Important validation/behavior |
|---|---|---|
| `GET /health` | Liveness and configuration summary | Reports the service and whether a provider/persistence connection is configured; it does not prove that the external provider key is valid. |
| `GET /readyz` | Readiness | Checks PostgreSQL when configured. Provider connectivity is not tested here; it is checked on provider requests. |
| `GET /api/search?q=...` | Search provider companies | Query must be 2–80 printable characters. Missing key returns 503; provider failure is returned as a gateway error. |
| `GET /api/companies` | Initial company list | Returns an empty array by design to avoid spending provider quota on a predefined universe. |
| `GET /api/companies/:ticker` | Load one company | Validates ticker; resolves a fresh database record or calls the provider, then calculates metrics. |
| `GET /api/compare?tickers=A,B` | Compare companies | Requires valid tickers; supports at most ten unique tickers. |

### Failure semantics

- **400 Bad Request:** invalid search query, ticker, or comparison input.
- **404 Not Found:** a valid ticker was not found by the provider.
- **502 Bad Gateway:** provider request failed. The client receives a sanitized app-level failure and details; logs retain an upstream status such as 401 without logging the key.
- **503 Service Unavailable:** provider is not configured for search, or an enabled persistence layer cannot serve the request.
- `/health` is liveness; `/readyz` is readiness. They answer different questions.

The server does not substitute sample/demo data when the provider is missing. This makes errors visible and avoids presenting fabricated financial values as real.

### PostgreSQL behavior

`companies` stores ticker/name/sector. `financial_statements` stores a statement snapshot, market fields, source, currency, units, retrieval/expiry timestamps, and fiscal-period date. The `(ticker, reporting_period)` key prevents duplicate snapshots for one period; indexes support cache and period lookup.

Migrations are versioned in `schema_migrations`, applied transactionally, and protected by a PostgreSQL advisory transaction lock. Writes use transactions and parameterized queries. Fresh records are reused for 24 hours; stale records are ignored and refreshed. PostgreSQL is optional for direct local startup, but if `DATABASE_URL` is set, startup initializes the repository and an unavailable database is an explicit startup/readiness failure.

### Logging and correlation

The API generates its own UUID request ID rather than trusting a client-supplied ID. It returns `X-Request-Id`, and logs request method, path, status, duration, and request ID. The path excludes query strings, helping avoid logging user/provider query values. Provider refresh/search/failure, metric availability, readiness, and persistence events add structured context. Never log API keys or secret values.

---

## 8. Docker, CI/CD, Ansible, and Kubernetes

### Docker and Compose

The Dockerfile uses Node 22 Alpine. It installs production dependencies in a shared base, has a test target that includes tests, and a production target that runs as UID/GID 1000. The image exposes port 3000 and has a `/readyz` health check.

Compose defines:

- PostgreSQL 16 with a health check and persistent data volume.
- The research app on host port 3000, dependent on healthy PostgreSQL.
- A dedicated test service with `TEST_DATABASE_URL`.
- Elasticsearch, Logstash, Filebeat, Kibana, and a Kibana saved-object importer.
- A shared log volume so Filebeat can read structured app logs.

Compose reads `.env`; direct `npm start` does not. `.env` is ignored by Git. Never include a real key or password in a commit, screenshot, terminal recording, or chat.

### GitHub Actions and Jenkins

**GitHub Actions** runs on pushes and pull requests. It uses Node 22, starts PostgreSQL 16 as a service, sets `TEST_DATABASE_URL`, installs dependencies with `npm ci`, and runs `npm test`. It provides CI test evidence; it does not deploy the application.

**Jenkins** is intended to:

1. Trigger on GitHub push (`githubPush()`).
2. Run the Compose-backed tests.
3. Validate Compose, Ansible syntax, Kubernetes YAML, Filebeat YAML, and Kibana saved objects.
4. On `main` only, build and publish a Docker image tagged `git-<12-character-commit>`.
5. On `main` only, call Ansible with that exact image and a namespace-scoped kubeconfig.
6. Wait for Kubernetes rollout and call `/readyz` from inside the cluster.
7. If deployment verification fails and an older image existed, restore it.

Feature branches run checks but do not publish/deploy. Jenkins credentials expected by ID are `dockerhub-credentials`, `kubernetes-kubeconfig`, and optionally `ansible-vault-password`. The Jenkins webhook/pipeline ran successfully; include its build-specific evidence in the submission.

### Ansible and secrets

The playbook invokes the `app` role. It validates that the image ends in a 12-character commit tag, optionally creates the `finance` namespace, loads the Vault-encrypted variables file with `no_log`, creates Kubernetes Secrets, validates the database Secret, applies PostgreSQL and waits for readiness, renders the app Deployment with the image, then applies the Service and HPA. The ELK stack is optional (`deploy_elk=true`).

The database Secret uses keys `database`, `username`, `password`, and `database-url`. The optional provider Secret uses `api-key`. The encrypted file [`secrets.yml`](../infrastructure/ansible/vars/secrets.yml) must not be decrypted, copied into notes, or displayed during a viva.

When the Vault password credential is missing, the Jenkinsfile now passes `load_vault_secrets=false`; the role skips loading the encrypted variables file and validates the pre-provisioned database Secret. When the credential is available, the role loads the encrypted vars and provisions the Secrets.

### Kubernetes resources

- Namespace: `finance`.
- App: Deployment, initially two replicas; rolling update uses `maxUnavailable: 0`, `maxSurge: 1`.
- App Service: ClusterIP service `investment-research`, port 80 to container port 3000.
- App security: non-root UID/GID 1000, no privilege escalation, dropped Linux capabilities, RuntimeDefault seccomp, and no mounted service-account token.
- App resources: requests 100m CPU/128 MiB memory; limits 500m CPU/256 MiB.
- Health probes: liveness `/health`; readiness `/readyz`.
- PostgreSQL: one-replica StatefulSet, headless service, 2 GiB persistent volume claim. A default storage class or explicit storage class is required.
- HPA: CPU average utilization target 70%, minimum two replicas, maximum six. Metrics Server must be running.

The app Deployment depends on `financial-database`; the provider key is an optional Secret reference. Namespace creation requires appropriate cluster-scoped permission. Jenkins is intended to use namespace-scoped deployment permissions after one-time namespace setup.

### What is the preflight?

`npm run demo:preflight` checks existing resources: Deployment/StatefulSet rollout, application health/readiness, database readiness, company-list API shape, indexed HTTP events, and Kibana dashboard presence; it also displays HPA state. It **does not deploy resources and does not call the finance provider**. It does create HTTP requests, so those checks generate log events. Use it only with `kubectl` pointed at the intended demo cluster.

---

## 9. ELK observability

The application logs newline-delimited JSON. Filebeat parses each app record into a nested `application` object and drops conflicting root `event` and `service` fields from Beats metadata. Logstash promotes selected application fields, then sends records to Elasticsearch indices named `investment-research-YYYY.MM.dd`. Kibana imports the saved object titled **Financial Research Operations**.

### The field-collision fix

Beats uses fields such as `event` and `service` for its own metadata. App logs also have an `event` and `service`. Parsing app JSON directly into the document root caused collisions/type conflicts and ingestion errors. The fix is:

1. Parse the JSON under a distinct `application` namespace.
2. Drop the conflicting root `event` and `service` metadata fields.
3. In Logstash, rename selected app fields from `[application][...]` into their intended top-level names.

This keeps metadata and application fields unambiguous and fixed the observed ingestion conflict. When demonstrating Kibana, generate a request, wait for ingestion, and filter for the app’s indexed HTTP events.

### Security caveat

The classroom/local ELK configuration disables Elasticsearch security and uses HTTP. Do not expose it to untrusted networks. Production use requires authentication, TLS, access control, and protected retention/storage policies.

---

## 10. Testing and evidence

### Test commands

```sh
npm test
```

The built-in Node test runner covers analytics, provider mapping/cache/error behavior, repository behavior, server validation and errors, request logging, and the portfolio module.

For the PostgreSQL integration test, start the Compose database and run the test target:

```sh
docker compose up -d postgres
docker compose run --build --rm test
docker compose stop postgres
```

The current standalone `npm test` recorded **28 passed and 1 skipped** (29 total). The skipped case is the PostgreSQL integration test because `TEST_DATABASE_URL` was not set. The current Compose-backed run passed **all 29 tests**, including PostgreSQL integration. GitHub Actions run 26 also passed on `main` at commit `9cf0fb1`.

### What each group proves

- `analytics.test.js`: normalized calculations, null handling, unavailable gross margin, financial-sector handling.
- `bharatStock.test.js`: provider mapping, 24-hour cache, and rejected/quota responses without exposing the key.
- `financialRepository.test.js`: migration invocation, persisted round trips, cache mapping, invalid provenance rejection.
- `financialRepository.integration.test.js`: actual PostgreSQL migration/cache round trip; requires `TEST_DATABASE_URL`.
- `server.test.js`: request IDs, health/readiness, query-log behavior, provider wiring/errors, cache behavior, validation, compare behavior, and no fake-data fallback.
- `logger.test.js`: JSON stdout and configured log-file output.
- `portfolio.test.js`: local storage validation, upsert, invalid quantity/cost handling, missing quotes, numeric limits, screening, and malformed saved state.
- Browser smoke check: live provider searches and company loads, comparison, a sample local holding, and screener interaction were exercised against the Kubernetes deployment on 13 December.

### Other validated evidence

Jenkins build #8 demonstrated a push-to-deploy run for commit `27d1bff`, including the rollout and `/readyz` smoke test. On 13 December, all 29 Compose-backed tests passed, and live TCS and RELIANCE searches, comparison, a sample portfolio holding, and sector screening were exercised after the provider credential was replaced. On 14 December, a two-minute synthetic CPU load on the original pods led the HPA to scale from two to six ready pods.

---

## 11. Demo runbook

### Before the viva

1. Confirm the branch/source you will demonstrate and check the report’s pending items.
2. Check Node 22+, dependencies, provider account/key status, Docker/Compose availability, Kubernetes context, namespace, and required ports.
3. Rotate any provider key that was exposed. Keep the replacement in an environment variable or approved secret store. Never display it.
4. Run `npm test`. For database-backed evidence, use the Compose test command above.
5. If presenting Kubernetes, run `kubectl config current-context`, then verify the `finance` workloads and run `npm run demo:preflight`.
6. Put sample portfolio quantities and average purchase prices in your notes so you can explain them clearly; these are user-entered demo values, not provider data.

### App demo: about 3–5 minutes

1. Open the running app at `http://localhost:3000` (or the configured port).
2. Search a supported company, select a result, and wait for its details.
3. Explain the source, reporting period, currency/units, latest quote date, and why some values may be `N/A`.
4. Walk through one metric and its formula; state the denominator and units.
5. Load a second supported company and compare them. Do not overstate the comparison as a forecast or recommendation.
6. Add a holding with total shares and average purchase price. Explain that re-saving a ticker replaces the saved position.
7. Explain quote-based value, cost basis, gain/loss, and allocation. Point out that totals exclude holdings with missing quotes.
8. Set one or more screener requirements, show the market-wide matches, and explain that provider screener metrics may differ from annual company calculations.
9. Use “View fundamentals” to connect a holding back to its annual history. Mention there is no daily price-performance chart.
10. End with the investment-research disclaimer and browser-local storage boundary.

**If live provider data fails:** do not invent a successful result or present sample values as live. Explain the error, demonstrate tests/configuration or the previously verified infrastructure/observability path, and report provider access as unavailable for that session.

### Kubernetes and ELK demo

Terminal 1:

```sh
kubectl config current-context
kubectl get pods,pvc,svc,hpa -n finance
npm run demo:preflight
kubectl port-forward --namespace finance service/investment-research 3000:80
```

Terminal 2:

```sh
kubectl port-forward --namespace finance service/kibana 5601:5601
```

Open `http://localhost:3000` and `http://localhost:5601/app/dashboards#/view/financial-research-operations`. Generate an app request and correlate the resulting log in Kibana. Stop only the port-forward commands with Ctrl+C when finished.

### Local Docker Compose demo

Compose reads `.env`; direct Node startup does not. Ensure `.env` is properly configured and ignored by Git before starting the stack:

```sh
docker compose up --build
```

Open `http://localhost:3000` and `http://localhost:5601`. The compose file includes the database, app, test service, and ELK services. Do not expose this development configuration to an untrusted network.

### Jenkins-dependent demo

Only claim this as complete after a real authorized run:

1. The repository administrator configures the GitHub push webhook to the active, publicly reachable Jenkins `/github-webhook/` endpoint, with JSON content type and push events.
2. Jenkins has Docker Hub credentials, a suitable Kubernetes kubeconfig, required agent tools, and either the Vault password credential or pre-provisioned Kubernetes Secrets.
3. A push to `main` triggers test/config validation, image build/push, Ansible deployment, rollout verification, and `/readyz` smoke test.
4. Show the commit-tagged image, ready Kubernetes pods, app refresh, and corresponding Kibana event.
5. If deployment verification fails, the Jenkinsfile attempts to restore the prior image when one was present.

Do not use a stale temporary tunnel URL, claim the webhook works without a successful delivery, or display credentials.

---

## 12. Likely viva questions and concise answers

### Product and scope

**What problem does the project solve?**

It makes company research more repeatable by consolidating normalized annual financial data, transparent metrics, historical trends, and comparison in one workflow.

**Who is the intended user?**

A student, analyst, or investor doing preliminary research on supported Indian listed companies. The app is not a broker or a financial adviser.

**What is the key feature beyond basic company lookup?**

The same normalized data is used for metrics, trends, comparisons, a browser-local holdings view, and explicit fundamental filters.

**Why is the company list empty at startup?**

To avoid spending provider quota on an unused predefined universe. Users load only the companies they search for.

**Why not provide stock recommendations?**

The data coverage is incomplete and the app has no user risk profile, goals, horizon, or suitability model. It reports transparent filter matches, not personalized advice.

**Why is the portfolio browser-local?**

It adds a useful portfolio workflow without introducing accounts, a user database, authentication, or server retention of personal holdings. The trade-off is no cross-device sync or server-side security boundary.

### Data and metrics

**Where does the data come from?**

BharatStock’s server-side profile and annual financial-statements endpoints. The provider key stays on the server.

**Is the share price live?**

No. It is the provider’s latest available quote with its available date; it may be stale.

**Why normalize everything?**

Provider response fields and units should not leak into every UI/calculation. A stable internal schema makes analytics, persistence, tests, and UI consistent.

**Why INR crores?**

The provider’s rupee statement values and share counts are converted to a common Indian reporting scale. The displayed data context still states currency and units.

**Why can an important metric be `N/A`?**

The source input may be missing, invalid, zero in a denominator, or not meaningful for the company/sector. Null is more honest than substituting zero.

**Why is gross margin missing?**

Cost of revenue is not mapped by the current provider adapter, so gross margin cannot be computed reliably.

**Why is revenue growth sometimes missing?**

The prior-year revenue may be unavailable, the denominator may be zero, or adjacent statements may not share a consolidation basis.

**Why suppress selected bank ratios?**

Generic industrial current/quick ratio, debt/equity, and interest-coverage interpretations may not be comparable for financial institutions; this app marks those measures inapplicable rather than pretending they are universal.

**How is P/E calculated?**

Share price divided by EPS; EPS is net income divided by shares outstanding after both are represented on compatible crore units. It is unavailable if inputs are missing or EPS is zero.

**Does the screener rank companies?**

It applies explicit criteria and excludes missing data from active criteria. It uses the provider's default ordering rather than a personalized recommendation model.

### API and reliability

**What is the difference between `/health` and `/readyz`?**

`/health` is liveness. `/readyz` checks the database when persistence is enabled. Neither proves a remote provider credential is valid; the provider is exercised by a search/load request.

**Why does the app return 502 for an upstream 401?**

The app is acting as a gateway. It reports that the provider request failed; logs include the upstream status for diagnosis without logging the credential.

**What happens without an API key?**

The dashboard still serves, but company search reports that the provider is not configured. The app does not return demo/fake financial data.

**How do you prevent repeated provider calls?**

The provider adapter has a 24-hour in-memory cache and shares in-flight requests for the same ticker. Optional PostgreSQL persistence also serves fresh normalized records for 24 hours.

**What if PostgreSQL is unavailable?**

Without `DATABASE_URL`, persistence is disabled. With it configured, startup/readiness and data operations report explicit errors; the app does not silently fabricate data.

**Why parameterized SQL and migrations?**

Parameterized queries avoid building SQL from user strings. Versioned migrations and transactions make schema changes and multi-row persistence consistent.

**Why does the server generate request IDs?**

Every request gets a unique correlation ID even if a client supplies a forged/reused value. The ID is returned in `X-Request-Id` and appears in logs.

### DevOps and operations

**What does GitHub Actions do compared with Jenkins?**

GitHub Actions runs PostgreSQL-backed tests on pushes/PRs. Jenkins adds the intended deployment path: checks on branches, image publishing and Kubernetes deployment on `main`.

**What tag does Jenkins publish?**

`git-` followed by the first 12 hexadecimal characters of the checked-out commit. This ties the image to source.

**How does Jenkins recover from failure?**

Before deployment it records the current image. If a later stage fails, it attempts to restore that image and waits for rollback rollout; there is no prior image to restore on a first deployment.

**What does Ansible do?**

It validates the immutable image tag, handles optional namespace creation and encrypted secrets, provisions/validates Kubernetes Secrets, deploys PostgreSQL and waits for it, renders the app Deployment, then applies Service, HPA, and optional ELK.

**Why a PostgreSQL StatefulSet?**

PostgreSQL needs stable identity and persistent storage. The StatefulSet provisions a persistent volume claim; this project uses one database replica.

**How does the HPA decide to scale?**

It targets average CPU utilization of 70%, with two to six app replicas. It needs Metrics Server and requests/limits for meaningful CPU utilization calculations.

**Was scale-out verified?**

A two-minute synthetic CPU load on the original application pods increased observed CPU to 290% of request against a 70% target, and the HPA scaled from two to six ready pods. After the load stopped and the stabilization window elapsed, it returned to two ready pods. This was a CPU stress test, not a production traffic benchmark.

**Why Filebeat, Logstash, Elasticsearch, and Kibana?**

Filebeat ships structured records, Logstash parses/normalizes them, Elasticsearch indexes/searches them, and Kibana visualizes operational activity.

**What was the ELK ingestion problem and fix?**

Beats and the app both used root fields such as `event` and `service`. The app JSON is now nested under `application`, conflicting root fields are dropped, and Logstash promotes selected app fields.

**Is the stack production secure?**

No. The local ELK configuration disables Elasticsearch security and uses HTTP. Production requires TLS, authentication, access control, and secure secret management.

**What Jenkins evidence is still needed?**

The Jenkins webhook and pipeline ran successfully. Include the run link/build number, tested commit, image tag, deployment rollout, `/readyz` smoke test, and webhook delivery evidence. Confirm they refer to the source being submitted; GitHub Actions is not deployment evidence.

### Portfolio and product decisions

**Is portfolio information sent to the backend?**

No. The feature uses browser local storage. A saved company snapshot is used to calculate quote-based totals and link back to fundamentals.

**What does “update holding” mean?**

The user enters the total position and average cost. Saving an existing ticker replaces those values; it does not increment shares or calculate a weighted average automatically.

**What if one holding has no quote?**

It remains in the holdings table, but it is excluded from quoted aggregate value, cost basis, gain/loss, and allocation. The UI shows quote coverage.

**Is the portfolio performance historical?**

No. It is a point-in-time comparison of the saved cost basis with the company snapshot’s latest quote. It does not model transaction history, fees, taxes, dividends, or cash flows.

---

## 13. Troubleshooting

### Provider search returns an error

- `npm start` does not automatically load `.env`; Compose does. For direct startup, the key must be exported into the server process.
- A missing key produces a “not configured” response. An upstream HTTP 401 means the provider rejected the supplied key; confirm it is active and re-enter it without spaces or quotes.
- If a key has been shared in a chat, screenshot, terminal recording, or commit, revoke it and create a replacement. Never print it for debugging.
- The key is read when the server starts. Stop with Ctrl+C and restart after changing the environment.
- A safe direct-shell pattern is:

  ```sh
  printf 'Enter key (input hidden): '
  IFS= read -rs BHARATSTOCK_API_KEY
  printf '\n'
  export BHARATSTOCK_API_KEY
  npm start
  ```

- Check presence without printing the value:

  ```sh
  test -n "$BHARATSTOCK_API_KEY" && echo "Key is loaded" || echo "Key is missing"
  ```

### Common symptoms

| Symptom | Likely explanation / safe check |
|---|---|
| Search says provider is not configured / 503 | The server process has no exported key. Confirm variable presence, then restart. |
| Search returns 502 and logs show upstream 401 | Provider rejected the key; check key status, account activation, accidental whitespace, or whether the old key was revoked. |
| Search returns 502/429 | Provider quota/rate limit or upstream failure; wait/check provider plan and do not repeatedly retry. |
| Dashboard opens but companies are empty | Expected before search; `/api/companies` intentionally begins empty. Search requires provider access. |
| `npm test` skips one test | `TEST_DATABASE_URL` is absent. Use the Compose test service or provision a test PostgreSQL URL. |
| Direct app starts with persistence disabled | `DATABASE_URL` is not set; PostgreSQL is optional for direct development. |
| `/readyz` is green but search fails | Readiness does not call the provider; check provider configuration/response separately. |
| Kubernetes app pod is pending | Check image pull access, resource availability, Secret names/keys, and pod events. |
| PostgreSQL pod is pending | Check default StorageClass/PVC binding and namespace Secret. |
| HPA shows unknown metrics | Check Metrics Server, CPU requests, and `kubectl get hpa -n finance`. |
| Kibana has no recent events | Generate an app request, allow ingestion time, then inspect Filebeat/Logstash and the daily index. |
| Port 3000 is occupied | Stop the other process or run with another port, for example `PORT=3001 npm start`, then browse port 3001. |

Useful read-only checks:

```sh
curl -sS http://localhost:3000/health
curl -sS http://localhost:3000/readyz
kubectl get pods,pvc,svc,hpa -n finance
kubectl get events -n finance --sort-by=.lastTimestamp
```

Do not paste command output that contains credentials or Secret values.

---

## 14. Limitations and sensible future work

### Current limitations

- Provider coverage, annual period depth, API quotas, and quote freshness are external constraints.
- Gross margin is unavailable because cost of revenue is not mapped.
- No authenticated users, server-side portfolios, broker linkage, trading, or cloud synchronization.
- No live quote stream or daily portfolio-value history.
- No fees, taxes, dividends, cash balances, transaction ledger, or corporate-action accounting in portfolio calculations.
- Screener criteria are simple filters, not a recommendation/ranking model.
- The current ELK security configuration is for a trusted local/classroom environment.
- HPA scale-out was verified with synthetic CPU load; it was not a realistic traffic benchmark. Build #8 verified commit `27d1bff`; any later submission commit needs its own Jenkins evidence.
- Portfolio and the earlier loaded-company screener were demonstrated against build #8. Deploy and recheck the market-wide screener before presenting it.

### Future work, if asked

1. Add authentication and server-side per-user portfolio persistence with access controls and an explicit privacy policy.
2. Add a licensed historical price source and portfolio time-series calculation, with clear corporate-action/fee handling.
3. Add more normalized provider fields with provenance and validation, without treating missing values as zeros.
4. Add representative traffic benchmarking, beyond the synthetic CPU scale-out and recovery test.
5. Maintain the temporary webhook tunnel and capture a successful push-to-deploy run for the final submission commit.
6. Harden production operations: TLS, secured Elasticsearch/Kibana, image signing/scanning, backup/restore drills, and managed secrets.

These are proposals, not implemented features.

---

## 15. Final readiness checklist

- [ ] I can explain the product in under one minute without calling it investment advice.
- [ ] I can draw the browser → API → provider/database → normalization/analytics → response path.
- [ ] I can explain INR crores, null handling, revenue growth, ROE, P/E, and why gross margin may be unavailable.
- [ ] I can explain the difference between `/health` and `/readyz`.
- [ ] I can explain what the 24-hour in-memory and PostgreSQL caches do.
- [ ] I can explain the local-storage boundary and quote limitations of the portfolio feature.
- [ ] I can explain what has and has not been proven about Jenkins, HPA scale-out, and portfolio deployment.
- [ ] `npm test` passes; I know whether the PostgreSQL integration test ran or skipped.
- [ ] The provider key is active, stays out of screen recordings, and has been rotated if exposed.
- [ ] The Kubernetes context is correct before I run any `kubectl` command.
- [ ] The ELK dashboard is available if I plan to demonstrate it.
- [ ] Team names/student IDs are present in the report.
- [ ] The Jenkins build, tested source commit, image tag, rollout, smoke test, and webhook evidence are attached.
- [ ] Final application and deployment screenshots are attached without credentials or secret values.
- [ ] I will describe observed results only and label any future work as future work.
