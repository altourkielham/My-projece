import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { A } from '@shared/store';
import CustomerApp from '../../customer/src/App';
import RestaurantApp from '../../restaurant/src/App';
import AdminApp from '../../admin/src/App';

const ROLES = { customer: { label: 'العميل', App: CustomerApp }, restaurant: { label: 'المطعم / المتجر', App: RestaurantApp }, admin: { label: 'المدير', App: AdminApp } } as const;
type Role = keyof typeof ROLES;

/**
 * Test lab: the three real apps in ONE page so they share the same local database.
 * This lets one person add partners as admin, order as a customer and accept as a partner.
 * Only for testing; production deploys the three apps separately on a shared server.
 */
export default function App() {
  const [role, setRole] = useState<Role>('customer');
  const [open, setOpen] = useState(false);
  const Active = ROLES[role].App;
  const go = (r: Role) => { if (r !== role) { A.logout(); setRole(r); } setOpen(false); };
  return (
    <>
      <MemoryRouter key={role}><Active /></MemoryRouter>
      <div style={{ position: 'fixed', left: 0, top: '42%', zIndex: 5000, direction: 'rtl' }}>
        {open ? (
          <div className="card col" style={{ padding: 10, gap: 6, borderRadius: '0 16px 16px 0', width: 150 }}>
            <b className="small">تبديل التطبيق</b>
            {(Object.keys(ROLES) as Role[]).map((r) => <button key={r} className={`btn sm ${r === role ? '' : 'ghost'}`} onClick={() => go(r)}>{ROLES[r].label}</button>)}
            <button className="btn sm line" onClick={() => setOpen(false)}>إغلاق</button>
          </div>
        ) : (
          <button className="btn sm dark" style={{ borderRadius: '0 12px 12px 0', padding: '10px 8px', opacity: .85 }} onClick={() => setOpen(true)} aria-label="تبديل التطبيق">⇄</button>
        )}
      </div>
    </>
  );
}
