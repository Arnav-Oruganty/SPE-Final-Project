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

Run `npm test`. PostgreSQL integration tests require a configured test database; see `app/tests/financialRepository.integration.test.js`.

## Kubernetes deployment with Ansible and Jenkins

Jenkins runs tests and deployment configuration checks on every branch. On `main`, it builds and pushes an image tagged with the 12-character source commit, invokes the Ansible playbook with that exact image, waits for the rollout, and checks `/readyz` through the in-cluster Service. If rollout or smoke verification fails, Jenkins restores the previously deployed image when one exists. Feature branches do not access the cluster.

Ansible applies the namespace, PostgreSQL Service and StatefulSet, waits for the database pod, then applies the application Deployment, Service, and HPA. The Deployment manifest is a Jinja template so the commit-tagged image is passed into Kubernetes rather than using a placeholder. PostgreSQL uses a 2 GiB persistent volume claim; the cluster needs a default storage class or an explicitly configured storage class. The Docker Hub repository must be public with the current Deployment template; private repositories require an `imagePullSecrets` entry and a provisioned pull secret. The cluster also needs Metrics Server for HPA metrics to work.

Before the first deployment, configure the Jenkins agent with Python 3.12+, Docker with registry access, `kubectl`, and network access to the target cluster. On a clean cluster, create the `finance` namespace once with `kubectl apply -f infrastructure/k8s/namespace.yaml`, then provision the `financial-database` Secret in that namespace through the cluster's secret-management process. Add these Jenkins credentials:

- `dockerhub-credentials`: Docker Hub username and token.
- `kubernetes-kubeconfig`: a Jenkins Secret file containing a kubeconfig with permission to create the `finance` namespace and manage its resources.

The database Secret must contain `database`, `username`, `password`, and `database-url`; the URL must use the same credentials and resolve PostgreSQL at `postgres.finance.svc.cluster.local:5432`. Do not put secret values in Git or Jenkins command-line arguments. The `financial-data-provider` Secret is optional; when present it must contain `api-key` with a BharatStock API key. Keep provider keys and database credentials in Kubernetes Secrets or an external secret manager.

To run the same deployment manually from a machine with cluster access:

```sh
python3 -m venv .venv-ansible
. .venv-ansible/bin/activate
pip install -r infrastructure/ansible/requirements.txt
ansible-galaxy collection install -r infrastructure/ansible/requirements.yml
export KUBECONFIG=/path/to/cluster-kubeconfig
ansible-playbook -i infrastructure/ansible/inventory.ini infrastructure/ansible/deploy.yml \
  --extra-vars "app_image=<dockerhub-user>/investment-research:git-<12-character-commit>"
```

The image tag must correspond to an image already pushed to Docker Hub. To view the application locally, use `kubectl port-forward --namespace finance service/investment-research 3000:80` and open `http://localhost:3000`. End-to-end behavior still needs to be exercised with the actual Jenkins credentials and target cluster; local tests and manifest checks cannot verify cluster access, storage provisioning, or live provider credentials.

Local Compose exposes HTTP and disables Elasticsearch security for development; do not expose it to an untrusted network. Production deployments require TLS, secured services, proper secrets and access controls. Consult [BharatStock's API reference](https://bharatstockapi.com/reference) and [key setup guide](https://bharatstockapi.com/learn/free-indian-stock-market-api-key-first-call).
