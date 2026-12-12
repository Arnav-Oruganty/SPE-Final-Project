# Investment Research & Analytics Platform

## Project Implementation Report

**Course:** CSE 816 – Software Production Engineering

**Prepared by:** Rakshith Srinivasan (IMT2023544); Arnav Oruganty Anshuman (IMT2023078)

**Report date:** 12 December 2026

> **Submission note:** This report describes implementation and verification completed in the repository and local Minikube environment. The team reports that Arnav ran the Jenkins webhook and pipeline successfully in his environment. The exact Jenkins build, tested commit/image, rollout, and smoke-test evidence has not yet been added here or independently verified in this workspace; attach it before claiming the deployed path as demonstrated.

## 1. Executive Summary

The Investment Research & Analytics Platform is a finance-domain web application for searching Indian listed companies, reviewing annual financial data, calculating selected financial metrics, and comparing companies. It retrieves data through the BharatStock API, normalizes provider fields into a common schema, and presents company information, historical trends, and comparisons in a browser dashboard. A browser-local portfolio tracker and transparent, requirement-based screener extend that workflow without storing holdings on the server. PostgreSQL can persist retrieved financial records and reuse fresh data for 24 hours.

The application is packaged as a Docker image and is deployable with Docker Compose or Kubernetes. The repository includes GitHub Actions tests and a Jenkins pipeline, an Ansible deployment role, Kubernetes workloads, an encrypted Ansible Vault workflow, an HPA, and an ELK observability stack. The application and observability stack have been deployed and exercised in local Minikube. The team reports that the Jenkins webhook and pipeline ran successfully in Arnav's environment; the remaining delivery item is to capture and verify the corresponding build, image, rollout, and smoke-test evidence.

The platform is a research aid, not investment advice. Its figures depend on provider coverage and availability; unsupported or missing data is shown as unavailable rather than treated as zero.

## 2. Problem and Objectives

Company research often involves collecting statements, reconciling units and reporting periods, calculating ratios, and repeating those steps for every company under comparison. The project aims to make that workflow more repeatable while demonstrating a production-oriented software lifecycle.

The implementation objectives are to:

- Search supported Indian companies and retrieve provider data on demand.
- Normalize financial and market data, retaining source and reporting-period context.
- Calculate selected profitability, liquidity, leverage, growth, and valuation metrics.
- Display company details, available annual history, and side-by-side comparisons.
- Track holdings locally in the browser and screen loaded companies against explicit fundamental criteria.
- Test, containerize, deploy, and observe the application using the DevOps tools specified by the course.

The implementation follows the project blueprint in [Investment_Research_Analytics_Platform_Project_Document.docx](../Investment_Research_Analytics_Platform_Project_Document.docx) and addresses the criteria in [FinalProjectGuidelinesAndEvaluationCriteria.pdf](../FinalProjectGuidelinesAndEvaluationCriteria.pdf).

## 3. Scope and Requirements

The implemented scope is a single Node.js/Express application with a static browser interface, a server-side BharatStock provider adapter, optional PostgreSQL persistence, and a Kubernetes deployment. It focuses on Indian listed companies and annual financial statements supported by the selected provider.

The application provides:

- Company search through `GET /api/search?q=...`.
- Company detail retrieval through `GET /api/companies/:ticker`.
- Comparison of up to ten tickers through `GET /api/compare?tickers=...`.
- Liveness and readiness checks through `/health` and `/readyz`.
- Financial metric summaries, annual trends, and a company comparison view.

The initial release does not provide brokerage or trading features, investment recommendations, or a guarantee of complete provider coverage. The company list begins empty so that loading the application does not consume provider quota; users search and load companies on demand.

## 4. Architecture

