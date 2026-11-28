import {
  addMonths,
  assetRegisterSchema,
  assetTransferSchema,
  auditCloseSchema,
  auditScanSchema,
  auditStartSchema,
  chargeFor,
  depreciationRunSchema,
  depreciationSchedule,
  disposalResult,
  disposeSchema,
  firstDepreciationPeriod,
  nextPmDate,
  reconcileAudit,
  residualFor,
  workOrderCompleteSchema,
  workOrderOpenSchema,
} from '@assetreg/shared';
import { parseJson, type Conn } from '../db/pool';
import { ConflictError, DomainError, NotFoundError, invariant } from '../errors';
import type { RequestContext } from '../http/context';
import type { Change, CommandRegistry } from '../sync/engine';

const ts = (iso: string) => iso.slice(0, 23).replace('T', ' ');

function role(ctx: RequestContext, ...roles: string[]) {
  if (!roles.some((r) => ctx.roles.includes(r))) throw new DomainError(`Requires role ${roles.join(' or ')}`, 'FORBIDDEN');
}

function atSite(ctx: RequestContext, site: string) {
  if (!ctx.roles.includes('ASSET_ACCOUNTANT') && !ctx.scopes.includes(site)) throw new DomainError(`Device is not assigned to site ${site}`, 'FORBIDDEN');
}

export async function assetChange(conn: Conn, id: string, previousSite?: string): Promise<Change[]> {
  const [a] = await conn.query('SELECT a.*, c.method, c.useful_life_months, c.pm_interval_days FROM assets a JOIN asset_classes c ON c.code = a.class_code WHERE a.id = ?', [id]);
  const data = {
    id, tag: a.tag, description: a.description, classCode: a.class_code, method: a.method, usefulLifeMonths: a.useful_life_months, cost: a.cost, residual: a.residual,
    currency: a.currency, inServiceDate: a.in_service_date, locationCode: a.location_code, custodianCode: a.custodian_code,
    accumulatedDepreciation: a.accumulated_depreciation, nbv: a.cost - a.accumulated_depreciation, lastDepreciationPeriod: a.last_depreciation_period,
    lastPmDate: a.last_pm_date, nextPmDate: a.pm_interval_days ? nextPmDate(a.last_pm_date, a.in_service_date, a.pm_interval_days) : null, status: a.asset_status,
  };
  const out: Change[] = [{ entity: 'asset', id, scope: a.location_code, data }];
  if (previousSite && previousSite !== a.location_code) out.push({ entity: 'asset', id, op: 'delete', scope: previousSite, data: {} });
  return out;
}

async function lockAsset(conn: Conn, id: string) {
  const [a] = await conn.query('SELECT a.*, c.method, c.useful_life_months FROM assets a JOIN asset_classes c ON c.code = a.class_code WHERE a.id = ? FOR UPDATE', [id]);
  if (!a) throw new NotFoundError('Asset');
  return a;
}

async function woChange(conn: Conn, id: string): Promise<Change> {
  const [w] = await conn.query('SELECT w.*, a.tag, a.location_code FROM work_orders w JOIN assets a ON a.id = w.asset_id WHERE w.id = ?', [id]);
  return {
    entity: 'workOrder', id, scope: w.location_code,
    data: { id, woNo: w.wo_no, assetId: w.asset_id, tag: w.tag, kind: w.kind, priority: w.priority, description: w.description, status: w.wo_status, openedBy: w.opened_by, openedAt: w.opened_at, completedBy: w.completed_by, completedAt: w.completed_at, labourMinutes: w.labour_minutes, partsCost: w.parts_cost, notes: w.notes },
  };
}

async function auditChange(conn: Conn, id: string): Promise<Change> {
  const [a] = await conn.query('SELECT * FROM audits WHERE id = ?', [id]);
  const scans = await conn.query('SELECT tag FROM audit_scans WHERE audit_id = ? ORDER BY scanned_at', [id]);
  return {
    entity: 'audit', id, scope: a.location_code,
    data: { id, locationCode: a.location_code, status: a.audit_status, startedBy: a.started_by, startedAt: a.started_at, closedAt: a.closed_at, scanned: scans.map((s: any) => s.tag), outcome: a.outcome ? parseJson(a.outcome) : null },
  };
}

