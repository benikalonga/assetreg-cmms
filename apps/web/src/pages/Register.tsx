import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { addMonths, assetRegisterSchema, formatMinor, toMinor } from '@assetreg/shared';
import { Card, Field } from '../components/ui';
import { db } from '../db/local';
import { useSession } from '../sync/session';
import { syncManager } from '../sync/manager';

export function RegisterPage() {
  const { roles } = useSession();
  const classes = useLiveQuery(() => db.assetClasses.toArray(), [], []);
  const sites = useLiveQuery(() => db.sites.toArray(), [], []);
  const runs = useLiveQuery(() => db.depreciationRuns.orderBy('id').reverse().toArray(), [], []);
  const [f, setF] = useState({ tag: 'AST-', description: '', classCode: '', cost: '', inServiceDate: new Date().toISOString().slice(0, 10), locationCode: '', custodianCode: 'CUSTODIAN_' });
  const [error, setError] = useState<string | null>(null);
  const nextPeriod = runs[0] ? addMonths(runs[0].period, 1) : new Date().toISOString().slice(0, 7);
  const isAccountant = roles.split(',').includes('ASSET_ACCOUNTANT');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    let cost = 0;
    try { cost = toMinor(f.cost, 'USD'); } catch { return setError('Invalid cost'); }
    const parsed = assetRegisterSchema.safeParse({ id: crypto.randomUUID(), ...f, cost });
    if (!parsed.success) return setError(parsed.error.issues.map((i) => i.message).join('; '));
    await syncManager.enqueue('asset', 'register', parsed.data);
    setF({ ...f, tag: 'AST-', description: '', cost: '' });
    setError(null);
  };

  if (!isAccountant) return <Card><p className="muted">Asset registration and depreciation require the ASSET_ACCOUNTANT role.</p></Card>;

  return (
    <>
      <Card title="Register a new asset">
        <form className="form" onSubmit={submit}>
          <div className="grid">
            <Field label="Tag"><input value={f.tag} onChange={(e) => setF({ ...f, tag: e.target.value.toUpperCase() })} required /></Field>
            <Field label="Class"><select value={f.classCode} onChange={(e) => setF({ ...f, classCode: e.target.value })} required><option value="">—</option>{classes.map((c) => <option key={c.id} value={c.code}>{c.name} ({c.method}, {c.usefulLifeMonths}m)</option>)}</select></Field>
            <Field label="Cost (USD)"><input inputMode="decimal" value={f.cost} onChange={(e) => setF({ ...f, cost: e.target.value })} required /></Field>
            <Field label="In service"><input type="date" value={f.inServiceDate} onChange={(e) => setF({ ...f, inServiceDate: e.target.value })} /></Field>
            <Field label="Site"><select value={f.locationCode} onChange={(e) => setF({ ...f, locationCode: e.target.value })} required><option value="">—</option>{sites.map((s) => <option key={s.id} value={s.code}>{s.code}</option>)}</select></Field>
            <Field label="Custodian code"><input value={f.custodianCode} onChange={(e) => setF({ ...f, custodianCode: e.target.value.toUpperCase() })} required /></Field>
          </div>
          <Field label="Description"><input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} required /></Field>
          {error && <p className="error">{error}</p>}
          <button className="primary">Register</button>
        </form>
      </Card>
      <Card title="Monthly depreciation">
        <p className="muted">Runs are posted strictly in sequence. Next period: <strong>{nextPeriod}</strong></p>
        <button className="primary" onClick={() => confirm(`Post depreciation for ${nextPeriod}?`) && void syncManager.enqueue('depreciation', 'run', { period: nextPeriod })}>Post {nextPeriod}</button>
        <ul className="list">{runs.map((r) => <li key={r.id}><span>{r.period} · {r.assetCount} assets</span><strong>{formatMinor(r.totalCharge, 'USD')}</strong></li>)}</ul>
      </Card>
    </>
  );
}
