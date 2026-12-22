import React from 'react';
import {
  X,
  Check,
  Sparkles,
  MessageSquareText,
  BarChart3,
  Bot,
  Crown,
  BellRing,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export default function UpgradeModal({ open, onClose }) {
  const { currentBusiness } = useAuth();
  const { showToast } = useToast();

  if (!open) return null;

  const isPremium = currentBusiness?.subscription_tier === 'premium';

  const handleUpgrade = () => {
    showToast({
      title: 'Coming soon',
      description: 'Payments and plan upgrades will be available soon.',
      variant: 'info',
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#181310]/65 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="animate-fade-up w-full max-w-3xl bg-white rounded-3xl border border-[#e6ddd0] shadow-2xl overflow-hidden my-8">
        <div className="flex items-center justify-between px-6 py-5 border-b border-[#f0e8dc]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#b8643c] to-[#d99b52] flex items-center justify-center text-white shadow-sm">
              <Crown className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-display font-bold text-[#181310]">
                SmartBook Plans
              </h2>
              <p className="text-xs text-[#62564d]">
                Scale from solo bookings to automated AI salon operations
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-[#8c7e73] hover:text-[#181310] hover:bg-[#f3ece1] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Free Tier */}
          <div className="rounded-2xl border border-[#e6ddd0] p-5 flex flex-col justify-between bg-[#faf7f2]">
            <div>
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-[#3d332c]">Starter (Free)</span>
                {!isPremium && (
                  <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#efe7da] text-[#5c3d2e]">
                    Current Plan
                  </span>
                )}
              </div>
              <div className="mt-3 flex items-baseline gap-1">
                <span className="text-3xl font-display font-extrabold text-[#181310]">$0</span>
                <span className="text-xs text-[#62564d]">/ month</span>
              </div>
              <p className="text-xs text-[#62564d] mt-2">
                Everything a solo salon, clinic, or consultant needs to replace manual registers.
              </p>

              <ul className="mt-5 space-y-2.5 text-sm text-[#3d332c]">
                {[
                  'Public booking page (/book/:slug)',
                  'Up to 100 appointments / month',
                  'Atomic double-booking prevention',
                  'Automatic customer approval emails',
                  'Customer CRM & service catalog',
                ].map((item) => (
                  <li key={item} className="flex items-center gap-2.5">
                    <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span className="text-xs">{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="mt-6 w-full py-2.5 rounded-xl border border-[#e6ddd0] bg-white text-[#3d332c] text-xs font-semibold hover:bg-[#f3ece1] transition-colors"
            >
              {isPremium ? 'Keep Current Pro Plan' : 'Continue on Free'}
            </button>
          </div>

          {/* Premium Tier */}
          <div className="relative rounded-2xl border-2 border-[#b8643c] p-5 flex flex-col justify-between bg-gradient-to-b from-[#faf0e6] to-white shadow-lg shadow-[#b8643c]/10">
            <span className="absolute -top-3 right-5 inline-flex items-center gap-1 px-3 py-0.5 rounded-full bg-gradient-to-r from-[#b8643c] to-[#d99b52] text-white text-[11px] font-semibold shadow-sm">
              <Sparkles className="w-3 h-3" />
              Most Popular
            </span>

            <div>
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-[#181310]">SmartBook Pro</span>
                {isPremium && (
                  <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700">
                    Active
                  </span>
                )}
              </div>
              <div className="mt-3 flex items-baseline gap-1">
                <span className="text-3xl font-display font-extrabold text-[#181310]">$29</span>
                <span className="text-xs text-[#62564d]">/ month</span>
              </div>
              <p className="text-xs text-[#62564d] mt-2">
                Cut no-shows by 68% with multi-channel reminders and AI receptionist automation.
              </p>

              <ul className="mt-5 space-y-2.5 text-sm text-[#181310]">
                <li className="flex items-center gap-2.5">
                  <BellRing className="w-4 h-4 text-[#b8643c] shrink-0" />
                  <span className="text-xs font-medium">
                    Automated SMS & WhatsApp Reminders (Twilio)
                  </span>
                </li>
                <li className="flex items-center gap-2.5">
                  <BarChart3 className="w-4 h-4 text-[#b8643c] shrink-0" />
                  <span className="text-xs font-medium">
                    Advanced Revenue & No-Show Analytics
                  </span>
                </li>
                <li className="flex items-center gap-2.5">
                  <Bot className="w-4 h-4 text-[#9a4e2b] shrink-0" />
                  <span className="text-xs font-medium">
                    AI Virtual Salon Receptionist (24/7 Q&A + Booking)
                  </span>
                </li>
                <li className="flex items-center gap-2.5">
                  <MessageSquareText className="w-4 h-4 text-[#b8643c] shrink-0" />
                  <span className="text-xs font-medium">
                    Unlimited bookings & custom domain branding
                  </span>
                </li>
              </ul>
            </div>

            <button
              type="button"
              disabled
              onClick={handleUpgrade}
              className={`mt-6 w-full py-2.5 rounded-xl text-xs font-semibold transition-all ${
                isPremium
                  ? 'bg-emerald-600 text-white cursor-default'
                  : 'bg-[#e6ddd0] text-[#7a6d62] cursor-not-allowed'
              }`}
            >
              {isPremium ? 'Pro Features Unlocked' : 'Coming soon'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
