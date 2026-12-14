# FinScope: Investment Research & Analytics Platform

## Project Overview

**Course:** CSE 816 – Software Production Engineering

**Team:** Rakshith Srinivasan (IMT2023544); Arnav Oruganty Anshuman (IMT2023078)

**Date:** 13 December 2026

## Introduction

FinScope is a web-based financial research platform for Indian listed companies. It brings company discovery, annual financial information, selected financial metrics, and side-by-side comparison into one interface. The project also demonstrates how a data-focused application can be tested, packaged, deployed, and monitored using a modern software-production workflow.

The platform is intended as a research aid, not as investment advice or a trading service. Financial data depends on the coverage and availability of the external provider.

## What the Platform Does

Users can search for supported companies, review their available annual financial statements, and explore trends and calculated metrics. They can compare companies using the same definitions, helping make differences in available data and performance easier to see.

FinScope also includes a browser-local portfolio tracker and a requirement-based market-wide screener. A user can record holdings and view quote-based value, allocation, and indicative gain or loss. The screener queries BharatStock for listed companies matching explicit sector, revenue-growth, ROE, and P/E requirements; its provider-calculated figures can differ from the app's annual-statement calculations. Portfolio information stays in that browser; the platform does not provide accounts, trading, or personalized recommendations.

## How It Is Built

The browser interface communicates with a Node.js and Express API. The server retrieves company and financial data through a BharatStock adapter, normalizes provider responses, and calculates metrics. PostgreSQL is available for persisting normalized records and reusing fresh data.

The application is containerized with Docker. Docker Compose supports local development, PostgreSQL-backed testing, and the optional observability stack. GitHub Actions runs automated tests, while Jenkins coordinates the build and deployment workflow. Ansible applies Kubernetes resources, including the application, PostgreSQL, and autoscaling configuration. Structured application logs are collected through Filebeat and Logstash, indexed in Elasticsearch, and presented in Kibana.

## Testing and Demonstration

The project has unit and integration tests for financial calculations, provider mapping, persistence, API behavior, logging, portfolio calculations, and screening. On 13 December 2026, the Compose-backed suite passed all 29 tests, including the PostgreSQL integration test, on source commit `ca1b504`. Compose configuration, Ansible syntax, Kubernetes YAML parsing, and Kibana saved-object JSON parsing also passed. These checks do not prove end-to-end deployment or provider access.

Jenkins build #8 on 13 December 2026 was triggered by a GitHub push for commit `27d1bff`, passed all 29 tests and configuration validation, published image `arnavoruganty/investment-research:git-27d1bffdef78`, deployed it through Ansible, and passed the Kubernetes readiness smoke test. A [sanitized excerpt](evidence/jenkins-build-8.txt) records the observed build results. Earlier, a manual local rollout of `ca1b504` returned a provider HTTP 401; after credential rotation, a fresh live TCS search and TCS/RELIANCE company loads succeeded. In an isolated browser, the team verified the trends, a sample portfolio holding, two-company comparison, and a sector screener match. These observations apply to the tested build and provider responses at that time, not a guarantee of future market-data availability.

Subsequent Jenkins build #10 verified commit `1a3e8c4` with all 29 tests passing, deployed image `arnavoruganty/investment-research:git-1a3e8c42b49f`, and passed the readiness smoke test. Its [sanitized log excerpt](evidence/jenkins-build-10.txt) records the trigger, test counts, image, and rollout.

![Jenkins build 8 showing the GitHub push trigger and checked-out revision](evidence/jenkins-build.png)

![Kubernetes application and ELK pods, bound database volume, and HPA metrics](evidence/kubernetes-resources.png)

The Kubernetes resource screenshot was captured on 14 December 2026. It shows two ready application replicas, the database and observability pods, the bound 2 GiB claim, and CPU metrics for the configured HPA.

![Kubernetes HPA and six running application pods during a bounded CPU load test](evidence/kubernetes-autoscaling.png)

On 14 December, two CPU-intensive processes ran inside the original application pods for two minutes. The HPA observed 290% CPU utilization relative to the requested CPU, against a 70% target, and scaled the application from two to six ready replicas. After the load stopped and the stabilization period elapsed, it returned to two ready replicas. This was a synthetic CPU test, not a user-traffic benchmark.

![HPA and application pods returned to two replicas after load stopped](evidence/kubernetes-scale-down.png)

### Captured application evidence

![Initial screen of the application deployed from source ca1b504; no company data is loaded](evidence/application-start.png)

The screenshot shows the actual deployed application's initial state before a company lookup.

![Live TCS company analysis and end-of-day quote](evidence/application-company.png)

![Annual financial trends for TCS](evidence/application-trends.png)

![TCS and Reliance comparison](evidence/application-comparison.png)

![Earlier local-only screener demonstration, before market-wide screening was added](evidence/application-screener.png)

![Portfolio tracker with an illustrative ten-share TCS position](evidence/application-portfolio.png)

Portfolio quantity and purchase price in this screenshot are sample inputs, not a real holding. Company values are provider results, with the quote date shown in the app. Screenshots contain no credentials.

![Kibana operations dashboard displaying indexed HTTP requests and the failed provider search](evidence/kibana-operations.png)

On 13 December the Kubernetes ELK stack was deployed, six saved objects were imported, and `npm run demo:preflight` verified indexed HTTP events and the dashboard. The screenshot includes the earlier failed search, rather than presenting it as a successful provider request.

## Scope and Limitations

Quotes are the provider's latest available values and are not a live feed. Provider data may be incomplete, delayed, or unavailable for some companies. Holdings are local to the browser and are not synchronized across devices. The portfolio does not model fees, taxes, dividends, cash flows, or daily price history. The HPA scale-out was tested using synthetic CPU load, not a production traffic benchmark.

## Conclusion

FinScope combines an Indian-company research workflow with practical software-production engineering. Its source implements company search, financial analysis, comparison, portfolio tracking, and screening alongside automated testing, containerization, deployment automation, Kubernetes, and observability. The tested workflow links a GitHub push to a Jenkins build and Kubernetes deployment, with application requests visible in Kibana.

## References

- [Project setup and operating instructions](../README.md)
- *Investment Research & Analytics Platform Project Document* (`Investment_Research_Analytics_Platform_Project_Document.docx`)
- BharatStock API reference: <https://bharatstockapi.com/reference>
