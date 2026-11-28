import { randomUUID } from 'node:crypto';
import { residualFor } from '@assetreg/shared';
import { emit } from '../sync/engine';
import { assetChange } from '../domain/assets';
import { pool, withTx } from './pool';

async function main(): Promise<void> {
  await withTx(async (conn) => {
    const classes = [
      ['IT_EQUIP', 'IT equipment', 'DDB', 36, 0, 180, '244', '681'],
      ['VEHICLES', 'Vehicles', 'SL', 60, 1000, 90, '245', '681'],
      ['GENERATORS', 'Generators & power', 'SL', 96, 500, 30, '241', '681'],
      ['FURNITURE', 'Office furniture', 'SL', 120, 0, null, '244', '681'],
    ] as const;
    for (const [code, name, method, life, residual, pm, glA, glD] of classes) {
      await conn.query('INSERT IGNORE INTO asset_classes VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [code, name, method, life, residual, pm, glA, glD]);
      await emit(conn, [{ entity: 'assetClass', id: code, data: { id: code, code, name, method, usefulLifeMonths: life, residualBps: residual, pmIntervalDays: pm } }]);
    }
    for (const [code, label] of [['SITE_01', 'SITE_LABEL_01'], ['SITE_02', 'SITE_LABEL_02'], ['SITE_03', 'SITE_LABEL_03']]) {
      await conn.query('INSERT IGNORE INTO sites VALUES (?, ?)', [code, label]);
      await emit(conn, [{ entity: 'site', id: code!, data: { id: code, code, label } }]);
    }
    const samples = [
      ['Laptop 14"', 'IT_EQUIP', 1_100_00], ['Server rack unit', 'IT_EQUIP', 6_500_00], ['Pickup truck', 'VEHICLES', 32_000_00],
      ['Diesel generator 60kVA', 'GENERATORS', 18_000_00], ['Desk set', 'FURNITURE', 450_00], ['Projector', 'IT_EQUIP', 900_00],
    ] as const;
    let n = 0;
    for (const site of ['SITE_01', 'SITE_02']) {
      for (const [desc, cls, cost] of samples) {
        const tag = `AST-${String(++n).padStart(5, '0')}`;
        const [exists] = await conn.query('SELECT id FROM assets WHERE tag = ?', [tag]);
        if (exists) continue;
        const [c] = await conn.query('SELECT residual_bps FROM asset_classes WHERE code = ?', [cls]);
        const id = randomUUID();
        await conn.query(
          'INSERT INTO assets (id, tag, description, class_code, cost, residual, currency, in_service_date, location_code, custodian_code) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [id, tag, desc, cls, cost, residualFor(cost, c.residual_bps), 'USD', '2026-01-05', site, `CUSTODIAN_${String(n).padStart(3, '0')}`],
        );
        await emit(conn, await assetChange(conn, id));
      }
    }
  });
  console.log('Seed complete.');
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
