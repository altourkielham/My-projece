import { createHash } from 'node:crypto';
import { all, get, nextCounter, onRollback, run } from './db.ts';
import { json, now, redact } from './util.ts';

export interface Actor { id: string | null; name: string; role: string; ip?: string }
let lastHash: string | null = null;
const GENESIS = 'GENESIS';

const hashRow = (prev: string, r: { ref: string; at: number; actor_id: string | null; action: string; entity: string; entity_id: string; before: string | null; after: string | null; result: string }) =>
  createHash('sha256').update([prev, r.ref, r.at, r.actor_id ?? '', r.action, r.entity, r.entity_id, r.before ?? '', r.after ?? '', r.result].join('|')).digest('hex');

export function resetAuditState() { lastHash = null; }
onRollback(resetAuditState);

/** Appends one tamper-evident record. Secrets are redacted. Never throws into the caller's flow. */
export function audit(actor: Actor, a: { action: string; entity?: string; entityId?: string; partnerId?: string | null; before?: unknown; after?: unknown; result?: 'ok' | 'denied' | 'error'; detail?: string }) {
  try {
    if (lastHash === null) lastHash = get<{ hash: string }>('SELECT hash FROM audit_log ORDER BY seq DESC LIMIT 1')?.hash ?? GENESIS;
    const ref = `AUD-${String(nextCounter('audit')).padStart(8, '0')}`;
    const at = now();
    const before = a.before === undefined ? null : JSON.stringify(redact(a.before));
    const after = a.after === undefined ? null : JSON.stringify(redact(a.after));
    const row = { ref, at, actor_id: actor.id, action: a.action, entity: a.entity ?? '', entity_id: a.entityId ?? '', before, after, result: a.result ?? 'ok' };
    const hash = hashRow(lastHash, row);
    run(`INSERT INTO audit_log (ref, at, actor_id, actor_name, actor_role, action, entity, entity_id, partner_id, before, after, result, detail, ip, prev_hash, hash)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, ref, at, actor.id, actor.name, actor.role, a.action, row.entity, row.entity_id, a.partnerId ?? null, before, after, row.result, a.detail ?? '', actor.ip ?? '', lastHash, hash);
    lastHash = hash;
    return ref;
  } catch (e) { console.error('audit failed', e); lastHash = null; return ''; }
}

/** Re-computes the chain; returns the first broken sequence number (tampering) or null. */
export function verifyAuditChain(limit = 1_000_000): { ok: boolean; checked: number; brokenAt: number | null } {
  let prev = GENESIS; let n = 0;
  for (const r of all<any>('SELECT * FROM audit_log ORDER BY seq LIMIT ?', limit)) {
    n++;
    if (r.prev_hash !== prev || hashRow(prev, r) !== r.hash) return { ok: false, checked: n, brokenAt: r.seq };
    prev = r.hash;
  }
  return { ok: true, checked: n, brokenAt: null };
}

export const parseAudit = (r: any) => ({ seq: r.seq, ref: r.ref, at: r.at, actorId: r.actor_id, actorName: r.actor_name, actorRole: r.actor_role, action: r.action, entity: r.entity, entityId: r.entity_id, partnerId: r.partner_id, before: json(r.before, null), after: json(r.after, null), result: r.result, detail: r.detail, ip: r.ip });
