# Investment Research & Analytics Platform

Search Indian listed companies, review annual financials and compare calculated metrics. Data comes from BharatStock's NSE/BSE coverage; quotes are end-of-day, not live. This is a research aid, not investment advice.

## Get an API key

1. Register at [BharatStock signup](https://bharatstockapi.com/signup) with email, Google or GitHub.
2. Open the dashboard and create an API key. Keep it private; do not commit it or put it in browser code.
3. The free plan currently advertises 60 requests per day and limited history. A company load makes two requests; a search makes one. Responses are cached for 24 hours. Check the provider's current terms, coverage and redistribution rules.

## Run locally

Install Node.js 22 or later, then:

```sh
npm ci
export BHARATSTOCK_API_KEY='paste-your-key-here'
npm start
```

Open http://localhost:3000 and search for a company such as RELIANCE or TCS. The export lasts only for the current terminal session; set it again in a new terminal. Avoid committing keys or sharing terminal history. Without a key, search reports that the provider is not configured. The application does not substitute demo companies.

For Docker Compose, copy `.env.example` to `.env`, edit `BHARATSTOCK_API_KEY` there, then run `docker compose up --build`. Compose reads `.env` automatically; Node.js run directly with `npm start` does not. `.env` is ignored by Git. The included database password is for local development only; update both the password and `DATABASE_URL` together for other environments.

Set `DATABASE_URL` for optional PostgreSQL persistence when running directly. Migrations run at startup. Fresh BharatStock INR records are reused for 24 hours; old U.S. provider records are ignored. Provider and database failures are reported rather than silently serving demo data.

## Data and metrics

The provider's annual statement figures are represented in INR crores, shares outstanding in crores, and share prices in INR per share. Market cap is calculated in INR crores. Missing values remain null. Cost of revenue is not mapped, so gross margin is unavailable. Total debt is calculated only when both current and non-current borrowings are available. Revenue growth is calculated only when adjacent periods have the same stated consolidation basis. Results can include standalone or consolidated statements; inspect provider data before drawing conclusions. The free tier may return only about two annual periods and some companies have no machine-readable financials. Price dates and source are displayed on the dashboard.

Metrics are rounded to two decimal places. Profit margins use income divided by revenue, return on equity uses net income divided by equity, liquidity ratios use current assets and liabilities, debt/equity uses total debt and equity, and interest coverage uses operating profit divided by finance costs. Market cap is price multiplied by shares; P/E uses price divided by net income per share; price/book uses market cap divided by equity. Free cash flow is operating cash flow less capex. Generic industrial gross margin, liquidity and leverage ratios are unavailable for financial-sector companies. These are simplified research metrics and are not identical to every provider's definitions.

## API and checks

`GET /api/search?q=reliance` searches the provider; `GET /api/companies/:ticker` returns a company; `GET /api/compare?tickers=RELIANCE,TCS` compares up to ten companies. `GET /health` is liveness and `GET /readyz` checks the configured database. The empty `/api/companies` list avoids spending the free quota on a predefined universe. Search loads companies on demand. Tickers shared by NSE and BSE resolve to the provider's default NSE listing.

Run `npm test`. PostgreSQL integration tests require a configured test database; see `app/tests/financialRepository.integration.test.js`. The Docker, Jenkins, Kubernetes, Ansible and ELK configuration is under the repository root and `infrastructure/`. For Kubernetes, create the `financial-data-provider` secret with an `api-key` containing the BharatStock key, and configure the `financial-database` secret as required by the manifests. Jenkins requires Docker registry credentials, Kubernetes access, and a GitHub push webhook. These infrastructure paths and live BharatStock calls still require end-to-end verification in the target environment.

Local Compose exposes HTTP and disables Elasticsearch security for development; do not expose it to an untrusted network. Production deployments require TLS, secured services, proper secrets and access controls. Consult [BharatStock's API reference](https://bharatstockapi.com/reference) and [key setup guide](https://bharatstockapi.com/learn/free-indian-stock-market-api-key-first-call).
