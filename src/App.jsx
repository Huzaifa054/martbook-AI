import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import ProtectedRoute from './components/ProtectedRoute';
import BusinessLayout from './layouts/BusinessLayout';
import LandingPage from './pages/LandingPage';
import AuthPage from './pages/AuthPage';
import DashboardOverview from './pages/dashboard/DashboardOverview';
import ServicesPage from './pages/dashboard/ServicesPage';
import AvailabilityPage from './pages/dashboard/AvailabilityPage';
import CustomersPage from './pages/dashboard/CustomersPage';
import PublicBookingPage from './pages/PublicBookingPage';
import AdminAuditPage from './pages/AdminAuditPage';

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            {/* Public Marketing & Multi-Tenant Booking Routes */}
            <Route path="/" element={<LandingPage />} />
            <Route path="/login" element={<AuthPage defaultMode="login" />} />
            <Route path="/signup" element={<AuthPage defaultMode="signup" />} />
            <Route path="/book/:slug" element={<PublicBookingPage />} />

            {/* Protected Business Portal */}
            <Route
              path="/dashboard"
              element={
                <ProtectedRoute>
                  <BusinessLayout />
                </ProtectedRoute>
              }
            >
              <Route index element={<DashboardOverview />} />
              <Route path="services" element={<ServicesPage />} />
              <Route path="availability" element={<AvailabilityPage />} />
              <Route path="customers" element={<CustomersPage />} />
            </Route>

            {/* Restricted Admin Console (RBAC — returns 403 Forbidden screen for non-admins) */}
            <Route
              path="/admin"
              element={
                <ProtectedRoute allowedRoles={['admin']}>
                  <AdminAuditPage />
                </ProtectedRoute>
              }
            />

            {/* Fallback */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  );
}
