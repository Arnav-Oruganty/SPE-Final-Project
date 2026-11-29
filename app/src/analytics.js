function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function divide(numerator, denominator) {
  if (!isFiniteNumber(numerator) || !isFiniteNumber(denominator) || denominator === 0) {
    return null;
  }
  const result = numerator / denominator;
  return Number.isFinite(result) ? result : null;
}

function rounded(value, digits = 2) {
  return isFiniteNumber(value) ? Number(value.toFixed(digits)) : null;
}

function subtract(left, right) {
  return isFiniteNumber(left) && isFiniteNumber(right) ? left - right : null;
}

function percentage(numerator, denominator) {
  const result = divide(numerator, denominator);
  return result === null ? null : rounded(result * 100);
}

function calculateMetrics(financials, market, sector) {
  const { income, balanceSheet, cashFlow } = financials;
  const isFinancialSector = /financial|finance|bank/i.test(sector || '');
  const revenueGrowth = percentage(subtract(income.revenue, income.previousRevenue), income.previousRevenue);
  const eps = divide(income.netIncome, market.sharesOutstanding);
  const marketCap = isFiniteNumber(market.price) && isFiniteNumber(market.sharesOutstanding)
    ? market.price * market.sharesOutstanding
    : null;
  const freeCashFlow = isFiniteNumber(cashFlow.operatingCashFlow) && isFiniteNumber(cashFlow.capitalExpenditure)
    ? subtract(cashFlow.operatingCashFlow, cashFlow.capitalExpenditure)
    : null;

  return {
    profitability: {
      grossMargin: isFinancialSector ? null : percentage(subtract(income.revenue, income.costOfRevenue), income.revenue),
      operatingMargin: percentage(income.operatingIncome, income.revenue),
      netMargin: percentage(income.netIncome, income.revenue),
      returnOnEquity: percentage(income.netIncome, balanceSheet.shareholdersEquity)
    },
    liquidity: {
      currentRatio: isFinancialSector ? null : rounded(divide(balanceSheet.currentAssets, balanceSheet.currentLiabilities)),
      quickRatio: isFinancialSector ? null : rounded(divide(subtract(balanceSheet.currentAssets, balanceSheet.inventory), balanceSheet.currentLiabilities))
    },
    leverage: {
      debtToEquity: isFinancialSector ? null : rounded(divide(balanceSheet.totalDebt, balanceSheet.shareholdersEquity)),
      interestCoverage: isFinancialSector ? null : rounded(divide(income.operatingIncome, income.interestExpense))
    },
    valuation: {
      marketCap: rounded(marketCap),
      peRatio: rounded(divide(market.price, eps)),
      priceToBook: rounded(divide(marketCap, balanceSheet.shareholdersEquity))
    },
    growth: { revenueGrowth, freeCashFlow }
  };
}

module.exports = { calculateMetrics };
