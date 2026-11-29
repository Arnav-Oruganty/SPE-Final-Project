function pct(value) {
  return Number((value * 100).toFixed(2));
}

function calculateMetrics(financials, market) {
  const { income, balanceSheet, cashFlow } = financials;
  const revenueGrowth = (income.revenue - income.previousRevenue) / income.previousRevenue;
  const eps = income.netIncome / market.sharesOutstanding;
  return {
    profitability: {
      grossMargin: pct((income.revenue - income.costOfRevenue) / income.revenue),
      operatingMargin: pct(income.operatingIncome / income.revenue),
      netMargin: pct(income.netIncome / income.revenue),
      returnOnEquity: pct(income.netIncome / balanceSheet.shareholdersEquity)
    },
    liquidity: {
      currentRatio: Number((balanceSheet.currentAssets / balanceSheet.currentLiabilities).toFixed(2)),
      quickRatio: Number(((balanceSheet.currentAssets - balanceSheet.inventory) / balanceSheet.currentLiabilities).toFixed(2))
    },
    leverage: {
      debtToEquity: Number((balanceSheet.totalDebt / balanceSheet.shareholdersEquity).toFixed(2)),
      interestCoverage: Number((income.operatingIncome / income.interestExpense).toFixed(2))
    },
    valuation: {
      marketCap: Number((market.price * market.sharesOutstanding).toFixed(2)),
      peRatio: Number((market.price / eps).toFixed(2)),
      priceToBook: Number((market.price * market.sharesOutstanding / balanceSheet.shareholdersEquity).toFixed(2))
    },
    growth: { revenueGrowth: pct(revenueGrowth), freeCashFlow: cashFlow.operatingCashFlow - cashFlow.capitalExpenditure }
  };
}

module.exports = { calculateMetrics };
