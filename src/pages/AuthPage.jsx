import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Lock,
  User,
  Sparkles,
  ShieldCheck,
  CheckCircle2,
  Eye,
  EyeOff,
} from 'lucide-react';
import BrandLogo from '../components/BrandLogo';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import salonHero from '../assets/salon-hero.jpg';
import smartBookLogo from '../assets/smartbook-logo.jpg';

export default function AuthPage({ defaultMode = 'login' }) {
  const [mode, setMode] = useState(defaultMode);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');

  const {
    signInWithUsername,
    signUpWithUsername,
    loading,
    isSupabaseConfigured,
    isUnsafeSupabaseKey,
  } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo = location.state?.from?.pathname || '/dashboard';

  useEffect(() => {
    setMode(defaultMode);
    setError('');
  }, [defaultMode]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const cleanUsername = username.trim().toLowerCase();
    if (cleanUsername.length < 3) {
      setError('Username must be at least 3 characters.');
      return;
    }
    if (password.length < 8 || password.length > 128) {
      setError('Password must be between 8 and 128 characters.');
      return;
    }

    if (mode === 'signup') {
      if (!/^[a-z0-9._-]{3,32}$/.test(cleanUsername)) {
        setError(
          'Username can only contain letters, numbers, dots, underscores, or hyphens (3–32 characters).'
        );
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }

      const res = await signUpWithUsername({ username: cleanUsername, password });
      if (res?.error) {
        setError(res.error);
        return;
      }

      showToast({
        title: 'Account Created',
        description: 'Complete your business profile to launch your SmartBook booking page.',
        variant: 'success',
      });
      navigate('/dashboard', { replace: true });
      return;
    }

    const res = await signInWithUsername({ username: cleanUsername, password });
    if (res?.error) {
      setError(res.error);
      return;
    }

    showToast({
      title: 'Welcome back',
      description: 'Signed in to your SmartBook portal.',
      variant: 'success',
    });
    navigate(redirectTo, { replace: true });
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-[#faf7f2]">
      {/* Left Showcase Panel */}
      <div className="hidden lg:flex lg:col-span-5 bg-[#121014] text-white p-10 flex-col justify-between relative overflow-hidden">
        <img
          src={salonHero}
          alt=""
          className="absolute inset-0 w-full h-full object-cover opacity-30"
        />
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'linear-gradient(160deg, rgba(15,23,42,0.92) 0%, rgba(24,19,16,0.82) 55%, rgba(15,23,42,0.95) 100%)',
          }}
        />

        <Link to="/" className="relative z-10 w-fit">
          <BrandLogo dark />
        </Link>

        <div className="relative z-10 space-y-6">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#38bdf8]/15 border border-[#38bdf8]/30 text-xs font-medium text-[#bae6fd]">
            <Sparkles className="w-3.5 h-3.5" />
            Protected Business Owner Portal
          </div>
          <h1 className="text-3xl font-display font-bold leading-tight text-white">
            Manage appointments, services, and{' '}
            <span className="font-editorial italic text-4xl text-[#f3d2a2]">
              portal access
            </span>{' '}
            from one workspace.
          </h1>
          <ul className="space-y-3 text-sm text-[#e2ddd6]">
            {[
              'Fast username & password portal access',
              'PostgreSQL atomic slot locking prevents concurrent double-bookings',
              'Row-Level Security isolates each business workspace cleanly',
            ].map((point) => (
              <li key={point} className="flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{point}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative z-10 flex items-center gap-2 text-xs text-[#cbd5e1]">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          Powered by Supabase Auth & PostgreSQL Row-Level Security
        </div>
      </div>

      {/* Right Auth Form */}
      <div className="lg:col-span-7 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md space-y-6 animate-fade-up">
          <div className="lg:hidden flex justify-center">
            <Link to="/">
              <BrandLogo />
            </Link>
          </div>

          <div className="bg-white rounded-3xl border border-[#e6ddd0] shadow-xl shadow-[#0f172a]/5 p-7 sm:p-8">
            <div className="flex justify-center mb-5">
              <img
                src={smartBookLogo}
                alt="SmartBook — Smart Booking Platform"
                className="h-16 w-16 rounded-2xl object-contain border border-[#e6ddd0] bg-white p-1 shadow-xs"
              />
            </div>

            <div className="flex p-1 rounded-xl bg-[#f3ece1] mb-6">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                }}
                className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                  mode === 'login'
                    ? 'bg-white text-[#181310] shadow-xs'
                    : 'text-[#62564d] hover:text-[#181310]'
                }`}
              >
                Portal Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setError('');
                }}
                className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                  mode === 'signup'
                    ? 'bg-white text-[#181310] shadow-xs'
                    : 'text-[#62564d] hover:text-[#181310]'
                }`}
              >
                Register Business
              </button>
            </div>

            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xl font-display font-bold text-[#181310]">
                {mode === 'login'
                  ? 'Portal Access Login'
                  : 'Create Business Portal'}
              </h2>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold border ${
                  isSupabaseConfigured
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}
              >
                {isSupabaseConfigured ? 'PostgreSQL Live' : 'Setup Required'}
              </span>
            </div>
            <p className="text-xs text-[#62564d] mt-1">
              {mode === 'login'
                ? 'Enter your username and password to access your business dashboard.'
                : 'Choose a username and password to register your SmartBook portal.'}
            </p>

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              {!isSupabaseConfigured && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-medium">
                  {isUnsafeSupabaseKey
                    ? 'Security error: a service_role or secret key was detected in your frontend environment. Replace it with your public Supabase publishable/anon key.'
                    : 'Supabase is not connected yet. Add valid VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY values to your .env file.'}
                </div>
              )}
              {error && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                  {error}
                </div>
              )}

              <div>
                <label
                  htmlFor="portal-username"
                  className="block text-xs font-semibold text-[#3d332c] mb-1.5"
                >
                  {mode === 'login' ? 'Username or Email' : 'Username'}
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-[#8c7e73] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="portal-username"
                    type="text"
                    required
                    minLength={3}
                    maxLength={mode === 'signup' ? 32 : 150}
                    pattern={mode === 'signup' ? '[a-zA-Z0-9._-]{3,32}' : undefined}
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="e.g. lumiere_owner"
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-[#e6ddd0] text-sm focus:outline-none focus:ring-2 focus:ring-[#2563eb]/25 focus:border-[#2563eb]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="portal-password"
                  className="block text-xs font-semibold text-[#3d332c] mb-1.5"
                >
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#8c7e73] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="portal-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    maxLength={128}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-[#e6ddd0] text-sm focus:outline-none focus:ring-2 focus:ring-[#2563eb]/25 focus:border-[#2563eb]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#8c7e73] hover:text-[#181310] cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {mode === 'signup' && (
                <div>
                  <label
                    htmlFor="portal-confirm-password"
                    className="block text-xs font-semibold text-[#3d332c] mb-1.5"
                  >
                    Confirm Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#8c7e73] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="portal-confirm-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter your password"
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-[#e6ddd0] text-sm focus:outline-none focus:ring-2 focus:ring-[#2563eb]/25 focus:border-[#2563eb]"
                    />
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={loading || !isSupabaseConfigured}
                className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-gradient-to-r from-[#1d4ed8] to-[#0891b2] hover:from-[#1e40af] hover:to-[#0e7490] disabled:opacity-60 text-white text-sm font-semibold shadow-md shadow-[#2563eb]/20 transition-all cursor-pointer"
              >
                {loading
                  ? mode === 'login'
                    ? 'Signing in...'
                    : 'Creating portal...'
                  : mode === 'login'
                  ? 'Sign In to Portal'
                  : 'Create Business Portal'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          </div>

          <p className="text-center text-xs text-[#62564d]">
            Want to book as a customer?{' '}
            <Link
              to="/book/lumiere-salon"
              className="font-semibold text-[#2563eb] hover:underline"
            >
              Visit Lumière Hair & Aesthetics Booking Page
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
