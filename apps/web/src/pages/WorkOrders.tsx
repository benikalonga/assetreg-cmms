import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { toMinor } from '@assetreg/shared';
import { Card, Empty, Field, PendingTag } from '../components/ui';
import { db } from '../db/local';
import { syncManager } from '../sync/manager';

const RANK: Record<string, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

export function WorkOrders() {
  const open = useLiveQuery(async () => (await db.workOrders.where('status').equals('OPEN').toArray()).sort((a, b) => (RANK[a.priority] ?? 9) - (RANK[b.priority] ?? 9) || a.openedAt.localeCompare(b.openedAt)), [], []);
  const [active, setActive] = useState<string | null>(null);
  const [minutes, setMinutes] = useState('60');
  const [parts, setParts] = useState('0');
  const [notes, setNotes] = useState('');

  const complete = async (id: string) => {
    await db.workOrders.update(id, { status: 'DONE', _pending: 1 });
    await syncManager.enqueue('workorder', 'complete', { id, labourMinutes: Number(minutes), partsCost: toMinor(parts || '0', 'USD'), notes: notes || undefined, completedAt: new Date().toISOString() });
    setActive(null);
    setNotes('');
  };

  return (
    <Card title={`Open work orders (${open.length})`}>
      {open.length === 0 && <Empty>No open work orders at your site(s).</Empty>}
      <ul className="list">
        {open.map((w) => (
          <li key={w.id} style={{ flexDirection: 'column', alignItems: 'stretch' }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <span><strong>{w.woNo ?? 'new'} · {w.tag}</strong> <span className={`tag ${w.priority === 'CRITICAL' || w.priority === 'HIGH' ? 'tag-danger' : ''}`}>{w.priority}</span> <PendingTag pending={w._pending} /></span>
              <button onClick={() => setActive(active === w.id ? null : w.id)}>Complete…</button>
            </div>
            <span className="muted">{w.kind} · {w.description} · opened {new Date(w.openedAt).toLocaleDateString()}</span>
            {active === w.id && (
              <div className="form" style={{ marginTop: '0.5rem' }}>
                <div className="grid">
                  <Field label="Labour (minutes)"><input type="number" min={0} value={minutes} onChange={(e) => setMinutes(e.target.value)} /></Field>
                  <Field label="Parts cost (USD)"><input inputMode="decimal" value={parts} onChange={(e) => setParts(e.target.value)} /></Field>
                </div>
                <Field label="Notes"><input value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
                <button className="primary" disabled={!!w._pending} onClick={() => void complete(w.id)}>Mark done</button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
