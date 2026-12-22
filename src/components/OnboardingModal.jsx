import React, { useState } from 'react';
import { Building2, Globe, Sparkles, ArrowRight, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { slugify } from '../utils/bookingUtils';

const CATEGORIES = [
  'Salon & Spa',
  'Dental Clinic',
  'Consultant',
  'Tutor & Coaching',
  'Medical Practice',
  'Fitness Studio',
];

export default function OnboardingModal() {
  const { completeOnboarding, session } = useAuth();
  const { showToast } = useToast();

  const [businessName, setBusinessName] = useState('');
  const [category, setCategory] = useState('Salon & Spa');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [location, setLocation] = useState('');
  const [tagline, setTagline] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleNameChange = (val) => {
    setBusinessName(val);
    if (!slugTouched) {
      setSlug(slugify(val));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (businessName.trim().length < 2) {
      setError('Please enter your business name.');
      return;
    }
    const finalSlug = slugify(slug || businessName);
    if (finalSlug.length < 3) {
      setError('Booking URL slug must be at least 3 characters.');
      return;
    }

    setSubmitting(true);
    const res = await completeOnboarding({
      business_name: businessName,
      category,
      slug: finalSlug,
      location,
      tagline,
    });
    setSubmitting(false);

    if (res?.error) {
      setError(res.error);
      return;
    }

    showToast({
      title: 'Workspace ready!',
      description: `Your public booking page /book/${finalSlug} is live.`,
      variant: 'success',
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#181310]/65 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="animate-fade-up w-full max-w-lg bg-white rounded-2xl border border-[#e6ddd0] shadow-2xl overflow-hidden my-8">
        <div className="bg-gradient-to-r from-[#181310] via-[#2b1f1a] to-[#b8643c] px-6 py-5 text-white">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15 text-xs font-medium mb-2.5">
            <Sparkles className="w-3.5 h-3.5 text-[#f3d2a2]" />
            Step 1 of 1 — Studio Setup
          </div>
          <h2 className="text-xl font-display font-bold">Configure your SmartBook workspace</h2>
          <p className="text-[#e6dcd1] text-sm mt-1">
            Signed in as{' '}
            <span className="font-medium text-white">
              {session?.username || session?.email}
            </span>
            . Let’s generate your public booking link.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[#3d332c] uppercase tracking-wider mb-1.5">
              Business Name *
            </label>
            <div className="relative">
              <Building2 className="w-4 h-4 text-[#8c7e73] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                required
                minLength={2}
                maxLength={100}
                value={businessName}
                onChange={(e) => handleNameChange(e.target.value)}
                placeholder="e.g. Atelier Noir Hair & Spa"
                className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-[#e6ddd0] text-sm focus:outline-none focus:ring-2 focus:ring-[#b8643c]/30 focus:border-[#b8643c] transition-all"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#3d332c] uppercase tracking-wider mb-1.5">
                Category *
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e6ddd0] text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#b8643c]/30 focus:border-[#b8643c]"
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#3d332c] uppercase tracking-wider mb-1.5">
                Location / Mode
              </label>
              <input
                type="text"
                maxLength={120}
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Downtown Studio or Remote"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#e6ddd0] text-sm focus:outline-none focus:ring-2 focus:ring-[#b8643c]/30 focus:border-[#b8643c]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#3d332c] uppercase tracking-wider mb-1.5">
              Unique Public Booking URL *
            </label>
            <div className="flex items-center rounded-xl border border-[#e6ddd0] bg-[#faf7f2] overflow-hidden focus-within:ring-2 focus-within:ring-[#b8643c]/30 focus-within:border-[#b8643c]">
              <span className="pl-3.5 pr-1 text-xs font-mono text-[#62564d] flex items-center gap-1.5 shrink-0">
                <Globe className="w-3.5 h-3.5 text-[#b8643c]" />
                /book/
              </span>
              <input
                type="text"
                required
                minLength={3}
                maxLength={64}
                pattern="[a-z0-9]+(-[a-z0-9]+)*"
                title="Lowercase letters, numbers, and single hyphens only"
                value={slug}
                onChange={(e) => {
                  setSlugTouched(true);
                  setSlug(slugify(e.target.value));
                }}
                placeholder="atelier-noir"
                className="w-full py-2.5 pr-3.5 bg-white text-sm font-mono text-[#181310] focus:outline-none"
              />
            </div>
            <p className="text-[11px] text-[#62564d] mt-1.5 flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              Clients will book directly at{' '}
              <span className="font-mono text-[#9a4e2b]">/book/{slug || 'your-slug'}</span>
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#3d332c] uppercase tracking-wider mb-1.5">
              Short Tagline (Optional)
            </label>
            <input
              type="text"
              maxLength={200}
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              placeholder="Precision cuts, botanical color & instant online booking."
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#e6ddd0] text-sm focus:outline-none focus:ring-2 focus:ring-[#b8643c]/30 focus:border-[#b8643c]"
            />
          </div>

          <div className="pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-gradient-to-r from-[#b8643c] to-[#d99b52] hover:from-[#9a4e2b] hover:to-[#b8643c] disabled:opacity-60 text-white font-semibold text-sm shadow-md shadow-[#b8643c]/20 transition-all cursor-pointer"
            >
              {submitting ? 'Provisioning Workspace...' : 'Launch My Business Portal'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
