import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { depreciationSchedule, formatMinor } from '@assetreg/shared';
import { Card, Empty, Field, PendingTag, Stat } from '../components/ui';
import { db, type WorkOrder } from '../db/local';
import { syncManager } from '../sync/manager';

export function AssetDetail() {
  const { id = '' } = useParams();
  const asset = useLiveQuery(() => db.assets.get(id), [id]);
  const wos = useLiveQuery(() => db.workOrders.where('assetId').equals(id).reverse().toArray(), [id], []);
  const sites = useLiveQuery(() => db.sites.toArray(), [], []);
  const [kind, setKind] = useState('CORRECTIVE');
  const [priority, setPriority] = useState('MEDIUM');
  const [desc, setDesc] = useState('');
  const [toSite, setToSite] = useState('');
  const [showSchedule, setShowSchedule] = useState(false);
  if (!asset) return <Empty>Asset not on this device.</Empty>;
  const fmt = (n: number) => formatMinor(n, asset.currency);
  const schedule = depreciationSchedule(asset.cost, asset.residual, asset.usefulLifeMonths, asset.method, asset.inServiceDate);

  const openWo = async () => {
    const woId = crypto.randomUUID();
    const row: WorkOrder = { id: woId, woNo: null, assetId: asset.id, tag: asset.tag, kind, priority, description: desc, status: 'OPEN', openedAt: new Date().toISOString(), _pending: 1 };
    await db.transaction('rw', db.workOrders, db.outbox, async () => {
      await db.workOrders.put(row);
      await syncManager.enqueue('workorder', 'open', { id: woId, assetId: asset.id, kind, priority, description: desc, openedAt: row.openedAt }, { table: 'workOrders', id: woId });
    });
    setDesc('');
  };

  return (
    <>
      <Card title={`${asset.tag} · ${asset.description}`} actions={<span className={`tag ${asset.status === 'ACTIVE' ? 'tag-ok' : 'tag-danger'}`}>{asset.status}</span>}>
        <PendingTag pending={asset._pending} />
        <div className="grid">
          <Stat label="Cost" value={fmt(asset.cost)} />
          <Stat label="Accumulated dep." value={fmt(asset.accumulatedDepreciation)} />
          <Stat label="Net book value" value={fmt(asset.nbv)} />
          <Stat label="Next PM" value={asset.nextPmDate ?? '—'} />
        </div>
        <p className="muted">{asset.classCode} · {asset.method} over {asset.usefulLifeMonths} months · in service {asset.inServiceDate} · site {asset.locationCode} · custodian {asset.custodianCode}</p>
        <button onClick={() => setShowSchedule(!showSchedule)}>{showSchedule ? 'Hide' : 'Show'} depreciation schedule</button>
        {showSchedule && (
          <table>
            <thead><tr><th>Period</th><th className="num">Charge</th><th className="num">Accumulated</th><th className="num">NBV</th></tr></thead>
            <tbody>{schedule.map((r) => <tr key={r.period} style={{ fontWeight: r.period === asset.lastDepreciationPeriod ? 700 : 400 }}><td>{r.period}</td><td className="num">{fmt(r.charge)}</td><td className="num">{fmt(r.accumulated)}</td><td className="num">{fmt(r.nbv)}</td></tr>)}</tbody>
          </table>
        )}
      </Card>
      <Card title="Raise a work order">
        <div className="grid">
          <Field label="Type"><select value={kind} onChange={(e) => setKind(e.target.value)}><option>CORRECTIVE</option><option>PREVENTIVE</option><option>INSPECTION</option></select></Field>
          <Field label="Priority"><select value={priority} onChange={(e) => setPriority(e.target.value)}><option>LOW</option><option>MEDIUM</option><option>HIGH</option><option>CRITICAL</option></select></Field>
        </div>
        <Field label="Description"><textarea rows={2} value={desc} onChange={(e) => setDesc(e.target.value)} /></Field>
        <button className="primary" style={{ marginTop: '0.5rem' }} disabled={desc.length < 3 || asset.status !== 'ACTIVE'} onClick={() => void openWo()}>Open work order</button>
      </Card>
      <Card title="Transfer (facility manager)">
        <div className="row">
          <select value={toSite} onChange={(e) => setToSite(e.target.value)} style={{ flex: 1 }}><option value="">Destination site…</option>{sites.filter((s) => s.code !== asset.locationCode).map((s) => <option key={s.id} value={s.code}>{s.code}</option>)}</select>
          <button disabled={!toSite} onClick={() => void syncManager.enqueue('asset', 'transfer', { assetId: asset.id, toLocation: toSite })}>Transfer</button>
        </div>
      </Card>
      {wos.length > 0 && (
        <Card title="Work order history">
          <ul className="list">{wos.map((w) => <li key={w.id}><span>{w.woNo ?? 'new'} · {w.kind} · {w.description}</span><span className={`tag ${w.status === 'DONE' ? 'tag-ok' : 'tag-warn'}`}>{w.status}</span></li>)}</ul>
        </Card>
      )}
    </>
  );
}
