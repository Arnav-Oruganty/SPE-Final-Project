const company = {
  identity: {
    ticker: 'RELIANCE',
    name: 'Reliance Industries Limited',
    sector: 'Energy'
  },
  dataContext: {
    source: 'BharatStock',
    reportingPeriod: 'FY 2025',
    currency: 'INR',
    units: 'crores',
    retrievedAt: '2025-05-01T00:00:00.000Z'
  },
  market: {
    price: 1234.5,
    priceAsOf: '2025-05-01',
    sharesOutstanding: 100
  },
  financials: {
    income: {
      revenue: 1000,
      previousRevenue: 900,
      costOfRevenue: null,
      operatingIncome: 150,
      netIncome: 100,
      interestExpense: 10
    },
    balanceSheet: {
      currentAssets: 500,
      currentLiabilities: 300,
      inventory: 50,
      totalDebt: 200,
      shareholdersEquity: 400
    },
    cashFlow: {
      operatingCashFlow: 120,
      capitalExpenditure: 30
    }
  },
  history: [
    {
      reportingPeriod: 'FY 2025',
      fiscalDateEnding: '2025-03-31',
      currency: 'INR',
      units: 'crores',
      financials: {
        income: {
          revenue: 1000,
          previousRevenue: 900,
          costOfRevenue: null,
          operatingIncome: 150,
          netIncome: 100,
          interestExpense: 10
        },
        balanceSheet: {
          currentAssets: 500,
          currentLiabilities: 300,
          inventory: 50,
          totalDebt: 200,
          shareholdersEquity: 400
        },
        cashFlow: { operatingCashFlow: 120, capitalExpenditure: 30 }
      }
    },
    {
      reportingPeriod: 'FY 2024',
      fiscalDateEnding: '2024-03-31',
      currency: 'INR',
      units: 'crores',
      financials: {
        income: {
          revenue: 900,
          previousRevenue: null,
          costOfRevenue: null,
          operatingIncome: null,
          netIncome: null,
          interestExpense: null
        },
        balanceSheet: {
          currentAssets: null,
          currentLiabilities: null,
          inventory: null,
          totalDebt: null,
          shareholdersEquity: null
        },
        cashFlow: { operatingCashFlow: null, capitalExpenditure: null }
      }
    }
  ]
};

module.exports = { company };
