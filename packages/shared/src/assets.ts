import { z } from 'zod';
import { applyBps, roundHalfEven } from './money';
import { codeSchema, idSchema, isoDateSchema } from './sync';

export type DepreciationMethod = 'SL' | 'DDB';

export interface AssetClass {
  code: string;
  name: string;
  method: DepreciationMethod;
  usefulLifeMonths: number;
  residualBps: number;
  pmIntervalDays: number | null;
}

export interface DepreciationRow {
  period: string;
  charge: number;
  accumulated: number;
  nbv: number;
}

export function addMonths(period: string, n: number): string {
  const [y, m] = period.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

/** Mid-month convention: in service on or before the 15th depreciates from that month, otherwise from the next. */
export function firstDepreciationPeriod(inServiceDate: string): string {
  const period = inServiceDate.slice(0, 7);
  return Number(inServiceDate.slice(8, 10)) <= 15 ? period : addMonths(period, 1);
}

/**
 * Monthly depreciation schedule in minor units.
 *  - SL: (cost - residual) / life, last month absorbs rounding.
 *  - DDB: 2 / life of the opening NBV each month, switching to straight-line on
 *    the remaining depreciable amount when that becomes larger; never below residual.
 */
export function depreciationSchedule(cost: number, residual: number, lifeMonths: number, method: DepreciationMethod, inServiceDate: string): DepreciationRow[] {
  const rows: DepreciationRow[] = [];
  const depreciable = cost - residual;
  let accumulated = 0;
  let period = firstDepreciationPeriod(inServiceDate);
  for (let i = 0; i < lifeMonths; i++) {
    const remainingMonths = lifeMonths - i;
    const remaining = depreciable - accumulated;
    let charge: number;
    if (i === lifeMonths - 1) {
      charge = remaining;
    } else if (method === 'SL') {
      charge = roundHalfEven(depreciable / lifeMonths);
    } else {
      const ddb = roundHalfEven(((cost - accumulated) * 2) / lifeMonths);
      const sl = roundHalfEven(remaining / remainingMonths);
      charge = Math.max(ddb, sl);
    }
    charge = Math.max(0, Math.min(charge, remaining));
    accumulated += charge;
    rows.push({ period, charge, accumulated, nbv: cost - accumulated });
    period = addMonths(period, 1);
  }
  return rows;
}

export function chargeFor(schedule: DepreciationRow[], period: string): number {
  return schedule.find((r) => r.period === period)?.charge ?? 0;
}

export function residualFor(cost: number, residualBps: number): number {
  return applyBps(cost, residualBps);
}

export function disposalResult(nbv: number, proceeds: number): { gain: number; loss: number } {
  const diff = proceeds - nbv;
  return { gain: Math.max(0, diff), loss: Math.max(0, -diff) };
}

export function nextPmDate(lastDone: string | null, inServiceDate: string, intervalDays: number): string {
  const base = new Date(`${lastDone ?? inServiceDate}T00:00:00Z`);
  base.setUTCDate(base.getUTCDate() + intervalDays);
  return base.toISOString().slice(0, 10);
}

export interface AuditOutcome {
  found: string[];
  missing: string[];
  /** Scanned here but registered at another site. */
  misplaced: Array<{ tag: string; registeredAt: string }>;
  unknown: string[];
}

export function reconcileAudit(expectedHere: string[], scanned: string[], registry: Map<string, string>): AuditOutcome {
  const scannedSet = new Set(scanned);
  const expectedSet = new Set(expectedHere);
  return {
    found: expectedHere.filter((t) => scannedSet.has(t)),
    missing: expectedHere.filter((t) => !scannedSet.has(t)),
    misplaced: [...scannedSet].filter((t) => !expectedSet.has(t) && registry.has(t)).map((t) => ({ tag: t, registeredAt: registry.get(t)! })),
    unknown: [...scannedSet].filter((t) => !registry.has(t)),
  };
}

const tag = z.string().regex(/^AST-\d{5,8}$/, 'Asset tags look like AST-00001');
const ts = z.string().datetime();

export const assetRegisterSchema = z.object({
  id: idSchema,
  tag,
  description: z.string().min(2).max(160),
  classCode: codeSchema,
  cost: z.number().int().positive(),
  inServiceDate: isoDateSchema,
  locationCode: codeSchema,
  custodianCode: codeSchema,
});
export const assetTransferSchema = z.object({ assetId: idSchema, toLocation: codeSchema, toCustodian: codeSchema.optional() });
export const workOrderOpenSchema = z.object({
  id: idSchema,
  assetId: idSchema,
  kind: z.enum(['PREVENTIVE', 'CORRECTIVE', 'INSPECTION']),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']),
  description: z.string().min(3).max(500),
  openedAt: ts,
});
export const workOrderCompleteSchema = z.object({ id: idSchema, labourMinutes: z.number().int().nonnegative().max(100_000), partsCost: z.number().int().nonnegative(), notes: z.string().max(500).optional(), completedAt: ts });
export const auditStartSchema = z.object({ id: idSchema, locationCode: codeSchema, startedAt: ts });
export const auditScanSchema = z.object({ auditId: idSchema, tag: z.string().min(1).max(16), scannedAt: ts });
export const auditCloseSchema = z.object({ auditId: idSchema });
export const depreciationRunSchema = z.object({ period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) });
export const disposeSchema = z.object({ assetId: idSchema, date: isoDateSchema, proceeds: z.number().int().nonnegative(), reason: z.enum(['SOLD', 'SCRAPPED', 'LOST', 'DONATED']) });
