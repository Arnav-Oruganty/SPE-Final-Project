# FinScope: Investment Research & Analytics Platform

## Project Overview

**Course:** CSE 816 – Software Production Engineering

**Team:** Rakshith Srinivasan (IMT2023544); Arnav Oruganty Anshuman (IMT2023078)

**Date:** 12 December 2026

## Introduction

FinScope is a web-based financial research platform for Indian listed companies. It brings company discovery, annual financial information, selected financial metrics, and side-by-side comparison into one interface. The project also demonstrates how a data-focused application can be tested, packaged, deployed, and monitored using a modern software-production workflow.

The platform is intended as a research aid, not as investment advice or a trading service. Financial data depends on the coverage and availability of the external provider.

## What the Platform Does

Users can search for supported companies, review their available annual financial statements, and explore trends and calculated metrics. They can compare companies using the same definitions, helping make differences in available data and performance easier to see.

FinScope also includes a browser-local portfolio tracker and a requirement-based screener. A user can record holdings and view quote-based value, allocation, and indicative gain or loss. The screener filters companies already loaded in the session using explicit requirements such as sector, revenue growth, return on equity, and P/E. Portfolio information stays in that browser; the platform does not provide accounts, trading, or personalized recommendations.

## How It Is Built

The browser interface communicates with a Node.js and Express API. The server retrieves company and financial data through a BharatStock adapter, normalizes provider responses, and calculates metrics. PostgreSQL is available for persisting normalized records and reusing fresh data.

The application is containerized with Docker. Docker Compose supports local development, PostgreSQL-backed testing, and the optional observability stack. GitHub Actions runs automated tests, while Jenkins coordinates the build and deployment workflow. Ansible applies Kubernetes resources, including the application, PostgreSQL, and autoscaling configuration. Structured application logs are collected through Filebeat and Logstash, indexed in Elasticsearch, and presented in Kibana.

## Testing and Demonstration

The project has unit and integration tests for financial calculations, provider mapping, persistence, API behavior, logging, portfolio calculations, and screening. On 13 December 2026, the Compose-backed suite passed all 29 tests, including the PostgreSQL integration test, on source commit `ca1b504`. Compose configuration, Ansible syntax, Kubernetes YAML parsing, and Kibana saved-object JSON parsing also passed. These checks do not prove end-to-end deployment or provider access.

Jenkins build #7 on 12 December 2026 was triggered by a GitHub push for commit `36b67cb`, built and published its image, deployed through Ansible, and passed the Kubernetes readiness smoke test. It predates the portfolio and screener changes and is not evidence for the latest source. On 13 December, source commit `ca1b504` was built and rolled out locally to Minikube; this manual deployment is distinct from a Jenkins build. A live provider search returned HTTP 401 from BharatStock, so company search, portfolio and screener could not be demonstrated with live data during this verification. A valid replacement key and a new end-to-end check are required.

### Captured application evidence

![Initial screen of the application deployed from source ca1b504; no company data is loaded](evidence/application-start.png)

The screenshot shows the actual deployed application's initial state, not a successful company lookup. It contains no user holdings or credentials. Final Jenkins and populated application screenshots remain to be captured after their respective flows are verified.

![Kibana operations dashboard displaying indexed HTTP requests and the failed provider search](evidence/kibana-operations.png)

On 13 December the Kubernetes ELK stack was deployed, six saved objects were imported, and `npm run demo:preflight` verified indexed HTTP events and the dashboard. The screenshot includes the actual failed search, rather than presenting it as a successful provider request.

## Scope and Limitations

Quotes are the provider's latest available values and are not a live feed. Provider data may be incomplete, delayed, or unavailable for some companies. Holdings are local to the browser and are not synchronized across devices. The portfolio does not model fees, taxes, dividends, cash flows, or daily price history. HPA configuration and metrics have been observed, but a deliberate load-driven scale-out demonstration is not included.

## Conclusion

FinScope combines an Indian-company research workflow with practical software-production engineering. Its source implements company search, financial analysis, comparison, portfolio tracking, and screening alongside automated testing, containerization, deployment automation, Kubernetes, and observability. Completing the live provider and latest-source deployment checks is necessary before presenting the full workflow as verified.

## References

- [Project setup and operating instructions](../README.md)
- *Investment Research & Analytics Platform Project Document* (`Investment_Research_Analytics_Platform_Project_Document.docx`)
- BharatStock API reference: <https://bharatstockapi.com/reference>
