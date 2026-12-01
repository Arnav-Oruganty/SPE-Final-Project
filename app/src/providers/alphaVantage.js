const API_URL = 'https://www.alphavantage.co/query';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MILLION = 1_000_000;

class AlphaVantageError extends Error {
  constructor(message, { code = 'PROVIDER_ERROR', retryable = false, statusCode = null, attempts = 1, cause } = {}) {
    super(message, { cause });
    this.name = 'AlphaVantageError';
    this.code = code;
    this.retryable = retryable;
    this.statusCode = statusCode;
    this.attempts = attempts;
  }
}

function numberField(record, field) {
  const value = record?.[field];
  if (value === undefined || value === null || value === '' || value === 'None') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function amountInMillions(record, field) {
  const value = numberField(record, field);
  return value === null ? null : value / MILLION;
}

function annualReports(payload, functionName) {
  if (!Array.isArray(payload.annualReports) || payload.annualReports.length === 0) {
    throw new Error(`Alpha Vantage ${functionName} response has no annual reports`);
  }
  return payload.annualReports;
}

function incomeStatement(report) {
  return {
    revenue: amountInMillions(report, 'totalRevenue'),
    previousRevenue: null,
    costOfRevenue: amountInMillions(report, 'costOfRevenue'),
    operatingIncome: amountInMillions(report, 'operatingIncome'),
    netIncome: amountInMillions(report, 'netIncome'),
    interestExpense: amountInMillions(report, 'interestExpense')
  };
}

function balanceSheet(report, currency) {
  if (!report || report.reportedCurrency !== currency) return {
    currentAssets: null,
    currentLiabilities: null,
    inventory: null,
    totalDebt: null,
    shareholdersEquity: null
  };
  return {
    currentAssets: amountInMillions(report, 'totalCurrentAssets'),
    currentLiabilities: amountInMillions(report, 'totalCurrentLiabilities'),
    inventory: amountInMillions(report, 'inventory'),
    totalDebt: amountInMillions(report, 'shortLongTermDebtTotal'),
    shareholdersEquity: amountInMillions(report, 'totalShareholderEquity')
  };
}

function cashFlowStatement(report, currency) {
  if (!report || report.reportedCurrency !== currency) {
    return { operatingCashFlow: null, capitalExpenditure: null };
  }
  const capitalExpenditure = amountInMillions(report, 'capitalExpenditures');
  return {
    operatingCashFlow: amountInMillions(report, 'operatingCashflow'),
    capitalExpenditure: capitalExpenditure === null ? null : Math.abs(capitalExpenditure)
  };
}

class AlphaVantageProvider {
  constructor(apiKey, {
    fetchImpl = fetch,
    now = () => Date.now(),
    cacheTtlMs = CACHE_TTL_MS,
    maxAttempts = 3,
    retryBaseMs = 250,
    maxRetryDelayMs = 2000,
    sleepImpl = (delayMs) => new Promise((resolve) => setTimeout(resolve, delayMs))
  } = {}) {
    if (!apiKey) throw new Error('An Alpha Vantage API key is required');
    if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
      throw new Error('Provider maxAttempts must be a positive integer');
    }
    this.apiKey = apiKey;
    this.fetchImpl = fetchImpl;
    this.now = now;
    this.cacheTtlMs = cacheTtlMs;
    this.maxAttempts = maxAttempts;
    this.retryBaseMs = retryBaseMs;
    this.maxRetryDelayMs = maxRetryDelayMs;
    this.sleepImpl = sleepImpl;
    this.cache = new Map();
    this.pending = new Map();
  }

  async getCompany(ticker) {
    const cached = this.cache.get(ticker);
    if (cached && cached.expiresAt > this.now()) return cached.company;

    if (this.pending.has(ticker)) return this.pending.get(ticker);

    const request = this.loadCompany(ticker)
      .then((company) => {
        this.cache.set(ticker, { company, expiresAt: this.now() + this.cacheTtlMs });
        return company;
      })
      .finally(() => this.pending.delete(ticker));
    this.pending.set(ticker, request);
    return request;
  }

  async request(functionName, ticker, parameters = {}) {
    const url = new URL(API_URL);
    url.searchParams.set('function', functionName);
    if (ticker) url.searchParams.set('symbol', ticker);
    for (const [key, value] of Object.entries(parameters)) {
      url.searchParams.set(key, value);
    }
    url.searchParams.set('apikey', this.apiKey);

    for (let attempt = 1; attempt <= this.maxAttempts; attempt += 1) {
      let response;
      try {
        response = await this.fetchImpl(url, { signal: AbortSignal.timeout(10000) });
      } catch (cause) {
        const error = new AlphaVantageError(`Alpha Vantage ${functionName} request failed`, {
          code: 'NETWORK_ERROR',
          retryable: true,
          attempts: attempt,
          cause
        });
        if (attempt === this.maxAttempts) throw error;
        await this.sleepImpl(this.retryDelay(attempt));
        continue;
      }

      if (!response.ok) {
        const retryable = response.status === 429 || response.status >= 500;
        const error = new AlphaVantageError(
          `Alpha Vantage ${functionName} returned HTTP ${response.status}`,
          {
            code: response.status === 429 ? 'RATE_LIMITED' : 'HTTP_ERROR',
            retryable,
            statusCode: response.status,
            attempts: attempt
          }
        );
        if (!retryable || attempt === this.maxAttempts) throw error;
        await this.sleepImpl(this.retryDelay(attempt, response.headers?.get('retry-after')));
        continue;
      }

      let payload;
      try {
        payload = await response.json();
      } catch (cause) {
        throw new AlphaVantageError(`Alpha Vantage ${functionName} returned invalid JSON`, {
          code: 'INVALID_RESPONSE',
          attempts: attempt,
          cause
        });
      }
      if (!payload || typeof payload !== 'object') {
        throw new AlphaVantageError(`Alpha Vantage ${functionName} returned invalid JSON`, {
          code: 'INVALID_RESPONSE',
          attempts: attempt
        });
      }

      const providerMessage = payload['Error Message'] || payload.Note || payload.Information;
      if (providerMessage) {
        const quotaMessage = /rate limit|call frequency|requests per|api call frequency/i.test(providerMessage);
        throw new AlphaVantageError(`Alpha Vantage ${functionName}: ${providerMessage}`, {
          code: quotaMessage ? 'RATE_LIMITED' : 'PROVIDER_REJECTED',
          attempts: attempt
        });
      }
      return payload;
    }

    throw new AlphaVantageError(`Alpha Vantage ${functionName} request exhausted retries`, {
      code: 'RETRY_EXHAUSTED',
      retryable: true,
      attempts: this.maxAttempts
    });
  }

  retryDelay(attempt, retryAfter) {
    const retryAfterSeconds = Number(retryAfter);
    const retryAfterDate = Date.parse(retryAfter);
    const requestedDelay = Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
      ? retryAfterSeconds * 1000
      : Number.isFinite(retryAfterDate)
        ? Math.max(0, retryAfterDate - this.now())
        : this.retryBaseMs * (2 ** (attempt - 1));
    return Math.min(requestedDelay, this.maxRetryDelayMs);
  }

  async searchCompanies(query, limit = 8) {
    const payload = await this.request('SYMBOL_SEARCH', null, { keywords: query });
    const matches = Array.isArray(payload.bestMatches) ? payload.bestMatches : [];
    return matches
      .filter((match) => match['4. region'] === 'United States' && match['8. currency'] === 'USD')
      .slice(0, limit)
      .map((match) => ({
        ticker: match['1. symbol'],
        name: match['2. name'],
        region: match['4. region'],
        currency: match['8. currency'],
        matchScore: numberField(match, '9. matchScore')
      }))
      .filter((match) => /^[A-Z0-9.-]{1,15}$/.test(match.ticker || '') && Boolean(match.name));
  }

  async loadCompany(ticker) {
    const [overview, quote, incomeResponse, balanceResponse, cashFlowResponse] = await Promise.all([
      this.request('OVERVIEW', ticker),
      this.request('GLOBAL_QUOTE', ticker),
      this.request('INCOME_STATEMENT', ticker),
      this.request('BALANCE_SHEET', ticker),
      this.request('CASH_FLOW', ticker)
    ]);

    const incomeReports = annualReports(incomeResponse, 'INCOME_STATEMENT');
    const balanceReports = annualReports(balanceResponse, 'BALANCE_SHEET');
    const cashFlowReports = annualReports(cashFlowResponse, 'CASH_FLOW');
    const latestIncome = incomeReports[0];
    const fiscalDate = latestIncome.fiscalDateEnding;
    const latestBalanceSheet = balanceReports.find((report) => report.fiscalDateEnding === fiscalDate);
    const latestCashFlow = cashFlowReports.find((report) => report.fiscalDateEnding === fiscalDate);
    const quoteData = quote['Global Quote'];

    if (!fiscalDate || !latestBalanceSheet || !latestCashFlow) {
      throw new Error(`Alpha Vantage has no aligned annual statements for ${ticker}`);
    }
    if (!quoteData || !overview.Name) {
      throw new Error(`Alpha Vantage has incomplete company or quote data for ${ticker}`);
    }

    const currency = latestIncome.reportedCurrency;
    if (!currency || currency !== latestBalanceSheet.reportedCurrency
      || currency !== latestCashFlow.reportedCurrency || currency !== 'USD') {
      throw new Error(`Alpha Vantage statements for ${ticker} do not use a consistent USD reporting currency`);
    }

    const price = numberField(quoteData, '05. price');
    const sharesOutstanding = amountInMillions(overview, 'SharesOutstanding');
    if (price === null) throw new Error(`Alpha Vantage has no valid quote for ${ticker}`);

    const history = incomeReports
      .filter((report) => report.fiscalDateEnding && report.reportedCurrency === currency)
      .slice(0, 5)
      .map((report) => {
        const periodDate = report.fiscalDateEnding;
        const alignedBalanceSheet = balanceReports.find((statement) => statement.fiscalDateEnding === periodDate);
        const alignedCashFlow = cashFlowReports.find((statement) => statement.fiscalDateEnding === periodDate);
        return {
          reportingPeriod: `FY ${periodDate.slice(0, 4)}`,
          fiscalDateEnding: periodDate,
          currency,
          units: 'millions',
          financials: {
            income: incomeStatement(report),
            balanceSheet: balanceSheet(alignedBalanceSheet, currency),
            cashFlow: cashFlowStatement(alignedCashFlow, currency)
          }
        };
      });
    const latestHistory = history.find((period) => period.fiscalDateEnding === fiscalDate);
    const previousHistory = history.find((period) => period.fiscalDateEnding < fiscalDate);
    if (!latestHistory) throw new Error(`Alpha Vantage has no USD annual data for ${ticker}`);
    latestHistory.financials.income.previousRevenue = previousHistory?.financials.income.revenue ?? null;

    return {
      identity: {
        ticker,
        name: overview.Name,
        sector: overview.Sector || 'Unclassified'
      },
      dataContext: {
        source: 'Alpha Vantage',
        reportingPeriod: `FY ${fiscalDate.slice(0, 4)}`,
        currency,
        units: 'millions',
        retrievedAt: new Date(this.now()).toISOString()
      },
      market: {
        price,
        priceAsOf: quoteData['07. latest trading day'] || null,
        sharesOutstanding
      },
      financials: latestHistory.financials,
      history
    };
  }
}

module.exports = { AlphaVantageProvider };
