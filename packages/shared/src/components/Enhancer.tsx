import { useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { DEFAULT_ENHANCE, enhanceImage, type EnhanceOptions } from '../imageEnhance';
import { Modal, useToast } from './ui';

const LABELS: Record<keyof EnhanceOptions, string> = { whiteBackground: 'خلفية بيضاء', improve: 'تحسين الألوان والحدة', upscale: 'رفع الدقة', square: 'قص وتوسيط (مربع)' };

/** Before/after photo enhancer. Calls the (replaceable) enhanceImage pipeline and returns the chosen result. */
export function EnhanceModal({ src, onApply, onClose }: { src: string; onApply: (url: string) => void; onClose: () => void }) {
  const [opt, setOpt] = useState<EnhanceOptions>(DEFAULT_ENHANCE);
  const [out, setOut] = useState('');
  const [busy, setBusy] = useState(true);
  const [view, setView] = useState<'after' | 'before'>('after');
  const toast = useToast();
  const run = useRef(0);
  useEffect(() => {
    const id = ++run.current; setBusy(true);
    const t = setTimeout(() => enhanceImage(src, opt).then((u) => { if (id === run.current) { setOut(u); setBusy(false); } }).catch(() => { if (id === run.current) { setBusy(false); toast('تعذّر تحسين الصورة', 'bad'); } }), 30);
    return () => clearTimeout(t);
  }, [src, opt]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = view === 'before' || !out ? src : out;
  return (
    <Modal title="تحسين الصورة" onClose={onClose} wide>
      <div style={{ position: 'relative', background: '#fff', borderRadius: 16, border: '1px solid var(--border)', overflow: 'hidden', aspectRatio: '1', maxHeight: 420, margin: '0 auto' }}>
        <img src={shown} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
        {busy && <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', background: 'rgba(255,255,255,.7)', color: '#333', fontWeight: 700 }}>جارٍ المعالجة…</div>}
      </div>
      <div className="row" style={{ justifyContent: 'center', margin: '10px 0' }}>
        <button className={`chip ${view === 'before' ? 'on' : ''}`} onClick={() => setView('before')}>قبل</button>
        <button className={`chip ${view === 'after' ? 'on' : ''}`} onClick={() => setView('after')}>بعد</button>
      </div>
      <div className="pill-row" style={{ marginBottom: 10 }}>
        {(Object.keys(LABELS) as (keyof EnhanceOptions)[]).map((k) => <label key={k} className="chip row" style={{ gap: 6 }}><input type="checkbox" checked={opt[k]} onChange={(e) => setOpt({ ...opt, [k]: e.target.checked })} />{LABELS[k]}</label>)}
      </div>
      <p className="hint">يعمل داخل المتصفح بدون إنترنت. أفضل نتيجة مع صور مصوّرة على سطح سادة وإضاءة جيدة. إن لم تعجبك الخلفية ألغِ «خلفية بيضاء».</p>
      <button className="btn block" disabled={busy || !out} onClick={() => { onApply(out); onClose(); }}><Sparkles size={18} />اعتماد الصورة المحسّنة</button>
    </Modal>
  );
}
