let companies = [];
let current;
let selected = [];
let portfolioHoldings = [];
let screenCriteria = null;
let screenResults = null;
let screenRequestId = 0;
let portfolioMessage = '';
let portfolioMessageIsError = false;

const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const portfolio = window.FinScopePortfolio;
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
const rupees = (value) => isFiniteNumber(value)
  ? `₹${value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
  : 'N/A';

async function init() {
  const error = document.querySelector('#app-error');
  try {
    const response = await fetch('/api/companies');
    if (!response.ok) throw new Error(`Company request failed (${response.status})`);
    companies = await response.json();
    if (!Array.isArray(companies)) throw new Error('Invalid company list');

    try {
      portfolioHoldings = portfolio.loadPortfolio(window.localStorage);
    } catch (storageError) {
      portfolioMessage = storageError.message;
      portfolioMessageIsError = true;
      portfolioHoldings = [];
    }
    for (const holding of portfolioHoldings) {
      if (!companies.some((company) => company.identity.ticker === holding.ticker)) {
        companies.push(holding.company);
      }
    }

    const select = document.querySelector('#company');
    syncCompanyControls();
    select.onchange = () => {
      current = companies.find((company) => company.identity.ticker === select.value);
      if (current) render();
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
    document.querySelector('#portfolio-form').addEventListener('submit', addHolding);
    document.querySelector('#portfolio-table').addEventListener('click', handlePortfolioAction);
    document.querySelector('#clear-portfolio').addEventListener('click', clearHoldings);
    document.querySelector('#screener-form').addEventListener('submit', applyScreen);
    document.querySelector('#clear-screener').addEventListener('click', clearScreen);
    document.querySelector('#screener-results').addEventListener('click', reviewScreenMatch);
    current = companies[0];
    syncCompanyControls();
    if (current) render();
    else document.querySelector('#search-message').textContent = 'Search for an Indian listed company to begin.';
    compare();
    renderPortfolio();
    renderScreener();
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

    const companyIndex = companies.findIndex((item) => item.identity.ticker === ticker);
    if (companyIndex < 0) {
      companies.push(company);
    } else {
      companies[companyIndex] = company;
    }
    current = company;
    syncCompanyControls();
    document.querySelector('#company').value = ticker;
    document.querySelector('#portfolio-company').value = ticker;
    render();
    renderScreener();
    message.textContent = `${company.identity.name} loaded.`;
    return company;
  } catch (requestError) {
    message.textContent = 'Could not load this company. Check the API key, quota and annual statement availability.';
    console.error('Failed to load company', requestError);
    return null;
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

function syncCompanyControls() {
  const options = companies.map((company) => (
    `<option value="${escapeHtml(company.identity.ticker)}">${escapeHtml(company.identity.name)} (${escapeHtml(company.identity.ticker)})</option>`
  )).join('');
  const placeholder = '<option value="">Search and load a company first</option>';
  const selectedTicker = current?.identity.ticker || companies[0]?.identity.ticker || '';
  const companySelect = document.querySelector('#company');
  const portfolioSelect = document.querySelector('#portfolio-company');
  companySelect.innerHTML = options || placeholder;
  portfolioSelect.innerHTML = options || placeholder;
  companySelect.value = selectedTicker;
  portfolioSelect.value = selectedTicker;
  document.querySelector('#company-count').textContent = String(companies.length).padStart(2, '0');
}

function setPortfolioMessage(message, isError = false) {
  portfolioMessage = message;
  portfolioMessageIsError = isError;
  const status = document.querySelector('#portfolio-message');
  status.textContent = message;
  status.classList.toggle('status-error', isError);
}

function addHolding(event) {
  event.preventDefault();
  const ticker = document.querySelector('#portfolio-company').value;
  const company = companies.find((item) => item.identity.ticker === ticker);
  if (!company) {
    setPortfolioMessage('Search for and load a company before adding it.', true);
    return;
  }

  try {
    const updated = portfolio.upsertHolding(
      portfolioHoldings,
      company,
      document.querySelector('#holding-quantity').value,
      document.querySelector('#holding-cost').value
    );
    portfolio.savePortfolio(window.localStorage, updated.holdings);
    portfolioHoldings = updated.holdings;
    setPortfolioMessage(
      updated.replaced
        ? `${company.identity.ticker} holding updated and saved in this browser.`
        : `${company.identity.ticker} added to the portfolio saved in this browser.`
    );
    renderPortfolio();
  } catch (error) {
    setPortfolioMessage(error.message || 'Unable to save this holding in browser storage.', true);
  }
}

function clearHoldings() {
  if (!window.confirm('Clear all portfolio holdings saved in this browser?')) return;
  try {
    portfolio.clearPortfolio(window.localStorage);
    portfolioHoldings = [];
    setPortfolioMessage('Browser-local portfolio cleared.');
    renderPortfolio();
  } catch (error) {
    setPortfolioMessage(error.message || 'Unable to clear the browser-local portfolio.', true);
  }
}

function handlePortfolioAction(event) {
  const button = event.target.closest('button[data-remove-ticker], button[data-review-ticker]');
  if (!button) return;

  if (button.dataset.removeTicker) {
    try {
      const next = portfolio.removeHolding(portfolioHoldings, button.dataset.removeTicker);
      portfolio.savePortfolio(window.localStorage, next);
      portfolioHoldings = next;
      setPortfolioMessage(`${button.dataset.removeTicker} removed from this browser's portfolio.`);
      renderPortfolio();
    } catch (error) {
      setPortfolioMessage(error.message || 'Unable to update the browser-local portfolio.', true);
    }
    return;
  }

  const holding = portfolioHoldings.find((item) => item.ticker === button.dataset.reviewTicker);
  if (!holding) return;
  selectCompany(holding.company);
  document.querySelector('#company-head').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function selectCompany(company) {
  current = company;
  document.querySelector('#company').value = company.identity.ticker;
  document.querySelector('#portfolio-company').value = company.identity.ticker;
  render();
}

