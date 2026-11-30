import { Navigate, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@shared/components/ui';
import { Splash } from '@shared/components/Splash';
import Login from '@shared/Login';
import { useAppBoot } from '@shared/theme';
import CustomerLayout from './pages/CustomerLayout';
import Home from './pages/Home';
import { Restaurants, Favorites, Offers, SearchPage } from './pages/Lists';
import RestaurantPage from './pages/RestaurantPage';
import CartPage from './pages/CartPage';
import { OrdersPage, OrderDetail } from './pages/Orders';
import { NotificationsPage, ProfilePage, SupportPage } from './pages/Account';

/** Customer app: browse restaurants, order, track orders. */
export default function App() {
  const t = useAppBoot();
  return (
    <ToastProvider>
      <Splash tagline="اطلب من أفضل المطاعم" />
      <Routes>
        <Route path="login" element={<Login role="customer" register guest />} />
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
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </ToastProvider>
  );
}
