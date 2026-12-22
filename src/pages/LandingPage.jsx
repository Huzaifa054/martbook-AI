import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  ShieldCheck,
  Sparkles,
  Zap,
  BellRing,
  Bot,
  Lock,
  ExternalLink,
  Building2,
  Play,
  Pause,
  MailCheck,
  Scissors,
  Palette,
} from 'lucide-react';
import BrandLogo from '../components/BrandLogo';
import { useAuth } from '../context/AuthContext';
import salonHero from '../assets/salon-hero.jpg';
import salonStyling from '../assets/salon-styling.jpg';
import salonSpa from '../assets/salon-spa.jpg';
import salonConcierge from '../assets/salon-concierge.jpg';

const SALON_REEL = [
  {
    id: 'atelier',
    title: 'Golden-Hour Salon Architecture',
    subtitle: 'Arched travertine mirrors & curated hospitality atmosphere',
    badge: 'Salon Interior',
    image: salonHero,
    grade: 'from-[#0f172a]/90 via-[#181310]/30 to-[#0f172a]/60',
  },
  {
    id: 'styling',
    title: 'Editorial Hair & Color Craft',
    subtitle: 'Seamless booking for blowouts, balayage & gloss rituals',
    badge: 'Master Stylists',
    image: salonStyling,
    grade: 'from-[#181310]/90 via-[#181310]/25 to-[#0f172a]/60',
  },
  {
    id: 'spa',
    title: 'Botanical Aesthetics & Spa',
    subtitle: 'Serene treatment suites with instant PostgreSQL reservation',
    badge: 'Spa & Skin',
    image: salonSpa,
    grade: 'from-[#0f172a]/90 via-[#181310]/25 to-[#0f172a]/60',
  },
  {
    id: 'concierge',
    title: 'Smart Front Desk & Scheduling',
    subtitle: '24/7 automated slot locking & real-time calendar management',
    badge: 'Smart Desk',
    image: salonConcierge,
    grade: 'from-[#14100e]/90 via-[#181310]/30 to-[#0f172a]/60',
  },
];

const TENANT_IMAGES = {
  'biz-lumiere': salonStyling,
  'biz-brightsmile': salonSpa,
  'biz-apex': salonConcierge,
};

