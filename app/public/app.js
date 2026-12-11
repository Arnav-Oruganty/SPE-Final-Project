let companies = [];
let current;
let selected = [];

const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
})[character]);
const money = (value) => isFiniteNumber(value)
  ? `₹${Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })} Cr`
  : 'N/A';
const pct = (value) => isFiniteNumber(value) ? `${value.toFixed(1)}%` : 'N/A';
const ratio = (value) => isFiniteNumber(value) ? `${value}×` : 'N/A';

async function init() {
  const error = document.querySelector('#app-error');
  try {
    const response = await fetch('/api/companies');
    if (!response.ok) throw new Error(`Company request failed (${response.status})`);
    companies = await response.json();
    if (!Array.isArray(companies)) throw new Error('Invalid company list');

    const select = document.querySelector('#company');
    select.innerHTML = companies
      .map((company) => `<option value="${escapeHtml(company.identity.ticker)}">${escapeHtml(company.identity.name)} (${escapeHtml(company.identity.ticker)})</option>`)
      .join('');
    document.querySelector('#company-count').textContent = String(companies.length).padStart(2, '0');
    select.onchange = () => {
      current = companies.find((company) => company.identity.ticker === select.value);
      render();
    };
    document.querySelector('#add-compare').onclick = () => {
      const message = document.querySelector('#search-message');
      if (!current) {
        message.textContent = 'Search and load a company first before adding to comparison.';
        return;
      }
      const alreadyAdded = selected.some((company) => company.identity.ticker === current.identity.ticker);
      if (!alreadyAdded) {
        selected.push(current);
      }
      compare();
      message.textContent = alreadyAdded
        ? `${current.identity.name} is already in comparison (${selected.length} selected).`
        : `Added ${current.identity.name} to comparison (${selected.length} selected).`;
      document.querySelector('.comparison').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    };
    document.querySelector('#search-company').onclick = searchCompanies;
    document.querySelector('#company-search').onkeydown = (event) => {
      if (event.key === 'Enter') searchCompanies();
    };
    document.querySelector('#reset').onclick = () => {
      selected = [];
      compare();
    };
    current = companies[0];
    if (current) render();
    else document.querySelector('#search-message').textContent = 'Search for an Indian listed company to begin.';
    compare();
  } catch (requestError) {
    error.hidden = false;
    error.textContent = 'Could not load company data. Check that the research API is running, then refresh.';
    console.error('Failed to initialize the research dashboard', requestError);
  }
}

async function searchCompanies() {
  const input = document.querySelector('#company-search');
  const message = document.querySelector('#search-message');
  const results = document.querySelector('#search-results');
  const query = input.value.trim();
  results.innerHTML = '';
  if (query.length < 2) {
    message.textContent = 'Enter at least two characters to search.';
    return;
  }

  message.textContent = 'Searching...';
  try {
    const response = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
    const matches = await response.json();
    if (!response.ok) throw new Error(matches.error || `Search failed (${response.status})`);
    if (!matches.length) {
      message.textContent = 'No listed Indian companies found.';
      return;
    }

    message.textContent = `${matches.length} supported result${matches.length === 1 ? '' : 's'}.`;
    results.innerHTML = matches.map((match) => (
      `<button type="button" class="search-result" data-ticker="${escapeHtml(match.ticker)}">`
      + `${escapeHtml(match.name)} <span>${escapeHtml(match.ticker)}</span></button>`
    )).join('');
    results.querySelectorAll('.search-result').forEach((button) => {
      button.onclick = () => loadCompany(button.dataset.ticker);
    });
  } catch (requestError) {
    message.textContent = requestError.message;
    console.error('Company search failed', requestError);
  }
}