| Layer | Implementation and responsibility |
|---|---|
| Browser interface | Static HTML, CSS, and JavaScript for search, company details, metrics, trends, and comparisons. |
| API | Node.js and Express routes validate input, call the provider/repository, and return JSON responses. |
| Provider adapter | BharatStock API client retrieves company profiles and annual financial statements, then maps fields into the application schema. |
| Metrics | A separate calculation module computes ratios and valuation/growth indicators, returning `null` when inputs are missing or invalid. |
| Persistence | PostgreSQL stores company metadata and financial statement snapshots; migrations are applied at application startup. |
| CI and packaging | GitHub Actions runs tests; Jenkins defines the fuller build, image-publish, deployment, and smoke-verification pipeline. Docker and Compose provide packaging and local integration testing. |
| Configuration and orchestration | Ansible provisions Kubernetes secrets and applies database, application, service, and HPA resources. |
| Runtime and observability | Kubernetes runs the application and PostgreSQL; Filebeat ships structured logs to Logstash, Elasticsearch indexes them, and Kibana presents the operations dashboard. |

The principal implementation files include [server.js](../app/src/server.js), [bharatStock.js](../app/src/providers/bharatStock.js), [analytics.js](../app/src/analytics.js), [financialRepository.js](../app/src/persistence/financialRepository.js), [Jenkinsfile](../Jenkinsfile), [docker-compose.yml](../docker-compose.yml), and the [Ansible app role](../infrastructure/ansible/roles/app/tasks/main.yml).

## 5. Application Implementation

### 5.1 Data retrieval and normalization

The provider adapter calls BharatStock's company and annual-financial endpoints. Provider calls are made from the server, not browser JavaScript, so the API key is not sent to clients. A company load requests a profile and annual statements; results are cached in memory for 24 hours and concurrent requests for the same ticker share an in-flight request. PostgreSQL can provide a fresh persisted record before another provider request is made.

The adapter normalizes rupee amounts into INR crores and share counts into crores. Each record retains the ticker, company name, sector, source, reporting period, currency, units, retrieval time, and available price date. Revenue growth uses adjacent periods only when their consolidation basis matches. Total debt is produced only when both current and non-current borrowings are available.

### 5.2 Metrics and presentation

The calculation module includes operating margin, net margin, return on equity, current and quick ratios, debt-to-equity, interest coverage, revenue growth, free cash flow, market capitalization, P/E, and price-to-book. Values are rounded to two decimal places. Division by zero, non-finite inputs, and unavailable source fields result in unavailable metrics rather than fabricated values. Generic industrial gross-margin, liquidity, and leverage ratios are not calculated for financial-sector companies.

The browser dashboard shows reporting-period and source context, market information, metric cards and tables, historical trends where at least two periods are available, and a comparison view. Company identifiers and text inserted into HTML are escaped. API errors are shown to users instead of being replaced with sample financial results.

### 5.3 Persistence

The PostgreSQL repository maintains schema migrations and stores normalized company and statement data with provenance and expiration metadata. Records are reused for 24 hours. If persistence is unavailable, the application reports an explicit readiness or data-store error; it does not silently return fabricated data.

### 5.4 Local portfolio and screener

The browser can save a holding's total share quantity and entered average purchase cost in local storage; saving an existing ticker replaces its saved values. It can update or remove holdings and display latest-quote value, allocation, and indicative gain/loss. Missing quotes are excluded from quoted totals rather than treated as zero. The screener applies user-entered sector, revenue-growth, ROE, and positive P/E limits to companies already loaded in the browser; it reports matches without ranking them or presenting personalized recommendations. Holdings do not sync to an account or server. Prices are the provider's latest available quote, and the feature does not model fees, taxes, dividends, cash flows, or daily portfolio history.

## 6. DevOps Implementation

### 6.1 Version control, CI, and Jenkins pipeline

The repository is hosted on GitHub. GitHub Actions runs the automated test suite on pushes and pull requests, using PostgreSQL for integration testing. The `Jenkinsfile` defines checkout, tests, deployment-configuration validation, image build and publish on `main`, Ansible deployment, rollout verification, and a `/readyz` smoke test. If a deployment fails and a previous image exists, the pipeline attempts to restore it.

The team reports a successful live GitHub-push-to-Jenkins run in Arnav's environment. The run's build number/link, tested commit, image tag, rollout, and `/readyz` smoke-test evidence still need to be attached and checked against the source revision being submitted. GitHub Actions verifies the test workflow only and is not evidence of Jenkins deployment.

