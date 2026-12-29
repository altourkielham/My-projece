import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { useUser } from '@shared/client';
import { ConnectionBar, ErrorBoundary, ToastProvider } from '@shared/components/ui';
import { NoticesPage } from '@shared/components/Notices';
import Login from '@shared/Login';
import { usePush } from '@shared/push';
import { useAppBoot } from '@shared/theme';
import OwnerLayout from './pages/OwnerLayout';
import { OwnerDashboard, OwnerOrders } from './pages/Orders';
import { OwnerCategories, OwnerFinance, OwnerHours, OwnerOffers, OwnerProducts, OwnerSecurity, OwnerSettings, OwnerStats, OwnerSupport } from './pages/Pages';
import Studio from './pages/Studio';

function Guard() { const u = useUser(); const loc = useLocation(); return u?.role === 'owner' ? <Outlet /> : <Navigate to={`/login?next=${encodeURIComponent(loc.pathname)}`} replace />; }
/** Partner app: one app for every business type. */
export default function App() {
  const t = useAppBoot(' للشركاء'); usePush();
  return (
    <ErrorBoundary><ToastProvider><ConnectionBar />
      <Routes>
        <Route path="login" element={<Login app="partner" subtitle="دخول الشركاء: مطاعم، صيدليات، متاجر" />} />
        <Route element={<Guard />}><Route element={<OwnerLayout theme={t} />}>
          <Route index element={<OwnerDashboard />} /><Route path="orders" element={<OwnerOrders />} /><Route path="products" element={<OwnerProducts />} /><Route path="categories" element={<OwnerCategories />} /><Route path="studio" element={<Studio />} /><Route path="offers" element={<OwnerOffers />} />
          <Route path="hours" element={<OwnerHours />} /><Route path="settings" element={<OwnerSettings />} /><Route path="stats" element={<OwnerStats />} /><Route path="finance" element={<OwnerFinance />} /><Route path="support" element={<OwnerSupport />} /><Route path="notifications" element={<NoticesPage />} /><Route path="security" element={<OwnerSecurity />} />
        </Route></Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </ToastProvider></ErrorBoundary>
  );
}