const register = async (conn: Conn, data: unknown, ctx: RequestContext): Promise<Change[]> => {
  role(ctx, 'ASSET_ACCOUNTANT');
  const r = assetRegisterSchema.parse(data);
  const [dup] = await conn.query('SELECT id FROM assets WHERE tag = ?', [r.tag]);
  if (dup) throw new ConflictError(`Tag ${r.tag} is already registered`);
  const [cls] = await conn.query('SELECT * FROM asset_classes WHERE code = ?', [r.classCode]);
  invariant(cls, `Unknown asset class ${r.classCode}`);
  const [site] = await conn.query('SELECT code FROM sites WHERE code = ?', [r.locationCode]);
  invariant(site, `Unknown site ${r.locationCode}`);
  // Cannot register into an already-closed depreciation period.
  const [lastRun] = await conn.query('SELECT MAX(period) AS p FROM depreciation_runs');
  invariant(!lastRun?.p || firstDepreciationPeriod(r.inServiceDate) > lastRun.p, `Depreciation is posted up to ${lastRun?.p}; in-service date must fall after it`);
  await conn.query(
    'INSERT INTO assets (id, tag, description, class_code, cost, residual, currency, in_service_date, location_code, custodian_code) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [r.id, r.tag, r.description, cls.code, r.cost, residualFor(r.cost, cls.residual_bps), 'USD', r.inServiceDate, r.locationCode, r.custodianCode],
  );
  return assetChange(conn, r.id);
};

const transfer = async (conn: Conn, data: unknown, ctx: RequestContext): Promise<Change[]> => {
  role(ctx, 'ASSET_ACCOUNTANT', 'FACILITY_MANAGER');
  const t = assetTransferSchema.parse(data);
  const a = await lockAsset(conn, t.assetId);
  atSite(ctx, a.location_code);
  invariant(a.asset_status !== 'DISPOSED', 'Disposed assets cannot be moved');
  const [site] = await conn.query('SELECT code FROM sites WHERE code = ?', [t.toLocation]);
  invariant(site, `Unknown site ${t.toLocation}`);
  const custodian = t.toCustodian ?? a.custodian_code;
  await conn.query("UPDATE assets SET location_code = ?, custodian_code = ?, asset_status = IF(asset_status = 'MISSING', 'ACTIVE', asset_status) WHERE id = ?", [t.toLocation, custodian, a.id]);
  await conn.query('INSERT INTO asset_movements (asset_id, from_location, to_location, from_custodian, to_custodian, moved_by) VALUES (?, ?, ?, ?, ?, ?)', [a.id, a.location_code, t.toLocation, a.custodian_code, custodian, ctx.actorId]);
  return assetChange(conn, a.id, a.location_code);
};

const openWo = async (conn: Conn, data: unknown, ctx: RequestContext): Promise<Change[]> => {
  role(ctx, 'TECHNICIAN', 'FACILITY_MANAGER');
  const w = workOrderOpenSchema.parse(data);
  const a = await lockAsset(conn, w.assetId);
  atSite(ctx, a.location_code);
  invariant(a.asset_status === 'ACTIVE', `Asset is ${a.asset_status}`);
  if (w.kind === 'PREVENTIVE') {
    const [open] = await conn.query("SELECT wo_no FROM work_orders WHERE asset_id = ? AND kind = 'PREVENTIVE' AND wo_status = 'OPEN'", [a.id]);
    if (open) throw new ConflictError(`Preventive work order ${open.wo_no} is already open`);
  }
  const [{ n }] = await conn.query('SELECT COUNT(*) AS n FROM work_orders');
  await conn.query('INSERT INTO work_orders (id, wo_no, asset_id, kind, priority, description, opened_by, opened_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
    w.id, `WO-${String(Number(n) + 1).padStart(6, '0')}`, a.id, w.kind, w.priority, w.description, ctx.actorId, ts(w.openedAt),
  ]);
  return [await woChange(conn, w.id)];
};

