import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { reconcileAudit } from '@assetreg/shared';
import { Card, Empty, Stat } from '../components/ui';
import { db } from '../db/local';
import { useSession } from '../sync/session';
import { syncManager } from '../sync/manager';

export function AuditPage() {
  const { scope } = useSession();
  const site = scope.split(',')[0] ?? '';
  const audit = useLiveQuery(() => db.audits.where('locationCode').equals(site).filter((a) => a.status === 'IN_PROGRESS').first(), [site]);
  const lastClosed = useLiveQuery(async () => (await db.audits.where('locationCode').equals(site).filter((a) => a.status === 'CLOSED').toArray()).sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0], [site]);
  const assets = useLiveQuery(() => db.assets.toArray(), [], []);
  const [tag, setTag] = useState('');
  const expected = assets.filter((a) => a.locationCode === site && a.status !== 'DISPOSED').map((a) => a.tag);
  const registry = new Map(assets.map((a) => [a.tag, a.locationCode]));
  const live = audit ? reconcileAudit(expected, audit.scanned, registry) : null;

  const start = async () => {
    const id = crypto.randomUUID();
    const startedAt = new Date().toISOString();
    await db.transaction('rw', db.audits, db.outbox, async () => {
      await db.audits.put({ id, locationCode: site, status: 'IN_PROGRESS', startedAt, scanned: [], outcome: null, _pending: 1 });
      await syncManager.enqueue('audit', 'start', { id, locationCode: site, startedAt }, { table: 'audits', id });
    });
  };
  const scan = async (e: FormEvent) => {
    e.preventDefault();
    if (!audit || !tag) return;
    const t = tag.trim().toUpperCase();
    if (!audit.scanned.includes(t)) {
      await db.audits.update(audit.id, { scanned: [...audit.scanned, t], _pending: 1 });
      await syncManager.enqueue('audit', 'scan', { auditId: audit.id, tag: t, scannedAt: new Date().toISOString() });
    }
    setTag('');
  };

  return (
    <>
      {!audit && (
        <Card title={`Physical audit · ${site}`}>
          <p className="muted">{expected.length} assets are registered at this site.</p>
          <button className="primary" onClick={() => void start()}>Start audit</button>
        </Card>
      )}
      {audit && live && (
        <>
          <Card title={`Audit in progress · ${site}`}>
            <form onSubmit={scan}><input value={tag} onChange={(e) => setTag(e.target.value)} placeholder="Scan tag" autoFocus autoCapitalize="characters" /></form>
            <div className="grid" style={{ marginTop: '0.75rem' }}>
              <Stat label="Found" value={`${live.found.length} / ${expected.length}`} tone="ok" />
              <Stat label="Not yet seen" value={live.missing.length} tone="warn" />
              <Stat label="From other sites" value={live.misplaced.length} />
              <Stat label="Unknown tags" value={live.unknown.length} tone={live.unknown.length ? 'danger' : undefined} />
            </div>
            <button className="primary" style={{ marginTop: '0.75rem' }} onClick={() => confirm(`Close audit? ${live.missing.length} asset(s) will be flagged MISSING.`) && void syncManager.enqueue('audit', 'close', { auditId: audit.id })}>Close audit</button>
          </Card>
          <Card title="Still to find">
            {live.missing.length === 0 ? <Empty>Everything found.</Empty> : <p>{live.missing.join(', ')}</p>}
            {live.misplaced.length > 0 && <p className="muted">Misplaced: {live.misplaced.map((m) => `${m.tag} (registered ${m.registeredAt})`).join(', ')}</p>}
          </Card>
        </>
      )}
      {lastClosed?.outcome && (
        <Card title={`Last audit · ${new Date(lastClosed.startedAt).toLocaleDateString()}`}>
          <p className="muted">Found {lastClosed.outcome.found.length}, missing {lastClosed.outcome.missing.length}, misplaced {lastClosed.outcome.misplaced.length}, unknown {lastClosed.outcome.unknown.length}</p>
        </Card>
      )}
    </>
  );
}
