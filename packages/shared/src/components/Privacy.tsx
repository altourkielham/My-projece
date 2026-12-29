import { useConfig, useQuery } from '../client';
import { QueryState } from './ui';

/** The privacy text, open to everybody: app stores ask for a public address. The owner can rewrite it from the platform settings. */
export function PrivacyPage() {
  const s = useConfig().settings; const q = useQuery<{ text: string; supportPhone: string; supportEmail: string }>('/api/privacy');
  return <div style={{ maxWidth: 680, margin: 'auto' }}><h2 style={{ marginBottom: 12 }}>الخصوصية في {s.platformName}</h2><QueryState q={q} />{q.data && <div className="card" style={{ whiteSpace: 'pre-wrap', lineHeight: 1.9 }}>{q.data.text}{(q.data.supportPhone || q.data.supportEmail) && `\n\nللتواصل: ${[q.data.supportPhone, q.data.supportEmail].filter(Boolean).join(' • ')}`}</div>}</div>;
}