const completeWo = async (conn: Conn, data: unknown, ctx: RequestContext): Promise<Change[]> => {
  role(ctx, 'TECHNICIAN');
  const c = workOrderCompleteSchema.parse(data);
  const [w] = await conn.query('SELECT * FROM work_orders WHERE id = ? FOR UPDATE', [c.id]);
  if (!w) throw new NotFoundError('Work order');
  invariant(w.wo_status === 'OPEN', 'Work order already completed');
  const a = await lockAsset(conn, w.asset_id);
  atSite(ctx, a.location_code);
  invariant(ts(c.completedAt) >= w.opened_at, 'Completion precedes opening');
  await conn.query("UPDATE work_orders SET wo_status = 'DONE', completed_by = ?, completed_at = ?, labour_minutes = ?, parts_cost = ?, notes = ? WHERE id = ?", [
    ctx.actorId, ts(c.completedAt), c.labourMinutes, c.partsCost, c.notes ?? null, w.id,
  ]);
  if (w.kind === 'PREVENTIVE') await conn.query('UPDATE assets SET last_pm_date = ? WHERE id = ?', [c.completedAt.slice(0, 10), a.id]);
  return [await woChange(conn, w.id), ...(await assetChange(conn, a.id))];
};

const startAudit = async (conn: Conn, data: unknown, ctx: RequestContext): Promise<Change[]> => {
  role(ctx, 'AUDITOR');
  const s = auditStartSchema.parse(data);
  atSite(ctx, s.locationCode);
  const [open] = await conn.query("SELECT id FROM audits WHERE location_code = ? AND audit_status = 'IN_PROGRESS'", [s.locationCode]);
  if (open) throw new ConflictError(`An audit is already in progress at ${s.locationCode}`, { auditId: open.id });
  await conn.query('INSERT INTO audits (id, location_code, started_by, started_at) VALUES (?, ?, ?, ?)', [s.id, s.locationCode, ctx.actorId, ts(s.startedAt)]);
  return [await auditChange(conn, s.id)];
};

const scan = async (conn: Conn, data: unknown, ctx: RequestContext): Promise<Change[]> => {
  role(ctx, 'AUDITOR');
  const s = auditScanSchema.parse(data);
  const [a] = await conn.query('SELECT * FROM audits WHERE id = ? FOR UPDATE', [s.auditId]);
  if (!a) throw new NotFoundError('Audit');
  invariant(a.audit_status === 'IN_PROGRESS', 'Audit is closed');
  // Re-scanning the same tag is harmless (idempotent per audit).
  await conn.query('INSERT IGNORE INTO audit_scans (audit_id, tag, scanned_by, scanned_at) VALUES (?, ?, ?, ?)', [a.id, s.tag.toUpperCase(), ctx.actorId, ts(s.scannedAt)]);
  return [await auditChange(conn, a.id)];
};

const closeAudit = async (conn: Conn, data: unknown, ctx: RequestContext): Promise<Change[]> => {
  role(ctx, 'AUDITOR');
  const { auditId } = auditCloseSchema.parse(data);
  const [a] = await conn.query('SELECT * FROM audits WHERE id = ? FOR UPDATE', [auditId]);
  if (!a) throw new NotFoundError('Audit');
  invariant(a.audit_status === 'IN_PROGRESS', 'Audit already closed');
  const expected: any[] = await conn.query("SELECT id, tag FROM assets WHERE location_code = ? AND asset_status <> 'DISPOSED' FOR UPDATE", [a.location_code]);
  const scanned: string[] = (await conn.query('SELECT tag FROM audit_scans WHERE audit_id = ?', [a.id])).map((r: any) => r.tag);
  const registry = new Map<string, string>(scanned.length ? (await conn.query('SELECT tag, location_code FROM assets WHERE tag IN (?)', [scanned])).map((r: any) => [r.tag, r.location_code]) : []);
  const outcome = reconcileAudit(expected.map((e) => e.tag), scanned, registry);
  const changes: Change[] = [];
  for (const e of expected) {
    const status = outcome.missing.includes(e.tag) ? 'MISSING' : 'ACTIVE';
    await conn.query('UPDATE assets SET asset_status = ? WHERE id = ?', [status, e.id]);
    changes.push(...(await assetChange(conn, e.id)));
  }
  await conn.query("UPDATE audits SET audit_status = 'CLOSED', closed_at = NOW(3), outcome = ? WHERE id = ?", [JSON.stringify(outcome), a.id]);
  return [await auditChange(conn, a.id), ...changes];
};

