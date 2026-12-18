import React, { useState } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';

interface AuthModalProps {
  onClose: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ onClose }) => {
  const { signInGoogle, enterDemoRole, authError, clearAuthError } = useApp();
  const [tab, setTab] = useState<'login' | 'register' | 'forgot'>('login');
  const [notice, setNotice] = useState<string | null>(null);
  const [email, setEmail] = useState('');

  const handleGoogle = async () => {
    clearAuthError();
    await signInGoogle();
    onClose();
  };

  const handleEmailForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (tab === 'forgot') {
      setNotice(
        'Password recovery links require Email/Password authentication to be enabled in the Firebase Console. For instant access, sign in with Google above or launch the sample workspace.'
      );
      return;
    }
    setNotice(
      'Google Sign-In is the active authentication provider in this environment. Enable Email/Password in Firebase Console to activate direct credential forms, or click Sign In with Google above.'
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#071426]/65 p-4">
      <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-lg font-bold text-[#0B1F3A]">
              {tab === 'login' ? 'Sign in to SmartCab' : tab === 'register' ? 'Create workspace account' : 'Reset password'}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Secure multi-tenant access with company-level isolation.
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 flex gap-1 rounded-md bg-slate-100 p-1">
          {(['login', 'register', 'forgot'] as const).map((t) => (
            <button
              key={t}
              onClick={() => {
                setTab(t);
                setNotice(null);
              }}
              className={`flex-1 rounded px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                tab === t ? 'bg-white text-[#0B1F3A] shadow-sm' : 'text-slate-600 hover:text-[#0B1F3A]'
              }`}
            >
              {t === 'login' ? 'Login' : t === 'register' ? 'Register' : 'Forgot'}
            </button>
          ))}
        </div>

        {authError && (
          <div className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {authError}
          </div>
        )}

        {notice && (
          <div className="mt-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            {notice}
          </div>
        )}

        <button
          onClick={handleGoogle}
          className="mt-5 flex w-full items-center justify-center gap-2 rounded-md bg-[#0B1F3A] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#122B4E] transition-colors cursor-pointer"
        >
          Continue with Google
        </button>

        <form onSubmit={handleEmailForm} className="mt-5 space-y-3 border-t border-slate-200 pt-4">
          <div>
            <label className="block text-xs font-medium text-slate-700">Work Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@company.com"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-[#0B1F3A] focus:outline-none"
            />
          </div>
          {tab !== 'forgot' && (
            <div>
              <label className="block text-xs font-medium text-slate-700">Password</label>
              <input
                type="password"
                required
                placeholder="Enter password"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-[#0B1F3A] focus:outline-none"
              />
            </div>
          )}
          <button
            type="submit"
            className="w-full rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-[#0B1F3A] hover:bg-slate-50 transition-colors cursor-pointer"
          >
            {tab === 'login' ? 'Sign in with Email' : tab === 'register' ? 'Request Registration' : 'Send Reset Link'}
          </button>
        </form>

        <div className="mt-4 border-t border-slate-200 pt-4 text-center">
          <button
            onClick={() => {
              enterDemoRole('company_admin', 'dashboard');
              onClose();
            }}
            className="text-xs font-semibold text-[#D97706] hover:text-[#0B1F3A] cursor-pointer"
          >
            Explore Sample Workspace (Tricity Demo Data)
          </button>
        </div>
      </div>
    </div>
  );
};
