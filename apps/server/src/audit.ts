import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { config } from './config.ts';
import { all, get, nextCounter, onRollback, run } from './db.ts';
import { json, now, redact } from './util.ts';

export interface Actor { id: string | null; name: string; role: string; ip?: string }
let lastHash: string | null = null;
const GENESIS = 'GENESIS';

const V1 = ['ref', 'at', 'actor_id', 'action', 'entity', 'entity_id', 'before', 'after', 'result'];
const V2 = [...V1, 'actor_name', 'actor_role', 'partner_id', 'detail', 'ip'];
/** Covers every column. Rows written before this rule keep their old, shorter form ("v2:" marks the new one). */
const hashRow = (prev: string, r: Record<string, any>, v2 = true) => (v2 ? 'v2:' : '') + createHash('sha256').update(v2 ? JSON.stringify([prev, ...V2.map((k) => r[k] ?? null)]) : [prev, ...V1.map((k) => r[k] ?? '')].join('|')).digest('hex');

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
    const row = { ref, at, actor_id: actor.id, actor_name: actor.name, actor_role: actor.role, action: a.action, entity: a.entity ?? '', entity_id: a.entityId ?? '', partner_id: a.partnerId ?? null, before, after, result: a.result ?? 'ok', detail: a.detail ?? '', ip: actor.ip ?? '' };
    const hash = hashRow(lastHash, row);
    run(`INSERT INTO audit_log (ref, at, actor_id, actor_name, actor_role, action, entity, entity_id, partner_id, before, after, result, detail, ip, prev_hash, hash)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, ref, at, row.actor_id, row.actor_name, row.actor_role, row.action, row.entity, row.entity_id, row.partner_id, before, after, row.result, row.detail, row.ip, lastHash, hash);
    lastHash = hash;
    return ref;
  } catch (e) { console.error('audit failed', e); lastHash = null; return ''; }
}

/** Re-computes the chain and compares it with the fingerprints kept outside the database; returns the first broken sequence number (tampering) or null. */
export function verifyAuditChain(limit = 1_000_000): { ok: boolean; checked: number; brokenAt: number | null; anchors: number } {
  const marks = anchors(); let prev = GENESIS; let n = 0; let sawV2 = false; const broken = (at: number) => ({ ok: false, checked: n, brokenAt: at, anchors: marks.size }); let last = 0;
  for (const r of all<any>('SELECT * FROM audit_log ORDER BY seq LIMIT ?', limit)) {
    n++; const v2 = String(r.hash).startsWith('v2:'); if (sawV2 && !v2) return broken(r.seq); sawV2 = v2; last = r.seq;
    if (r.prev_hash !== prev || hashRow(prev, r, v2) !== r.hash || (marks.has(r.seq) && marks.get(r.seq) !== r.hash)) return broken(r.seq);
    prev = r.hash;
  }
  if (n < limit) for (const seq of marks.keys()) if (seq > last) return broken(last + 1); // the newest records were removed
  return { ok: true, checked: n, brokenAt: null, anchors: marks.size };
}

// ---------- fingerprints outside the database: whoever rewrites the whole chain inside it still cannot match them ----------
const anchorFile = () => `${config.dbPath}.audit-anchors`;
function anchors() {
  const m = new Map<number, string>(); let text = ''; try { text = readFileSync(anchorFile(), 'utf8'); } catch { return m; }
  for (const line of text.split('\n')) { const a = json<any>(line, null); if (!a?.seq && a?.seq !== 0) continue; if (a.restored) for (const k of m.keys()) if (k > a.seq) m.delete(k); if (a.hash) m.set(a.seq, a.hash); } // a restored backup legitimately ends earlier
  return m;
}
/** Appends the current fingerprint (start-up, every 5 minutes, before each backup, shutdown). Skipped when the stored ones no longer match, so evidence is never overwritten. */
export function anchorAudit(restored = false) {
  try {
    const r = get<any>('SELECT seq, hash FROM audit_log ORDER BY seq DESC LIMIT 1'); if (!r && !restored) return; const marks = anchors(); const top = Math.max(0, ...marks.keys()); if (!restored && marks.get(r.seq) === r.hash) return;
    if (!restored && top && get<any>('SELECT hash FROM audit_log WHERE seq = ?', top)?.hash !== marks.get(top)) { console.error('[audit] السجل لا يطابق البصمة المحفوظة خارج القاعدة: راجع «سلامة السجل»'); return; }
    appendFileSync(anchorFile(), JSON.stringify({ at: now(), seq: r?.seq ?? 0, hash: r?.hash ?? '', ...(restored ? { restored: true } : {}) }) + '\n');
  } catch (e) { console.error('audit anchor failed', e); }
}

export const parseAudit = (r: any) => ({ seq: r.seq, ref: r.ref, at: r.at, actorId: r.actor_id, actorName: r.actor_name, actorRole: r.actor_role, action: r.action, entity: r.entity, entityId: r.entity_id, partnerId: r.partner_id, before: json(r.before, null), after: json(r.after, null), result: r.result, detail: r.detail, ip: r.ip });
