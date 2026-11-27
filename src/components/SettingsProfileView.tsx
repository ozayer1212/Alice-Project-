import React, { useEffect, useState } from 'react';
import {
  Database,
  LogOut,
  Palette,
  Phone,
  Shield,
  Terminal,
  Trash2,
  User,
  Volume2,
} from 'lucide-react';
import { apiFetch, playAliceVoice, stopAliceVoice, unlockAliceAudio } from '../lib/api';
import type { AliceSettings, OwnerProfile, SessionInfo, ThemeId } from '../types';
import { LiveVoicePanel } from './LiveVoicePanel';

interface SettingsProfileViewProps {
  mode: 'settings' | 'profile';
  owner: OwnerProfile;
  settings: AliceSettings;
  onUpdateSettings: (patch: Partial<AliceSettings>) => void;
  onOwnerUpdated: (owner: OwnerProfile) => void;
}

const THEME_OPTIONS: Array<{ id: ThemeId; name: string; desc: string; swatches: string[] }> = [
  {
    id: 'romantic',
    name: 'Romantic',
    desc: 'Powder pink, lilac, warm cream glass',
    swatches: ['#FFF5F7', '#FFB6C1', '#C8A2C8'],
  },
  {
    id: 'cyber',
    name: 'Cyber Lab',
    desc: 'Midnight grid, electric cyan, matrix green',
    swatches: ['#0A0E27', '#00F0FF', '#00FF88'],
  },
  {
    id: 'cute',
    name: 'Cute Studio',
    desc: 'Kawaii pastel pink, lavender, butter yellow',
    swatches: ['#FFFFFF', '#FF8FB1', '#B794F6'],
  },
  {
    id: 'professional',
    name: 'Professional',
    desc: 'Clean dark slate, crisp blue accent',
    swatches: ['#1E1E2E', '#3B82F6', '#64748B'],
  },
];

