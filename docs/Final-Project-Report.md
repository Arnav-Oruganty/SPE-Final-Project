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

The project has unit and integration tests for financial calculations, provider mapping, persistence, API behavior, logging, portfolio calculations, and screening. The standalone test run passed 28 tests; its PostgreSQL integration test requires a database URL. The Compose-backed test run passed all 29 tests, including the PostgreSQL integration test. The GitHub Actions workflow also passed on the submitted main-branch code.

The application and observability components have been exercised in a local Kubernetes environment. The Jenkins webhook and pipeline ran successfully. The presentation can show the application workflow, portfolio and screener, automated tests, deployment, and corresponding operational logs.

## Scope and Limitations

Quotes are the provider's latest available values and are not a live feed. Provider data may be incomplete, delayed, or unavailable for some companies. Holdings are local to the browser and are not synchronized across devices. The portfolio does not model fees, taxes, dividends, cash flows, or daily price history. HPA configuration and metrics have been observed, but a deliberate load-driven scale-out demonstration is not included.

## Conclusion

FinScope combines an Indian-company research workflow with practical software-production engineering. It provides company search, financial analysis, comparison, portfolio tracking, and screening, supported by automated testing, containerization, deployment automation, Kubernetes, and observability. The result is a cohesive platform that can be demonstrated from user-facing analysis through to its deployment and operational monitoring.

## References

- [Project setup and operating instructions](../README.md)
- *Investment Research & Analytics Platform Project Document* (`Investment_Research_Analytics_Platform_Project_Document.docx`)
- BharatStock API reference: <https://bharatstockapi.com/reference>
