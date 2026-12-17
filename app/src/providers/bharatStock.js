const TTL = 24 * 60 * 60 * 1000;
const number = (value) => value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value);
const crores = (value) => { const amount = number(value); return amount === null ? null : amount / 10000000; };
// BharatStock requires the sector's display capitalization for exact matches.
const sectorName = (value) => value.toLowerCase().replace(/\p{L}[\p{L}\p{M}]*/gu, (word) => word[0].toUpperCase() + word.slice(1));

class BharatStockProvider {
  constructor(key, { fetchImpl = fetch, now = () => Date.now() } = {}) {
    this.key = key;
    this.fetchImpl = fetchImpl;
    this.now = now;
    this.cache = new Map();
    this.pending = new Map();
  }

  async request(path) {
    let response;
    try {
      response = await this.fetchImpl(`https://bharatstockapi.com/v1/${path}`, {
        headers: { 'X-API-Key': this.key }, signal: AbortSignal.timeout(10000)
      });
    } catch { throw new Error('BharatStock request failed'); }
    if (!response.ok) {
      const error = new Error(`BharatStock returned HTTP ${response.status}`);
      error.statusCode = response.status;
      throw error;
    }
    try { return await response.json(); } catch { throw new Error('BharatStock returned invalid JSON'); }
  }

  async searchCompanies(query) {
    const results = await this.request(`search?q=${encodeURIComponent(query)}&limit=10`);
    if (!Array.isArray(results)) throw new Error('BharatStock returned invalid search results');
    return results.filter((item) => item.is_active && /^[A-Z0-9.-]{1,15}$/.test(item.symbol || ''))
      .map((item) => ({ ticker: item.symbol, name: item.company_name, region: 'India', currency: 'INR' }));
  }

  async screenStocks(criteria, page = 1) {
    const params = new URLSearchParams({ page: String(page), page_size: '20' });
    if (criteria.sector) params.set('sector', sectorName(criteria.sector));
    if (criteria.minRevenueGrowth !== null) params.append('filter', `revenue_growth_yoy.gte.${criteria.minRevenueGrowth}`);
    if (criteria.minReturnOnEquity !== null) params.append('filter', `roe.gte.${criteria.minReturnOnEquity}`);
    if (criteria.maxPeRatio !== null) params.append('filter', `pe_ratio.lte.${criteria.maxPeRatio}`);
    const payload = await this.request(`screener?${params}`);
    if (!Array.isArray(payload.data) || !payload.pagination || !Number.isInteger(payload.pagination.total_pages)) {
      throw new Error('BharatStock returned invalid screener results');
    }
    return {
      data: payload.data.filter((row) => /^[A-Z0-9.-]{1,15}$/.test(row.symbol || '') && typeof row.company_name === 'string')
        .map((row) => ({ ticker: row.symbol, name: row.company_name, sector: row.sector || 'Unclassified', exchange: row.exchange || null,
          revenueGrowth: number(row.revenue_growth_yoy), roe: number(row.roe), peRatio: number(row.pe_ratio), computedAt: row.computed_at || null })),
      pagination: { page, totalPages: payload.pagination.total_pages, totalItems: payload.pagination.total_items ?? null }
    };
  }

  getCachedCompany(ticker) {
    const cached = this.cache.get(ticker);
    if (!cached) return null;
    if (cached.expiresAt > this.now()) return cached.company;
    this.cache.delete(ticker);
    return null;
  }

  cacheCompany(ticker, company) {
    this.cache.set(ticker, { company, expiresAt: this.now() + TTL });
  }

  async getCompany(ticker) {
    const cached = this.getCachedCompany(ticker);
    if (cached) return cached;
    if (this.pending.has(ticker)) return this.pending.get(ticker);
    const task = this.loadCompany(ticker).then((company) => {
      this.cacheCompany(ticker, company);
      return company;
    }).finally(() => this.pending.delete(ticker));
    this.pending.set(ticker, task);
    return task;
  }

  async loadCompany(ticker) {
    const [profile, statements] = await Promise.all([
      this.request(`stocks/${encodeURIComponent(ticker)}`),
      this.request(`stocks/${encodeURIComponent(ticker)}/financials?period_type=annual&page_size=5`)
    ]);
    if (!profile.company_name || !Array.isArray(statements.data)) throw new Error('BharatStock returned incomplete company data');
    const rows = statements.data.filter((row) => /^\d{4}-\d{2}-\d{2}$/.test(row.period_end_date || ''))
      .sort((a, b) => b.period_end_date.localeCompare(a.period_end_date));
    if (!rows.length) throw new Error('No annual financial statements available for this company');
    const history = rows.map((row, index) => {
      const currentDebt = crores(row.borrowings_current);
      const noncurrentDebt = crores(row.borrowings_non_current);
      return {
        reportingPeriod: `FY ${row.period_end_date.slice(0, 4)}`,
        fiscalDateEnding: row.period_end_date,
        currency: 'INR', units: 'crores',
        financials: {
          income: {
            revenue: crores(row.revenue),
            previousRevenue: row.consolidation_type && row.consolidation_type === rows[index + 1]?.consolidation_type ? crores(rows[index + 1].revenue) : null,
            costOfRevenue: null, operatingIncome: crores(row.operating_profit),
            netIncome: crores(row.net_profit), interestExpense: crores(row.finance_costs)
          },
          balanceSheet: {
            currentAssets: crores(row.current_assets), currentLiabilities: crores(row.current_liabilities),
            inventory: crores(row.inventories), totalDebt: currentDebt !== null && noncurrentDebt !== null ? currentDebt + noncurrentDebt : null,
            shareholdersEquity: crores(row.total_equity)
          },
          cashFlow: { operatingCashFlow: crores(row.cash_flow_operating), capitalExpenditure: crores(row.capex) }
        }
      };
    });
    const shares = number(profile.shares_outstanding ?? profile.metrics?.shares_outstanding ?? profile.total_shares);
    return {
      identity: { ticker, name: profile.company_name, sector: profile.sector || 'Unclassified' },
      dataContext: { source: 'BharatStock', reportingPeriod: history[0].reportingPeriod, currency: 'INR', units: 'crores', retrievedAt: new Date(this.now()).toISOString() },
      market: { price: number(profile.latest_price?.close), priceAsOf: profile.latest_price?.trade_date || null, sharesOutstanding: shares === null ? null : shares / 10000000 },
      financials: history[0].financials, history
    };
  }
}

module.exports = { BharatStockProvider };
