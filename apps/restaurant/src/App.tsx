import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { ToastProvider } from '@shared/components/ui';
import { Splash } from '@shared/components/Splash';
import Login from '@shared/Login';
import { useSessionUser } from '@shared/store';
import { useAppBoot } from '@shared/theme';
import OwnerLayout from './pages/OwnerLayout';
import { OwnerDashboard, OwnerOrders } from './pages/Orders';
import { OwnerProducts, OwnerCategories } from './pages/Menu';
import { OwnerOffers, OwnerHours, OwnerSettings } from './pages/Settings';
import { OwnerStats, OwnerFinance, OwnerSupport } from './pages/Reports';

function Guard() {
  const u = useSessionUser();
  const loc = useLocation();
  if (!u || u.role !== 'owner') return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname)}`} replace />;
  return <Outlet />;
}

/** Restaurant app: orders with alerts, menu, offers, hours, reports, statement. */
export default function App() {
  const t = useAppBoot(' — المطعم');
  return (
    <ToastProvider>
      <Splash tagline="لوحة تحكم المطعم" />
      <Routes>
        <Route path="login" element={<Login role="owner" subtitle="دخول أصحاب المطاعم" demo={[{ label: 'مايسترو بيتزا', phone: '0911111111', pass: 'owner123' }]} />} />
        <Route element={<Guard />}>
          <Route element={<OwnerLayout theme={t} />}>
            <Route index element={<OwnerDashboard />} />
            <Route path="orders" element={<OwnerOrders />} />
            <Route path="products" element={<OwnerProducts />} />
            <Route path="categories" element={<OwnerCategories />} />
            <Route path="offers" element={<OwnerOffers />} />
            <Route path="hours" element={<OwnerHours />} />
            <Route path="stats" element={<OwnerStats />} />
            <Route path="finance" element={<OwnerFinance />} />
            <Route path="support" element={<OwnerSupport />} />
            <Route path="settings" element={<OwnerSettings />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </ToastProvider>
  );
}