The Jenkins no-Vault path now explicitly sets `load_vault_secrets=false`, so the Ansible role skips the encrypted variables file and validates the pre-provisioned database Secret. When the Ansible Vault credential is available, the role loads the encrypted variables and provisions the configured Secrets. Confirm which path the recorded Jenkins run used.

### 6.2 Docker and Compose

Docker packages the Node.js application. Docker Compose runs the application and PostgreSQL and includes a dedicated test service for database-backed integration tests. Optional Compose services provide Elasticsearch, Logstash, Filebeat, and Kibana; the Kibana saved objects are imported automatically. Compose configuration validation and the database-backed test flow have been exercised.

### 6.3 Ansible and Kubernetes

The Ansible role validates that the application image is tagged with a commit identifier, optionally creates the namespace, loads encrypted vault variables without logging their values, provisions Kubernetes Secrets, applies PostgreSQL, waits for database readiness, and deploys the application and autoscaler.

The local Minikube deployment has two application replicas, a PostgreSQL StatefulSet with a bound 2 GiB persistent-volume claim, and a CPU HPA configured for a 70% target with a range of two to six replicas. Metrics Server supplied HPA metrics during verification. The Kubernetes deployment uses readiness and liveness checks, resource requests/limits, and a commit-tagged application image.

### 6.4 Logging and observability

The application emits structured JSON events with timestamps, severity, service, request ID, route, status, and duration. Provider refresh and metric-calculation events add relevant context. Kubernetes Filebeat reads pod log files and sends events to Logstash; Logstash keeps application fields separate from Beats metadata, Elasticsearch indexes the events, and the `Financial Research Operations` Kibana dashboard displays HTTP activity, provider outcomes, failed requests, and application errors.

The ELK stack is configured for a local/classroom environment. Elasticsearch security is disabled in the local manifests, so these services must not be exposed to untrusted networks without appropriate security and TLS configuration.

## 7. Security and Data Limitations

- Provider credentials and database credentials are supplied through environment variables, Kubernetes Secrets, or Ansible Vault rather than browser code. Secret values are intentionally excluded from this report.
- The application image runs as a non-root user. The deployment uses namespace-scoped resources; cluster-level namespace creation is a separate administrative operation.
- Local Elasticsearch/Kibana settings are suitable only for a trusted development environment, not production exposure.
- Provider results are subject to API coverage, rate limits, licensing, delays, and data quality. The free plan may return fewer periods than requested.
- Cost of revenue is not mapped, so gross margin is unavailable. Some financial fields and market prices may be absent or stale; quote dates and data provenance are displayed where available.
- The platform is an analytical research aid and does not provide personalized financial advice or predict investment outcomes.

## 8. Testing and Verification Results