export const SettingsProfileView: React.FC<SettingsProfileViewProps> = ({
  mode,
  owner,
  settings,
  onUpdateSettings,
  onOwnerUpdated,
}) => {
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [manualSecret, setManualSecret] = useState<string | null>(null);
  const [totpVerifyCode, setTotpVerifyCode] = useState('');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const [testingVoice, setTestingVoice] = useState(false);
  const [liveVoiceOpen, setLiveVoiceOpen] = useState(false);
  const [backupFile, setBackupFile] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadSessions = async () => {
    const res = await apiFetch<{ sessions: SessionInfo[] }>('/api/auth/sessions');
    setSessions(res.sessions);
  };

  useEffect(() => {
    void loadSessions();
  }, []);

  const handleTestVoice = async () => {
    unlockAliceAudio();
    if (testingVoice) {
      stopAliceVoice();
      setTestingVoice(false);
      return;
    }
    setTestingVoice(true);
    setError(null);
    try {
      const sampleText =
        settings.language === 'fa'
          ? 'سلام رفیق! صدای من الان کاملاً آماده است.'
          : settings.language === 'prs'
            ? 'سلام داداش جان! صدای مه همینطور گرم و واضح است.'
            : 'Hey Ozayer! ALICE voice system is sounding warm and ready.';
      await playAliceVoice(sampleText, {
        voiceName: settings.voiceName,
        speed: settings.voiceSpeed,
        pitch: settings.voicePitch,
        volume: Math.max(0.25, settings.voiceVolume),
        muted: false,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Voice test failed');
    } finally {
      setTestingVoice(false);
    }
  };

  const handleSetup2fa = async () => {
    setError(null);
    try {
      const res = await apiFetch<{ qrDataUrl: string; manualSecret: string }>('/api/auth/2fa/setup', {
        method: 'POST',
      });
      setQrDataUrl(res.qrDataUrl);
      setManualSecret(res.manualSecret);
    } catch (err) {
      setError(err instanceof Error ? err.message : '2FA setup failed');
    }
  };

  const handleEnable2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/auth/2fa/enable', {
        method: 'POST',
        body: JSON.stringify({ code: totpVerifyCode }),
      });
      setQrDataUrl(null);
      setManualSecret(null);
      setTotpVerifyCode('');
      onOwnerUpdated({ ...owner, totpEnabled: true });
      setNotice('2FA authenticator enabled.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid verification code');
    }
  };

  const handleDisable2fa = async () => {
    await apiFetch('/api/auth/2fa/disable', { method: 'POST' });
    onOwnerUpdated({ ...owner, totpEnabled: false });
    setNotice('2FA authenticator disabled.');
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setNotice('Master password updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password change failed');
    }
  };

  const handleRevokeSession = async (id: string) => {
    await apiFetch(`/api/auth/sessions/${id}`, { method: 'DELETE' });
    await loadSessions();
  };

  const handleLogoutOthers = async () => {
    await apiFetch('/api/auth/logout-others', { method: 'POST' });
    await loadSessions();
    setNotice('Signed out all other devices.');
  };

  const handleExportBackup = async () => {
    setError(null);
    const res = await apiFetch<{ fileName: string; sizeBytes: number }>('/api/backup/export', {
      method: 'POST',
    });
    setBackupFile(res.fileName);
    setNotice(`Backup snapshot saved (${Math.round(res.sizeBytes / 1024)} KB).`);
  };

  return (
    <div className="space-y-6">
      {notice && (
        <div className="p-3 rounded-xl text-xs border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}
      {error && (
        <div className="p-3 rounded-xl text-xs border border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {mode === 'settings' && (
        <>
          {/* Themes */}
          <section className="alice-surface p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Palette className="w-4 h-4" style={{ color: 'var(--alice-accent)' }} />
                <h2 className="alice-display text-lg font-semibold">Graphic Themes</h2>
              </div>

              <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.autoTheme}
                  onChange={(e) => onUpdateSettings({ autoTheme: e.target.checked })}
                />
                <span>Auto-switch theme per active module (e.g., Cyber Lab in SOC)</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {THEME_OPTIONS.map((t) => {
                const active = settings.theme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onUpdateSettings({ theme: t.id })}
                    className="alice-surface-flat p-4 text-left space-y-2 transition-colors"
                    style={{
                      borderColor: active ? 'var(--alice-accent)' : 'var(--alice-border)',
                    }}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold">{t.name}</span>
                      <div className="flex items-center gap-1">
                        {t.swatches.map((hex) => (
                          <span
                            key={hex}
                            className="w-3 h-3 rounded-full border border-white/20"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </div>
                    <p className="text-xs" style={{ color: 'var(--alice-muted)' }}>
                      {t.desc}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Voice System */}
          <section className="alice-surface p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Volume2 className="w-4 h-4" style={{ color: 'var(--alice-accent)' }} />
                <h2 className="alice-display text-lg font-semibold">ALICE Voice System (Female TTS & STT)</h2>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setLiveVoiceOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border"
                  style={{ borderColor: 'var(--alice-border)' }}
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>Live Voice Call</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleTestVoice()}
                  className="px-3.5 py-2 text-xs font-semibold rounded-lg"
                  style={{ backgroundColor: 'var(--alice-accent)', color: 'var(--alice-accent-text)' }}
                >
                  {testingVoice ? 'Stop Voice' : 'Test ALICE Voice'}
                </button>
              </div>
            </div>

            {liveVoiceOpen && (
              <LiveVoicePanel
                settings={settings}
                onUpdateSettings={onUpdateSettings}
                onClose={() => setLiveVoiceOpen(false)}
              />
            )}

            <div className="grid grid-cols-1 md:grid-cols-5 gap-4 text-xs">
              <div>
                <label className="block mb-1.5" style={{ color: 'var(--alice-muted)' }}>
                  Female Voice Persona
                </label>
                <select
                  value={settings.voiceName}
                  onChange={(e) => onUpdateSettings({ voiceName: e.target.value as 'Kore' | 'Zephyr' })}
                  className="w-full px-3 py-2 rounded-lg border bg-transparent"
                  style={{ borderColor: 'var(--alice-border)' }}
                >
                  <option value="Kore">Kore (Warm & Natural)</option>
                  <option value="Zephyr">Zephyr (Bright & Friendly)</option>
                </select>
              </div>

              <div>
                <label className="block mb-1.5" style={{ color: 'var(--alice-muted)' }}>
                  Speed ({settings.voiceSpeed.toFixed(2)}x)
                </label>
                <input
                  type="range"
                  min={0.75}
                  max={1.4}
                  step={0.05}
                  value={settings.voiceSpeed}
                  onChange={(e) => onUpdateSettings({ voiceSpeed: Number(e.target.value) })}
                  className="w-full"
                />
              </div>

              <div>
                <label className="block mb-1.5" style={{ color: 'var(--alice-muted)' }}>
                  Pitch ({settings.voicePitch.toFixed(2)}x)
                </label>
                <input
                  type="range"
                  min={0.75}
                  max={1.3}
                  step={0.05}
                  value={settings.voicePitch}
                  onChange={(e) => onUpdateSettings({ voicePitch: Number(e.target.value) })}
                  className="w-full"
                />
              </div>

              <div>
                <label className="block mb-1.5" style={{ color: 'var(--alice-muted)' }}>
                  Volume ({Math.round(settings.voiceVolume * 100)}%)
                </label>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.voiceVolume}
                  onChange={(e) => onUpdateSettings({ voiceVolume: Number(e.target.value) })}
                  className="w-full"
                />
              </div>

              <div className="flex flex-col justify-center gap-2">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.voiceMuted}
                    onChange={(e) => onUpdateSettings({ voiceMuted: e.target.checked })}
                  />
                  <span>Mute Voice Output</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.wakeWordEnabled}
                    onChange={(e) => onUpdateSettings({ wakeWordEnabled: e.target.checked })}
                  />
                  <span>Wake-word ("Hey ALICE") Ready</span>
                </label>
              </div>
            </div>
          </section>

          {/* Backups & Termux Deployment Guide */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="alice-surface p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4" style={{ color: 'var(--alice-accent)' }} />
                <h3 className="alice-display text-base font-semibold">Database Backup Snapshot</h3>
              </div>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--alice-muted)' }}>
                Export your entire SQLite vault (conversations, memories, Programming Studio files,
                security reports, creative gallery, and settings) as a JSON archive.
              </p>
              <button
                type="button"
                onClick={() => void handleExportBackup()}
                className="px-4 py-2 text-xs font-semibold rounded-lg"
                style={{ backgroundColor: 'var(--alice-accent)', color: 'var(--alice-accent-text)' }}
              >
                Create Backup Snapshot
              </button>
              {backupFile && (
                <div className="text-xs alice-mono" style={{ color: 'var(--alice-muted)' }}>
                  Saved in ./backups/{backupFile}
                </div>
              )}
            </div>

            <div className="alice-surface p-6 space-y-3">
              <div className="flex items-center gap-2">
                <Terminal className="w-4 h-4" style={{ color: 'var(--alice-accent)' }} />
                <h3 className="alice-display text-base font-semibold">Termux (Android) Run Guide</h3>
              </div>
              <pre
                className="p-3 rounded-lg text-[11px] alice-mono overflow-x-auto border bg-black/25"
                style={{ borderColor: 'var(--alice-border)' }}
              >{`pkg update -y && pkg upgrade -y
pkg install -y nodejs python git sqlite openssl
npm install
export GEMINI_API_KEY="your_server_key"
npm run build && npm start`}</pre>
            </div>
          </section>
        </>
      )}

      {mode === 'profile' && (
        <>
          {/* Owner Profile + 2FA */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="alice-surface p-6 space-y-4">
              <div className="flex items-center gap-2">
                <User className="w-4 h-4" style={{ color: 'var(--alice-accent)' }} />
                <h2 className="alice-display text-lg font-semibold">Owner Profile & Password</h2>
              </div>

              <div className="text-xs space-y-1" style={{ color: 'var(--alice-muted)' }}>
                <div>Owner: {owner.displayName}</div>
                <div>Email: {owner.email}</div>
                <div>Access Scope: Unlimited Single-Owner Mode</div>
              </div>

              <form onSubmit={handleChangePassword} className="space-y-3 pt-2 border-t" style={{ borderColor: 'var(--alice-border)' }}>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Current password"
                  className="w-full px-3 py-2 text-xs rounded-lg border bg-transparent"
                  style={{ borderColor: 'var(--alice-border)' }}
                />
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="New master password (min 8 chars)"
                  className="w-full px-3 py-2 text-xs rounded-lg border bg-transparent"
                  style={{ borderColor: 'var(--alice-border)' }}
                />
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold rounded-lg"
                  style={{ backgroundColor: 'var(--alice-accent)', color: 'var(--alice-accent-text)' }}
                >
                  Update Password
                </button>
              </form>
            </div>

            <div className="alice-surface p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4" style={{ color: 'var(--alice-accent)' }} />
                <h2 className="alice-display text-lg font-semibold">Two-Factor Authentication (TOTP)</h2>
              </div>

              <p className="text-xs" style={{ color: 'var(--alice-muted)' }}>
                Status: {owner.totpEnabled ? 'Enabled (Protected with Authenticator App)' : 'Not enabled'}
              </p>

              {!owner.totpEnabled && !qrDataUrl && (
                <button
                  type="button"
                  onClick={() => void handleSetup2fa()}
                  className="px-4 py-2 text-xs font-semibold rounded-lg"
                  style={{ backgroundColor: 'var(--alice-accent)', color: 'var(--alice-accent-text)' }}
                >
                  Configure 2FA Authenticator
                </button>
              )}

              {qrDataUrl && (
                <form onSubmit={handleEnable2fa} className="space-y-3">
                  <img src={qrDataUrl} alt="TOTP 2FA QR Code" className="w-40 h-40 rounded-lg bg-white p-2" />
                  {manualSecret && (
                    <div className="text-xs alice-mono break-all" style={{ color: 'var(--alice-muted)' }}>
                      Secret: {manualSecret}
                    </div>
                  )}
                  <div className="flex gap-2">
                    <input
                      type="text"
                      maxLength={6}
                      value={totpVerifyCode}
                      onChange={(e) => setTotpVerifyCode(e.target.value)}
                      placeholder="6-digit verification code"
                      className="flex-1 px-3 py-2 text-xs alice-mono rounded-lg border bg-transparent"
                      style={{ borderColor: 'var(--alice-border)' }}
                    />
                    <button
                      type="submit"
                      className="px-4 py-2 text-xs font-semibold rounded-lg"
                      style={{ backgroundColor: 'var(--alice-accent)', color: 'var(--alice-accent-text)' }}
                    >
                      Verify & Enable
                    </button>
                  </div>
                </form>
              )}

              {owner.totpEnabled && (
                <button
                  type="button"
                  onClick={() => void handleDisable2fa()}
                  className="px-4 py-2 text-xs font-medium rounded-xl border border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300"
                >
                  Disable 2FA
                </button>
              )}
            </div>
          </section>

          {/* Active Sessions */}
          <section className="alice-surface p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="alice-display text-base font-semibold">Active Owner Sessions</h3>
              <button
                type="button"
                onClick={() => void handleLogoutOthers()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border"
                style={{ borderColor: 'var(--alice-border)' }}
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out Other Devices</span>
              </button>
            </div>

            <div className="divide-y" style={{ borderColor: 'var(--alice-border)' }}>
              {sessions.map((s) => (
                <div key={s.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium truncate">
                      {s.device_label} {s.isCurrent ? '(Current Session)' : ''}
                    </div>
                    <div className="alice-mono mt-0.5" style={{ color: 'var(--alice-muted)' }}>
                      <span>{s.ip_address}</span>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span>Last seen {new Date(s.last_seen_at).toLocaleString()}</span>
                    </div>
                  </div>
                  {!s.isCurrent && (
                    <button
                      type="button"
                      onClick={() => void handleRevokeSession(s.id)}
                      aria-label="Revoke session"
                      className="p-1.5 rounded border hover:opacity-80"
                      style={{ borderColor: 'var(--alice-border)' }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
};
