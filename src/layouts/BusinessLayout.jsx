import React, { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Briefcase,
  Clock,
  Users,
  Copy,
  ExternalLink,
  LogOut,
  Crown,
  Sparkles,
  Menu,
  X,
  RotateCcw,
} from 'lucide-react';
import BrandLogo from '../components/BrandLogo';
import UpgradeModal from '../components/UpgradeModal';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { getSafeHref, isValidSlug } from '../utils/security';

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Overview & Agenda', icon: LayoutDashboard, end: true },
  { to: '/dashboard/services', label: 'Services', icon: Briefcase },
  { to: '/dashboard/availability', label: 'Availability', icon: Clock },
  { to: '/dashboard/customers', label: 'Customers', icon: Users },
];

export default function BusinessLayout() {
  const { currentBusiness, signOut, resetDemoData, usingSupabase } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);

  const safeBookingSlug =
    currentBusiness && isValidSlug(currentBusiness.slug) ? currentBusiness.slug : null;
  const publicBookingPath = safeBookingSlug ? getSafeHref(`/book/${safeBookingSlug}`, '/') : '/';
  const publicBookingUrl = safeBookingSlug ? `${window.location.origin}${publicBookingPath}` : '';

  const handleCopyLink = async () => {
    if (!publicBookingUrl) return;
    try {
      await navigator.clipboard.writeText(publicBookingUrl);
      showToast({
        title: 'Booking link copied!',
        description: `${publicBookingPath} copied to clipboard.`,
        variant: 'success',
      });
    } catch {
      showToast({
        title: 'Copy failed',
        description: `Share ${publicBookingPath}`,
        variant: 'info',
      });
    }
  };

  const handleSignOut = async () => {
    await signOut();
    showToast({
      title: 'Signed out securely',
      description: 'Auth tokens and cached private data have been cleared.',
      variant: 'info',
    });
    navigate('/login', { replace: true });
  };

  const isPremium = currentBusiness?.subscription_tier === 'premium';

  const SidebarContent = () => (
    <div className="flex flex-col h-full">
      <div className="h-16 px-5 flex items-center justify-between border-b border-[#e6ddd0]">
        <Link to="/" className="focus:outline-none">
          <BrandLogo size="sm" />
        </Link>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-[#62564d] hover:bg-[#f3ece1]"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Active Business Card */}
      {currentBusiness && (
        <div className="p-4 border-b border-[#f0e8dc]">
          <div className="p-3.5 rounded-2xl bg-[#faf7f2] border border-[#e6ddd0]">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#181310] truncate">
                  {currentBusiness.business_name}
                </p>
                <p className="text-[11px] text-[#62564d] mt-0.5">{currentBusiness.category}</p>
              </div>
              <span
                className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide ${
                  isPremium
                    ? 'bg-amber-100 text-amber-800 border border-amber-200'
                    : 'bg-[#efe7da] text-[#5c3d2e]'
                }`}
              >
                {isPremium ? 'Pro' : 'Free'}
              </span>
            </div>

            <div className="mt-3 flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleCopyLink}
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg bg-white border border-[#e6ddd0] hover:border-[#b8643c] text-[11px] font-semibold text-[#3d332c] transition-colors cursor-pointer"
              >
                <Copy className="w-3 h-3 text-[#b8643c]" />
                Copy Link
              </button>
              <Link
                to={publicBookingPath}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center p-1.5 rounded-lg bg-[#b8643c] hover:bg-[#9a4e2b] text-white transition-colors"
                title="Open public booking page"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Navigation Links */}
      <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setMobileMenuOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                  isActive
                    ? 'bg-[#faf0e6] text-[#9a4e2b] font-semibold shadow-2xs border border-[#ead6c2]'
                    : 'text-[#62564d] hover:bg-[#f3ece1]/70 hover:text-[#181310]'
                }`
              }
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      {/* SaaS Upgrade Card */}
      <div className="p-4 space-y-3 border-t border-[#f0e8dc]">
        {!isPremium ? (
          <div className="rounded-2xl bg-gradient-to-br from-[#b8643c] to-[#d99b52] p-4 text-white shadow-md shadow-[#b8643c]/20">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#fff3e4]">
              <Sparkles className="w-3.5 h-3.5" />
              SmartBook Pro
            </div>
            <p className="text-xs font-medium mt-1 leading-relaxed text-white/95">
              Unlock SMS Reminders, Analytics & the AI Salon Receptionist.
            </p>
            <button
              type="button"
              onClick={() => setUpgradeOpen(true)}
              className="mt-3 w-full py-2 rounded-xl bg-white text-[#9a4e2b] hover:bg-[#faf7f2] text-xs font-bold transition-colors cursor-pointer"
            >
              Upgrade Plan
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setUpgradeOpen(true)}
            className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200/80 text-amber-900 text-xs font-semibold hover:bg-amber-100/70 transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <Crown className="w-4 h-4 text-amber-600" />
              Pro Plan Active
            </span>
            <span className="text-[11px] text-amber-700">View</span>
          </button>
        )}

        <div className="flex items-center gap-2">
          {!usingSupabase && (
            <button
              type="button"
              onClick={() => {
                resetDemoData();
                showToast({
                  title: 'Demo data restored',
                  description: 'Sample appointments, services & customers reset.',
                  variant: 'info',
                });
              }}
              className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl border border-[#e6ddd0] text-[#62564d] hover:bg-[#f3ece1] text-xs font-medium transition-colors cursor-pointer"
              title="Reset local demo data"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Demo
            </button>
          )}
          <button
            type="button"
            onClick={handleSignOut}
            className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl border border-[#e6ddd0] text-[#62564d] hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 text-xs font-medium transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#faf7f2] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-68 shrink-0 bg-white border-r border-[#e6ddd0] sticky top-0 h-screen">
        <SidebarContent />
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#181310]/55 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-50 w-72 max-w-[85vw] bg-white h-full shadow-2xl">
            <SidebarContent />
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Header */}
        <header className="sticky top-0 z-20 h-16 bg-white/85 backdrop-blur-xl border-b border-[#e6ddd0] px-4 sm:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-xl border border-[#e6ddd0] text-[#62564d] hover:bg-[#f3ece1]"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <p className="text-sm font-display font-bold text-[#181310] truncate">
                {currentBusiness?.business_name || 'Business Owner Portal'}
              </p>
              <p className="text-[11px] text-[#7a6d62] font-mono truncate">
                {currentBusiness ? `/book/${currentBusiness.slug}` : 'Onboarding pending'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span
              className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                usingSupabase
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-[#faf0e6] text-[#9a4e2b] border-[#e6ddd0]'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  usingSupabase ? 'bg-emerald-500' : 'bg-[#b8643c]'
                }`}
              />
              {usingSupabase ? 'PostgreSQL Live' : 'Demo Mode'}
            </span>
            {currentBusiness && (
              <Link
                to={`/book/${currentBusiness.slug}`}
                className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#faf0e6] hover:bg-[#f3e2cf] text-[#9a4e2b] text-xs font-semibold transition-colors"
              >
                Preview Public Page
                <ExternalLink className="w-3.5 h-3.5" />
              </Link>
            )}
            <button
              type="button"
              onClick={() => setUpgradeOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#181310] hover:bg-[#2b221d] text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              <Crown className="w-3.5 h-3.5 text-[#f3d2a2]" />
              {isPremium ? 'Pro Plan' : 'Go Pro'}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          <Outlet context={{ openUpgradeModal: () => setUpgradeOpen(true) }} />
        </main>
      </div>

      <UpgradeModal open={upgradeOpen} onClose={() => setUpgradeOpen(false)} />
    </div>
  );
}