export default function LandingPage() {
  const { allBusinesses, signInDemo, isDemoEnabled, lockPortal } = useAuth();
  const navigate = useNavigate();
  const [previewSlot, setPreviewSlot] = useState('11:30 AM');
  const [activeReelIdx, setActiveReelIdx] = useState(0);
  const [reelPlaying, setReelPlaying] = useState(true);

  useEffect(() => {
    lockPortal();
  }, [lockPortal]);

  useEffect(() => {
    if (!reelPlaying) return undefined;
    const timer = window.setInterval(() => {
      setActiveReelIdx((prev) => (prev + 1) % SALON_REEL.length);
    }, 4200);
    return () => window.clearInterval(timer);
  }, [reelPlaying]);

  const handleOpenDemoPortal = (bizId) => {
    if (!isDemoEnabled) {
      navigate('/login');
      return;
    }
    signInDemo(bizId);
    navigate('/dashboard');
  };

  const activeScene = SALON_REEL[activeReelIdx];

  return (
    <div className="min-h-screen bg-[#faf7f2] text-[#181310]">
      {/* Top Navbar */}
      <header className="cinematic-nav sticky top-0 z-30 border-b">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <Link to="/" className="focus:outline-none">
            <BrandLogo dark />
          </Link>

          <nav className="hidden md:flex items-center gap-8 text-sm font-medium">
            <a href="#salon-showcase" className="transition-colors">
              Salon Visuals
            </a>
            <a href="#tenants" className="transition-colors">
              Live Portals
            </a>
            <a href="#features" className="transition-colors">
              Security & Auth
            </a>
            <a href="#ai-roadmap" className="transition-colors">
              AI Receptionist
            </a>
          </nav>

          <div className="flex items-center gap-3">
            <Link
              to="/login"
              className="px-3.5 py-2 text-sm font-semibold transition-colors"
            >
              Business Owner Login
            </Link>
            <Link
              to="/book/lumiere-salon"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-[#b8643c] to-[#d99b52] hover:from-[#c8744b] hover:to-[#e2a963] text-white text-sm font-semibold shadow-[0_0_24px_rgba(184,100,60,0.38)] transition-all duration-300"
            >
              Book Salon Demo
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Section with Full-Bleed Salon Photography & Ambient Video Grading */}
      <section className="cinematic-hero hero-scenic relative border-b border-[#f3d2a2]/15">
        <div className="absolute inset-0 z-0 overflow-hidden pointer-events-none">
          <img
            src={salonHero}
            alt=""
            className="w-full h-full object-cover opacity-30 scale-105"
            style={{ animation: 'slowZoom 24s ease-in-out infinite alternate' }}
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(125deg, rgba(13,19,33,0.92) 0%, rgba(22,19,24,0.82) 52%, rgba(15,23,42,0.94) 100%)',
            }}
          />
        </div>

        <div className="absolute -top-32 -right-32 w-[520px] h-[520px] rounded-full bg-[#2563eb]/20 blur-3xl pointer-events-none" />
        <div className="absolute -bottom-32 -left-24 w-[420px] h-[420px] rounded-full bg-[#b8643c]/18 blur-3xl pointer-events-none" />

        <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-24 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-6 space-y-6 animate-fade-up">
            <div className="hero-badge inline-flex items-center gap-2 px-3 py-1.5 rounded-full border shadow-sm text-xs font-semibold">
              <Sparkles className="w-3.5 h-3.5 text-[#f3d2a2]" />
              Smart Appointment & Studio Booking Platform
            </div>

            <h1 className="cinematic-headline text-4xl sm:text-5xl lg:text-[56px] font-display font-extrabold leading-[1.06]">
              Zero double-bookings.{' '}
              <span className="font-editorial italic font-semibold text-5xl sm:text-6xl bg-gradient-to-r from-[#f5d8af] via-[#e3966d] to-[#f4bca0] bg-clip-text text-transparent">
                Elevated salon craft.
              </span>
            </h1>

            <p className="cinematic-copy text-base sm:text-lg leading-relaxed max-w-xl">
              SmartBook gives salons, spas, aesthetic clinics, and studios a bespoke booking
              storefront powered by PostgreSQL atomic slot locking and secure username + password
              portal access.
            </p>

            <div className="flex flex-wrap items-center gap-3.5 pt-1">
              <button
                type="button"
                onClick={() => handleOpenDemoPortal('biz-lumiere')}
                className="cinematic-primary group inline-flex items-center gap-2 px-6 py-3.5 rounded-xl text-sm font-semibold transition-all duration-300 cursor-pointer"
              >
                {isDemoEnabled ? 'Open Salon Owner Portal' : 'Owner Portal Login'}
                <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5" />
              </button>

              <Link
                to="/book/lumiere-salon"
                className="cinematic-secondary group inline-flex items-center gap-2 px-6 py-3.5 rounded-xl border text-sm font-semibold transition-all duration-300"
              >
                <Calendar className="w-4 h-4 text-[#f3d2a2]" />
                Try Salon Booking Flow
              </Link>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-2 text-xs font-medium">
              <span className="cinematic-trust trust-badge inline-flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                Username & Password Portal
              </span>
              <span className="cinematic-trust trust-badge inline-flex items-center gap-1.5">
                <Lock className="w-4 h-4 text-[#38bdf8]" />
                PostgreSQL Atomic Locks
              </span>
              <span className="cinematic-trust trust-badge inline-flex items-center gap-1.5">
                <MailCheck className="w-4 h-4 text-[#e3966d]" />
                Instant Slot Confirmation
              </span>
            </div>
          </div>

          {/* Interactive Salon Hero Preview Widget */}
          <div className="cinematic-preview-wrap lg:col-span-6 animate-fade-up" style={{ animationDelay: '80ms' }}>
            <div className="cinematic-preview relative mx-auto max-w-md lg:max-w-none rounded-[2rem] border p-6">
              {/* Featured Salon Visual Header */}
              <div className="relative h-36 rounded-2xl overflow-hidden mb-5 border border-[#f3d2a2]/20">
                <img
                  src={salonStyling}
                  alt="Lumière Hair & Aesthetics Salon"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#14100e] via-[#14100e]/35 to-transparent" />
                <div className="absolute bottom-3 left-3.5 right-3.5 flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="hero-avatar w-9 h-9 rounded-xl text-white flex items-center justify-center font-display font-bold text-xs">
                      LH
                    </div>
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-bold text-white">
                          Lumière Hair & Aesthetics
                        </span>
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      </div>
                      <p className="text-[11px] text-[#e6dcd1] font-mono">/book/lumiere-salon</p>
                    </div>
                  </div>
                  <span className="live-slots-pill px-2.5 py-1 rounded-full text-[11px] font-semibold border">
                    Live Slots
                  </span>
                </div>
              </div>

              <div className="service-preview p-3.5 rounded-2xl border flex items-center justify-between">
                <div>
                  <p className="text-[11px] font-semibold text-[#f3d2a2] uppercase tracking-wider">
                    Featured Ritual
                  </p>
                  <p className="text-sm font-bold text-[#faf7f2] mt-0.5">
                    Signature Cut, Wash Ritual & Silk Blowout
                  </p>
                  <p className="text-xs text-[#cbbeb1] flex items-center gap-2 mt-0.5">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-[#d99b52]" /> 60 min
                    </span>
                    <span>•</span>
                    <span className="font-semibold text-[#f5d8af]">$95</span>
                  </p>
                </div>
                <span className="text-xs font-semibold text-[#f3d2a2] bg-[#d99b52]/15 border border-[#f3d2a2]/25 px-2.5 py-1 rounded-lg">
                  Step 2 / 4
                </span>
              </div>

              <div className="mt-4">
                <p className="text-xs font-semibold text-[#dfd5c9] mb-2">
                  Pick an available salon opening today
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {['10:00 AM', '11:30 AM', '01:00 PM', '02:30 PM', '04:00 PM', '05:30 PM'].map(
                    (slot) => {
                      const active = previewSlot === slot;
                      return (
                        <button
                          key={slot}
                          type="button"
                          onClick={() => setPreviewSlot(slot)}
                          className={`cinematic-slot slot-button py-2 px-2.5 rounded-xl text-xs font-semibold border cursor-pointer ${
                            active ? 'cinematic-slot-selected text-white' : ''
                          }`}
                        >
                          {slot}
                        </button>
                      );
                    }
                  )}
                </div>
              </div>

              <div className="cinematic-footer mt-5 pt-4 border-t flex items-center justify-between">
                <div className="text-xs text-[#cbbeb1]">
                  Selected: <span className="font-semibold text-white">{previewSlot}</span>
                </div>
                <Link
                  to="/book/lumiere-salon"
                  className="cinematic-book-button inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-xs font-semibold transition-all duration-300"
                >
                  Reserve Salon Slot
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Editorial Salon & AI Visual Showcase (Video + Color-Graded Gallery) */}
      <section id="salon-showcase" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#9a4e2b]">
              <Palette className="w-3.5 h-3.5" />
              Editorial Salon Visuals & AI Motion Reel
            </span>
            <h2 className="text-2xl sm:text-3xl font-display font-bold text-[#181310] mt-1">
              Designed for Modern Salons, Spas & Aesthetic Studios
            </h2>
            <p className="text-sm text-[#62564d] mt-1 max-w-2xl">
              Warm champagne, espresso, and copper color grading paired with ambient studio video
              backdrops so every client feels your brand atmosphere before stepping in.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setReelPlaying((v) => !v)}
            className="inline-flex items-center gap-2 self-start md:self-auto px-4 py-2 rounded-xl border border-[#e6ddd0] bg-white hover:bg-[#f3ece1] text-xs font-semibold text-[#3d332c] transition-colors cursor-pointer"
          >
            {reelPlaying ? <Pause className="w-3.5 h-3.5 text-[#b8643c]" /> : <Play className="w-3.5 h-3.5 text-[#b8643c]" />}
            {reelPlaying ? 'Pause Studio Reel' : 'Play Studio Reel'}
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Cinematic Active Reel Player */}
          <div className="lg:col-span-7 relative rounded-3xl overflow-hidden bg-[#121014] min-h-[360px] shadow-xl border border-[#e6ddd0]">
            {SALON_REEL.map((scene, idx) => (
              <img
                key={scene.id}
                src={scene.image}
                alt={scene.title}
                className={`absolute inset-0 w-full h-full object-cover transition-all duration-1000 saturate-[1.04] contrast-[1.04] ${
                  idx === activeReelIdx ? 'opacity-100 scale-105' : 'opacity-0 scale-100'
                }`}
              />
            ))}
            <div className={`absolute inset-0 bg-gradient-to-t ${activeScene.grade}`} />
            <div className="relative z-10 h-full flex flex-col justify-between p-6 sm:p-8 text-white">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/55 backdrop-blur-md border border-[#f3d2a2]/30 text-[11px] font-semibold text-[#f5d8af]">
                  <Scissors className="w-3 h-3" />
                  {activeScene.badge}
                </span>
                <span className="px-2.5 py-1 rounded-full bg-black/45 backdrop-blur-md border border-[#38bdf8]/40 text-[11px] font-semibold text-[#bae6fd]">
                  Studio Color Graded
                </span>
              </div>

              <div>
                <h3 className="text-2xl sm:text-3xl font-display font-bold text-white">
                  {activeScene.title}
                </h3>
                <p className="text-sm text-[#e6dcd1] mt-1.5 max-w-lg">{activeScene.subtitle}</p>
                <div className="flex items-center gap-2 mt-4">
                  {SALON_REEL.map((scene, idx) => (
                    <button
                      key={scene.id}
                      type="button"
                      onClick={() => setActiveReelIdx(idx)}
                      aria-label={`View ${scene.title}`}
                      className={`h-1.5 rounded-full transition-all cursor-pointer ${
                        idx === activeReelIdx
                          ? 'w-10 bg-gradient-to-r from-[#f3d2a2] to-[#d97d54]'
                          : 'w-4 bg-white/35 hover:bg-white/60'
                      }`}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* 4 Salon Scene Thumbnails */}
          <div className="lg:col-span-5 grid grid-cols-2 gap-4">
            {SALON_REEL.map((scene, idx) => {
              const isSelected = idx === activeReelIdx;
              return (
                <button
                  key={scene.id}
                  type="button"
                  onClick={() => setActiveReelIdx(idx)}
                  className={`group relative rounded-2xl overflow-hidden text-left min-h-[170px] border transition-all cursor-pointer ${
                    isSelected
                      ? 'border-[#b8643c] ring-2 ring-[#b8643c]/30 shadow-lg'
                      : 'border-[#e6ddd0] hover:border-[#d99b52]'
                  }`}
                >
                  <img
                    src={scene.image}
                    alt={scene.title}
                    className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#181310]/90 via-[#181310]/30 to-transparent" />
                  <div className="relative z-10 h-full flex flex-col justify-end p-3.5 text-white">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[#f3d2a2]">
                      {scene.badge}
                    </span>
                    <p className="text-xs font-bold leading-snug mt-0.5">{scene.title}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Multi-Tenant Demo Showcase */}
      <section id="tenants" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-[#9a4e2b]">
              Multi-Tenant Isolation Preview
            </span>
            <h2 className="text-2xl sm:text-3xl font-display font-bold text-[#181310] mt-1">
              Explore Live Business Portals
            </h2>
            <p className="text-sm text-[#62564d] mt-1">
              Each salon, clinic, or studio gets an isolated owner dashboard and public{' '}
              <code className="font-mono text-xs bg-[#efe7da] text-[#7c3e21] px-1.5 py-0.5 rounded">
                /book/:slug
              </code>{' '}
              storefront.
            </p>
          </div>
          <Link
            to="/signup"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#9a4e2b] hover:text-[#7c3e21]"
          >
            Register your own business
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {allBusinesses.map((biz) => {
            const thumb = TENANT_IMAGES[biz.id] || salonHero;
            return (
              <div
                key={biz.id}
                className="scenic-card group bg-white rounded-2xl border border-[#e6ddd0] overflow-hidden flex flex-col justify-between"
              >
                <div>
                  <div className="relative h-40 overflow-hidden">
                    <img
                      src={thumb}
                      alt={biz.business_name}
                      className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#181310]/80 via-[#181310]/20 to-transparent" />
                    <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#181310]/70 backdrop-blur-md text-[#faf7f2] text-[11px] font-semibold border border-white/15">
                        <Building2 className="w-3 h-3 text-[#f3d2a2]" />
                        {biz.category}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide ${
                          biz.subscription_tier === 'premium'
                            ? 'bg-[#d99b52] text-[#181310]'
                            : 'bg-white/85 text-[#3d332c]'
                        }`}
                      >
                        {biz.subscription_tier}
                      </span>
                    </div>
                  </div>

                  <div className="p-5 pb-0">
                    <h3 className="text-lg font-display font-bold text-[#181310]">
                      {biz.business_name}
                    </h3>
                    <p className="text-xs text-[#62564d] mt-1.5 leading-relaxed">{biz.tagline}</p>
                    <p className="text-[11px] font-mono text-[#9a4e2b] mt-3 bg-[#faf7f2] px-2.5 py-1.5 rounded-lg border border-[#e6ddd0]">
                      /book/{biz.slug}
                    </p>
                  </div>
                </div>

                <div className="p-5 pt-4 mt-4 border-t border-[#f0e8dc] flex items-center gap-2.5">
                  <Link
                    to={`/book/${biz.slug}`}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-[#b8643c] hover:bg-[#9a4e2b] text-white text-xs font-semibold transition-colors"
                  >
                    Public Booking
                    <ExternalLink className="w-3.5 h-3.5" />
                  </Link>
                  <button
                    type="button"
                    onClick={() => handleOpenDemoPortal(biz.id)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border border-[#e6ddd0] hover:bg-[#f3ece1] text-[#3d332c] text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Owner Portal
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Bento Architecture & Security Features */}
      <section id="features" className="bg-white border-y border-[#e6ddd0] py-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-10">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#2563eb]">
              PostgreSQL & Portal Security
            </span>
            <h2 className="text-2xl sm:text-3xl font-display font-bold text-[#181310] mt-1">
              Built for Secure Multi-Tenant Bookings
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
            {[
              {
                icon: ShieldCheck,
                color: 'bg-blue-50 text-blue-700',
                title: 'Username & Password Access',
                desc: 'Business owners sign up and unlock their portal directly with a dedicated username and password.',
              },
              {
                icon: Lock,
                color: 'bg-[#faf0e6] text-[#9a4e2b]',
                title: 'PostgreSQL Row-Level Security',
                desc: 'Every business owner only sees and manages their own services, schedules, customers, and bookings.',
              },
              {
                icon: BellRing,
                color: 'bg-emerald-50 text-emerald-700',
                title: 'Instant Slot Confirmation',
                desc: 'Customers receive immediate confirmed booking references and downloadable .ics calendar invites.',
              },
              {
                icon: Zap,
                color: 'bg-[#f3ece1] text-[#5c3d2e]',
                title: 'Zero Double-Bookings',
                desc: 'PostgreSQL exclusion constraints reject concurrent slot overlaps atomically while keeping customer PII private.',
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="scenic-card rounded-2xl border border-[#e6ddd0] p-5 bg-[#faf7f2]/70"
                >
                  <div
                    className={`w-10 h-10 rounded-xl ${item.color} flex items-center justify-center mb-4`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  <h3 className="text-base font-display font-bold text-[#181310]">{item.title}</h3>
                  <p className="text-xs text-[#62564d] mt-1.5 leading-relaxed">{item.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* AI Roadmap Footer Banner */}
      <section id="ai-roadmap" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#181310] via-[#2b1f1a] to-[#14100e] p-8 sm:p-10 text-white flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6 shadow-xl border border-[#f3d2a2]/15">
          <img
            src={salonConcierge}
            alt=""
            className="absolute right-0 top-0 h-full w-1/2 object-cover opacity-20 pointer-events-none"
          />
          <div className="relative z-10 max-w-xl">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#d99b52]/20 border border-[#f3d2a2]/30 text-[#f5d8af] text-xs font-medium mb-3">
              <Bot className="w-3.5 h-3.5" />
              AI Virtual Salon Receptionist
            </div>
            <h3 className="text-2xl font-display font-bold">
              24/7 Automated Consultation & Booking Triage
            </h3>
            <p className="text-sm text-[#d6cbc0] mt-2 leading-relaxed">
              Answer client styling questions, match hair or spa durations automatically, and send
              instant email approvals without manual messaging.
            </p>
          </div>
          <div className="relative z-10 flex flex-wrap gap-3 shrink-0">
            <Link
              to="/signup"
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-gradient-to-r from-[#f7efe4] to-[#ebd8c0] text-[#181310] font-semibold text-sm hover:bg-white transition-colors"
            >
              Create Business Portal
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </section>

      <footer className="border-t border-[#e6ddd0] py-8 text-center text-xs text-[#7a6d62]">
        SmartBook — Smart Multi-Tenant Appointment & Studio Booking Platform
      </footer>
    </div>
  );
}
