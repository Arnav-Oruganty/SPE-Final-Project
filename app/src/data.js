const companies = [
  { ticker: 'AAPL', name: 'Apple Inc.', sector: 'Technology', price: 230.10, sharesOutstanding: 15200, revenue: 391035, previousRevenue: 383285, costOfRevenue: 220960, operatingIncome: 123216, netIncome: 93736, currentAssets: 143566, currentLiabilities: 131624, inventory: 7286, totalDebt: 106629, shareholdersEquity: 56950, interestExpense: 3933, operatingCashFlow: 118254, capitalExpenditure: 9447 },
  { ticker: 'MSFT', name: 'Microsoft Corp.', sector: 'Technology', price: 415.50, sharesOutstanding: 7430, revenue: 245122, previousRevenue: 211915, costOfRevenue: 75579, operatingIncome: 109433, netIncome: 88136, currentAssets: 159734, currentLiabilities: 125286, inventory: 1246, totalDebt: 43570, shareholdersEquity: 268477, interestExpense: 1968, operatingCashFlow: 118548, capitalExpenditure: 13879 },
  { ticker: 'JPM', name: 'JPMorgan Chase & Co.', sector: 'Financial Services', price: 242.30, sharesOutstanding: 2810, revenue: 158104, previousRevenue: 148724, costOfRevenue: null, operatingIncome: 53180, netIncome: 49618, currentAssets: 2380000, currentLiabilities: 2190000, inventory: 0, totalDebt: 406000, shareholdersEquity: 345000, interestExpense: null, operatingCashFlow: 68700, capitalExpenditure: 7800 }
];

function normalizedCompany(c) {
  const reportingPeriod = 'FY 2024';
  const financials = {
    income: {
      revenue: c.revenue,
      previousRevenue: c.previousRevenue,
      costOfRevenue: c.costOfRevenue,
      operatingIncome: c.operatingIncome,
      netIncome: c.netIncome,
      interestExpense: c.interestExpense
    },
    balanceSheet: {
      currentAssets: c.currentAssets,
      currentLiabilities: c.currentLiabilities,
      inventory: c.inventory,
      totalDebt: c.totalDebt,
      shareholdersEquity: c.shareholdersEquity
    },
    cashFlow: {
      operatingCashFlow: c.operatingCashFlow,
      capitalExpenditure: c.capitalExpenditure
    }
  };
  const year = Number(reportingPeriod.slice(3));
  const priorYearFinancials = {
    income: {
      revenue: c.previousRevenue,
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
  };
  return {
    identity: { ticker: c.ticker, name: c.name, sector: c.sector },
    dataContext: {
      source: 'Static demonstration fixture',
      reportingPeriod,
      currency: 'USD',
      units: 'millions',
      retrievedAt: null
    },
    market: { price: c.price, sharesOutstanding: c.sharesOutstanding },
    financials,
    history: [
      ...(c.previousRevenue === null || c.previousRevenue === undefined ? [] : [{
        reportingPeriod: `FY ${year - 1}`,
        fiscalDateEnding: null,
        currency: 'USD',
        units: 'millions',
        financials: priorYearFinancials
      }]),
      {
        reportingPeriod,
        fiscalDateEnding: null,
        currency: 'USD',
        units: 'millions',
        financials
      }
    ]
  };
}
module.exports = { companies: companies.map(normalizedCompany) };