async function loadCompany(ticker) {
  const message = document.querySelector('#search-message');
  message.textContent = `Loading ${ticker}...`;
  try {
    const response = await fetch(`/api/companies/${encodeURIComponent(ticker)}`);
    const company = await response.json();
    if (!response.ok) throw new Error(company.details || company.error || `Company request failed (${response.status})`);

    const select = document.querySelector('#company');
    let option = [...select.options].find((item) => item.value === ticker);
    if (!option) {
      companies.push(company);
      option = new Option(`${company.identity.name} (${ticker})`, ticker);
      select.add(option);
      document.querySelector('#company-count').textContent = String(companies.length).padStart(2, '0');
    }
    current = company;
    select.value = ticker;
    render();
    message.textContent = `${company.identity.name} loaded.`;
  } catch (requestError) {
    message.textContent = 'Could not load this company. Check the API key, quota and annual statement availability.';
    console.error('Failed to load company', requestError);
  }
}

function render() {
  const company = current;
  const metrics = company.metrics;
  const { dataContext } = company;
  const isDemo = dataContext.source === 'Static demonstration fixture';
  document.querySelector('#period-value').textContent = dataContext.reportingPeriod;
  document.querySelector('#period-details').textContent = `${dataContext.currency} ${dataContext.units}`;
  document.querySelector('#company-head').innerHTML = `<div><h2>${escapeHtml(company.identity.name)}</h2><p>${escapeHtml(company.identity.sector)} · ${escapeHtml(dataContext.source)}</p></div><span class="ticker">${escapeHtml(company.identity.ticker)}</span>`;
  const quoteDate = company.market.priceAsOf ? ` Quote date: ${company.market.priceAsOf}.` : '';
  const retrievalDate = dataContext.retrievedAt ? ` Retrieved: ${new Date(dataContext.retrievedAt).toLocaleString()}.` : '';
  document.querySelector('#data-disclaimer').textContent = isDemo
    ? 'Static demonstration data only; no live provider is configured.'
    : `${dataContext.source} data.${quoteDate}${retrievalDate}`;

  const growthLabel = isFiniteNumber(metrics.growth.revenueGrowth)
    ? `${metrics.growth.revenueGrowth >= 0 ? '+' : ''}${pct(metrics.growth.revenueGrowth)} YoY`
    : 'Unavailable';
  document.querySelector('#kpis').innerHTML = [
    ['MARKET CAP', money(metrics.valuation.marketCap), isDemo ? 'demo estimate' : 'calculated estimate'],
    ['SHARE PRICE', isFiniteNumber(company.market.price) ? `₹${company.market.price.toFixed(2)}` : 'N/A', company.market.priceAsOf || 'date unavailable'],
    ['REVENUE', money(company.financials.income.revenue), growthLabel],
    ['FREE CASH FLOW', money(metrics.growth.freeCashFlow), dataContext.reportingPeriod]
  ].map(([label, value, detail]) => `<div class="kpi"><label>${label}</label><strong>${value}</strong><small>${detail}</small></div>`).join('');

  const rows = [
    ['Gross margin', pct(metrics.profitability.grossMargin), 'Profitability'],
    ['Operating margin', pct(metrics.profitability.operatingMargin), 'Profitability'],
    ['Net margin', pct(metrics.profitability.netMargin), 'Profitability'],
    ['Return on equity', pct(metrics.profitability.returnOnEquity), 'Profitability'],
    ['Current ratio', ratio(metrics.liquidity.currentRatio), 'Liquidity'],
    ['Quick ratio', ratio(metrics.liquidity.quickRatio), 'Liquidity'],
    ['Debt to equity', ratio(metrics.leverage.debtToEquity), 'Leverage'],
    ['Interest coverage', ratio(metrics.leverage.interestCoverage), 'Leverage'],
    ['P/E ratio', ratio(metrics.valuation.peRatio), 'Valuation'],
    ['Price to book', ratio(metrics.valuation.priceToBook), 'Valuation']
  ];
  document.querySelector('#metric-table').innerHTML = rows
    .map(([name, value, category]) => `<div class="metric-row"><span>${name}</span><b>${value}</b><small>${category}</small></div>`)
    .join('');

  const bars = [
    ['Gross margin', metrics.profitability.grossMargin],
    ['Operating margin', metrics.profitability.operatingMargin],
    ['Net margin', metrics.profitability.netMargin],
    ['Return on equity', metrics.profitability.returnOnEquity]
  ].filter(([, value]) => isFiniteNumber(value));
  document.querySelector('#bars').innerHTML = bars.length
    ? bars.map(([name, value]) => `<div class="bar-row"><div class="bar-label"><span>${name}</span><b>${pct(value)}</b></div><div class="track"><div class="fill" style="width:${Math.max(2, Math.min(value, 100))}%"></div></div></div>`).join('')
    : '<p class="empty">No applicable profitability metrics are available.</p>';

  renderTrends(company);
  updateCompareButton();
}

