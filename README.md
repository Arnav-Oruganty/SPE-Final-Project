# Investment Research & Analytics Platform

Search Indian listed companies, review annual financials and compare calculated metrics. With a configured API key, data comes from BharatStock's NSE/BSE coverage; quotes are end-of-day, not live. This is a research aid, not investment advice.

## Project team

- Rakshith Srinivasan (IMT2023544)
- Arnav Oruganty Anshuman (IMT2023078)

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

For Docker Compose, copy `.env.example` to `.env`, optionally set `BHARATSTOCK_API_KEY`, then run `docker compose up --build`. Compose reads `.env` automatically; Node.js run directly with `npm start` does not. `.env` is ignored by Git. Without a provider key, the dashboard opens but search and company data return a clear provider-not-configured response. The included database password is for local development only; update both the password and `DATABASE_URL` together for other environments.

Set `DATABASE_URL` for optional PostgreSQL persistence when running directly. Migrations run at startup. Fresh BharatStock INR records are reused for 24 hours; old U.S. provider records are ignored. Provider and database failures are reported rather than silently serving demo data.

## Data and metrics

The provider's annual statement figures are represented in INR crores, shares outstanding in crores, and share prices in INR per share. Market cap is calculated in INR crores. Missing values remain null. Cost of revenue is not mapped, so gross margin is unavailable. Total debt is calculated only when both current and non-current borrowings are available. Revenue growth is calculated only when adjacent periods have the same stated consolidation basis. Results can include standalone or consolidated statements; inspect provider data before drawing conclusions. The free tier may return only about two annual periods and some companies have no machine-readable financials. Price dates and source are displayed on the dashboard.

Metrics are rounded to two decimal places. Profit margins use income divided by revenue, return on equity uses net income divided by equity, liquidity ratios use current assets and liabilities, debt/equity uses total debt and equity, and interest coverage uses operating profit divided by finance costs. Market cap is price multiplied by shares; P/E uses price divided by net income per share; price/book uses market cap divided by equity. Free cash flow is operating cash flow less capex. Generic industrial gross margin, liquidity and leverage ratios are unavailable for financial-sector companies. These are simplified research metrics and are not identical to every provider's definitions.

The browser includes a local portfolio tracker and a market-wide BharatStock screener. Users can filter provider results by exact sector, revenue growth, ROE, and P/E, then load details or add a result to comparison or their portfolio. Screener figures are provider-calculated and may differ from the application's annual-statement metrics. Results are paginated and missing provider values do not satisfy active filters. Each screen and company load consumes provider quota. Portfolio quantities and average purchase prices stay in browser storage; saving an existing ticker replaces its values. Current value uses the saved company snapshot's latest quote; it is not a live feed. Indicative gain/loss excludes fees, taxes, dividends, and cash flows. This is not personalized investment advice.

## API and checks

`GET /api/search?q=reliance` searches names and tickers; `GET /api/screener?sector=Financial%20Services&minReturnOnEquity=10` screens provider listings; `GET /api/companies/:ticker` returns a company; `GET /api/compare?tickers=RELIANCE,TCS` compares up to ten companies. `GET /health` is liveness and `GET /readyz` checks the configured database. The empty `/api/companies` list avoids spending the free quota on a predefined universe. Tickers shared by NSE and BSE resolve to the provider's default NSE listing.

