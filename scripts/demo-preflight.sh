#!/usr/bin/env bash
set -euo pipefail

namespace="${NAMESPACE:-finance}"

kubectl rollout status deployment/investment-research \
  --namespace "$namespace" \
  --timeout=120s
kubectl rollout status statefulset/postgres \
  --namespace "$namespace" \
  --timeout=120s

kubectl exec --namespace "$namespace" -i deployment/investment-research -- node - <<'NODE'
const assert = require('node:assert/strict');

async function getJson(url, options) {
  const response = await fetch(url, options);
  assert.equal(response.status, 200, `${url} returned HTTP ${response.status}`);
  return response.json();
}

async function main() {
  const app = 'http://investment-research';
  const health = await getJson(`${app}/health`);
  const readiness = await getJson(`${app}/readyz`);
  assert.equal(health.status, 'ok');
  assert.equal(readiness.status, 'ready');
  assert.equal(readiness.persistenceEnabled, true, 'PostgreSQL persistence is not enabled');
  const companies = await getJson(`${app}/api/companies`);
  assert.ok(Array.isArray(companies), 'Company list response is not an array');

  const indexed = await getJson(
    'http://elasticsearch:9200/investment-research-*/_count?q=application.event%3Ahttp_request'
  );
  assert.ok(indexed.count > 0, 'No HTTP request events are indexed');

  const dashboard = await getJson(
    'http://kibana:5601/api/saved_objects/dashboard/financial-research-operations',
    { headers: { 'kbn-xsrf': 'true' } }
  );
  assert.equal(dashboard.attributes.title, 'Financial Research Operations');

  console.log('Application health, database readiness, and company API: passed');
  console.log(`Provider configured: ${health.dataSource === 'BharatStock'}`);
  console.log(`Indexed HTTP request events: ${indexed.count}`);
  console.log(`Kibana dashboard: ${dashboard.attributes.title}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
NODE

kubectl get hpa investment-research --namespace "$namespace"
