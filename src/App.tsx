import { useEffect } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { ToastProvider } from './components/ui';
import { useDB, useSessionUser } from './store';
import { inkFor, useTheme } from './theme';
import type { Role } from './types';
import Login from './pages/Login';
import CustomerLayout from './pages/customer/CustomerLayout';
import Home from './pages/customer/Home';
import { Restaurants, Favorites, Offers, SearchPage } from './pages/customer/Lists';
import RestaurantPage from './pages/customer/RestaurantPage';
import CartPage from './pages/customer/CartPage';
import { OrdersPage, OrderDetail } from './pages/customer/Orders';
import { NotificationsPage, ProfilePage, SupportPage } from './pages/customer/Account';
import OwnerLayout from './pages/owner/OwnerLayout';
import { OwnerDashboard, OwnerOrders } from './pages/owner/Orders';
import { OwnerProducts, OwnerCategories } from './pages/owner/Menu';
import { OwnerOffers, OwnerHours, OwnerSettings } from './pages/owner/Settings';
import { OwnerStats, OwnerFinance, OwnerSupport } from './pages/owner/Reports';
import AdminLayout from './pages/admin/AdminLayout';
import { AdminOverview, AdminOrders, AdminOrderDetail } from './pages/admin/Overview';
import { AdminRestaurants, AdminCustomers } from './pages/admin/Restaurants';
import { AdminFinance, AdminCommissions, AdminPaymentMethods } from './pages/admin/Finance';
import { AdminOffers, AdminNotifications, AdminComplaints, AdminAudit, AdminSettings, AdminMessages } from './pages/admin/Misc';

function Guard({ role, alsoAdmin }: { role: Role; alsoAdmin?: boolean }) {
  const u = useSessionUser();
  const loc = useLocation();
  if (!u) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname)}`} replace />;
  if (u.role !== role && !(alsoAdmin && u.role === 'admin')) return <Navigate to={u.role === 'admin' ? '/admin' : u.role === 'owner' ? '/owner' : '/'} replace />;
  return <Outlet />;
}

export default function App() {
  const { theme, toggle } = useTheme();
  const settings = useDB().settings;
  useEffect(() => {
    const r = document.documentElement.style;
    r.setProperty('--brand', settings.brandColor); r.setProperty('--brand-ink', inkFor(settings.brandColor));
    document.title = settings.platformName;
  }, [settings.brandColor, settings.platformName]);
  const t = { theme, toggle };
  return (
    <ToastProvider>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route element={<CustomerLayout theme={t} />}>
          <Route index element={<Home />} />
          <Route path="restaurants" element={<Restaurants />} />
          <Route path="search" element={<SearchPage />} />
          <Route path="favorites" element={<Favorites />} />
          <Route path="offers" element={<Offers />} />
          <Route path="r/:id" element={<RestaurantPage />} />
          <Route path="cart" element={<CartPage />} />
          <Route path="orders" element={<OrdersPage />} />
          <Route path="orders/:id" element={<OrderDetail />} />
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="profile" element={<ProfilePage theme={t} />} />
          <Route path="support" element={<SupportPage />} />
        </Route>
        <Route path="owner" element={<Guard role="owner" alsoAdmin />}>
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
        <Route path="admin" element={<Guard role="admin" />}>
          <Route element={<AdminLayout theme={t} />}>
            <Route index element={<AdminOverview />} />
            <Route path="restaurants" element={<AdminRestaurants />} />
            <Route path="customers" element={<AdminCustomers />} />
            <Route path="orders" element={<AdminOrders />} />
            <Route path="orders/:id" element={<AdminOrderDetail />} />
            <Route path="commissions" element={<AdminCommissions />} />
            <Route path="finance" element={<AdminFinance />} />
            <Route path="payment-methods" element={<AdminPaymentMethods />} />
            <Route path="offers" element={<AdminOffers />} />
            <Route path="notifications" element={<AdminNotifications />} />
            <Route path="complaints" element={<AdminComplaints />} />
            <Route path="messages" element={<AdminMessages />} />
            <Route path="audit" element={<AdminAudit />} />
            <Route path="settings" element={<AdminSettings />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </ToastProvider>
  );
}
