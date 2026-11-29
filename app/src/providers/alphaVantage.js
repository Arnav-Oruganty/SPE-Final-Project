const API_URL = 'https://www.alphavantage.co/query';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MILLION = 1_000_000;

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

class AlphaVantageProvider {
  constructor(apiKey, { fetchImpl = fetch, now = () => Date.now(), cacheTtlMs = CACHE_TTL_MS } = {}) {
    if (!apiKey) throw new Error('An Alpha Vantage API key is required');
    this.apiKey = apiKey;
    this.fetchImpl = fetchImpl;
    this.now = now;
    this.cacheTtlMs = cacheTtlMs;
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

  async request(functionName, ticker) {
    const url = new URL(API_URL);
    url.searchParams.set('function', functionName);
    url.searchParams.set('symbol', ticker);
    url.searchParams.set('apikey', this.apiKey);

    let response;
    try {
      response = await this.fetchImpl(url, { signal: AbortSignal.timeout(10000) });
    } catch {
      throw new Error(`Alpha Vantage ${functionName} request failed`);
    }

    if (!response.ok) throw new Error(`Alpha Vantage ${functionName} returned HTTP ${response.status}`);

    let payload;
    try {
      payload = await response.json();
    } catch {
      throw new Error(`Alpha Vantage ${functionName} returned invalid JSON`);
    }
    const providerMessage = payload['Error Message'] || payload.Note || payload.Information;
    if (providerMessage) throw new Error(`Alpha Vantage ${functionName}: ${providerMessage}`);
    return payload;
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
    const latestIncome = incomeReports[0];
    const fiscalDate = latestIncome.fiscalDateEnding;
    const balanceSheet = annualReports(balanceResponse, 'BALANCE_SHEET')
      .find((report) => report.fiscalDateEnding === fiscalDate);
    const cashFlow = annualReports(cashFlowResponse, 'CASH_FLOW')
      .find((report) => report.fiscalDateEnding === fiscalDate);
    const quoteData = quote['Global Quote'];

    if (!fiscalDate || !balanceSheet || !cashFlow) {
      throw new Error(`Alpha Vantage has no aligned annual statements for ${ticker}`);
    }
    if (!quoteData || !overview.Name) {
      throw new Error(`Alpha Vantage has incomplete company or quote data for ${ticker}`);
    }

    const currency = latestIncome.reportedCurrency;
    if (!currency || currency !== balanceSheet.reportedCurrency || currency !== cashFlow.reportedCurrency || currency !== 'USD') {
      throw new Error(`Alpha Vantage statements for ${ticker} do not use a consistent USD reporting currency`);
    }

    const previousIncome = incomeReports.find((report) => report.fiscalDateEnding < fiscalDate);
    const price = numberField(quoteData, '05. price');
    const sharesOutstanding = amountInMillions(overview, 'SharesOutstanding');
    if (price === null) throw new Error(`Alpha Vantage has no valid quote for ${ticker}`);

    const capitalExpenditure = amountInMillions(cashFlow, 'capitalExpenditures');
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
      financials: {
        income: {
          revenue: amountInMillions(latestIncome, 'totalRevenue'),
          previousRevenue: previousIncome ? amountInMillions(previousIncome, 'totalRevenue') : null,
          costOfRevenue: amountInMillions(latestIncome, 'costOfRevenue'),
          operatingIncome: amountInMillions(latestIncome, 'operatingIncome'),
          netIncome: amountInMillions(latestIncome, 'netIncome'),
          interestExpense: amountInMillions(latestIncome, 'interestExpense')
        },
        balanceSheet: {
          currentAssets: amountInMillions(balanceSheet, 'totalCurrentAssets'),
          currentLiabilities: amountInMillions(balanceSheet, 'totalCurrentLiabilities'),
          inventory: amountInMillions(balanceSheet, 'inventory'),
          totalDebt: amountInMillions(balanceSheet, 'shortLongTermDebtTotal'),
          shareholdersEquity: amountInMillions(balanceSheet, 'totalShareholderEquity')
        },
        cashFlow: {
          operatingCashFlow: amountInMillions(cashFlow, 'operatingCashflow'),
          capitalExpenditure: capitalExpenditure === null ? null : Math.abs(capitalExpenditure)
        }
      }
    };
  }
}

module.exports = { AlphaVantageProvider };