| Check | Result |
|---|---|
| Current `npm test` run | 28 passed; one PostgreSQL integration test was skipped because `TEST_DATABASE_URL` was not set for this standalone run. |
| GitHub Actions | [Test workflow run 26](https://github.com/Arnav-Oruganty/SPE-Final-Project/actions/runs/48983436150) passed on `main` at commit `9cf0fb1`; the workflow provisions PostgreSQL and runs `npm test`. |
| Compose-backed test run | All 29 tests passed against the current source, including the PostgreSQL integration test. |
| Portfolio browser smoke test | Screener filters, duplicate-holding updates, quote/date presentation, fundamentals navigation, removal/persistence, and mobile viewport width were exercised with synthetic browser-local data; test data was cleared afterward. No provider request was made. |
| Live Kubernetes preflight | `npm run demo:preflight` passed application rollout, PostgreSQL rollout/readiness, application health, database readiness, the company-list API, Elasticsearch HTTP-event lookup, and Kibana dashboard lookup. It made no provider request. |
| Kubernetes runtime | Application, PostgreSQL, Elasticsearch, Logstash, Filebeat, and Kibana workloads were ready during verification; the PostgreSQL claim was bound. |
| HPA | Metrics were available; a sampled reading showed 2% CPU against the 70% target with two replicas. This is an observation, not a load or scale-out test. |
| Observability | HTTP request events were present in Elasticsearch, the Kibana dashboard was imported, and no recent Logstash decode or Filebeat output errors were observed after the field-collision fix. |
| Configuration checks | Compose configuration, Ansible syntax, Kubernetes server-side dry run, Filebeat configuration, and Kibana saved-object JSON validation passed. |

The preflight can be repeated from the repository root with `npm run demo:preflight` when `kubectl` is pointed at the deployed cluster and the `finance` namespace includes the application, PostgreSQL, and ELK resources. It verifies the local/demo environment; it does not substitute for the Jenkins push-to-deploy test.

## 9. Course Criteria Mapping

| Evaluation area | Evidence and status |
|---|---|
| Working project (20 marks) | Finance application, tests, containers, Kubernetes deployment, PostgreSQL persistence, readiness checks, and log ingestion have been exercised locally. The team reports a successful Jenkins run; attach its build-specific image, rollout, and smoke-test evidence for verification. |
| Advanced features (3 marks) | Ansible role, Ansible Vault-based secret handling, and Kubernetes HPA are implemented. HPA metrics were observed; a deliberate scale-out/load test has not been performed. |
| Innovation (2 marks) | The project combines financial-data ingestion, documented metric calculations, comparison, a browser-local portfolio tracker, a transparent fundamental screener, and operational observability in one finance-specific workflow. Demonstrate the implemented behavior rather than relying on this description alone. |
| Domain-specific project (5 marks) | The application targets Indian company financial research and comparison, rather than a generic web application. |

This mapping describes implementation evidence; marks are determined by the course evaluator.

## 10. Demonstration Plan

### Webhook-independent portion

1. Run `npm test` and show the passing test summary. For the PostgreSQL integration test, use the Compose-backed test flow.
2. With the local cluster selected, run `npm run demo:preflight`. It checks application/database readiness and confirms the ELK dashboard and indexed request events without consuming provider quota.
3. In separate terminals, forward the application and Kibana services:

   ```sh
   kubectl port-forward --namespace finance service/investment-research 3000:80
   kubectl port-forward --namespace finance service/kibana 5601:5601
   ```

4. Open `http://localhost:3000`, search for supported companies using the configured provider, and show data source, reporting period, metrics, history, and comparison. Add a holding with clearly stated sample quantities/cost basis and demonstrate the browser-local portfolio and an explicit filter in the screener. Do not display API keys, secrets, or describe screener matches as investment recommendations.
5. Open `http://localhost:5601/app/dashboards#/view/financial-research-operations` and show HTTP request events corresponding to application activity.

### Jenkins-dependent portion

Use Arnav's reported successful run if it tested the source revision being submitted: show the Jenkins test/validation/build/publish/deploy stages, verify the commit-tagged image and Kubernetes rollout, refresh the app, and correlate the request in Kibana. If its tested commit does not match the submitted source, rerun the approved pipeline and capture evidence only from a successful run.

## 11. Remaining Work

1. Obtain the Jenkins build number/link, exact tested commit, image tag, rollout result, `/readyz` smoke-test result, and webhook delivery evidence from Arnav; verify they refer to the submitted source.
2. Add final application and deployment screenshots requested by the instructor, ensuring no credentials or secret values are visible.
3. Optionally perform a controlled load test to demonstrate HPA scale-out and recovery; the current verification confirms metrics availability, not autoscaling behavior under load.

## 12. Conclusion

The project implements a modular finance research application and a substantial local DevOps path using Docker, Compose, Ansible, Kubernetes, PostgreSQL, HPA, and ELK. Tests, deployment readiness, indexed logs, and the Kibana dashboard have been verified in the local environment. The team reports that the Jenkins push-to-deployment workflow ran successfully in Arnav's environment. Its build-specific evidence and final screenshots remain to be attached and checked before the report can claim that the full workflow was demonstrated.

## References

1. CSE 816, *Final Project Guidelines and Evaluation Criteria*, repository file `FinalProjectGuidelinesAndEvaluationCriteria.pdf`.
2. *Investment Research & Analytics Platform Project Document*, repository file `Investment_Research_Analytics_Platform_Project_Document.docx`.
3. BharatStock API reference: <https://bharatstockapi.com/reference>.
4. Project setup, deployment, and operational instructions: [README.md](../README.md).
