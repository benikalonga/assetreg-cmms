import type { Table } from 'dexie';
import type { AuditOutcome, CurrencyCode, DepreciationMethod } from '@assetreg/shared';
import { BASE_STORES, BaseDb, type Pending } from './base';

export interface AssetClassRow { id: string; code: string; name: string; method: DepreciationMethod; usefulLifeMonths: number; residualBps: number; pmIntervalDays: number | null }
export interface Site { id: string; code: string; label: string }
export interface Asset extends Pending {
  id: string;
  tag: string;
  description: string;
  classCode: string;
  method: DepreciationMethod;
  usefulLifeMonths: number;
  cost: number;
  residual: number;
  currency: CurrencyCode;
  inServiceDate: string;
  locationCode: string;
  custodianCode: string;
  accumulatedDepreciation: number;
  nbv: number;
  lastDepreciationPeriod: string | null;
  nextPmDate: string | null;
  status: 'ACTIVE' | 'MISSING' | 'DISPOSED';
}
export interface WorkOrder extends Pending { id: string; woNo: string | null; assetId: string; tag: string; kind: string; priority: string; description: string; status: 'OPEN' | 'DONE'; openedAt: string; completedAt?: string | null }
export interface Audit extends Pending { id: string; locationCode: string; status: 'IN_PROGRESS' | 'CLOSED'; startedAt: string; scanned: string[]; outcome: AuditOutcome | null }
export interface DepreciationRun { id: string; period: string; assetCount: number; totalCharge: number }

class AssetDb extends BaseDb {
  declare assetClasses: Table<AssetClassRow, string>;
  declare sites: Table<Site, string>;
  declare assets: Table<Asset, string>;
  declare workOrders: Table<WorkOrder, string>;
  declare audits: Table<Audit, string>;
  declare depreciationRuns: Table<DepreciationRun, string>;
  declare disposals: Table<{ id: string }, string>;

  constructor() {
    super('assetreg');
    this.version(1).stores({
      ...BASE_STORES,
      assetClasses: 'id',
      sites: 'id',
      assets: 'id, &tag, locationCode, status',
      workOrders: 'id, assetId, status',
      audits: 'id, locationCode, status',
      depreciationRuns: 'id',
      disposals: 'id',
    });
  }
}

export const db = new AssetDb();

export const ENTITY_TABLES: Record<string, string> = {
  assetClass: 'assetClasses',
  site: 'sites',
  asset: 'assets',
  workOrder: 'workOrders',
  audit: 'audits',
  depreciationRun: 'depreciationRuns',
  disposal: 'disposals',
};