Run `npm test`. PostgreSQL integration tests require `TEST_DATABASE_URL`; see `app/tests/financialRepository.integration.test.js`. GitHub Actions provisions PostgreSQL and runs the full suite on pushes and pull requests. [GitHub Actions run 26](https://github.com/Arnav-Oruganty/SPE-Final-Project/actions/runs/48983436150) passed on commit `9cf0fb1`. The Jenkins webhook and pipeline ran successfully; include the Jenkins build and deployment evidence in the submission.

## DevOps workflow and demonstration

The project demonstrates the required software-production workflow:

1. **Version control and CI trigger:** push a change to GitHub. Configure the Jenkins GitHub plugin and repository webhook at `https://<jenkins-host>/github-webhook/` for push events; Jenkins checks out the commit and runs the Jenkinsfile.
2. **Continuous integration:** Jenkins starts the Compose PostgreSQL service, runs the test suite in a dedicated Node test image (including the PostgreSQL integration test), then checks Compose, Ansible syntax, Kubernetes manifests, Filebeat YAML, and Kibana saved objects. GitHub Actions also runs the test suite with PostgreSQL for pushes and pull requests.
3. **Container delivery:** on `main`, Jenkins builds the Node.js image, tags it with the 12-character commit ID, and pushes it to Docker Hub. The image runs as non-root UID 1000.
4. **Configuration management and orchestration:** Jenkins calls the Ansible deployment role with that exact image. When an encrypted `infrastructure/ansible/vars/secrets.yml` file and the `ansible-vault-password` credential are configured, Ansible decrypts the credentials and provisions the Kubernetes Secrets automatically. If that Jenkins credential is absent, Jenkins explicitly tells Ansible to skip the encrypted variables and validates the pre-provisioned database Secret instead. Ansible then deploys PostgreSQL and waits for readiness, applies the app Deployment, Service, and HPA, and optionally deploys the Kubernetes ELK stack (`deploy_elk=true`). Kubernetes performs a rolling update with readiness/liveness probes and resource requests/limits.
5. **Verification and recovery:** Jenkins waits for the rollout and calls `/readyz` through the in-cluster Service. On failure it restores the prior image, when one was present. A browser refresh then serves the updated application.
6. **Observability:** Docker Compose starts Elasticsearch, Logstash, Filebeat, and Kibana and imports the `Financial Research Operations` dashboard. In Compose, the app writes the same structured events to stdout and a shared log volume; Filebeat tails that volume and sends events to Logstash, which indexes them in Elasticsearch. For Kubernetes clusters, `infrastructure/k8s/elk.yaml` (or `-e deploy_elk=true`) deploys Elasticsearch, Logstash, Kibana, and a Filebeat DaemonSet reading pod stdout logs. Generate requests in the app, wait for ingestion, then inspect the dashboard at `http://localhost:5601`.

For a concise course demonstration, show a passing test run, the Jenkins stages for a pushed commit, the new commit-tagged Docker image, the Kubernetes Deployment rollout and ready pods, the refreshed app, and the Kibana dashboard with the correlated HTTP request logs. Do not use a real provider key in screenshots or terminal recordings.

The submission report is maintained in `docs/Final-Project-Report.md`. To regenerate its DOCX (including local evidence images), install `python-docx` and `Markdown` in a Python environment and run `python scripts/generate-report.py`.

To verify the webhook-independent Kubernetes and observability portions before presenting, run `npm run demo:preflight` with `kubectl` pointed at the deployed cluster. It checks application and database readiness, confirms HTTP request events are indexed, and verifies that the Kibana dashboard is imported. It does not deploy resources or call the financial-data provider; its smoke requests do generate application log events. Then port-forward the app and Kibana in separate terminals:

```sh
kubectl port-forward --namespace finance service/investment-research 3000:80
kubectl port-forward --namespace finance service/kibana 5601:5601
```

For a fresh Kubernetes ELK deployment, import the saved dashboard once after Kibana is ready and its port-forward is running:

```sh
curl --fail --silent --show-error -X POST -H 'kbn-xsrf: true' \
  -F 'file=@infrastructure/elk/kibana/financial-research.ndjson' \
  'http://localhost:5601/api/saved_objects/_import?overwrite=true'
```

Compose performs this import automatically; the Kubernetes manifests do not. Check that the response reports `"success":true` before running the preflight.

Open http://localhost:3000 for the app and http://localhost:5601/app/dashboards#/view/financial-research-operations for the operations dashboard. The Jenkins push-triggered workflow ran successfully. Include its build, tested commit, published image, rollout, and smoke-test evidence; GitHub Actions success verifies tests, not deployment.

## Kubernetes deployment with Ansible and Jenkins

Jenkins runs tests and deployment configuration checks on every branch. On `main`, it builds and pushes an image tagged with the 12-character source commit, invokes the Ansible playbook with that exact image, waits for the rollout, and checks `/readyz` through the in-cluster Service. If rollout or smoke verification fails, Jenkins restores the previously deployed image when one exists. Feature branches do not access the cluster.

Ansible can create the namespace when run with cluster-level permissions. Jenkins expects the namespace and database Secret to be provisioned once, then applies the PostgreSQL Service and StatefulSet, waits for the database pod, and applies the application Deployment, Service, and HPA using namespace-scoped permissions. The Deployment manifest is a Jinja template so the commit-tagged image is passed into Kubernetes rather than using a placeholder. PostgreSQL uses a 2 GiB persistent volume claim; the cluster needs a default storage class or an explicitly configured storage class. The Docker Hub repository must be public with the current Deployment template; private repositories require an `imagePullSecrets` entry and a provisioned pull secret. The cluster also needs Metrics Server for HPA metrics to work.

Before the first deployment, configure the Jenkins agent with Python 3.12+, Docker and Docker Compose v2, `kubectl`, and network access to the target cluster. On a clean cluster, create the `finance` namespace once with `kubectl apply -f infrastructure/k8s/namespace.yaml`, then provision the `financial-database` Secret in that namespace through the cluster's secret-management process. For example, create a mode-600 environment file outside the repository containing `database`, `username`, `password`, and `database-url` entries, then apply it with `kubectl create secret generic financial-database --namespace finance --from-env-file=/secure/path/financial-database.env`. Add these Jenkins credentials:

- `dockerhub-credentials`: Docker Hub username and token.
- `kubernetes-kubeconfig`: a Jenkins Secret file containing a kubeconfig with permission to manage Secrets, workloads, services, and autoscaling in the `finance` namespace. Namespace creation is a one-time administrator task, not performed by the Jenkins deployment identity.
- `ansible-vault-password` (recommended): a Jenkins Secret file containing the password used to decrypt `infrastructure/ansible/vars/secrets.yml`. Copy `infrastructure/ansible/vars/secrets.example.yml` to `infrastructure/ansible/vars/secrets.yml`, set your database password and `BHARATSTOCK_API_KEY`, and encrypt it with `ansible-vault encrypt infrastructure/ansible/vars/secrets.yml` before committing. If omitted, pre-provision `financial-database` (and optionally `financial-data-provider`) manually in Kubernetes.

The database Secret must contain `database`, `username`, `password`, and `database-url`; the URL must use the same credentials and resolve PostgreSQL at `postgres.finance.svc.cluster.local:5432`. Do not put secret values in Git, Jenkins command-line arguments, or terminal recordings. The `financial-data-provider` Secret is optional; when present it must contain `api-key` with a BharatStock API key. Keep provider keys and database credentials in Kubernetes Secrets or an external secret manager.

To run the same deployment manually from a machine with cluster access:

```sh
python3 -m venv .venv-ansible
. .venv-ansible/bin/activate
pip install -r infrastructure/ansible/requirements.txt
ansible-galaxy collection install -r infrastructure/ansible/requirements.yml
export KUBECONFIG=/path/to/cluster-kubeconfig
ansible-playbook -i infrastructure/ansible/inventory.ini infrastructure/ansible/deploy.yml \
  --extra-vars "app_image=<dockerhub-user>/investment-research:git-<12-character-commit> create_namespace=false"
```

The image tag must correspond to an image already pushed to Docker Hub. To let Ansible create the namespace on a clean cluster, use `create_namespace=true` and a kubeconfig with cluster-scoped namespace permissions, then provision the database Secret before deploying the workloads. To view the application locally, use `kubectl port-forward --namespace finance service/investment-research 3000:80` and open `http://localhost:3000`. End-to-end behavior still needs to be exercised with the actual Jenkins credentials and target cluster; local tests and manifest checks cannot verify cluster access, storage provisioning, or live provider credentials.

For the local Minikube setup, start Docker Desktop and run `minikube start -p finance-project` before port-forwarding. Keep the port-forward terminal open while using the dashboard; stop it with Ctrl+C.

If Minikube is restarted, its local Kubernetes API port can change. If Jenkins cannot connect to the cluster, regenerate the flattened `finance-project` kubeconfig and update the `kubernetes-kubeconfig` Secret file credential in Jenkins.

Local Compose exposes HTTP and disables Elasticsearch security for development; do not expose it to an untrusted network. Kubernetes HPA requires Metrics Server, and PostgreSQL requires a working persistent-volume provisioner. The Deployment currently expects a publicly pullable Docker Hub image. Jenkins credentials, the target cluster, and run evidence are external to this repository; retain the Jenkins build and deployment evidence with the submission. Production deployments require TLS, secured services, proper secrets and access controls. Consult [BharatStock's API reference](https://bharatstockapi.com/reference) and [key setup guide](https://bharatstockapi.com/learn/free-indian-stock-market-api-key-first-call).
