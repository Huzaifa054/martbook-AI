import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { INITIAL_SEED } from '../data/mockSeed';
import {
  apiRequest,
  isApiServerConfigured,
  registerUnauthorizedHandler,
  setStoredToken,
} from '../lib/apiClient';
import {
  isDemoEnabled,
  isProductionConfigurationError,
  isSupabaseConfigured,
  isTurnstileConfigured,
  isUnsafeSupabaseKey,
  supabase,
} from '../lib/supabaseClient';
import {
  calculateAvailableSlots,
  getLocalISODate,
  minutesToTime,
  sanitizeText,
  slugify,
  timeToMinutes,
  validateEmail,
  validatePhone,
} from '../utils/bookingUtils';
import { clearAllPrivateStorage } from '../utils/security';

const AuthContext = createContext(null);

const STORAGE_DB_KEY = 'smartbook_ai_db_v1';
const STORAGE_SESSION_KEY = 'smartbook_ai_session_v1';

function loadDB() {
  try {
    const raw = localStorage.getItem(STORAGE_DB_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // Fallback to seed
  }
  return INITIAL_SEED;
}

function loadDemoSession() {
  try {
    const raw = localStorage.getItem(STORAGE_SESSION_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // Ignore read failure
  }
  return null;
}

function normalizeTime(t = '09:00') {
  return String(t).slice(0, 5);
}

function getConfigurationErrorMessage() {
  if (isUnsafeSupabaseKey) {
    return 'Security configuration error: never use a Supabase service_role or secret key in the frontend. Use your public anon/publishable key in .env.';
  }
  return 'Supabase is not configured. Add valid VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY values to your .env file.';
}

function normalizeUsername(raw = '') {
  return String(raw).trim().toLowerCase();
}

function isValidUsername(username) {
  return /^[a-z0-9._-]{3,32}$/.test(username);
}

function toInternalAuthEmail(usernameOrEmail) {
  const clean = normalizeUsername(usernameOrEmail);
  if (clean.includes('@')) return clean;
  return `${clean}@accounts.smartbook.app`;
}

function formatSupabaseAuthError(error, mode = 'signin') {
  const msg = String(error?.message || '').trim();
  const lower = msg.toLowerCase();

  if (lower.includes('failed to fetch') || lower.includes('network')) {
    return 'Unable to reach Supabase. Check VITE_SUPABASE_URL and your internet connection.';
  }
  if (lower.includes('invalid api key') || lower.includes('apikey')) {
    return 'Invalid Supabase publishable/anon key. Check VITE_SUPABASE_ANON_KEY in your .env file.';
  }
  if (lower.includes('invalid login credentials')) {
    return 'Incorrect username or password.';
  }
  if (lower.includes('email not confirmed')) {
    return "Account confirmation is still enabled in Supabase Auth. Turn OFF 'Confirm email' in Supabase Dashboard → Authentication → Providers → Email so username + password accounts work directly.";
  }
  if (lower.includes('rate limit')) {
    return "Email rate limit exceeded because 'Confirm email' is still enabled in Supabase Auth. Turn OFF 'Confirm email' in Supabase Dashboard → Authentication → Providers → Email so signups activate immediately without sending emails.";
  }
  if (lower.includes('user already registered') || lower.includes('already exists')) {
    return 'This username is already taken. Please sign in or choose a different username.';
  }
  if (lower.includes('password should be at least') || lower.includes('weak password')) {
    return 'Password must be at least 8 characters.';
  }
  if (lower.includes('signup is disabled') || lower.includes('signups not allowed')) {
    return 'New account signups are disabled in Supabase Auth settings.';
  }

  return msg || (mode === 'signup' ? 'Unable to create account.' : 'Unable to sign in.');
}

const PORTAL_AUTH_KEY = 'smartbook_portal_authorized_v1';

export function AuthProvider({ children }) {
  // Local Demo Store (only used when VITE_ENABLE_DEMO=true)
  const [db, setDb] = useState(loadDB);
  const [demoSession, setDemoSession] = useState(isDemoEnabled ? loadDemoSession : null);

  // Live Supabase Auth + Tenant State
  const [supaUser, setSupaUser] = useState(null);
  const [portalAuthorized, setPortalAuthorized] = useState(() => {
    try {
      return typeof window !== 'undefined' && window.sessionStorage.getItem(PORTAL_AUTH_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [authInitializing, setAuthInitializing] = useState(isSupabaseConfigured);
  const [supaBusiness, setSupaBusiness] = useState(null);
  const [supaServices, setSupaServices] = useState([]);
  const [supaSchedules, setSupaSchedules] = useState([]);
  const [supaCustomers, setSupaCustomers] = useState([]);
  const [supaAppointments, setSupaAppointments] = useState([]);
  const [loading, setLoading] = useState(false);
  const activeUserIdRef = useRef(null);

  const unlockPortal = useCallback(() => {
    setPortalAuthorized(true);
    try {
      window.sessionStorage.setItem(PORTAL_AUTH_KEY, 'true');
    } catch {
      // Ignore storage error
    }
  }, []);

  const lockPortal = useCallback(() => {
    setPortalAuthorized(false);
    try {
      window.sessionStorage.removeItem(PORTAL_AUTH_KEY);
    } catch {
      // Ignore storage error
    }
  }, []);

  const usingSupabase = isSupabaseConfigured && !demoSession;

  // Persist local demo state only when explicitly enabled
  useEffect(() => {
    if (!isDemoEnabled) {
      setDemoSession(null);
      localStorage.removeItem(STORAGE_SESSION_KEY);
      return;
    }
    try {
      localStorage.setItem(STORAGE_DB_KEY, JSON.stringify(db));
    } catch {
      // Ignore quota errors
    }
  }, [db]);

  useEffect(() => {
    try {
      if (demoSession) {
        localStorage.setItem(STORAGE_SESSION_KEY, JSON.stringify(demoSession));
      } else {
        localStorage.removeItem(STORAGE_SESSION_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }, [demoSession]);

  // Fetch RLS-isolated tenant data for authenticated Supabase owner
  const fetchSupabaseTenantData = useCallback(async (userId) => {
    if (!supabase || !userId) return;
    setLoading(true);
    try {
      const { data: biz, error: bizErr } = await supabase
        .from('businesses')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (bizErr) throw bizErr;
      setSupaBusiness(biz || null);

      if (!biz) {
        setSupaServices([]);
        setSupaSchedules([]);
        setSupaCustomers([]);
        setSupaAppointments([]);
        return;
      }

      const [srvRes, schedRes, custRes, apptRes] = await Promise.all([
        supabase
          .from('services')
          .select('*')
          .eq('business_id', userId)
          .order('created_at', { ascending: false }),
        supabase
          .from('availability_schedules')
          .select('*')
          .eq('business_id', userId)
          .order('day_of_week', { ascending: true }),
        supabase
          .from('customers')
          .select('*')
          .eq('business_id', userId)
          .order('created_at', { ascending: false }),
        supabase
          .from('appointments')
          .select('*')
          .eq('business_id', userId)
          .order('appointment_date', { ascending: true }),
      ]);

      setSupaServices(srvRes.data || []);
      setSupaSchedules(
        (schedRes.data || []).map((s) => ({
          ...s,
          start_time: normalizeTime(s.start_time),
          end_time: normalizeTime(s.end_time),
        }))
      );
      setSupaCustomers(custRes.data || []);
      setSupaAppointments(
        (apptRes.data || []).map((a) => ({
          ...a,
          id: a.id,
          display_id: a.reference_code || a.id.slice(0, 8),
          start_time: normalizeTime(a.start_time),
          end_time: normalizeTime(a.end_time),
        }))
      );
    } catch (err) {
      console.error('Failed to load tenant workspace data:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  // Subscribe to Supabase Auth state changes & restore persisted session
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setAuthInitializing(false);
      return;
    }

    let mounted = true;
    supabase.auth
      .getSession()
      .then(async ({ data: { session } }) => {
        if (!mounted) return;
        const user = session?.user ?? null;
        activeUserIdRef.current = user?.id ?? null;
        setSupaUser(user);
        if (user) {
          await fetchSupabaseTenantData(user.id);
        }
      })
      .finally(() => {
        if (mounted) setAuthInitializing(false);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      const user = session?.user ?? null;
      const previousUserId = activeUserIdRef.current;
      activeUserIdRef.current = user?.id ?? null;
      setSupaUser(user);

      if (!user || event === 'SIGNED_OUT') {
        lockPortal();
        setSupaBusiness(null);
        setSupaServices([]);
        setSupaSchedules([]);
        setSupaCustomers([]);
        setSupaAppointments([]);
        return;
      }

      if (user.id !== previousUserId || event === 'SIGNED_IN') {
        fetchSupabaseTenantData(user.id);
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [fetchSupabaseTenantData]);

  // Unified Auth & Tenant Views
  const session = useMemo(() => {
    if (demoSession) return { ...demoSession, role: demoSession.role || 'user' };
    if (isSupabaseConfigured && supaUser) {
      // Display name only (never used for authorization decisions).
      const derivedUsername =
        supaUser.user_metadata?.username ||
        (supaUser.email ? supaUser.email.split('@')[0] : 'owner');
      // RBAC role comes strictly from server-controlled app_metadata (never user_metadata).
      const serverRole = supaUser.app_metadata?.role || 'user';
      return {
        userId: supaUser.id,
        username: derivedUsername,
        email: supaUser.email,
        businessId: supaBusiness?.id || null,
        role: serverRole,
      };
    }
    return null;
  }, [demoSession, supaUser, supaBusiness]);

  const currentBusiness = useMemo(() => {
    if (demoSession) {
      return db.businesses.find((b) => b.id === demoSession.businessId) || null;
    }
    if (isSupabaseConfigured) return supaBusiness;
    return null;
  }, [demoSession, db.businesses, supaBusiness]);

  const needsOnboarding = Boolean(session && !authInitializing && !loading && !currentBusiness);

  const signInDemo = useCallback(
    (businessId = 'biz-brightsmile') => {
      if (!isDemoEnabled) return { error: 'Demo mode is disabled.' };
      const biz = db.businesses.find((b) => b.id === businessId) || db.businesses[0];
      if (!biz) return { error: 'Demo business not found.' };
      setDemoSession({
        userId: biz.id,
        username: biz.owner_email?.split('@')[0] || 'owner',
        email: biz.owner_email,
        businessId: biz.id,
      });
      return {};
    },
    [db.businesses]
  );

  // Sign in with Username (or Email) + Password
  const signInWithUsername = useCallback(
    async ({ username, password }) => {
      const identifier = normalizeUsername(username);
      if (!identifier || (identifier.includes('@') ? !validateEmail(identifier) : !isValidUsername(identifier))) {
        return { error: 'Enter a valid username (3+ characters) or email address.' };
      }
      if (!password || password.length < 8) {
        return { error: 'Password must be at least 8 characters.' };
      }
      if (!isSupabaseConfigured || !supabase) {
        return { error: getConfigurationErrorMessage() };
      }

      setLoading(true);
      try {
        setDemoSession(null);
        const authEmail = toInternalAuthEmail(identifier);
        const { data, error } = await supabase.auth.signInWithPassword({
          email: authEmail,
          password,
        });
        if (error) {
          return { error: formatSupabaseAuthError(error, 'signin') };
        }
        if (!data?.session || !data?.user) {
          return { error: 'Sign in succeeded, but no active session was returned by Supabase.' };
        }

        activeUserIdRef.current = data.user.id;
        setSupaUser(data.user);
        unlockPortal();
        await fetchSupabaseTenantData(data.user.id);
        return { user: data.user, session: data.session };
      } catch (err) {
        return { error: formatSupabaseAuthError(err, 'signin') };
      } finally {
        setLoading(false);
      }
    },
    [fetchSupabaseTenantData, unlockPortal]
  );

  // Register new business owner with Username + Password (no OTP required)
  const signUpWithUsername = useCallback(
    async ({ username, password }) => {
      const cleanUsername = normalizeUsername(username);
      if (!isValidUsername(cleanUsername)) {
        return {
          error: 'Username must be 3–32 characters using letters, numbers, dots, underscores, or hyphens.',
        };
      }
      if (!password || password.length < 8) {
        return { error: 'Password must be at least 8 characters.' };
      }
      if (!isSupabaseConfigured || !supabase) {
        return { error: getConfigurationErrorMessage() };
      }

      setLoading(true);
      try {
        setDemoSession(null);
        const authEmail = toInternalAuthEmail(cleanUsername);
        const { data, error } = await supabase.auth.signUp({
          email: authEmail,
          password,
          options: {
            data: {
              username: cleanUsername,
              role: 'business_owner',
            },
          },
        });

        if (error) {
          return { error: formatSupabaseAuthError(error, 'signup') };
        }
        if (data?.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
          return { error: 'This username is already taken. Please sign in instead.' };
        }
        if (!data?.session || !data?.user) {
          return {
            error:
              "Account created, but Supabase 'Confirm email' is enabled. Disable 'Confirm email' in Supabase Dashboard → Authentication → Providers → Email so username + password accounts activate immediately.",
          };
        }

        activeUserIdRef.current = data.user.id;
        setSupaUser(data.user);
        unlockPortal();
        await fetchSupabaseTenantData(data.user.id);
        return { user: data.user, session: data.session };
      } catch (err) {
        return { error: formatSupabaseAuthError(err, 'signup') };
      } finally {
        setLoading(false);
      }
    },
    [fetchSupabaseTenantData, unlockPortal]
  );

  // Complete Logout Invalidation: revoke token, clear storage/cache, reset private state
  const signOut = useCallback(async () => {
    try {
      if (isApiServerConfigured) {
        await apiRequest('/auth/logout', { method: 'POST' });
      }
      if (isSupabaseConfigured && supabase) {
        await supabase.auth.signOut();
      }
    } catch {
      // Always continue clearing local state even if network request fails
    } finally {
      setStoredToken(null);
      setDemoSession(null);
      lockPortal();
      activeUserIdRef.current = null;
      setSupaUser(null);
      setSupaBusiness(null);
      setSupaServices([]);
      setSupaSchedules([]);
      setSupaCustomers([]);
      setSupaAppointments([]);
      clearAllPrivateStorage();
      setDb(INITIAL_SEED);
    }
  }, [lockPortal]);

  // Wire global 401 handler so expired/tampered JWTs immediately purge local session state
  useEffect(() => {
    registerUnauthorizedHandler(() => {
      setStoredToken(null);
      setDemoSession(null);
      lockPortal();
      activeUserIdRef.current = null;
      setSupaUser(null);
      setSupaBusiness(null);
      setSupaServices([]);
      setSupaSchedules([]);
      setSupaCustomers([]);
      setSupaAppointments([]);
      clearAllPrivateStorage();
    });
  }, [lockPortal]);

  useEffect(() => {
    if (!usingSupabase || !supaUser) return undefined;
    let timer;
    const resetIdleTimer = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { signOut(); }, 15 * 60 * 1000);
    };
    const events = ['pointerdown', 'keydown', 'mousemove', 'touchstart'];
    events.forEach((event) => window.addEventListener(event, resetIdleTimer));
    resetIdleTimer();
    return () => {
      clearTimeout(timer);
      events.forEach((event) => window.removeEventListener(event, resetIdleTimer));
    };
  }, [signOut, supaUser, usingSupabase]);

  const completeOnboarding = useCallback(
    async ({ business_name, category, slug, tagline, location }) => {
      const cleanName = sanitizeText(business_name);
      const baseSlug = slugify(slug || cleanName) || `business-${Date.now()}`;

      if (usingSupabase && supabase && supaUser) {
        const { data: biz, error: bizErr } = await supabase
          .from('businesses')
          .insert({
            id: supaUser.id,
            business_name: cleanName,
            slug: baseSlug,
            category: sanitizeText(category) || 'Consultant',
            tagline:
              sanitizeText(tagline) ||
              'Book your next appointment online in seconds with instant confirmation.',
            location: sanitizeText(location) || 'Online & In-Person',
          })
          .select()
          .single();

        if (bizErr) {
          if (bizErr.code === '23505') {
            return { error: 'This booking URL slug is already taken. Try another.' };
          }
          return { error: bizErr.message };
        }

        const defaultSchedules = [0, 1, 2, 3, 4, 5, 6].map((day) => ({
          business_id: supaUser.id,
          day_of_week: day,
          start_time: '09:00',
          end_time: '17:00',
          is_closed: day === 0 || day === 6,
        }));

        const [schedInsertRes, srvInsertRes] = await Promise.all([
          supabase.from('availability_schedules').insert(defaultSchedules),
          supabase.from('services').insert({
            business_id: supaUser.id,
            name: 'Initial Consultation',
            description: '30-minute introductory session tailored to your needs.',
            duration_minutes: 30,
            price: 50,
          }),
        ]);

        if (schedInsertRes.error) {
          console.error('Failed to seed default schedules:', schedInsertRes.error);
        }
        if (srvInsertRes.error) {
          console.error('Failed to seed starter service:', srvInsertRes.error);
        }

        await fetchSupabaseTenantData(supaUser.id);
        return { business: biz };
      }

      // Local Demo Onboarding
      const isSlugTaken = db.businesses.some((b) => b.slug === baseSlug);
      if (isSlugTaken) {
        return { error: 'This booking URL slug is already taken. Try another.' };
      }

      const newBizId = session?.userId || `biz-${Date.now()}`;
      const newBusiness = {
        id: newBizId,
        owner_email: session?.email || 'owner@smartbook.ai',
        business_name: cleanName,
        slug: baseSlug,
        category: sanitizeText(category) || 'Consultant',
        tagline:
          sanitizeText(tagline) ||
          'Book your next appointment online in seconds with instant confirmation.',
        location: sanitizeText(location) || 'Online & In-Person',
        subscription_tier: 'free',
        created_at: new Date().toISOString(),
      };

      const defaultSchedules = [0, 1, 2, 3, 4, 5, 6].map((day) => ({
        id: `sched-${newBizId}-${day}`,
        business_id: newBizId,
        day_of_week: day,
        start_time: '09:00',
        end_time: '17:00',
        is_closed: day === 0 || day === 6,
      }));

      const starterService = {
        id: `srv-${Date.now()}`,
        business_id: newBizId,
        name: 'Initial Consultation',
        description: '30-minute introductory session tailored to your needs.',
        duration_minutes: 30,
        price: 50,
        is_active: true,
      };

      setDb((prev) => ({
        ...prev,
        businesses: [...prev.businesses, newBusiness],
        availability_schedules: [...prev.availability_schedules, ...defaultSchedules],
        services: [...prev.services, starterService],
      }));

      setDemoSession((prev) => ({ ...prev, businessId: newBizId }));
      return { business: newBusiness };
    },
    [usingSupabase, supaUser, fetchSupabaseTenantData, db.businesses, session]
  );

  // Scoped Tenant Collections
  const tenantServices = useMemo(() => {
    if (usingSupabase) return supaServices;
    if (!currentBusiness) return [];
    return db.services.filter((s) => s.business_id === currentBusiness.id);
  }, [usingSupabase, supaServices, db.services, currentBusiness]);

  const tenantSchedules = useMemo(() => {
    if (usingSupabase) return supaSchedules;
    if (!currentBusiness) return [];
    return db.availability_schedules
      .filter((s) => s.business_id === currentBusiness.id)
      .sort((a, b) => a.day_of_week - b.day_of_week);
  }, [usingSupabase, supaSchedules, db.availability_schedules, currentBusiness]);

  const tenantCustomers = useMemo(() => {
    if (usingSupabase) return supaCustomers;
    if (!currentBusiness) return [];
    return db.customers.filter((c) => c.business_id === currentBusiness.id);
  }, [usingSupabase, supaCustomers, db.customers, currentBusiness]);

  const tenantAppointments = useMemo(() => {
    if (usingSupabase) return supaAppointments;
    if (!currentBusiness) return [];
    return db.appointments
      .filter((a) => a.business_id === currentBusiness.id)
      .map((a) => ({ ...a, display_id: a.reference_code || a.id }));
  }, [usingSupabase, supaAppointments, db.appointments, currentBusiness]);

  // Service CRUD
  const addService = useCallback(
    async (payload) => {
      if (!currentBusiness) return;
      const cleanPayload = {
        business_id: currentBusiness.id,
        name: sanitizeText(payload.name, 100),
        description: sanitizeText(payload.description, 500),
        duration_minutes: Math.min(480, Math.max(5, Number(payload.duration_minutes) || 30)),
        price: Math.min(100000, Math.max(0, Number(payload.price) || 0)),
      };
      if (cleanPayload.name.length < 2) {
        return { error: 'Service name must be at least 2 characters.' };
      }

      if (usingSupabase && supabase) {
        const { data, error } = await supabase
          .from('services')
          .insert(cleanPayload)
          .select()
          .single();
        if (error) return { error: error.message };
        setSupaServices((prev) => [data, ...prev]);
        return data;
      }

      const newService = {
        id: `srv-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        ...cleanPayload,
        is_active: payload.is_active !== false,
      };
      setDb((prev) => ({ ...prev, services: [newService, ...prev.services] }));
      return newService;
    },
    [currentBusiness, usingSupabase]
  );

  const updateService = useCallback(
    async (serviceId, updates) => {
      // Allowlist updatable fields so business_id/id cannot be tampered via mass assignment
      const cleanUpdates = {
        ...(updates.name !== undefined ? { name: sanitizeText(updates.name, 100) } : {}),
        ...(updates.description !== undefined
          ? { description: sanitizeText(updates.description, 500) }
          : {}),
        ...(updates.duration_minutes !== undefined
          ? { duration_minutes: Math.min(480, Math.max(5, Number(updates.duration_minutes) || 30)) }
          : {}),
        ...(updates.price !== undefined
          ? { price: Math.min(100000, Math.max(0, Number(updates.price) || 0)) }
          : {}),
        ...(updates.is_active !== undefined ? { is_active: Boolean(updates.is_active) } : {}),
      };

      if (usingSupabase && supabase) {
        if (updates.is_active !== undefined && Object.keys(updates).length === 1) {
          const { data, error } = await supabase.rpc('set_service_active', {
            p_service_id: serviceId,
            p_is_active: Boolean(updates.is_active),
          });
          if (error) return { error: error.message };
          setSupaServices((prev) => prev.map((s) => (s.id === serviceId ? data : s)));
          return data;
        }
        const { is_active: _ignoredActiveState, ...safeUpdates } = cleanUpdates;
        const { data, error } = await supabase
          .from('services')
          .update(safeUpdates)
          .eq('id', serviceId)
          .select()
          .single();
        if (error) return { error: error.message };
        setSupaServices((prev) => prev.map((s) => (s.id === serviceId ? data : s)));
        return data;
      }

      setDb((prev) => ({
        ...prev,
        services: prev.services.map((s) =>
          s.id === serviceId ? { ...s, ...cleanUpdates } : s
        ),
      }));
    },
    [usingSupabase]
  );

  const deleteService = useCallback(
    async (serviceId) => {
      if (usingSupabase && supabase) {
        const { error } = await supabase.from('services').delete().eq('id', serviceId);
        if (error) return { error: error.message };
        setSupaServices((prev) => prev.filter((s) => s.id !== serviceId));
        return {};
      }

      setDb((prev) => ({
        ...prev,
        services: prev.services.filter((s) => s.id !== serviceId),
      }));
      return {};
    },
    [usingSupabase]
  );

  // Availability Schedule Update
  const updateWeeklySchedule = useCallback(
    async (updatedDays) => {
      if (!currentBusiness) return;

      if (usingSupabase && supabase) {
        const rows = updatedDays.map((d) => ({
          business_id: currentBusiness.id,
          day_of_week: d.day_of_week,
          start_time: d.start_time,
          end_time: d.end_time,
          is_closed: Boolean(d.is_closed),
        }));

        const { data, error } = await supabase
          .from('availability_schedules')
          .upsert(rows, { onConflict: 'business_id,day_of_week' })
          .select();

        if (error) return { error: error.message };
        setSupaSchedules(
          (data || [])
            .map((s) => ({
              ...s,
              start_time: normalizeTime(s.start_time),
              end_time: normalizeTime(s.end_time),
            }))
            .sort((a, b) => a.day_of_week - b.day_of_week)
        );
        return {};
      }

      setDb((prev) => ({
        ...prev,
        availability_schedules: [
          ...prev.availability_schedules.filter((s) => s.business_id !== currentBusiness.id),
          ...updatedDays.map((d) => ({ ...d, business_id: currentBusiness.id })),
        ],
      }));
      return {};
    },
    [currentBusiness, usingSupabase]
  );

  // Appointment Status Toggle in PostgreSQL
  const updateAppointmentStatus = useCallback(
    async (appointmentId, status) => {
      if (usingSupabase && supabase) {
        const { error } = await supabase
          .from('appointments')
          .update({ status })
          .eq('id', appointmentId);
        if (error) return { error: error.message };
        setSupaAppointments((prev) =>
          prev.map((a) => (a.id === appointmentId ? { ...a, status } : a))
        );
        return { emailSent: false };
      }

      setDb((prev) => ({
        ...prev,
        appointments: prev.appointments.map((a) =>
          a.id === appointmentId ? { ...a, status } : a
        ),
      }));
      return { emailSent: false };
    },
    [usingSupabase]
  );

  // Upgrade Plan
  const upgradeSubscription = useCallback(
    async () => {
      return { error: 'Plan upgrades are coming soon.' };
    },
    []
  );

  // Public Tenant Projection (RLS-safe, zero customer PII)
  const fetchPublicBusinessBySlug = useCallback(
    async (slug) => {
      if (isSupabaseConfigured && supabase) {
        const { data: biz, error } = await supabase
          .from('businesses')
          .select('id, business_name, slug, category, tagline, location, subscription_tier')
          .eq('slug', slug)
          .eq('is_active', true)
          .maybeSingle();

        if (error || !biz) return null;

        const [{ data: services }, { data: schedules }] = await Promise.all([
          supabase
            .from('services')
            .select('id, business_id, name, description, duration_minutes, price, is_active')
            .eq('business_id', biz.id)
            .eq('is_active', true),
          supabase
            .from('availability_schedules')
            .select('id, business_id, day_of_week, start_time, end_time, is_closed')
            .eq('business_id', biz.id),
        ]);

        return {
          business: biz,
          services: services || [],
          schedules: (schedules || []).map((s) => ({
            ...s,
            start_time: normalizeTime(s.start_time),
            end_time: normalizeTime(s.end_time),
          })),
        };
      }

      // Local Demo Fallback
      const biz = db.businesses.find((b) => b.slug === slug);
      if (!biz) return null;
      return {
        business: biz,
        services: db.services.filter((s) => s.business_id === biz.id && s.is_active),
        schedules: db.availability_schedules.filter((s) => s.business_id === biz.id),
      };
    },
    [db.businesses, db.services, db.availability_schedules]
  );

  // Dynamic Slot Fetcher (Calls timezone-aware PostgreSQL RPC and returns available, booked, and passed slots)
  const fetchPublicAvailableSlots = useCallback(
    async ({ businessId, serviceId, selectedDate, schedule, durationMinutes }) => {
      const todayISO = getLocalISODate();
      const now = new Date();
      const nowMinWithBuffer = now.getHours() * 60 + now.getMinutes() + 15;

      const formatSlot = (start, end, status = 'available') => {
        const startMin = timeToMinutes(start);
        const period =
          startMin < 12 * 60 ? 'morning' : startMin < 17 * 60 ? 'afternoon' : 'evening';
        const [hRaw, mRaw] = start.split(':').map(Number);
        const h = hRaw % 12 || 12;
        const label = `${h}:${String(mRaw).padStart(2, '0')} ${hRaw >= 12 ? 'PM' : 'AM'}`;

        // Enforce client local date/time check so past times today are never offered
        let finalStatus = status;
        if (selectedDate < todayISO) {
          finalStatus = 'passed';
        } else if (
          finalStatus === 'available' &&
          selectedDate === todayISO &&
          startMin <= nowMinWithBuffer
        ) {
          finalStatus = 'passed';
        }
        return { start_time: start, end_time: end, label, period, status: finalStatus };
      };

      if (isSupabaseConfigured && supabase) {
        const daySlotsRes = await supabase.rpc('get_public_day_slots', {
          p_business_id: businessId,
          p_service_id: serviceId,
          p_selected_date: selectedDate,
        });

        if (!daySlotsRes.error && Array.isArray(daySlotsRes.data)) {
          return daySlotsRes.data.map((slot) =>
            formatSlot(
              normalizeTime(slot.start_time),
              normalizeTime(slot.end_time),
              slot.slot_status || 'available'
            )
          );
        }

        // Fallback if 006_day_slots_status_and_timezone.sql hasn't been executed yet
        const { data, error } = await supabase.rpc('get_public_available_slots', {
          p_business_id: businessId,
          p_service_id: serviceId,
          p_selected_date: selectedDate,
        });

        if (error || !data) return [];
        const openSet = new Set(data.map((slot) => normalizeTime(slot.start_time)));

        if (schedule && !schedule.is_closed && durationMinutes) {
          const allDay = calculateAvailableSlots({
            schedule,
            durationMinutes,
            existingAppointments: [],
            selectedDate,
            includeAllStatuses: true,
          });
          return allDay.map((slot) => {
            const isOpenFromServer = openSet.has(slot.start_time);
            if (slot.status === 'passed') return formatSlot(slot.start_time, slot.end_time, 'passed');
            return formatSlot(
              slot.start_time,
              slot.end_time,
              isOpenFromServer ? 'available' : 'booked'
            );
          });
        }

        return data
          .map((slot) => formatSlot(normalizeTime(slot.start_time), normalizeTime(slot.end_time), 'available'))
          .filter((slot) => slot.status === 'available');
      }

      const bookedSlots = db.appointments.filter(
        (a) => a.business_id === businessId && a.status !== 'cancelled'
      );
      return calculateAvailableSlots({
        schedule,
        durationMinutes,
        existingAppointments: bookedSlots,
        selectedDate,
        includeAllStatuses: true,
      });
    },
    [db.appointments]
  );

  // Atomic Public Booking (Calls PostgreSQL RPC directly in Supabase mode)
  const createPublicBooking = useCallback(
    async ({
      business_id,
      service_id,
      appointment_date,
      start_time,
      full_name,
      email,
      phone,
      notes,
      simulateConflict = false,
    }) => {
      const cleanName = sanitizeText(full_name);
      const cleanEmail = email.trim().toLowerCase();
      const cleanPhone = sanitizeText(phone);
      const cleanNotes = sanitizeText(notes);

      if (cleanName.length < 2) return { error: 'Please enter a valid full name.' };
      if (!validateEmail(cleanEmail)) return { error: 'Please enter a valid email address.' };
      if (!validatePhone(cleanPhone)) return { error: 'Please enter a valid phone number.' };

      if (isSupabaseConfigured && supabase && !simulateConflict) {
        const { data, error } = await supabase.rpc('create_public_booking', {
          p_business_id: business_id,
          p_service_id: service_id,
          p_appointment_date: appointment_date,
          p_start_time: start_time,
          p_full_name: cleanName,
          p_email: cleanEmail,
          p_phone: cleanPhone,
          p_notes: cleanNotes || null,
          p_client_fingerprint: cleanEmail,
        });

        if (error) {
          const msg = String(error.message || '');
          if (msg.includes('SLOT_CONFLICT')) {
            return {
              code: 'SLOT_CONFLICT',
              error:
                'This time slot was just reserved by another client. Please choose another available time.',
            };
          }
          if (msg.includes('RATE_LIMIT')) {
            return {
              code: 'RATE_LIMIT',
              error: 'Too many booking requests. Please wait a few minutes before trying again.',
            };
          }
          if (msg.includes('OUTSIDE_HOURS')) {
            return {
              code: 'OUTSIDE_HOURS',
              error: msg.replace(/^.*OUTSIDE_HOURS:\s*/i, '') || 'Selected time is outside working hours.',
            };
          }
          if (msg.includes('VALIDATION_ERROR')) {
            return {
              code: 'VALIDATION_ERROR',
              error: msg.replace(/^.*VALIDATION_ERROR:\s*/i, ''),
            };
          }
          return {
            code: 'BOOKING_ERROR',
            error: msg || 'Unable to process booking in PostgreSQL right now.',
          };
        }

        const { data: service } = await supabase
          .from('services')
          .select('id, name, duration_minutes, price')
          .eq('id', service_id)
          .eq('business_id', business_id)
          .maybeSingle();

        return {
          booking: {
            ...data,
            id: data.reference_code || data.id,
          },
          service: service || null,
          customer: { full_name: cleanName, email: cleanEmail, phone: cleanPhone },
          emailSent: false,
        };
      }

      if (!isDemoEnabled) return { error: 'The booking service is not configured.' };

      // Local Demo Atomic Booking Simulation
      await new Promise((r) => setTimeout(r, 400));
      const service = db.services.find(
        (s) => s.id === service_id && s.business_id === business_id && s.is_active
      );
      if (!service) return { error: 'Selected service is no longer available.' };

      const startMin = timeToMinutes(start_time);
      const endMin = startMin + service.duration_minutes;
      const end_time = minutesToTime(endMin);

      const hasOverlap =
        simulateConflict ||
        db.appointments.some(
          (a) =>
            a.business_id === business_id &&
            a.appointment_date === appointment_date &&
            a.status !== 'cancelled' &&
            startMin < timeToMinutes(a.end_time) &&
            endMin > timeToMinutes(a.start_time)
        );

      if (hasOverlap) {
        return {
          code: 'SLOT_CONFLICT',
          error:
            'This time slot was just reserved by another client. Please choose another available time.',
        };
      }

      let customerId;
      const existingCustomer = db.customers.find(
        (c) => c.business_id === business_id && c.email.toLowerCase() === cleanEmail
      );

      const newCustomers = [...db.customers];
      if (existingCustomer) {
        customerId = existingCustomer.id;
        const idx = newCustomers.findIndex((c) => c.id === existingCustomer.id);
        newCustomers[idx] = { ...existingCustomer, full_name: cleanName, phone: cleanPhone };
      } else {
        customerId = `cust-${Date.now()}`;
        newCustomers.push({
          id: customerId,
          business_id,
          full_name: cleanName,
          email: cleanEmail,
          phone: cleanPhone,
          created_at: new Date().toISOString(),
        });
      }

      const bookingRef = `SB-${Math.floor(1000 + Math.random() * 9000)}`;
      const newAppointment = {
        id: bookingRef,
        reference_code: bookingRef,
        business_id,
        service_id,
        customer_id: customerId,
        appointment_date,
        start_time,
        end_time,
        status: 'confirmed',
        notes: cleanNotes,
        created_at: new Date().toISOString(),
      };

      setDb((prev) => ({
        ...prev,
        customers: newCustomers,
        appointments: [newAppointment, ...prev.appointments],
      }));

      return {
        booking: newAppointment,
        service,
        customer: { full_name: cleanName, email: cleanEmail, phone: cleanPhone },
        emailSent: true,
      };
    },
    [db]
  );

  const resetDemoData = useCallback(() => {
    setDb(INITIAL_SEED);
    localStorage.setItem(STORAGE_DB_KEY, JSON.stringify(INITIAL_SEED));
  }, []);

  const value = {
    session,
    loading,
    authInitializing,
    isSupabaseConfigured,
    isUnsafeSupabaseKey,
    isDemoEnabled,
    isProductionConfigurationError,
    usingSupabase,
    isAuthenticated: Boolean(session && (demoSession || portalAuthorized)),
    lockPortal,
    unlockPortal,
    needsOnboarding,
    currentBusiness,
    allBusinesses: db.businesses,
    tenantServices,
    tenantSchedules,
    tenantCustomers,
    tenantAppointments,
    signInDemo,
    signInWithUsername,
    signUpWithUsername,
    signOut,
    completeOnboarding,
    addService,
    updateService,
    deleteService,
    updateWeeklySchedule,
    updateAppointmentStatus,
    upgradeSubscription,
    fetchPublicBusinessBySlug,
    fetchPublicAvailableSlots,
    createPublicBooking,
    resetDemoData,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
