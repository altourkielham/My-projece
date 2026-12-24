import { useEffect, useRef, useState } from 'react';
import { Send } from 'lucide-react';
import { api, useQuery } from '../client';
import { fmtTime } from '../utils';
import { useAction } from './ui';

/** Support conversation. `path` = GET list / POST {text}. */
export function Chat({ path, me }: { path: string; me: 'admin' | 'restaurant' | 'customer' }) {
  const q = useQuery<{ messages: { id: string; from: string; fromName: string; text: string; at: number }[] }>(path, { on: ['support.'] }); const [text, setText] = useState(''); const { run, busy } = useAction(); const end = useRef<HTMLDivElement>(null);
  const msgs = q.data?.messages ?? [];
  useEffect(() => { end.current?.parentElement?.scrollTo({ top: 1e6 }); }, [msgs.length]);
  const send = async () => { const t = text.trim(); if (!t) return; if (await run(() => api('POST', path, { text: t }))) { setText(''); q.refetch(); } };
  return (
    <div className="col">
      <div className="col" style={{ minHeight: 160, maxHeight: 340, overflowY: 'auto' }}>
        {!msgs.length && <div className="muted center small">{q.loading ? 'جارٍ التحميل…' : 'لا توجد رسائل بعد'}</div>}
        {msgs.map((m) => <div key={m.id} className={`msg ${m.from === me ? 'me' : ''}`}><div>{m.text}</div><div className="small" style={{ opacity: .7 }}>{m.fromName} • {fmtTime(m.at)}</div></div>)}
        <div ref={end} />
      </div>
      <div className="row"><input className="input" value={text} maxLength={500} placeholder="اكتب رسالتك…" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} /><button className="btn" disabled={busy} onClick={send} aria-label="إرسال"><Send size={18} /></button></div>
    </div>
  );
}
