import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Code2,
  FolderOpen,
  MessageSquare,
  Palette,
  Shield,
  Terminal,
  User,
  Volume2,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { AliceSettings, ModuleId, OwnerProfile } from '../types';
import { Alice3DCompanion } from './Alice3DCompanion';

interface DashboardOverview {
  stats: {
    conversations: number;
    messages: number;
    projects: number;
    securityScans: number;
    artworks: number;
    vaultFiles: number;
  };
  recentConversations: Array<{ id: string; title: string; mode: string; updated_at: string }>;
  recentScans: Array<{
    id: string;
    module_id: string;
    target_label: string;
    risk_level: string;
    created_at: string;
  }>;
}

interface DashboardViewProps {
  owner: OwnerProfile;
  settings: AliceSettings;
  onNavigate: (module: ModuleId) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  owner,
  settings,
  onNavigate,
}) => {
  const [data, setData] = useState<DashboardOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    apiFetch<DashboardOverview>('/api/dashboard/overview')
      .then((res) => {
        if (active) {
          setData(res);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Could not load overview');
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const greeting =
    settings.language === 'fa'
      ? `سلام ${owner.displayName} رفیق! چه خبر؟ امروز چیکار کنیم؟`
      : settings.language === 'prs'
        ? `سلام داداش ${owner.displayName}! چطور استی؟ همینجا استم برایت.`
        : `Hey ${owner.displayName}! Ready whenever you are — what are we building today?`;

  const modules: Array<{
    id: ModuleId;
    title: string;
    subtitle: string;
    detail: string;
    gradient: string;
    icon: React.FC<{ className?: string }>;
  }> = [
    {
      id: 'chat',
      title: 'ALICE AI Core',
      subtitle: 'Multilingual Companion & Memory',
      detail: 'Tehrani Persian, Afghan Dari, and casual English chat with FTS5 semantic recall and voice.',
      gradient: 'linear-gradient(135deg, #ff8fab, #db3b76)',
      icon: MessageSquare,
    },
    {
      id: 'voice',
      title: 'ALICE Voice Studio',
      subtitle: 'Live Call · Female TTS & STT',
      detail: 'Real-time two-way Gemini voice call, speed/pitch sliders, text-to-speech, and transcription.',
      gradient: 'linear-gradient(135deg, #c084fc, #8b5cf6)',
      icon: Volume2,
    },
    {
      id: 'studio',
      title: 'Programming Studio',
      subtitle: 'IDE & Live WebSocket Terminal',
      detail: 'Multi-language editor, AI prompt-to-code, version snapshots, and Termux-ready terminal.',
      gradient: 'linear-gradient(135deg, #60a5fa, #3b82f6)',
      icon: Code2,
    },
    {
      id: 'security',
      title: 'Cybersecurity SOC',
      subtitle: '12 Defensive Audit Modules',
      detail: 'OWASP review, log triage, local password audit, hardening, and PDF/HTML/JSON reports.',
      gradient: 'linear-gradient(135deg, #34d399, #059669)',
      icon: Shield,
    },
    {
      id: 'creative',
      title: 'Creative Studio',
      subtitle: 'AI Artwork & 300 DPI Export',
      detail: 'Style-guided poster and vector compositions with gallery search, favorites, and PNG/JPG export.',
      gradient: 'linear-gradient(135deg, #fbbf24, #f59e0b)',
      icon: Palette,
    },
    {
      id: 'files',
      title: 'File Manager',
      subtitle: 'Encrypted Vault & AI Analysis',
      detail: 'Upload images, audio, PDFs, or source archives for instant preview and AI inspection.',
      gradient: 'linear-gradient(135deg, #38bdf8, #0284c7)',
      icon: FolderOpen,
    },
    {
      id: 'settings',
      title: 'Themes & Termux',
      subtitle: '4 Themes · Backups · Guide',
      detail: 'Switch Romantic, Cyber Lab, Cute Studio, or Professional themes and export database backups.',
      gradient: 'linear-gradient(135deg, #f472b6, #a855f7)',
      icon: Terminal,
    },
    {
      id: 'profile',
      title: 'Owner & 2FA Security',
      subtitle: 'TOTP · Active Sessions',
      detail: 'Manage Ozayer Jan’s master passcode, 2FA authenticator QR setup, and active device sessions.',
      gradient: 'linear-gradient(135deg, #fb7185, #e11d48)',
      icon: User,
    },
  ];

  return (
    <div className="space-y-8">
      <section className="alice-3d-bubble-card p-6 md:p-8 grid grid-cols-1 lg:grid-cols-12 items-center gap-6">
        <div className="lg:col-span-8 space-y-5">
          <div className="space-y-2.5 max-w-2xl">
            <div className="text-xs font-medium" style={{ color: 'var(--alice-muted)' }}>
              <span>ALICE NEXUS</span>
              <span className="mx-2" aria-hidden="true">·</span>
              <span>Owner: {owner.displayName}</span>
              <span className="mx-2" aria-hidden="true">·</span>
              <span>Unlimited Mode Active</span>
            </div>
            <h2 className="alice-display text-2xl md:text-3xl font-bold leading-snug" dir="auto">
              {greeting}
            </h2>
            <p className="text-sm leading-relaxed" style={{ color: 'var(--alice-muted)' }}>
              All AI core reasoning, programming, defensive SOC diagnostics, creative studio exports, and
              voice tools are open with zero artificial limits.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('chat')}
              className="alice-btn-3d inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-xl whitespace-nowrap shrink-0"
              style={{
                backgroundColor: 'var(--alice-accent)',
                color: 'var(--alice-accent-text)',
              }}
            >
              <span>Open AI Chat</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('voice')}
              className="alice-btn-3d-secondary inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-xl border whitespace-nowrap shrink-0"
              style={{ borderColor: 'var(--alice-border)' }}
            >
              <Volume2 className="w-4 h-4" style={{ color: 'var(--alice-accent)' }} />
              <span>Voice Studio</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('studio')}
              className="alice-btn-3d-secondary inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-xl border whitespace-nowrap shrink-0"
              style={{ borderColor: 'var(--alice-border)' }}
            >
              <Code2 className="w-4 h-4" style={{ color: 'var(--alice-accent-2)' }} />
              <span>Open IDE</span>
            </button>
          </div>
        </div>

        {/* Interactive 3D Companion Stage */}
        <div className="lg:col-span-4 flex flex-col items-center justify-center">
          <div
            className="w-56 h-56 sm:w-64 sm:h-64 rounded-full flex items-center justify-center relative"
            style={{
              background:
                'radial-gradient(circle at 50% 42%, rgba(255, 143, 177, 0.24), rgba(167, 139, 250, 0.14) 55%, transparent 74%)',
            }}
          >
            <Alice3DCompanion theme={settings.theme} className="w-full h-full" />
          </div>
          <span className="text-[11px] font-medium mt-1" style={{ color: 'var(--alice-muted)' }}>
            Move cursor or tap ALICE
          </span>
        </div>
      </section>

      {error && (
        <div className="p-4 rounded-lg border text-sm" style={{ borderColor: 'rgba(220,38,38,0.4)' }}>
          {error}
        </div>
      )}

      {/* Metrics Row */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        {[
          { label: 'Chats', value: data?.stats.conversations ?? 0 },
          { label: 'Memories', value: data?.stats.messages ?? 0 },
          { label: 'Projects', value: data?.stats.projects ?? 0 },
          { label: 'SOC Audits', value: data?.stats.securityScans ?? 0 },
          { label: 'Artworks', value: data?.stats.artworks ?? 0 },
          { label: 'Vault Files', value: data?.stats.vaultFiles ?? 0 },
        ].map((metric) => (
          <div key={metric.label} className="alice-3d-bubble-card p-4">
            <div className="text-xs font-medium" style={{ color: 'var(--alice-muted)' }}>
              {metric.label}
            </div>
            <div className="alice-mono text-2xl font-bold mt-1" style={{ color: 'var(--alice-accent)' }}>
              {loading ? '—' : metric.value}
            </div>
          </div>
        ))}
      </section>

      {/* Modules Grid */}
      <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
        {modules.map((mod) => {
          const Icon = mod.icon;
          return (
            <button
              key={mod.id}
              type="button"
              onClick={() => onNavigate(mod.id)}
              className="alice-3d-bubble-card p-6 text-left flex flex-col justify-between gap-5 group"
            >
              <div className="space-y-3.5">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-bold uppercase tracking-wider truncate" style={{ color: 'var(--alice-accent)' }}>
                    {mod.subtitle}
                  </span>
                  <span
                    className="alice-icon-3d w-11 h-11 shrink-0 inline-flex items-center justify-center text-white shadow-md group-hover:scale-110 transition-transform duration-200"
                    style={{ background: mod.gradient }}
                  >
                    <Icon className="w-5 h-5" />
                  </span>
                </div>
                <h3 className="alice-display text-xl font-bold group-hover:opacity-95">{mod.title}</h3>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--alice-muted)' }}>
                  {mod.detail}
                </p>
              </div>
              <div className="flex items-center gap-1.5 text-xs font-semibold pt-2 border-t border-white/10" style={{ color: 'var(--alice-accent)' }}>
                <span>Launch Workspace</span>
                <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
              </div>
            </button>
          );
        })}
      </section>

      {/* Recent Activity */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="alice-surface p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="alice-display text-base font-semibold">Recent Conversations</h3>
            <button
              type="button"
              onClick={() => onNavigate('chat')}
              className="text-xs font-medium hover:underline"
              style={{ color: 'var(--alice-accent)' }}
            >
              View All
            </button>
          </div>
          {!data || data.recentConversations.length === 0 ? (
            <p className="text-sm" style={{ color: 'var(--alice-muted)' }}>
              No conversations yet. Start chatting with ALICE to build long-term memory.
            </p>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--alice-border)' }}>
              {data.recentConversations.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onNavigate('chat')}
                  className="w-full py-3 flex items-center justify-between text-left hover:opacity-80"
                >
                  <div className="min-w-0 pr-4">
                    <div className="text-sm font-medium truncate" dir="auto">
                      {c.title}
                    </div>
                    <div className="text-xs mt-0.5" style={{ color: 'var(--alice-muted)' }}>
                      <span>{c.mode}</span>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span className="alice-mono">{new Date(c.updated_at).toLocaleDateString()}</span>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 shrink-0 opacity-60" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="alice-surface p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="alice-display text-base font-semibold">Recent Security Audits</h3>
            <button
              type="button"
              onClick={() => onNavigate('security')}
              className="text-xs font-medium hover:underline"
              style={{ color: 'var(--alice-accent)' }}
            >
              Open SOC
            </button>
          </div>
          {!data || data.recentScans.length === 0 ? (
            <p className="text-sm" style={{ color: 'var(--alice-muted)' }}>
              No security reports recorded yet. Run an authorized audit inside the SOC module.
            </p>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--alice-border)' }}>
              {data.recentScans.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onNavigate('security')}
                  className="w-full py-3 flex items-center justify-between text-left hover:opacity-80"
                >
                  <div className="min-w-0 pr-4">
                    <div className="text-sm font-medium truncate">{s.target_label}</div>
                    <div className="text-xs mt-0.5" style={{ color: 'var(--alice-muted)' }}>
                      <span>{s.module_id}</span>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span>Risk: {s.risk_level}</span>
                    </div>
                  </div>
                  <span className="text-xs alice-mono shrink-0" style={{ color: 'var(--alice-muted)' }}>
                    {new Date(s.created_at).toLocaleDateString()}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
