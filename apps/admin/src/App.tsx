import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { ToastProvider } from '@shared/components/ui';
import Login from '@shared/Login';
import { useSessionUser } from '@shared/store';
import { useAppBoot } from '@shared/theme';
import { AdminAds } from './pages/Ads';
import { AdminStaff } from './pages/Staff';
import AdminLayout from './pages/AdminLayout';
import { AdminOverview, AdminOrders, AdminOrderDetail } from './pages/Overview';
import { AdminRestaurants, AdminCustomers } from './pages/Restaurants';
import { AdminFinance, AdminCommissions, AdminPaymentMethods } from './pages/Finance';
import { AdminOffers, AdminNotifications, AdminComplaints, AdminAudit, AdminSettings, AdminMessages } from './pages/Misc';

function Guard() {
  const u = useSessionUser();
  const loc = useLocation();
  if (!u || u.role !== 'admin') return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname)}`} replace />;
  return <Outlet />;
}

/** Super-admin app: full control of the platform. */
export default function App() {
  const t = useAppBoot(' — الإدارة');
  return (
    <ToastProvider>
      <Routes>
        <Route path="login" element={<Login role="admin" subtitle="دخول المدير العام" demo={[{ label: 'المدير العام', phone: '0900000000', pass: 'admin123' }]} />} />
        <Route element={<Guard />}>
          <Route element={<AdminLayout theme={t} />}>
            <Route index element={<AdminOverview />} />
            <Route path="restaurants" element={<AdminRestaurants />} />
            <Route path="customers" element={<AdminCustomers />} />
            <Route path="orders" element={<AdminOrders />} />
            <Route path="orders/:id" element={<AdminOrderDetail />} />
            <Route path="commissions" element={<AdminCommissions />} />
            <Route path="finance" element={<AdminFinance />} />
            <Route path="payment-methods" element={<AdminPaymentMethods />} />
            <Route path="ads" element={<AdminAds />} />
            <Route path="offers" element={<AdminOffers />} />
            <Route path="notifications" element={<AdminNotifications />} />
            <Route path="complaints" element={<AdminComplaints />} />
            <Route path="messages" element={<AdminMessages />} />
            <Route path="staff" element={<AdminStaff />} />
            <Route path="audit" element={<AdminAudit />} />
            <Route path="settings" element={<AdminSettings />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </ToastProvider>
  );
}
