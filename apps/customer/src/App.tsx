import { Navigate, Route, Routes } from 'react-router-dom';
import { ConnectionBar, ErrorBoundary, ToastProvider } from '@shared/components/ui';
import { PrivacyPage } from '@shared/components/Privacy';
import { Splash } from '@shared/components/Splash';
import Login from '@shared/Login';
import { usePush } from '@shared/push';
import { useAppBoot } from '@shared/theme';
import CustomerLayout from './pages/CustomerLayout';
import Home from './pages/Home';
import { Favorites, Offers, PartnersPage, SearchPage, SectionPage } from './pages/Lists';
import PartnerPage from './pages/PartnerPage';
import CartPage from './pages/CartPage';
import { OrderDetail, OrdersPage } from './pages/Orders';
import { NotificationsPage, ProfilePage, SupportPage } from './pages/Account';
import { OutboxRunner } from './components/Outbox';
import RewardsPage from './pages/Rewards';
import { InviteRunner } from './invite';

/** Customer app: browse, order and track. */
export default function App() {
  const t = useAppBoot(); usePush();
  return (
    <ErrorBoundary><ToastProvider>
      <ConnectionBar /><Splash tagline="اطلب أي شيء" /><OutboxRunner /><InviteRunner />
      <Routes>
        <Route path="login" element={<Login app="customer" subtitle="سجّل دخولك لإتمام الطلبات ومتابعتها" />} />
        <Route element={<CustomerLayout theme={t} />}>
          <Route index element={<Home />} /><Route path="restaurants" element={<PartnersPage />} /><Route path="section/:id" element={<SectionPage />} /><Route path="search" element={<SearchPage />} /><Route path="favorites" element={<Favorites />} /><Route path="offers" element={<Offers />} /><Route path="rewards" element={<RewardsPage />} />
          <Route path="r/:id" element={<PartnerPage />} /><Route path="cart" element={<CartPage />} /><Route path="orders" element={<OrdersPage />} /><Route path="orders/:id" element={<OrderDetail />} />
          <Route path="notifications" element={<NotificationsPage />} /><Route path="profile" element={<ProfilePage theme={t} />} /><Route path="support" element={<SupportPage />} /><Route path="privacy" element={<PrivacyPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </ToastProvider></ErrorBoundary>
  );
}
