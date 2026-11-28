import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool';
import { ah, requireRole } from '../http/context';

export const domainRouter = Router();

/** Fixed asset register summary per class: cost, accumulated depreciation, NBV. */
domainRouter.get(
  '/reports/register',
  ah(async (_req, res) => {
    const rows = await pool.query(
      `SELECT c.code, c.name, COUNT(a.id) AS assets, CAST(COALESCE(SUM(a.cost), 0) AS SIGNED) AS cost,
              CAST(COALESCE(SUM(a.accumulated_depreciation), 0) AS SIGNED) AS accumulated,
              CAST(COALESCE(SUM(a.cost - a.accumulated_depreciation), 0) AS SIGNED) AS nbv
       FROM asset_classes c LEFT JOIN assets a ON a.class_code = c.code AND a.asset_status <> 'DISPOSED'
       GROUP BY c.code, c.name ORDER BY c.code`,
    );
    res.json({ classes: rows });
  }),
);

/** GL journal for a posted depreciation run (debit expense, credit accumulated depreciation per class). */
domainRouter.get(
  '/reports/depreciation-journal',
  requireRole('ASSET_ACCOUNTANT'),
  ah(async (req, res) => {
    const { period } = z.object({ period: z.string().regex(/^\d{4}-\d{2}$/) }).parse(req.query);
    const rows: any[] = await pool.query(
      `SELECT c.code, c.gl_asset_account, c.gl_depreciation_account, CAST(SUM(e.charge) AS SIGNED) AS charge
       FROM depreciation_entries e JOIN assets a ON a.id = e.asset_id JOIN asset_classes c ON c.code = a.class_code
       WHERE e.period = ? GROUP BY c.code, c.gl_asset_account, c.gl_depreciation_account`,
      [period],
    );
    const lines = rows.flatMap((r) => [
      { account: r.gl_depreciation_account, label: `Depreciation expense ${r.code}`, debit: r.charge, credit: 0 },
      { account: `28${r.gl_asset_account.slice(1)}`, label: `Accumulated depreciation ${r.code}`, debit: 0, credit: r.charge },
    ]);
    res.json({ period, lines });
  }),
);

/** Maintenance KPIs: open work orders by priority and mean time to repair (hours) for corrective work. */
domainRouter.get(
  '/reports/maintenance',
  ah(async (_req, res) => {
    const open = await pool.query("SELECT priority, COUNT(*) AS n FROM work_orders WHERE wo_status = 'OPEN' GROUP BY priority");
    const [mttr] = await pool.query(
      "SELECT ROUND(AVG(TIMESTAMPDIFF(MINUTE, opened_at, completed_at)) / 60, 1) AS mttr_hours, COUNT(*) AS completed FROM work_orders WHERE kind = 'CORRECTIVE' AND wo_status = 'DONE'",
    );
    const overduePm = await pool.query(
      `SELECT a.tag, a.location_code, DATE_ADD(COALESCE(a.last_pm_date, a.in_service_date), INTERVAL c.pm_interval_days DAY) AS due
       FROM assets a JOIN asset_classes c ON c.code = a.class_code
       WHERE c.pm_interval_days IS NOT NULL AND a.asset_status = 'ACTIVE'
         AND DATE_ADD(COALESCE(a.last_pm_date, a.in_service_date), INTERVAL c.pm_interval_days DAY) < CURDATE()
       ORDER BY due`,
    );
    res.json({ open, mttr, overduePm });
  }),
);
