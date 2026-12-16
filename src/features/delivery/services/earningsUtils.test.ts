import { calculateNetEarningsPaise, getEarningsDateRange } from './earningsUtils';

describe('earningsUtils', () => {
  it('computes inclusive YYYY-MM-DD earnings date ranges', () => {
    const ref = new Date('2026-12-16T10:00:00.000Z');
    expect(getEarningsDateRange(7, ref)).toEqual({
      from: '2026-12-10',
      to: '2026-12-16',
    });
    expect(getEarningsDateRange(1, ref)).toEqual({
      from: '2026-12-16',
      to: '2026-12-16',
    });
  });

  it('computes net earnings in integer paise safely', () => {
    expect(calculateNetEarningsPaise(15000, 2500)).toBe(17500);
    expect(calculateNetEarningsPaise(-100, 0)).toBe(0);
  });
});