function updateCompareButton() {
  const button = document.querySelector('#add-compare');
  if (!button) return;
  const inComparison = current && selected.some((company) => company.identity.ticker === current.identity.ticker);
  const countSuffix = selected.length ? ` (${selected.length})` : '';
  button.textContent = inComparison ? `✓ In comparison${countSuffix}` : `+ Add to comparison${countSuffix}`;
}

function renderTrends(company) {
  const chart = document.querySelector('#trend-chart');
  const note = document.querySelector('#trend-note');
  const history = Array.isArray(company.history) ? [...company.history] : [];
  history.sort((left, right) => left.reportingPeriod.localeCompare(right.reportingPeriod));
  if (history.length < 2) {
    chart.innerHTML = '<p class="empty">At least two annual periods are needed to show a trend.</p>';
    note.textContent = 'Historical figures require at least two annual periods.';
    return;
  }

  const revenueScale = Math.max(...history
    .map((period) => Math.abs(period.financials.income.revenue))
    .filter(isFiniteNumber), 0);
  const incomeScale = Math.max(...history
    .map((period) => Math.abs(period.financials.income.netIncome))
    .filter(isFiniteNumber), 0);

  function measure(label, value, scale) {
    if (!isFiniteNumber(value)) {
      return `<div class="trend-measure"><span>${label}</span><span class="trend-na">N/A</span></div>`;
    }
    const width = scale ? Math.min(100, Math.abs(value) / scale * 100) : 0;
    return `<div class="trend-measure"><span>${label}</span><div class="trend-track" aria-hidden="true"><div class="trend-fill" style="width:${width}%"></div></div><b>${money(value)}</b></div>`;
  }

  chart.innerHTML = history.map((period) => (
    `<article class="trend-period" role="listitem"><h3>${escapeHtml(period.reportingPeriod)}</h3>`
    + measure('Revenue', period.financials.income.revenue, revenueScale)
    + measure('Net income', period.financials.income.netIncome, incomeScale)
    + '</article>'
  )).join('');
  note.textContent = 'Bars are scaled independently by metric. Values are in INR crores; missing fields are shown as N/A.';
}

function compare() {
  const empty = document.querySelector('#comparison-empty');
  const table = document.querySelector('#comparison-table');
  empty.style.display = selected.length ? 'none' : 'block';
  updateCompareButton();
  if (!selected.length) {
    table.innerHTML = '';
    return;
  }

  const fields = [
    ['Market cap', (company) => money(company.metrics.valuation.marketCap)],
    ['P/E ratio', (company) => ratio(company.metrics.valuation.peRatio)],
    ['Revenue growth', (company) => pct(company.metrics.growth.revenueGrowth)],
    ['Net margin', (company) => pct(company.metrics.profitability.netMargin)],
    ['Current ratio', (company) => ratio(company.metrics.liquidity.currentRatio)],
    ['Debt / equity', (company) => ratio(company.metrics.leverage.debtToEquity)]
  ];
  table.innerHTML = `<thead><tr><th>Metric</th>${selected.map((company) => `<th>${escapeHtml(company.identity.ticker)}</th>`).join('')}</tr></thead><tbody>${fields.map(([name, format]) => `<tr><td>${name}</td>${selected.map((company) => `<td>${format(company)}</td>`).join('')}</tr>`).join('')}</tbody>`;
}

init();
