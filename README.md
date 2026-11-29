# Investment Research & Analytics Platform

Finance-domain research software that standardizes company statement data, calculates transparent financial metrics, and provides a multi-company comparison dashboard. It is a research aid, not personalized investment advice or a trading platform.

## What is implemented

- Express API with a normalized company/financial-statement schema and explicit source, reporting period, currency, units, and retrieval time.
- Optional Alpha Vantage adapter for US-listed AAPL, MSFT, and JPM: aligned annual statements plus a latest quote, normalized to USD millions. Responses are cached in memory for 24 hours per running process.
- Metrics engine covering profitability, liquidity, leverage, valuation, growth, and free cash flow. Missing inputs and zero denominators return `null` rather than non-finite results.
- Responsive dashboard for company analysis and side-by-side comparison.
- Automated unit and API tests for calculations, unavailable data, and comparison input validation.
- Docker, Docker Compose, Jenkins CI/CD definition, reusable Ansible role, Kubernetes rolling deployment with HPA, and ELK/Filebeat configuration.
- Structured JSON HTTP request logs suitable for the included Filebeat/Logstash pipeline.

## Run locally

```bash
npm ci
npm test
npm start
```

Open `http://localhost:3000`. Without a provider key, the app uses deterministic FY 2024 demonstration data; prices are illustrative, not live quotes. To enable provider-backed data, set `ALPHA_VANTAGE_API_KEY` in the environment before `npm start`. For Compose, copy `.env.example` to `.env` and set the key there. Keep `.env` out of source control. The provider has its own access, rate, and data licensing limits; a provider error is returned as HTTP 502 rather than silently switching to demo data.

The provider mode is intentionally limited to the three supported tickers, USD-reported statements, latest annual reports, and the provider's latest quote. It does not yet persist data, support arbitrary ticker search, or provide historical charts. See the [Alpha Vantage API documentation](https://www.alphavantage.co/documentation/) for API availability and terms.

`GET /api/compare` requires a comma-separated `tickers` parameter. Unsupported or malformed tickers return HTTP 400 rather than silently producing incomplete comparisons.

For a containerized local run:

```bash
docker compose up --build
```

The app is on port 3000, Elasticsearch on 9200, and Kibana on 5601. Compose includes Logstash and Filebeat configuration for container log collection. Kibana is available at `http://localhost:5601`; dashboards and index patterns must still be created in Kibana.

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

Before using `Jenkinsfile`, create a Jenkins `dockerhub-credentials` username/password credential, configure Kubernetes cluster access, and apply the namespace and initial deployment manifests. For live provider data in Kubernetes, create the `financial-data-provider` Secret in the `finance` namespace using the cluster's secret-management process. Never commit provider keys or Docker tokens.

## Repository map

```
app/                  application API, provider adapter, metric engine, UI, tests
infrastructure/k8s/   namespace, rolling deployment/service, HPA
infrastructure/ansible/ reusable deployment role
infrastructure/elk/   Filebeat and Logstash pipeline configuration
Jenkinsfile           CI/CD pipeline
```

## Next implementation milestone

Persist provider responses and normalized records to PostgreSQL so cache/provenance survive restarts; support arbitrary ticker search and historical trends; then add provider quota/backoff policy, Kibana dashboards, and end-to-end deployment/logging checks. Validate the selected provider's plan and licensing before relying on live data.
