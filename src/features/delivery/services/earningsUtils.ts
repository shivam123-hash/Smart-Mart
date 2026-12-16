export function getEarningsDateRange(
  days: number,
  referenceDate: Date = new Date(),
): { from: string; to: string } {
  const end = new Date(referenceDate);
  const start = new Date(end);
  start.setDate(end.getDate() - Math.max(0, days - 1));
  return {
    from: start.toISOString().slice(0, 10),
    to: end.toISOString().slice(0, 10),
  };
}

export function calculateNetEarningsPaise(
  payoutPaise: number,
  bonusPaise = 0,
): number {
  return Math.max(0, Math.round(payoutPaise) + Math.round(bonusPaise));
}