const runDepreciation = async (conn: Conn, data: unknown, ctx: RequestContext): Promise<Change[]> => {
  role(ctx, 'ASSET_ACCOUNTANT');
  const { period } = depreciationRunSchema.parse(data);
  const [last] = await conn.query('SELECT MAX(period) AS p FROM depreciation_runs FOR UPDATE');
  if (last?.p) invariant(period === addMonths(last.p, 1), `Periods must be posted in order: next is ${addMonths(last.p, 1)}`);
  const assets: any[] = await conn.query(
    "SELECT a.*, c.method, c.useful_life_months FROM assets a JOIN asset_classes c ON c.code = a.class_code WHERE a.asset_status <> 'DISPOSED' FOR UPDATE",
  );
  await conn.query('INSERT INTO depreciation_runs (period, asset_count, total_charge, posted_by) VALUES (?, 0, 0, ?)', [period, ctx.actorId]);
  let total = 0;
  let count = 0;
  const changes: Change[] = [];
  for (const a of assets) {
    const schedule = depreciationSchedule(a.cost, a.residual, a.useful_life_months, a.method, a.in_service_date);
    const charge = Math.min(chargeFor(schedule, period), a.cost - a.residual - a.accumulated_depreciation);
    if (charge <= 0) continue;
    const accumulated = a.accumulated_depreciation + charge;
    await conn.query('INSERT INTO depreciation_entries (asset_id, period, charge, accumulated_after) VALUES (?, ?, ?, ?)', [a.id, period, charge, accumulated]);
    await conn.query('UPDATE assets SET accumulated_depreciation = ?, last_depreciation_period = ? WHERE id = ?', [accumulated, period, a.id]);
    total += charge;
    count++;
    changes.push(...(await assetChange(conn, a.id)));
  }
  await conn.query('UPDATE depreciation_runs SET asset_count = ?, total_charge = ? WHERE period = ?', [count, total, period]);
  return [{ entity: 'depreciationRun', id: period, data: { id: period, period, assetCount: count, totalCharge: total, postedBy: ctx.actorId } }, ...changes];
};

const dispose = async (conn: Conn, data: unknown, ctx: RequestContext): Promise<Change[]> => {
  role(ctx, 'ASSET_ACCOUNTANT');
  const d = disposeSchema.parse(data);
  const a = await lockAsset(conn, d.assetId);
  invariant(a.asset_status !== 'DISPOSED', 'Asset already disposed');
  invariant(d.date >= a.in_service_date, 'Disposal precedes in-service date');
  invariant(!a.last_depreciation_period || d.date.slice(0, 7) >= a.last_depreciation_period, 'Disposal date falls in an already-depreciated period');
  const nbv = a.cost - a.accumulated_depreciation;
  const { gain, loss } = disposalResult(nbv, d.proceeds);
  await conn.query('INSERT INTO disposals VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [a.id, d.date, d.reason, d.proceeds, nbv, gain, loss, ctx.actorId]);
  await conn.query("UPDATE assets SET asset_status = 'DISPOSED' WHERE id = ?", [a.id]);
  return [...(await assetChange(conn, a.id)), { entity: 'disposal', id: a.id, scope: a.location_code, data: { id: a.id, ...d, nbv, gain, loss } }];
};

export const assetCommands: CommandRegistry = {
  'asset.register': register,
  'asset.transfer': transfer,
  'asset.dispose': dispose,
  'workorder.open': openWo,
  'workorder.complete': completeWo,
  'audit.start': startAudit,
  'audit.scan': scan,
  'audit.close': closeAudit,
  'depreciation.run': runDepreciation,
};
