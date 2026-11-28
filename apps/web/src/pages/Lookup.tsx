import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { formatMinor } from '@assetreg/shared';
import { Card, Empty, Stat } from '../components/ui';
import { db } from '../db/local';

export function Lookup() {
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [miss, setMiss] = useState(false);
  const assets = useLiveQuery(() => db.assets.orderBy('tag').toArray(), [], []);
  const today = new Date().toISOString().slice(0, 10);
  const active = assets.filter((a) => a.status !== 'DISPOSED');
  const visible = active.filter((a) => !q || `${a.tag} ${a.description}`.toUpperCase().includes(q.toUpperCase()));

  const go = async (e: FormEvent) => {
    e.preventDefault();
    const a = await db.assets.where('tag').equals(q.trim().toUpperCase()).first();
    if (a) nav(`/assets/${a.id}`);
    else setMiss(true);
  };

  return (
    <>
      <Card title="Scan or search a tag">
        <form onSubmit={go}><input value={q} onChange={(e) => (setQ(e.target.value), setMiss(false))} placeholder="AST-00001" autoFocus autoCapitalize="characters" /></form>
        {miss && <p className="error">No asset with tag {q} on this device.</p>}
      </Card>
      <div className="grid">
        <Stat label="Assets here" value={active.length} />
        <Stat label="Net book value" value={formatMinor(active.reduce((a, x) => a + x.nbv, 0), 'USD')} />
        <Stat label="PM overdue" value={active.filter((a) => a.nextPmDate && a.nextPmDate < today).length} tone="warn" />
        <Stat label="Missing" value={active.filter((a) => a.status === 'MISSING').length} tone="danger" />
      </div>
      <Card>
        {visible.length === 0 && <Empty>No assets synced for your site(s).</Empty>}
        <ul className="list">
          {visible.map((a) => (
            <li key={a.id}>
              <div>
                <Link to={`/assets/${a.id}`}><strong>{a.tag}</strong></Link> · {a.description}
                <p className="muted">{a.locationCode} · {a.custodianCode} {a.nextPmDate && a.nextPmDate < today && <span className="tag tag-warn">PM due {a.nextPmDate}</span>} {a.status === 'MISSING' && <span className="tag tag-danger">MISSING</span>}</p>
              </div>
              <strong>{formatMinor(a.nbv, a.currency)}</strong>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
