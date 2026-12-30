import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { useUser } from '@shared/client';
import { ConnectionBar, Empty, ErrorBoundary, ToastProvider } from '@shared/components/ui';
import { NoticesPage } from '@shared/components/Notices';
import Login from '@shared/Login';
import { usePush } from '@shared/push';
import { useAppBoot } from '@shared/theme';
import AdminLayout from './pages/AdminLayout';
import { AuditPage, MonitorPage, StatsPage } from './pages/Monitor';
import { OrderPage, OrdersPage } from './pages/Orders';
import { PartnerPage, PartnersPage } from './pages/Partners';
import { ProductsPage } from './pages/Products';
import { AdminsPage, CustomerPage, CustomersPage, DriverPage, DriversPage } from './pages/People';
import { LayoutPage } from './pages/HomeLayout';
import { ComplaintsPage, FinancePage, MessagesPage, NotifyPage, OffersPage, SecurityPage, SettingsPage } from './pages/Platform';
import { RewardsPage } from './pages/Rewards';
import { AccountsPage, PhonesPage } from './pages/Accounts';
import { DeskGate } from './Desk';
import { useCan } from './perms';

function Guard() { const u = useUser(); const loc = useLocation(); return u?.role === 'admin' ? <Outlet /> : <Navigate to={`/login?next=${encodeURIComponent(loc.pathname)}`} replace />; }
function P({ k, children }: { k: string[]; children: React.ReactNode }) { return useCan()(...k) ? <>{children}</> : <Empty text="ليست لديك صلاحية لهذه الصفحة" />; }

export default function App() {
  const t = useAppBoot(' — الإدارة'); usePush(); const p = (k: string, el: React.ReactNode) => <P k={k.split(' ')}>{el}</P>;
  return (
    <ErrorBoundary><ToastProvider><ConnectionBar /><DeskGate>
      <Routes>
        <Route path="login" element={<Login app="admin" subtitle="لوحة المدير" />} />
        <Route element={<Guard />}><Route element={<AdminLayout theme={t} />}>
          <Route index element={<StatsPage />} /><Route path="monitor" element={p('orders stats audit', <MonitorPage />)} /><Route path="orders" element={p('orders', <OrdersPage />)} /><Route path="orders/:id" element={p('orders', <OrderPage />)} />
          <Route path="partners" element={p('stores products', <PartnersPage />)} /><Route path="partners/:id" element={p('stores products', <PartnerPage />)} /><Route path="products" element={p('products', <ProductsPage />)} />
          <Route path="drivers" element={p('drivers', <DriversPage />)} /><Route path="drivers/:id" element={p('drivers', <DriverPage />)} /><Route path="customers" element={p('customers', <CustomersPage />)} /><Route path="customers/:id" element={p('customers', <CustomerPage />)} />
          <Route path="accounts" element={p('stores drivers customers add_admins', <AccountsPage />)} /><Route path="phones" element={<PhonesPage />} /><Route path="layout" element={p('layouts', <LayoutPage />)} /><Route path="offers" element={p('offers', <OffersPage />)} /><Route path="rewards" element={p('offers', <RewardsPage />)} /><Route path="finance" element={p('stats', <FinancePage />)} />
          <Route path="notify" element={p('customers stores offers', <NotifyPage />)} /><Route path="complaints" element={p('customers', <ComplaintsPage />)} /><Route path="messages" element={p('customers stores', <MessagesPage />)} />
          <Route path="admins" element={p('add_admins', <AdminsPage />)} /><Route path="audit" element={p('audit', <AuditPage />)} /><Route path="settings" element={p('settings', <SettingsPage />)} /><Route path="security" element={<SecurityPage />} /><Route path="notifications" element={<NoticesPage />} />
        </Route></Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </DeskGate></ToastProvider></ErrorBoundary>
  );
}
