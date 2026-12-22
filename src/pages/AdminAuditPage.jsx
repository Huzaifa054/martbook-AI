import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck, ArrowLeft, Lock, Database, KeyRound } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function AdminAuditPage() {
  const { session } = useAuth();

  return (
    <div className="min-h-screen bg-[#faf7f2] p-6 sm:p-10">
      <div className="max-w-3xl mx-auto space-y-6">
        <Link
          to="/dashboard"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#62564d] hover:text-[#181310]"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Dashboard
        </Link>

        <div className="bg-white rounded-3xl border border-[#e6ddd0] shadow-sm p-8 space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <p className="text-[11px] font-mono font-bold uppercase tracking-wider text-emerald-700">
                RBAC Verified — Admin Only
              </p>
              <h1 className="text-2xl font-display font-bold text-[#181310]">
                Platform Security Console
              </h1>
            </div>
          </div>

          <p className="text-sm text-[#62564d]">
            Signed in as <span className="font-mono font-semibold text-[#181310]">{session?.email || session?.username}</span>{' '}
            with server-assigned role{' '}
            <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-mono text-xs font-bold border border-emerald-200">
              {session?.role}
            </span>
            . Non-admin users visiting <code className="font-mono text-xs">/admin</code> receive an HTTP{' '}
            <span className="font-mono font-semibold">403 Forbidden</span> Access Denied screen.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
            {[
              { icon: Lock, label: 'Auth & JWT', value: 'Active (401 on missing/expired)' },
              { icon: KeyRound, label: 'RBAC & IDOR', value: 'Role + owner checks (403)' },
              { icon: Database, label: 'DB Hygiene', value: 'RLS + parameterized queries' },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.label} className="p-4 rounded-2xl bg-[#faf7f2] border border-[#e6ddd0] space-y-1.5">
                  <Icon className="w-4 h-4 text-[#b8643c]" />
                  <p className="text-xs font-bold text-[#181310]">{item.label}</p>
                  <p className="text-[11px] text-[#62564d]">{item.value}</p>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
