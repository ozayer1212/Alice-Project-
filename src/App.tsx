import React, { useEffect, useMemo, useState } from 'react';
import {
  Code2,
  FolderOpen,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  Palette,
  Settings,
  Shield,
  User,
  Volume2,
} from 'lucide-react';
import { AliceLogo } from './components/AliceLogo';
import { AuthView } from './components/AuthView';
import { ChatView } from './components/ChatView';
import { CreativeStudioView } from './components/CreativeStudioView';
import { CyberSecuritySocView } from './components/CyberSecuritySocView';
import { DashboardView } from './components/DashboardView';
import { FileManagerView } from './components/FileManagerView';
import { ProgrammingStudioView } from './components/ProgrammingStudioView';
import { SettingsProfileView } from './components/SettingsProfileView';
import { VoiceStudioView } from './components/VoiceStudioView';
import { apiFetch, setAuthToken } from './lib/api';
import type {
  AliceSettings,
  AuthStatus,
  ModuleId,
  OwnerProfile,
  ThemeId,
} from './types';

const DEFAULT_SETTINGS: AliceSettings = {
  theme: 'cute',
  autoTheme: true,
  language: 'auto',
  workMode: 'companion',
  model: 'gemini-4-hydrogen',
  thinkingLevel: 'MEDIUM',
  voiceName: 'Kore',
  voiceSpeed: 1.0,
  voicePitch: 1.0,
  voiceVolume: 0.9,
  voiceMuted: false,
  wakeWordEnabled: false,
};

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [owner, setOwner] = useState<OwnerProfile | null>(null);
  const [activeModule, setActiveModule] = useState<ModuleId>('dashboard');
  const [settings, setSettings] = useState<AliceSettings>(DEFAULT_SETTINGS);
  const [draftChatPrompt, setDraftChatPrompt] = useState<string | null>(null);

  const fetchAuthStatus = () => {
    apiFetch<AuthStatus>('/api/auth/status')
      .then((res) => setAuthStatus(res))
      .catch(() =>
        setAuthStatus({
          claimed: false,
          hasEnvPasscode: false,
          ownerEmail: 'ozayerazimi3@gmail.com',
          displayName: 'Ozayer Jan',
          totpEnabled: false,
        }),
      );
  };

  useEffect(() => {
    fetchAuthStatus();
  }, []);

  useEffect(() => {
    if (!owner) return;
    console.info('[ALICE App] Owner authenticated, loading saved settings...', {
      email: owner.email,
    });
    apiFetch<{ settings: Partial<AliceSettings> }>('/api/settings')
      .then((res) => {
        console.info('[ALICE App] Loaded settings from server:', res.settings);
        setSettings((prev) => ({ ...prev, ...res.settings }));
      })
      .catch((err) => {
        console.warn('[ALICE App] Failed to load server settings, using defaults:', err);
      });
  }, [owner]);

  const effectiveTheme: ThemeId = useMemo(() => {
    if (!settings.autoTheme) return settings.theme;
    if (activeModule === 'security') return 'cyber';
    if (activeModule === 'creative') return 'cute';
    return settings.theme;
  }, [settings.autoTheme, settings.theme, activeModule]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', effectiveTheme);
    if (effectiveTheme === 'cyber' || effectiveTheme === 'professional') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [effectiveTheme]);

  // Optional wake-word listener ("Hey ALICE") when enabled by owner
  useEffect(() => {
    if (!owner) {
      console.debug('[ALICE WakeWord] Skipped initialization: no authenticated owner.');
      return;
    }
    if (!settings.wakeWordEnabled) {
      console.debug('[ALICE WakeWord] Disabled in user settings.');
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    type SpeechRecognitionInstance = {
      continuous: boolean;
      interimResults: boolean;
      lang: string;
      onstart: (() => void) | null;
      onaudiostart: (() => void) | null;
      onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
      onerror: ((ev: { error?: string; message?: string }) => void) | null;
      onend: (() => void) | null;
      start: () => void;
      stop: () => void;
      abort: () => void;
    };

    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      console.warn('[ALICE WakeWord] SpeechRecognition / webkitSpeechRecognition is not supported in this browser.', {
        userAgent: navigator.userAgent,
        isSecureContext: window.isSecureContext,
      });
      return;
    }

    const langMap: Record<string, string> = {
      fa: 'fa-IR',
      prs: 'fa-AF',
      en: 'en-US',
      auto: navigator.language || 'fa-IR',
    };
    const targetLang = langMap[settings.language] || 'fa-IR';

    console.info('[ALICE WakeWord] Initializing SpeechRecognition...', {
      lang: targetLang,
      isSecureContext: window.isSecureContext,
      hasMediaDevices: Boolean(navigator.mediaDevices?.getUserMedia),
    });

    const recognition = new SpeechRec();
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.lang = targetLang;

    let disposed = false;
    let isRunning = false;
    let fatalError = false;
    let restartTimer: number | null = null;
    let gestureRetryAttached = false;

    const startRecognition = (source: string) => {
      if (disposed || isRunning || fatalError) return;
      try {
        console.debug(`[ALICE WakeWord] Calling recognition.start() (${source})...`);
        recognition.start();
      } catch (err) {
        const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
        console.error(`[ALICE WakeWord] Synchronous recognition.start() failed (${source}):`, msg, err);
        attachGestureRetry();
      }
    };

    const onUserGesture = () => {
      gestureRetryAttached = false;
      window.removeEventListener('pointerdown', onUserGesture);
      window.removeEventListener('keydown', onUserGesture);
      console.info('[ALICE WakeWord] Retrying SpeechRecognition initialization after user gesture...');
      fatalError = false;
      startRecognition('user-gesture');
    };

    const attachGestureRetry = () => {
      if (disposed || gestureRetryAttached) return;
      gestureRetryAttached = true;
      console.info('[ALICE WakeWord] Waiting for next user interaction (pointerdown/keydown) to retry SpeechRecognition...');
      window.addEventListener('pointerdown', onUserGesture, { once: true });
      window.addEventListener('keydown', onUserGesture, { once: true });
    };

    recognition.onstart = () => {
      isRunning = true;
      console.info('[ALICE WakeWord] SpeechRecognition started and listening.', { lang: targetLang });
    };

    recognition.onaudiostart = () => {
      console.debug('[ALICE WakeWord] Audio capture started for SpeechRecognition.');
    };

    recognition.onresult = (event) => {
      const idx = event.results.length - 1;
      const transcript = event.results[idx]?.[0]?.transcript?.toLowerCase() || '';
      console.debug('[ALICE WakeWord] Transcript received:', transcript);
      if (transcript.includes('alice') || transcript.includes('آلیس') || transcript.includes('اليس')) {
        console.info('[ALICE WakeWord] Wake word matched! Switching to chat module.');
        setActiveModule('chat');
      }
    };

    recognition.onerror = (event) => {
      isRunning = false;
      const errCode = event?.error || 'unknown';
      const errMsg = event?.message || '';
      console.error('[ALICE WakeWord] SpeechRecognition error:', {
        error: errCode,
        message: errMsg,
        lang: targetLang,
      });
      if (errCode === 'not-allowed' || errCode === 'service-not-allowed' || errCode === 'audio-capture') {
        fatalError = true;
        console.warn('[ALICE WakeWord] Halting auto-restart due to permission/hardware error:', errCode);
        if (errCode === 'not-allowed') {
          attachGestureRetry();
        }
      }
    };

    recognition.onend = () => {
      isRunning = false;
      console.debug('[ALICE WakeWord] SpeechRecognition ended.', { disposed, fatalError });
      if (!disposed && !fatalError) {
        restartTimer = window.setTimeout(() => {
          startRecognition('auto-restart');
        }, 600);
      }
    };

    startRecognition('effect-mount');

    return () => {
      disposed = true;
      if (restartTimer !== null) {
        window.clearTimeout(restartTimer);
      }
      if (gestureRetryAttached) {
        window.removeEventListener('pointerdown', onUserGesture);
        window.removeEventListener('keydown', onUserGesture);
      }
      try {
        recognition.stop();
      } catch {
        // Ignore cleanup error
      }
    };
  }, [owner, settings.wakeWordEnabled, settings.language]);

  const handleUpdateSettings = (patch: Partial<AliceSettings>) => {
    console.info('[ALICE App] Updating settings:', patch);
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      void apiFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(patch),
      }).catch((err) => {
        console.error('[ALICE App] Failed to persist settings patch:', patch, err);
      });
      return next;
    });
  };

  const handleSignOut = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore logout network error
    }
    setAuthToken(null);
    setOwner(null);
    setActiveModule('dashboard');
    fetchAuthStatus();
  };

  const bgClass =
    effectiveTheme === 'cyber'
      ? 'cyber-grid-bg'
      : effectiveTheme === 'romantic'
        ? 'romantic-ambient-bg'
        : effectiveTheme === 'cute'
          ? 'cute-ambient-bg'
          : '';

  const ambientOrbs = (
    <div className="pointer-events-none fixed inset-0 overflow-hidden -z-10" aria-hidden="true">
      <div
        className="alice-glass-orb absolute -top-24 -left-20 w-96 h-96 rounded-full blur-3xl opacity-60"
        style={{ background: 'radial-gradient(circle, var(--alice-accent) 0%, transparent 70%)' }}
      />
      <div
        className="alice-glass-orb absolute top-1/3 -right-24 w-[28rem] h-[28rem] rounded-full blur-3xl opacity-55"
        style={{
          animationDelay: '-4s',
          background: 'radial-gradient(circle, var(--alice-accent-2) 0%, transparent 70%)',
        }}
      />
      <div
        className="alice-glass-orb absolute -bottom-24 left-1/3 w-96 h-96 rounded-full blur-3xl opacity-45"
        style={{
          animationDelay: '-8s',
          background:
            effectiveTheme === 'cute'
              ? 'radial-gradient(circle, #7dd3fc 0%, transparent 70%)'
              : 'radial-gradient(circle, var(--alice-accent) 0%, transparent 72%)',
        }}
      />
    </div>
  );

  if (!authStatus) {
    return (
      <div className="min-h-screen flex items-center justify-center relative isolate">
        {ambientOrbs}
        <AliceLogo size={52} animated />
      </div>
    );
  }

  if (!owner) {
    return (
      <div className={`min-h-screen relative isolate ${bgClass}`}>
        {ambientOrbs}
        <AuthView
          authStatus={authStatus}
          onAuthenticated={(loggedOwner) => setOwner(loggedOwner)}
          onRefreshStatus={fetchAuthStatus}
        />
      </div>
    );
  }

  const navItems: Array<{ id: ModuleId; label: string; icon: React.FC<{ className?: string }> }> = [
    { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
    { id: 'chat', label: 'Chat', icon: MessageSquare },
    { id: 'voice', label: 'Voice', icon: Volume2 },
    { id: 'studio', label: 'Code', icon: Code2 },
    { id: 'security', label: 'SOC', icon: Shield },
    { id: 'creative', label: 'Studio', icon: Palette },
    { id: 'files', label: 'Files', icon: FolderOpen },
    { id: 'settings', label: 'Settings', icon: Settings },
    { id: 'profile', label: 'Profile', icon: User },
  ];

  return (
    <div className={`min-h-screen flex flex-col relative isolate ${bgClass}`}>
      {ambientOrbs}
      {/* Clean Top Bar Contract: Brand — Single-line Nav Links — Primary Action */}
      <header className="alice-glass-nav sticky top-0 z-30 border-b px-5 py-3 flex items-center justify-between gap-6">
        <button
          type="button"
          onClick={() => setActiveModule('dashboard')}
          className="flex items-center gap-2.5 whitespace-nowrap shrink-0 text-left"
        >
          <AliceLogo size={32} />
          <span className="alice-display text-base font-bold tracking-tight">ALICE NEXUS</span>
        </button>

        <nav className="hidden lg:flex items-center gap-5 overflow-x-auto">
          {navItems.map((item) => {
            const active = activeModule === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveModule(item.id)}
                className="text-sm font-medium whitespace-nowrap shrink-0 pb-0.5 transition-colors border-b-2"
                style={{
                  color: active ? 'var(--alice-accent)' : 'var(--alice-muted)',
                  borderColor: active ? 'var(--alice-accent)' : 'transparent',
                }}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="alice-btn-3d-secondary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 border"
            style={{ borderColor: 'var(--alice-border)' }}
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </header>

      {/* Mobile & Tablet Horizontal Nav */}
      <nav className="alice-glass-nav lg:hidden flex items-center gap-2 px-4 py-2 overflow-x-auto border-b">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeModule === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveModule(item.id)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0"
              style={{
                backgroundColor: active ? 'var(--alice-accent)' : 'transparent',
                color: active ? 'var(--alice-accent-text)' : 'var(--alice-muted)',
              }}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Main Content Container */}
      <main className="flex-1 w-full max-w-[1380px] mx-auto px-4 sm:px-6 py-6">
        {activeModule === 'dashboard' && (
          <DashboardView
            owner={owner}
            settings={settings}
            onNavigate={(mod) => setActiveModule(mod)}
          />
        )}

        {activeModule === 'chat' && (
          <ChatView
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
            draftPrompt={draftChatPrompt}
            onConsumeDraft={() => setDraftChatPrompt(null)}
          />
        )}

        {activeModule === 'voice' && (
          <VoiceStudioView settings={settings} onUpdateSettings={handleUpdateSettings} />
        )}

        {activeModule === 'studio' && <ProgrammingStudioView settings={settings} />}

        {activeModule === 'security' && <CyberSecuritySocView settings={settings} />}

        {activeModule === 'creative' && (
          <CreativeStudioView
            onSendToChat={(promptText) => {
              setDraftChatPrompt(promptText);
              setActiveModule('chat');
            }}
          />
        )}

        {activeModule === 'files' && <FileManagerView settings={settings} />}

        {(activeModule === 'settings' || activeModule === 'profile') && (
          <SettingsProfileView
            mode={activeModule}
            owner={owner}
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
            onOwnerUpdated={(updated) => setOwner(updated)}
          />
        )}
      </main>

      {/* Cute Studio Corner Companion Card */}
      {effectiveTheme === 'cute' && activeModule !== 'chat' && (
        <button
          type="button"
          onClick={() => setActiveModule('chat')}
          aria-label="Open ALICE Chat"
          className="hidden xl:flex fixed bottom-5 right-5 alice-surface alice-card-3d p-2.5 items-center gap-2.5"
        >
          <img
            src="/src/assets/images/studio_sample_kawaii_1795753397291.jpg"
            alt="ALICE Cute Studio Companion"
            referrerPolicy="no-referrer"
            className="w-10 h-10 rounded-xl object-cover shadow-sm"
          />
          <div className="pr-2 text-left">
            <div className="text-xs font-bold">ALICE</div>
            <div className="text-[11px]" style={{ color: 'var(--alice-muted)' }}>
              Chat with me
            </div>
          </div>
        </button>
      )}
    </div>
  );
}