function applyScreen(event) {
  event.preventDefault();
  screenCriteria = {
    sector: document.querySelector('#screen-sector').value.trim(),
    minRevenueGrowth: document.querySelector('#screen-growth').value,
    minReturnOnEquity: document.querySelector('#screen-roe').value,
    maxPeRatio: document.querySelector('#screen-pe').value
  };
  runScreen(1);
}

function clearScreen() {
  document.querySelector('#screener-form').reset();
  screenCriteria = null;
  screenResults = null;
  screenRequestId += 1;
  renderScreener();
}

async function reviewScreenMatch(event) {
  const pageButton = event.target.closest('button[data-screen-page]');
  if (pageButton) { await runScreen(Number(pageButton.dataset.screenPage)); return; }
  const button = event.target.closest('button[data-screen-ticker]');
  if (!button) return;
  button.disabled = true;
  const company = await loadCompany(button.dataset.screenTicker);
  button.disabled = false;
  if (!company) {
    document.querySelector('#screener-message').textContent = `Could not load ${button.dataset.screenTicker}. Check provider availability and try again.`;
    return;
  }
  if (button.dataset.screenAction === 'compare') {
    if (!selected.some((item) => item.identity.ticker === company.identity.ticker)) selected.push(company);
    compare();
    document.querySelector('#comparison').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } else if (button.dataset.screenAction === 'portfolio') {
    document.querySelector('#portfolio').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } else {
    document.querySelector('#company-head').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

async function runScreen(page) {
  const message = document.querySelector('#screener-message');
  const results = document.querySelector('#screener-results');
  const requestId = ++screenRequestId;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(screenCriteria)) if (value !== '') params.set(key, value);
  params.set('page', String(page));
  screenResults = null;
  results.innerHTML = '';
  message.textContent = 'Searching the market...';
  try {
    const response = await fetch(`/api/screener?${params}`);
    const body = await response.json();
    if (requestId !== screenRequestId) return;
    if (!response.ok) throw new Error(body.error || 'Unable to screen the market');
    screenResults = body;
    renderScreener();
  } catch (error) {
    if (requestId === screenRequestId) message.textContent = error.message || 'Unable to screen the market.';
  }
}

function renderScreener() {
  const message = document.querySelector('#screener-message');
  const results = document.querySelector('#screener-results');
  results.innerHTML = '';
  if (!screenCriteria) {
    message.textContent = 'Enter at least one requirement to find matching listed companies.';
    return;
  }
  if (!screenResults) return;
  const { data, pagination } = screenResults;
  message.textContent = `${pagination.totalItems ?? data.length} matching companies · page ${pagination.page} of ${Math.max(1, pagination.totalPages)}. Provider metrics; not investment advice.`;
  results.innerHTML = data.map((company) => (
    `<article class="screen-result"><h3>${escapeHtml(company.name)}</h3>`
    + `<p>${escapeHtml(company.ticker)} · ${escapeHtml(company.sector)}${company.exchange ? ` · ${escapeHtml(company.exchange)}` : ''}</p>`
    + `<p>Revenue growth: ${pct(company.revenueGrowth)} · ROE: ${pct(company.roe)} · P/E: ${ratio(company.peRatio)}</p>`
    + `<button type="button" data-screen-ticker="${escapeHtml(company.ticker)}" data-screen-action="details">View details</button> `
    + `<button type="button" data-screen-ticker="${escapeHtml(company.ticker)}" data-screen-action="compare">Add to comparison</button> `
    + `<button type="button" data-screen-ticker="${escapeHtml(company.ticker)}" data-screen-action="portfolio">Add to portfolio</button></article>`
  )).join('') + (pagination.totalPages > 1
    ? `<nav class="screen-pagination" aria-label="Search results pages">`
      + `<button type="button" data-screen-page="${pagination.page - 1}" ${pagination.page <= 1 ? 'disabled' : ''}><span aria-hidden="true">&#8592;</span> Previous</button>`
      + `<span class="screen-page-label">Page ${pagination.page} of ${pagination.totalPages}</span>`
      + `<button type="button" data-screen-page="${pagination.page + 1}" ${pagination.page >= pagination.totalPages ? 'disabled' : ''}>Next <span aria-hidden="true">&#8594;</span></button></nav>`
    : '');
}

function renderPortfolio() {
  const summaryNode = document.querySelector('#portfolio-summary');
  const chart = document.querySelector('#portfolio-chart');
  const table = document.querySelector('#portfolio-table');
  const status = document.querySelector('#portfolio-message');

  if (!portfolioMessage) {
    const defaultMessage = portfolioHoldings.length
      ? `${portfolioHoldings.length} holding${portfolioHoldings.length === 1 ? '' : 's'} saved only in this browser.`
      : 'No holdings yet. Load a company and enter your shares and average purchase price.';
    status.textContent = defaultMessage;
    status.classList.remove('status-error');
  } else {
    status.textContent = portfolioMessage;
    status.classList.toggle('status-error', portfolioMessageIsError);
  }

  if (!portfolioHoldings.length) {
    summaryNode.innerHTML = '';
    chart.innerHTML = '<p class="portfolio-empty">Allocation appears after you add a holding.</p>';
    table.innerHTML = '<tbody><tr><td class="portfolio-empty" colspan="10">Your portfolio is empty.</td></tr></tbody>';
    return;
  }

  let summary;
  try {
    summary = portfolio.summarizePortfolio(portfolioHoldings);
  } catch (error) {
    setPortfolioMessage(error.message || 'Unable to calculate this portfolio.', true);
    summaryNode.innerHTML = '';
    chart.innerHTML = '';
    table.innerHTML = '';
    return;
  }

  const quotedLabel = `${summary.quotedCount} of ${summary.items.length} holdings have a usable latest quote`;
  summaryNode.innerHTML = [
    ['Market value (quoted holdings)', summary.quotedCount ? rupees(summary.totalMarketValue) : 'N/A', quotedLabel],
    ['Cost basis (quoted holdings)', summary.quotedCount ? rupees(summary.quotedCostBasis) : 'N/A', 'Quantity × entered average cost'],
    ['Unrealized gain/loss (quoted holdings)', summary.quotedCount ? signedRupees(summary.totalUnrealizedGainLoss) : 'N/A', summary.totalReturnPercent === null ? 'Return unavailable' : signedPercent(summary.totalReturnPercent)],
    ['Holdings', String(summary.items.length), 'Saved in this browser only']
  ].map(([label, value, note]) => (
    `<article class="portfolio-stat"><span>${escapeHtml(label)}</span><strong>${value}</strong><small>${escapeHtml(note)}</small></article>`
  )).join('');

  const pricedItems = summary.items.filter((item) => item.allocationPercent !== null);
  chart.innerHTML = pricedItems.length
    ? pricedItems.map((item) => (
      `<div class="allocation-row" role="listitem"><span>${escapeHtml(item.ticker)}</span>`
      + `<div class="allocation-track" aria-hidden="true"><div class="allocation-fill" style="width:${Math.max(0, Math.min(item.allocationPercent, 100))}%"></div></div>`
      + `<span class="allocation-value">${item.allocationPercent.toFixed(1)}% · ${rupees(item.currentValue)}</span></div>`
    )).join('')
    : '<p class="portfolio-empty">No positive latest quotes are available for the current holdings.</p>';

  table.className = 'portfolio-table';
  table.innerHTML = `<thead><tr><th>Company</th><th>Shares</th><th>Avg cost/share</th><th>Latest quote</th><th>Market value</th><th>Unrealized P/L</th><th>Revenue growth</th><th>ROE</th><th>P/E</th><th>Actions</th></tr></thead><tbody>${summary.items.map((item) => {
    const quoteDate = item.company.market.priceAsOf
      ? `<small>${escapeHtml(item.company.market.priceAsOf)}</small>`
      : '<small>Date unavailable</small>';
    const quote = item.price === null
      ? 'N/A'
      : `${rupees(item.price)}${quoteDate}`;
    const gainLoss = item.gainLoss === null
      ? 'N/A'
      : `<span class="${item.gainLoss >= 0 ? 'gain-positive' : 'gain-negative'}">${signedRupees(item.gainLoss)} (${signedPercent(item.gainLossPercent)})</span>`;
    return `<tr><td><b>${escapeHtml(item.name)}</b><small>${escapeHtml(item.ticker)} · ${escapeHtml(item.company.identity.sector || 'Sector unavailable')}</small></td>`
      + `<td>${item.quantity.toLocaleString('en-IN', { maximumFractionDigits: 4 })}</td><td>${rupees(item.averageCost)}</td>`
      + `<td>${quote}</td><td>${rupees(item.currentValue)}</td><td>${gainLoss}</td>`
      + `<td>${pct(item.company.metrics.growth.revenueGrowth)}</td><td>${pct(item.company.metrics.profitability.returnOnEquity)}</td>`
      + `<td>${ratio(item.company.metrics.valuation.peRatio)}</td>`
      + `<td class="holding-actions"><button type="button" class="holding-action" data-review-ticker="${escapeHtml(item.ticker)}">View fundamentals</button>`
      + `<button type="button" class="holding-action danger" data-remove-ticker="${escapeHtml(item.ticker)}">Remove</button></td></tr>`;
  }).join('')}</tbody>`;
}

function signedRupees(value) {
  if (!isFiniteNumber(value)) return 'N/A';
  const sign = value > 0 ? '+' : value < 0 ? '-' : '';
  return `${sign}₹${Math.abs(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function signedPercent(value) {
  if (!isFiniteNumber(value)) return 'N/A';
  const sign = value > 0 ? '+' : value < 0 ? '-' : '';
  return `${sign}${Math.abs(value).toFixed(1)}%`;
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
