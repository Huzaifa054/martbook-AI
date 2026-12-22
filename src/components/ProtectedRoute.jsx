import React from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { Loader2, ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import OnboardingModal from './OnboardingModal';

export default function ProtectedRoute({ children, allowedRoles = null }) {
  const { isAuthenticated, needsOnboarding, authInitializing, session } = useAuth();
  const location = useLocation();

  if (authInitializing) {
    return (
      <div className="min-h-screen bg-[#faf7f2] flex flex-col items-center justify-center gap-3 text-[#62564d]">
        <Loader2 className="w-7 h-7 text-[#b8643c] animate-spin" />
        <p className="text-xs font-medium">Verifying business owner authorization...</p>
      </div>
    );
  }

  // 401 Unauthorized — redirect to login immediately
  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location, reason: 'unauthorized' }} replace />;
  }

  // 403 Forbidden — role guard check (uses server/app_metadata role, never user_metadata)
  if (Array.isArray(allowedRoles) && allowedRoles.length > 0) {
    const currentRole = session?.role || 'user';
    if (!allowedRoles.includes(currentRole)) {
      return (
        <div className="min-h-screen bg-[#faf7f2] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-3xl border border-rose-200 shadow-lg p-8 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <div>
              <p className="text-xs font-mono font-bold text-rose-600 uppercase tracking-wider">
                HTTP 403 Forbidden
              </p>
              <h1 className="text-xl font-display font-bold text-[#181310] mt-1">
                Access Denied
              </h1>
              <p className="text-xs text-[#62564d] mt-2 leading-relaxed">
                Your account role (<span className="font-mono font-semibold">{currentRole}</span>)
                does not have permission to access this restricted page.
              </p>
            </div>
            <Link
              to="/dashboard"
              className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-[#181310] hover:bg-[#2a201b] text-white text-xs font-semibold transition-colors"
            >
              Return to Dashboard
            </Link>
          </div>
        </div>
      );
    }
  }

  return (
    <>
      {needsOnboarding && <OnboardingModal />}
      {children}
    </>
  );
}
