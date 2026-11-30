import { useState } from 'react';
import { Send } from 'lucide-react';
import { A, useDB } from '../store';
import { fmtTime } from '../utils';

export function Chat({ thread, me }: { thread: string; me: 'admin' | 'restaurant' | 'customer' }) {
  const db = useDB();
  const [text, setText] = useState('');
  const msgs = db.messages.filter((m) => m.thread === thread);
  const send = () => { if (!text.trim()) return; A.sendMessage(thread, me, text.trim()); setText(''); };
  return (
    <div className="col">
      <div className="col" style={{ minHeight: 160, maxHeight: 340, overflowY: 'auto' }}>
        {msgs.length === 0 && <div className="muted center small">لا توجد رسائل بعد</div>}
        {msgs.map((m) => <div key={m.id} className={`msg ${m.from === me ? 'me' : ''}`}><div>{m.text}</div><div className="small" style={{ opacity: .7 }}>{fmtTime(m.at)}</div></div>)}
      </div>
      <div className="row"><input className="input" value={text} placeholder="اكتب رسالتك…" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} /><button className="btn" onClick={send} aria-label="إرسال"><Send size={18} /></button></div>
    </div>
  );
}
