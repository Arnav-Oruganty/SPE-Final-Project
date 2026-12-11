(function exposePortfolio(root, factory) {
  const portfolio = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = portfolio;
  } else {
    root.FinScopePortfolio = portfolio;
  }
})(globalThis, function createPortfolioModule() {
  const STORAGE_KEY = 'finscope.portfolio.v1';
  const TICKER_PATTERN = /^[A-Z0-9.-]{1,15}$/;

  function finiteNumber(value) {
    return typeof value === 'number' && Number.isFinite(value);
  }

  function positiveNumber(value, label) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      throw new TypeError(`${label} must be a positive number`);
    }
    return parsed;
  }

  function validateCompany(company) {
    const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
    const metricGroups = ['growth', 'profitability', 'valuation', 'liquidity', 'leverage'];
    return Boolean(
      company
      && object(company.identity)
      && typeof company.identity.ticker === 'string'
      && TICKER_PATTERN.test(company.identity.ticker)
      && typeof company.identity.name === 'string'
      && object(company.market)
      && object(company.dataContext)
      && typeof company.dataContext.reportingPeriod === 'string'
      && object(company.financials)
      && ['income', 'balanceSheet', 'cashFlow'].every((group) => object(company.financials[group]))
      && object(company.metrics)
      && metricGroups.every((group) => object(company.metrics[group]))
      && Array.isArray(company.history)
      && company.history.every((period) => (
        object(period)
        && typeof period.reportingPeriod === 'string'
        && object(period.financials)
        && object(period.financials.income)
      ))
    );
  }

  function createHolding(company, quantity, averageCost) {
    if (!validateCompany(company)) {
      throw new TypeError('Select a loaded company before adding a holding');
    }

    const shares = positiveNumber(quantity, 'Quantity');
    const costPerShare = positiveNumber(averageCost, 'Average cost');
    if (!Number.isFinite(shares * costPerShare)) {
      throw new RangeError('Quantity and average cost are too large');
    }

    return {
      ticker: company.identity.ticker,
      name: company.identity.name,
      quantity: shares,
      averageCost: costPerShare,
      company
    };
  }

  function validateHolding(holding) {
    if (!holding || typeof holding !== 'object') {
      throw new TypeError('Saved portfolio contains an invalid holding');
    }
    const normalized = createHolding(holding.company, holding.quantity, holding.averageCost);
    if (holding.ticker !== normalized.ticker || holding.name !== normalized.name) {
      throw new TypeError('Saved portfolio holding does not match its company data');
    }
    return normalized;
  }

  function loadPortfolio(storage) {
    if (!storage || typeof storage.getItem !== 'function') {
      throw new TypeError('Browser storage is unavailable');
    }

    const saved = storage.getItem(STORAGE_KEY);
    if (saved === null) return [];

    let data;
    try {
      data = JSON.parse(saved);
    } catch (error) {
      throw new Error('Saved portfolio data is invalid. Clear the local portfolio to reset it.', { cause: error });
    }
    if (!data || data.version !== 1 || !Array.isArray(data.holdings)) {
      throw new Error('Saved portfolio format is unsupported. Clear the local portfolio to reset it.');
    }
    return data.holdings.map(validateHolding);
  }

  function savePortfolio(storage, holdings) {
    if (!storage || typeof storage.setItem !== 'function' || !Array.isArray(holdings)) {
      throw new TypeError('Browser storage is unavailable');
    }
    const validated = holdings.map(validateHolding);
    storage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, holdings: validated }));
  }

  function clearPortfolio(storage) {
    if (!storage || typeof storage.removeItem !== 'function') {
      throw new TypeError('Browser storage is unavailable');
    }
    storage.removeItem(STORAGE_KEY);
  }

  function upsertHolding(holdings, company, quantity, averageCost) {
    if (!Array.isArray(holdings)) {
      throw new TypeError('Portfolio holdings must be a list');
    }
    const holding = createHolding(company, quantity, averageCost);
    const existingIndex = holdings.findIndex((item) => item.ticker === holding.ticker);
    if (existingIndex < 0) {
      return { holdings: [...holdings, holding], replaced: false };
    }

    const updated = [...holdings];
    updated[existingIndex] = holding;
    return { holdings: updated, replaced: true };
  }

  function removeHolding(holdings, ticker) {
    if (!Array.isArray(holdings)) {
      throw new TypeError('Portfolio holdings must be a list');
    }
    return holdings.filter((holding) => holding.ticker !== ticker);
  }

  function summarizePortfolio(holdings) {
    if (!Array.isArray(holdings)) {
      throw new TypeError('Portfolio holdings must be a list');
    }

    const items = holdings.map((holding) => {
      const validated = validateHolding(holding);
      const price = validated.company.market.price;
      const currentValue = finiteNumber(price) && price > 0
        ? price * validated.quantity
        : null;
      if (currentValue !== null && !Number.isFinite(currentValue)) {
        throw new RangeError(`Current value for ${validated.ticker} exceeds the supported range`);
      }

      const costBasis = validated.quantity * validated.averageCost;
      const gainLoss = currentValue === null ? null : currentValue - costBasis;
      const gainLossPercent = gainLoss === null || costBasis === 0
        ? null
        : (gainLoss / costBasis) * 100;
      return {
        ...validated,
        price: finiteNumber(price) && price > 0 ? price : null,
        currentValue,
        costBasis,
        gainLoss,
        gainLossPercent: finiteNumber(gainLossPercent) ? gainLossPercent : null,
        allocationPercent: null
      };
    });

    const quotedItems = items.filter((item) => item.currentValue !== null);
    const totalMarketValue = quotedItems.reduce((sum, item) => sum + item.currentValue, 0);
    const quotedCostBasis = quotedItems.reduce((sum, item) => sum + item.costBasis, 0);
    const totalUnrealizedGainLoss = quotedItems.reduce((sum, item) => sum + item.gainLoss, 0);
    if (![totalMarketValue, quotedCostBasis, totalUnrealizedGainLoss].every(Number.isFinite)) {
      throw new RangeError('Portfolio totals exceed the supported numeric range');
    }
    const totalReturnPercent = quotedCostBasis > 0
      ? (totalUnrealizedGainLoss / quotedCostBasis) * 100
      : null;

    for (const item of quotedItems) {
      item.allocationPercent = totalMarketValue > 0
        ? (item.currentValue / totalMarketValue) * 100
        : null;
    }

    return {
      items,
      totalMarketValue,
      quotedCostBasis,
      totalUnrealizedGainLoss,
      totalReturnPercent: finiteNumber(totalReturnPercent) ? totalReturnPercent : null,
      quotedCount: quotedItems.length,
      missingQuoteCount: items.length - quotedItems.length
    };
  }

  function optionalThreshold(value, label) {
    if (value === '' || value === null || value === undefined) return null;
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
      throw new TypeError(`${label} must be a finite number`);
    }
    return parsed;
  }

  function screenCompanies(companies, criteria = {}) {
    if (!Array.isArray(companies)) {
      throw new TypeError('Companies to screen must be a list');
    }
    if (companies.some((company) => !validateCompany(company))) {
      throw new TypeError('Loaded company data is incomplete and cannot be screened');
    }
    const sector = String(criteria.sector || '').trim().toLowerCase();
    const minRevenueGrowth = optionalThreshold(criteria.minRevenueGrowth, 'Minimum revenue growth');
    const minReturnOnEquity = optionalThreshold(criteria.minReturnOnEquity, 'Minimum ROE');
    const maxPeRatio = optionalThreshold(criteria.maxPeRatio, 'Maximum P/E');
    if (maxPeRatio !== null && maxPeRatio <= 0) {
      throw new RangeError('Maximum P/E must be greater than zero');
    }
    if (!sector && minRevenueGrowth === null && minReturnOnEquity === null && maxPeRatio === null) {
      throw new TypeError('Enter at least one screening requirement');
    }

    return companies.filter((company) => {
      if (sector && !String(company.identity?.sector || '').toLowerCase().includes(sector)) {
        return false;
      }
      const growth = company.metrics?.growth?.revenueGrowth;
      if (minRevenueGrowth !== null && (!finiteNumber(growth) || growth < minRevenueGrowth)) {
        return false;
      }
      const returnOnEquity = company.metrics?.profitability?.returnOnEquity;
      if (minReturnOnEquity !== null
        && (!finiteNumber(returnOnEquity) || returnOnEquity < minReturnOnEquity)) {
        return false;
      }
      const peRatio = company.metrics?.valuation?.peRatio;
      if (maxPeRatio !== null && (!finiteNumber(peRatio) || peRatio <= 0 || peRatio > maxPeRatio)) {
        return false;
      }
      return true;
    }).sort((left, right) => left.identity.name.localeCompare(right.identity.name));
  }

  return {
    STORAGE_KEY,
    clearPortfolio,
    createHolding,
    loadPortfolio,
    removeHolding,
    savePortfolio,
    screenCompanies,
    summarizePortfolio,
    upsertHolding
  };
});
