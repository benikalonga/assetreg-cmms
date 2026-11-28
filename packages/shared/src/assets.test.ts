import { describe, expect, it } from 'vitest';
import { addMonths, depreciationSchedule, disposalResult, firstDepreciationPeriod, nextPmDate, reconcileAudit } from './assets';

describe('depreciation', () => {
  it('uses the mid-month convention', () => {
    expect(firstDepreciationPeriod('2026-03-15')).toBe('2026-03');
    expect(firstDepreciationPeriod('2026-03-16')).toBe('2026-04');
    expect(addMonths('2026-12', 1)).toBe('2027-01');
  });

  it('straight-line depreciates exactly to residual', () => {
    const s = depreciationSchedule(1_000_00, 100_00, 36, 'SL', '2026-01-10');
    expect(s).toHaveLength(36);
    expect(s[0]).toMatchObject({ period: '2026-01', charge: 2500 });
    expect(s.at(-1)!.nbv).toBe(100_00);
    expect(s.reduce((a, r) => a + r.charge, 0)).toBe(900_00);
  });

  it('double-declining is front-loaded, switches to SL and stops at residual', () => {
    const s = depreciationSchedule(1_200_00, 0, 24, 'DDB', '2026-01-01');
    expect(s[0]!.charge).toBe(10_000); // 2/24 of 1200.00
    expect(s[0]!.charge).toBeGreaterThan(s[12]!.charge);
    expect(s.at(-1)!.nbv).toBe(0);
    expect(s.every((r) => r.charge >= 0)).toBe(true);
  });

  it('computes gain or loss on disposal', () => {
    expect(disposalResult(500, 700)).toEqual({ gain: 200, loss: 0 });
    expect(disposalResult(500, 0)).toEqual({ gain: 0, loss: 500 });
  });
});

describe('maintenance & audits', () => {
  it('schedules the next preventive maintenance', () => {
    expect(nextPmDate(null, '2026-01-01', 90)).toBe('2026-04-01');
    expect(nextPmDate('2026-04-10', '2026-01-01', 30)).toBe('2026-05-10');
  });

  it('reconciles a physical audit', () => {
    const registry = new Map([['AST-00001', 'SITE_01'], ['AST-00002', 'SITE_01'], ['AST-00003', 'SITE_02']]);
    expect(reconcileAudit(['AST-00001', 'AST-00002'], ['AST-00001', 'AST-00003', 'AST-99999'], registry)).toEqual({
      found: ['AST-00001'],
      missing: ['AST-00002'],
      misplaced: [{ tag: 'AST-00003', registeredAt: 'SITE_02' }],
      unknown: ['AST-99999'],
    });
  });
});
