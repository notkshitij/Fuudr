import { Suspense } from 'react';
import { Routes, Route, Navigate, useParams } from 'react-router-dom';
import { Home } from './pages/Home/Home';
import { SuperAdminRoute } from './pages/AdminFuudr/components/SuperAdminRoute';
import ScrollToTop from './components/ScrollToTop';
import './App.css';

import { PartnerRoute } from './pages/Partner/components/PartnerRoute';

// Synchronous imports to allow proper static HTML pre-rendering
import SignIn from './pages/Partner/SignIn';
import SignUp from './pages/Partner/SignUp';
import ProfileSetup from './pages/Partner/ProfileSetup';
import DashboardLayout from './pages/Partner/Dashboard/DashboardLayout';
import AdminFuudrLayout from './pages/AdminFuudr/AdminFuudrLayout';
import AdminFuudr from './pages/AdminFuudr/AdminFuudr';
import AdminStatistics from './pages/AdminFuudr/AdminStatistics';
import AdminSettings from './pages/AdminFuudr/AdminSettings';
import VideoApprovals from './pages/AdminFuudr/VideoApprovals';
import CreatorDrops from './pages/AdminFuudr/CreatorDrops';
import CreatorEarnings from './pages/AdminFuudr/CreatorEarnings';
import CatalogSuggestions from './pages/AdminFuudr/CatalogSuggestions';
import AdminOffers from './pages/AdminFuudr/AdminOffers';
import RazorpayTransactions from './pages/AdminFuudr/RazorpayTransactions';
import OrdersList from './pages/AdminFuudr/OrdersList';
import ManageOrder from './pages/AdminFuudr/ManageOrder';
import RestaurantsList from './pages/AdminFuudr/RestaurantsList';
import RestaurantDetails from './pages/AdminFuudr/RestaurantDetails';
import RestaurantLayout from './pages/AdminFuudr/RestaurantLayout';
import RestaurantOrders from './pages/AdminFuudr/RestaurantOrders';
import RestaurantMenuItems from './pages/AdminFuudr/RestaurantMenuItems';
import RestaurantTeam from './pages/AdminFuudr/RestaurantTeam';
import RestaurantAdminSettings from './pages/AdminFuudr/RestaurantAdminSettingsPage';
import Privacy from './pages/Privacy/Privacy';
import TermsOfService from './pages/TermsOfService/TermsOfService';
import DeleteAccount from './pages/DeleteAccount/DeleteAccount';
import Share from './pages/Share/Share';
import DishVideoSubmission from './pages/DishVideoSubmission/DishVideoSubmission';
import { NotFound } from './pages/NotFound/NotFound';

function LegacyRestaurantRedirect() {
  const { id } = useParams();
  return <Navigate to={id ? `/adminfuudr/restaurants/${id}` : '/adminfuudr/restaurants'} replace />;
}

// A premium Brutalist-styled fallback loader that matches the application's design language
function PageLoader() {
  return (
    <div className="flex items-center justify-center min-h-[80vh] bg-[var(--bg-light)] font-[var(--sans)] text-[var(--fg)]">
      <div className="flex flex-col items-center gap-5 p-8 border-[3px] border-black rounded-2xl shadow-[6px_6px_0px_rgba(0,0,0,1)] bg-white">
        <div className="w-10 h-10 rounded-full border-4 border-gray-200 border-t-[var(--acc)] animate-spin" />
        <span className="font-[var(--xl)] text-lg uppercase tracking-wider text-black">Loading Fuudr...</span>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <>
      <ScrollToTop />
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/" element={<Home />} />

          {/* Legal */}
          <Route path="/privacy" element={<Privacy />} />
          <Route path="/terms" element={<TermsOfService />} />
          <Route path="/terms-of-service" element={<TermsOfService />} />
          <Route path="/delete-account" element={<DeleteAccount />} />
          <Route path="/share/*" element={<Share />} />
          <Route path="/dish-video" element={<DishVideoSubmission />} />


          {/* Super Admin — password protected */}
          <Route path="/adminfuudr" element={
            <SuperAdminRoute>
              <AdminFuudrLayout />
            </SuperAdminRoute>
          }>
            <Route index element={<AdminFuudr />} />
            <Route path="statistics" element={<AdminStatistics />} />
            <Route path="offers" element={<AdminOffers />} />
            <Route path="video-approvals" element={<VideoApprovals />} />
            <Route path="creator-drops" element={<CreatorDrops />} />
            <Route path="creator-earnings" element={<CreatorEarnings />} />
            <Route path="catalog-suggestions" element={<CatalogSuggestions />} />
            <Route path="settings" element={<AdminSettings />} />
            <Route path="orders" element={<OrdersList />} />
            <Route path="razorpay-transactions" element={<RazorpayTransactions />} />
            <Route path="orders/:id" element={<ManageOrder />} />
            <Route path="restaurants" element={<RestaurantsList />} />
          </Route>

          <Route path="/adminfuudr/restaurants/:id" element={
            <SuperAdminRoute>
              <RestaurantLayout />
            </SuperAdminRoute>
          }>
            <Route index element={<RestaurantDetails />} />
            <Route path="orders" element={<RestaurantOrders />} />
            <Route path="menu" element={<RestaurantMenuItems />} />
            <Route path="team" element={<RestaurantTeam />} />
            <Route path="offers" element={<AdminOffers />} />
            <Route path="settings" element={<RestaurantAdminSettings />} />
          </Route>

          {/* Legacy redirects */}
          <Route path="/restaurants" element={<Navigate to="/adminfuudr/restaurants" replace />} />
          <Route path="/restaurants/:id" element={<LegacyRestaurantRedirect />} />
          <Route path="/restaurants/:id/*" element={<LegacyRestaurantRedirect />} />

          {/* Partner Portal Routes */}
          <Route path="/partner" element={<SignIn />} />
          <Route path="/partner/signup" element={<SignUp />} />
          <Route path="/partner/setup-profile" element={
            <PartnerRoute>
              <ProfileSetup />
            </PartnerRoute>
          } />
          <Route path="/partner/dashboard/*" element={
            <PartnerRoute>
              <DashboardLayout />
            </PartnerRoute>
          } />

          {/* 404 Catch-All */}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </>
  );
}

