# Investment Research & Analytics Platform

Finance-domain research software that standardizes company statement data, calculates transparent financial metrics, and provides a multi-company comparison dashboard. It is a research aid, not personalized investment advice or a trading platform.

## What is implemented

- Express API with a canonical company/financial-statement schema and provenance-ready response shape.
- Metrics engine covering profitability, liquidity, leverage, valuation, growth, and free cash flow.
- Responsive dashboard for company analysis and side-by-side comparison.
- Automated unit test for calculations.
- Docker, Docker Compose, Jenkins CI/CD definition, reusable Ansible role, Kubernetes rolling deployment with HPA, and ELK/Filebeat configuration.

## Run locally

```bash
npm install
npm test
npm start
```

Open `http://localhost:3000`. The initial release intentionally uses deterministic annual demo data for Apple, Microsoft, and JPMorgan; it avoids claiming live or provider-sourced prices. Replace `app/src/data.js` with a provider adapter only after selecting a provider and storing its key outside source control.

For a containerized local run:

```bash
docker compose up --build
```

The app is on port 3000, Elasticsearch on 9200, and Kibana on 5601. For full log ingestion, add a Logstash and Filebeat service using files under `infrastructure/elk` (the application logs one JSON object per event).

## API

| Endpoint | Purpose |
|---|---|
| `GET /health` | deployment readiness check |
| `GET /api/companies` | all supported demo companies with calculated metrics |
| `GET /api/companies/:ticker` | selected company analysis |
| `GET /api/compare?tickers=AAPL,MSFT` | standardized comparison payload |

## Delivery workflow

1. GitHub update triggers Jenkins webhook/SCM polling.
2. Jenkins installs dependencies, tests, builds and pushes a tagged image.
3. Jenkins updates the Kubernetes Deployment and waits for its rollout.
4. Readiness/liveness probes validate the release; rolling strategy keeps one available replica.
5. JSON application logs can flow through Filebeat → Logstash → Elasticsearch and be explored in Kibana.

Before using `Jenkinsfile`, create a Jenkins `dockerhub-credentials` username/password credential and configure cluster access. Replace `DOCKERHUB_USERNAME` in the manifest at deploy time; never commit provider keys or Docker tokens.

## Repository map

```
app/                  application API, metric engine, UI, tests
infrastructure/k8s/   namespace, rolling deployment/service, HPA
infrastructure/ansible/ reusable deployment role
infrastructure/elk/   Filebeat and Logstash pipeline configuration
Jenkinsfile           CI/CD pipeline
```

## Next implementation milestone

Choose the API provider and target market, add a provider adapter with retry/rate-limit handling, persist normalized records (including source, period, currency, and retrieval time) to PostgreSQL, then extend tests with fixtures and error cases. This is deliberately the next step because the accompanying proposal has not yet finalized the provider or market.
