import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, Mail, ShieldCheck } from 'lucide-react';
import { apiFetch, setAuthToken } from '../lib/api';
import type { AuthStatus, OwnerProfile } from '../types';
import { Alice3DCompanion } from './Alice3DCompanion';
import { AliceLogo } from './AliceLogo';

interface AuthViewProps {
  authStatus: AuthStatus;
  onAuthenticated: (owner: OwnerProfile) => void;
  onRefreshStatus: () => void;
}

export const AuthView: React.FC<AuthViewProps> = ({
  authStatus,
  onAuthenticated,
  onRefreshStatus,
}) => {
  const [email, setEmail] = useState(authStatus.ownerEmail || 'ozayerazimi3@gmail.com');
  const [displayName, setDisplayName] = useState(authStatus.displayName || 'Ozayer Jan');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [requires2FA, setRequires2FA] = useState(false);
  const [totpCode, setTotpCode] = useState('');

  const [useEmailOtp, setUseEmailOtp] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpHint, setOtpHint] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const data = await apiFetch<{ token: string; owner: OwnerProfile }>('/api/auth/claim', {
        method: 'POST',
        body: JSON.stringify({ email, displayName, password }),
      });
      setAuthToken(data.token);
      onRefreshStatus();
      onAuthenticated(data.owner);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Claim failed');
    } finally {
      setLoading(false);
    }
  };

  const handleRequestOtp = async () => {
    setError(null);
    setOtpHint(null);
    try {
      const data = await apiFetch<{
        ok: boolean;
        delivery: string;
        previewCode?: string;
      }>('/api/auth/request-otp', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setUseEmailOtp(true);
      if (data.previewCode) {
        setOtpHint(`Local OTP code generated: ${data.previewCode}`);
      } else {
        setOtpHint('One-time verification code sent to owner email.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not request OTP');
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const data = await apiFetch<{
        token?: string;
        owner?: OwnerProfile;
        requires2FA?: boolean;
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email,
          password,
          totpCode: totpCode.trim() || undefined,
          otpCode: otpCode.trim() || undefined,
        }),
      });

      if (data.requires2FA && !data.token) {
        setRequires2FA(true);
        setLoading(false);
        return;
      }

      if (data.token && data.owner) {
        setAuthToken(data.token);
        onAuthenticated(data.owner);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <div className="w-full max-w-md alice-surface p-8 space-y-6">
        <div className="flex flex-col items-center text-center gap-2">
          <div
            className="w-36 h-36 rounded-full flex items-center justify-center"
            style={{
              background:
                'radial-gradient(circle at 50% 45%, rgba(255, 143, 177, 0.25), rgba(167, 139, 250, 0.14) 60%, transparent 76%)',
            }}
          >
            <Alice3DCompanion theme="cute" compact className="w-full h-full" />
          </div>
          <div className="flex items-center gap-2">
            <AliceLogo size={26} animated />
            <h1 className="alice-display text-2xl font-bold tracking-tight">ALICE NEXUS</h1>
          </div>
          <p className="text-sm" style={{ color: 'var(--alice-muted)' }}>
            {authStatus.claimed
              ? 'Private Workspace · Ozayer Jan'
              : 'Initial Owner Setup · Claim Private Access'}
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="p-3 rounded-xl text-sm border text-red-700 dark:text-red-300"
            style={{
              backgroundColor: 'rgba(220, 38, 38, 0.1)',
              borderColor: 'rgba(220, 38, 38, 0.35)',
            }}
          >
            {error}
          </div>
        )}

        {otpHint && (
          <div
            className="p-3 rounded-lg text-sm border alice-mono"
            style={{
              backgroundColor: 'rgba(59, 130, 246, 0.12)',
              borderColor: 'rgba(59, 130, 246, 0.35)',
            }}
          >
            {otpHint}
          </div>
        )}

        {!authStatus.claimed ? (
          <form onSubmit={handleClaim} className="space-y-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium" style={{ color: 'var(--alice-muted)' }}>
                Owner Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 absolute left-3 top-3 opacity-60" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl border bg-white/40 dark:bg-white/5 focus:outline-none"
                  style={{ borderColor: 'var(--alice-border)' }}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium" style={{ color: 'var(--alice-muted)' }}>
                Display Name
              </label>
              <input
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3 py-2.5 text-sm rounded-xl border bg-white/40 dark:bg-white/5 focus:outline-none"
                style={{ borderColor: 'var(--alice-border)' }}
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium" style={{ color: 'var(--alice-muted)' }}>
                Master Password (min 8 chars)
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 absolute left-3 top-3 opacity-60" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Choose strong password"
                  className="w-full pl-9 pr-10 py-2.5 text-sm rounded-xl border bg-white/40 dark:bg-white/5 focus:outline-none"
                  style={{ borderColor: 'var(--alice-border)' }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  className="absolute right-2.5 top-2.5 p-1 opacity-70 hover:opacity-100"
                  aria-label="Toggle password visibility"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium" style={{ color: 'var(--alice-muted)' }}>
                Confirm Password
              </label>
              <input
                type={showPassword ? 'text' : 'password'}
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="w-full px-3 py-2.5 text-sm rounded-xl border bg-white/40 dark:bg-white/5 focus:outline-none"
                style={{ borderColor: 'var(--alice-border)' }}
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="alice-btn-3d w-full py-2.5 px-4 rounded-xl font-semibold text-sm disabled:opacity-50"
              style={{
                backgroundColor: 'var(--alice-accent)',
                color: 'var(--alice-accent-text)',
              }}
            >
              {loading ? 'Initializing Owner Vault...' : 'Claim Owner Account & Enter'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium" style={{ color: 'var(--alice-muted)' }}>
                Owner Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 absolute left-3 top-3 opacity-60" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl border bg-white/40 dark:bg-white/5 focus:outline-none"
                  style={{ borderColor: 'var(--alice-border)' }}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium" style={{ color: 'var(--alice-muted)' }}>
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 absolute left-3 top-3 opacity-60" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter owner password"
                  className="w-full pl-9 pr-10 py-2.5 text-sm rounded-xl border bg-white/40 dark:bg-white/5 focus:outline-none"
                  style={{ borderColor: 'var(--alice-border)' }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  className="absolute right-2.5 top-2.5 p-1 opacity-70 hover:opacity-100"
                  aria-label="Toggle password visibility"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {(requires2FA || authStatus.totpEnabled) && (
              <div className="space-y-1.5">
                <label className="flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--alice-muted)' }}>
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>2FA Authenticator Code (TOTP)</span>
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  placeholder="6-digit code"
                  className="w-full px-3 py-2.5 text-sm alice-mono rounded-xl border bg-white/40 dark:bg-white/5 focus:outline-none"
                  style={{ borderColor: 'var(--alice-border)' }}
                />
              </div>
            )}

            {useEmailOtp && (
              <div className="space-y-1.5">
                <label className="flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--alice-muted)' }}>
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Email OTP Verification Code</span>
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  placeholder="Enter 6-digit OTP"
                  className="w-full px-3 py-2.5 text-sm alice-mono rounded-xl border bg-white/40 dark:bg-white/5 focus:outline-none"
                  style={{ borderColor: 'var(--alice-border)' }}
                />
              </div>
            )}

            <div className="flex items-center justify-between text-xs pt-1">
              <button
                type="button"
                onClick={handleRequestOtp}
                className="underline hover:opacity-80"
                style={{ color: 'var(--alice-muted)' }}
              >
                Verify with Email OTP
              </button>
              <span style={{ color: 'var(--alice-muted)' }}>Single-Owner Access</span>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="alice-btn-3d w-full py-2.5 px-4 rounded-xl font-semibold text-sm disabled:opacity-50"
              style={{
                backgroundColor: 'var(--alice-accent)',
                color: 'var(--alice-accent-text)',
              }}
            >
              {loading ? 'Verifying...' : 'Sign In to ALICE NEXUS'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
