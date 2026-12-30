import { Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';
/** A password field whose content can be looked at: typed wrong is the usual reason for "not correct". */
export function PassInput({ id = 'password', value, onChange, auto = 'new-password', min = 8 }: { id?: string; value: string; onChange: (v: string) => void; auto?: string; min?: number }) {
  const [show, setShow] = useState(false);
  return <span className="pass-box"><input id={id} className="input" type={show ? 'text' : 'password'} dir="ltr" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete={auto} value={value} onChange={(e) => onChange(e.target.value)} minLength={min} required /><button type="button" className="pass-eye" aria-label={show ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'} aria-pressed={show} onClick={() => setShow(!show)}>{show ? <EyeOff size={20} /> : <Eye size={20} />}</button></span>;
}
