import React, { useEffect, useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  Info,
  KeyRound,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiFetch } from '../lib/api';
import type { AliceSettings, SecurityFinding, SecurityScan, SocModule } from '../types';

interface CyberSecuritySocViewProps {
  settings: AliceSettings;
}

interface PasswordAuditResult {
  score: number;
  riskLevel: 'Critical' | 'High' | 'Medium' | 'Low';
  entropyBits: number;
  length: number;
  checks: Array<{ label: string; passed: boolean }>;
  estimatedCrackTime: string;
  recommendations: string[];
}

export const CyberSecuritySocView: React.FC<CyberSecuritySocViewProps> = ({ settings }) => {
  const [modules, setModules] = useState<SocModule[]>([]);
  const [selectedModuleId, setSelectedModuleId] = useState<string>('secure-code-audit');
  const [targetLabel, setTargetLabel] = useState('Ozayer Local Workspace');
  const [inputArtifact, setInputArtifact] = useState('');
  const [authorizedConfirmed, setAuthorizedConfirmed] = useState(false);

  const [scans, setScans] = useState<SecurityScan[]>([]);
  const [activeScan, setActiveScan] = useState<SecurityScan | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Local password audit state
  const [candidatePwd, setCandidatePwd] = useState('');
  const [pwdResult, setPwdResult] = useState<PasswordAuditResult | null>(null);

  useEffect(() => {
    apiFetch<{ modules: SocModule[] }>('/api/soc/modules').then((r) => setModules(r.modules));
    apiFetch<{ scans: SecurityScan[] }>('/api/soc/scans').then((r) => {
      setScans(r.scans);
      if (r.scans.length > 0) setActiveScan(r.scans[0]);
    });
  }, []);

  const currentModule = useMemo(
    () => modules.find((m) => m.id === selectedModuleId),
    [modules, selectedModuleId],
  );

  const chartData = useMemo(() => {
    const counts = { Critical: 0, High: 0, Medium: 0, Low: 0 };
    for (const s of scans) {
      if (s.risk_level in counts) counts[s.risk_level] += 1;
    }
    return [
      { level: 'Critical', count: counts.Critical, color: '#ef4444' },
      { level: 'High', count: counts.High, color: '#f97316' },
      { level: 'Medium', count: counts.Medium, color: '#eab308' },
      { level: 'Low', count: counts.Low, color: '#22c55e' },
    ];
  }, [scans]);

  const handleRunAudit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (selectedModuleId === 'password-audit') {
      try {
        const res = await apiFetch<{ result: PasswordAuditResult }>('/api/soc/password-audit', {
          method: 'POST',
          body: JSON.stringify({ password: candidatePwd }),
        });
        setPwdResult(res.result);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Password audit failed');
      }
      return;
    }

    setRunning(true);
    try {
      const res = await apiFetch<{ scan: SecurityScan }>('/api/soc/audit', {
        method: 'POST',
        body: JSON.stringify({
          moduleId: selectedModuleId,
          targetLabel,
          inputArtifact,
          authorizedConfirmed,
          language: settings.language,
        }),
      });
      setScans((prev) => [res.scan, ...prev]);
      setActiveScan(res.scan);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Audit failed');
    } finally {
      setRunning(false);
    }
  };

  const parsedFindings: SecurityFinding[] = useMemo(() => {
    if (!activeScan) return [];
    try {
      return JSON.parse(activeScan.findings_json) as SecurityFinding[];
    } catch {
      return [];
    }
  }, [activeScan]);

  const parsedRecs: string[] = useMemo(() => {
    if (!activeScan) return [];
    try {
      return JSON.parse(activeScan.recommendations_json) as string[];
    } catch {
      return [];
    }
  }, [activeScan]);

  const exportReport = (format: 'pdf' | 'html' | 'txt' | 'json') => {
    if (!activeScan) return;
    const baseName = `alice-soc-${activeScan.module_id}-${activeScan.id.slice(0, 8)}`;

    if (format === 'json') {
      const blob = new Blob(
        [
          JSON.stringify(
            {
              brand: 'ALICE NEXUS Cybersecurity SOC',
              owner: 'Ozayer Jan',
              ...activeScan,
              findings: parsedFindings,
              recommendations: parsedRecs,
            },
            null,
            2,
          ),
        ],
        { type: 'application/json' },
      );
      downloadBlob(blob, `${baseName}.json`);
      return;
    }

    if (format === 'txt') {
      const lines = [
        `ALICE NEXUS — DEFENSIVE SECURITY REPORT`,
        `Owner: Ozayer Jan`,
        `Date: ${activeScan.created_at}`,
        `Module: ${activeScan.module_id}`,
        `Target: ${activeScan.target_label}`,
        `Overall Risk: ${activeScan.risk_level}`,
        ``,
        `Summary:`,
        activeScan.summary,
        ``,
        `Findings:`,
        ...parsedFindings.map(
          (f, i) => `${i + 1}. [${f.severity}] ${f.title}\n   Detail: ${f.detail}\n   Fix: ${f.remediation}`,
        ),
        ``,
        `Recommendations:`,
        ...parsedRecs.map((r, i) => `${i + 1}. ${r}`),
      ];
      downloadBlob(new Blob([lines.join('\n')], { type: 'text/plain' }), `${baseName}.txt`);
      return;
    }

    if (format === 'html') {
      const esc = (s: string) =>
        s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const html = `<!doctype html>
<html><head><meta charset="utf-8"><title>ALICE NEXUS Security Report</title>
<style>body{font-family:system-ui,sans-serif;max-width:860px;margin:40px auto;padding:0 20px;color:#0f172a;line-height:1.6}
.hdr{border-bottom:2px solid #0284c7;padding-bottom:16px;margin-bottom:24px}
.finding{border:1px solid #cbd5e1;border-radius:8px;padding:14px;margin-bottom:12px}</style></head>
<body><div class="hdr"><h1>ALICE NEXUS Defensive Security Report</h1>
<p>Owner: Ozayer Jan · Module: ${esc(activeScan.module_id)} · Target: ${esc(activeScan.target_label)} · Risk: <strong>${esc(activeScan.risk_level)}</strong></p></div>
<h2>Summary</h2><p>${esc(activeScan.summary)}</p>
<h2>Findings</h2>${parsedFindings
        .map(
          (f) =>
            `<div class="finding"><strong>[${esc(f.severity)}] ${esc(f.title)}</strong><p>${esc(f.detail)}</p><p><em>Remediation:</em> ${esc(f.remediation)}</p></div>`,
        )
        .join('')}
<h2>Recommendations</h2><ul>${parsedRecs.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
</body></html>`;
      downloadBlob(new Blob([html], { type: 'text/html' }), `${baseName}.html`);
      return;
    }

    // PDF via jsPDF
    const doc = new jsPDF();
    doc.setFontSize(16);
    doc.text('ALICE NEXUS — Security Report', 14, 18);
    doc.setFontSize(10);
    doc.text(`Owner: Ozayer Jan | Date: ${new Date(activeScan.created_at).toLocaleString()}`, 14, 26);
    doc.text(`Module: ${activeScan.module_id} | Target: ${activeScan.target_label}`, 14, 32);
    doc.text(`Overall Risk: ${activeScan.risk_level}`, 14, 38);
    let y = 48;
    const summaryLines = doc.splitTextToSize(`Summary: ${activeScan.summary}`, 180) as string[];
    doc.text(summaryLines, 14, y);
    y += summaryLines.length * 5 + 6;
    for (const f of parsedFindings) {
      if (y > 265) {
        doc.addPage();
        y = 18;
      }
      const block = doc.splitTextToSize(
        `[${f.severity}] ${f.title} — ${f.detail} (Fix: ${f.remediation})`,
        180,
      ) as string[];
      doc.text(block, 14, y);
      y += block.length * 5 + 4;
    }
    doc.save(`${baseName}.pdf`);
  };

  const SeverityIcon = ({ level }: { level: string }) => {
    if (level === 'Critical') return <ShieldAlert className="w-4 h-4 text-red-400 shrink-0" />;
    if (level === 'High') return <AlertTriangle className="w-4 h-4 text-orange-400 shrink-0" />;
    if (level === 'Medium') return <AlertCircle className="w-4 h-4 text-yellow-400 shrink-0" />;
    return <Info className="w-4 h-4 text-emerald-400 shrink-0" />;
  };

  return (
    <div className="space-y-6">
      {/* Header & Severity Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 alice-surface p-6 space-y-3">
          <div className="flex items-center gap-2 text-xs font-medium" style={{ color: 'var(--alice-accent)' }}>
            <ShieldCheck className="w-4 h-4" />
            <span>ALICE NEXUS Defensive SOC · Authorized Systems Only</span>
          </div>
          <h2 className="alice-display text-2xl font-bold">Security Operations & Audit Center</h2>
          <p className="text-sm leading-relaxed" style={{ color: 'var(--alice-muted)' }}>
            12 defensive analysis modules for systems owned by Ozayer Jan or under explicit written
            authorization. Run audits, verify password strength locally, and export branded reports.
          </p>
        </div>

        <div className="lg:col-span-5 alice-surface p-5">
          <div className="text-xs font-semibold mb-2" style={{ color: 'var(--alice-muted)' }}>
            Recorded Scan Risk Distribution
          </div>
          <div className="h-32 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                <XAxis dataKey="level" tick={{ fontSize: 11, fill: 'var(--alice-muted)' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--alice-muted)' }} />
                <Tooltip />
                <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                  {chartData.map((entry) => (
                    <Cell key={entry.level} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* 12 SOC Modules Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
        {modules.map((mod) => {
          const active = mod.id === selectedModuleId;
          return (
            <button
              key={mod.id}
              type="button"
              onClick={() => setSelectedModuleId(mod.id)}
              className="alice-surface p-3.5 text-left transition-colors"
              style={{
                borderColor: active ? 'var(--alice-accent)' : 'var(--alice-border)',
                backgroundColor: active ? 'var(--alice-surface-elevated)' : 'var(--alice-surface)',
              }}
            >
              <div className="text-[11px] font-medium" style={{ color: 'var(--alice-accent)' }}>
                {mod.category}
              </div>
              <div className="text-xs font-semibold mt-1">{mod.title}</div>
              <div className="text-[11px] mt-0.5" style={{ color: 'var(--alice-muted)' }} dir="rtl">
                {mod.titleFa}
              </div>
            </button>
          );
        })}
      </div>

      {/* Active Module Runner & Report Viewer */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <form onSubmit={handleRunAudit} className="lg:col-span-5 alice-surface p-5 space-y-4">
          <div>
            <h3 className="alice-display text-base font-semibold">
              {currentModule?.title || 'Security Audit'}
            </h3>
            <p className="text-xs mt-1" style={{ color: 'var(--alice-muted)' }}>
              {currentModule?.description}
            </p>
          </div>

          {selectedModuleId === 'password-audit' ? (
            <div className="space-y-3">
              <label className="block text-xs font-medium" style={{ color: 'var(--alice-muted)' }}>
                Candidate Password (Evaluated locally in memory, never saved)
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 absolute left-3 top-2.5 opacity-60" />
                <input
                  type="password"
                  value={candidatePwd}
                  onChange={(e) => setCandidatePwd(e.target.value)}
                  placeholder="Enter password to check strength..."
                  className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border bg-transparent"
                  style={{ borderColor: 'var(--alice-border)' }}
                />
              </div>
              <button
                type="submit"
                className="w-full py-2.5 text-xs font-semibold rounded-lg"
                style={{ backgroundColor: 'var(--alice-accent)', color: 'var(--alice-accent-text)' }}
              >
                Evaluate Password Strength
              </button>

              {pwdResult && (
                <div className="alice-surface-flat p-4 space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">Score: {pwdResult.score}/100</span>
                    <span className="alice-mono">
                      Risk: {pwdResult.riskLevel} · {pwdResult.entropyBits} bits
                    </span>
                  </div>
                  <div>Crack estimate: {pwdResult.estimatedCrackTime}</div>
                  <div className="space-y-1">
                    {pwdResult.checks.map((c) => (
                      <div key={c.label} className="flex items-center gap-2">
                        {c.passed ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                        )}
                        <span>{c.label}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium" style={{ color: 'var(--alice-muted)' }}>
                  Authorized System / Target Label
                </label>
                <input
                  type="text"
                  value={targetLabel}
                  onChange={(e) => setTargetLabel(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border bg-transparent"
                  style={{ borderColor: 'var(--alice-border)' }}
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium" style={{ color: 'var(--alice-muted)' }}>
                  Logs, Config, Code, or Diagnostic Input
                </label>
                <textarea
                  rows={7}
                  value={inputArtifact}
                  onChange={(e) => setInputArtifact(e.target.value)}
                  placeholder={currentModule?.samplePlaceholder}
                  className="w-full p-3 text-xs alice-mono rounded-lg border bg-transparent resize-y"
                  style={{ borderColor: 'var(--alice-border)' }}
                />
              </div>

              <label className="flex items-start gap-2.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={authorizedConfirmed}
                  onChange={(e) => setAuthorizedConfirmed(e.target.checked)}
                  className="mt-0.5"
                />
                <span style={{ color: 'var(--alice-muted)' }}>
                  I confirm this target belongs to Ozayer Jan or has explicit written authorization for
                  defensive auditing.
                </span>
              </label>

              {error && (
                <div className="p-2.5 rounded text-xs border border-red-500/40 text-red-300">{error}</div>
              )}

              <button
                type="submit"
                disabled={running}
                className="w-full py-2.5 px-4 text-xs font-semibold rounded-lg disabled:opacity-50"
                style={{ backgroundColor: 'var(--alice-accent)', color: 'var(--alice-accent-text)' }}
              >
                {running ? 'Running Defensive Analysis...' : 'Run Security Audit'}
              </button>
            </>
          )}
        </form>

        {/* Report Viewer & Export */}
        <div className="lg:col-span-7 alice-surface p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3" style={{ borderColor: 'var(--alice-border)' }}>
            <div>
              <h3 className="alice-display text-base font-semibold">Audit Report & Findings</h3>
              {activeScan && (
                <div className="text-xs mt-0.5" style={{ color: 'var(--alice-muted)' }}>
                  <span>{activeScan.target_label}</span>
                  <span className="mx-1.5" aria-hidden="true">·</span>
                  <span>Risk: {activeScan.risk_level}</span>
                  <span className="mx-1.5" aria-hidden="true">·</span>
                  <span className="alice-mono">{new Date(activeScan.created_at).toLocaleString()}</span>
                </div>
              )}
            </div>

            {activeScan && (
              <div className="flex flex-wrap items-center gap-1.5">
                {(['pdf', 'html', 'txt', 'json'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => exportReport(fmt)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded border uppercase whitespace-nowrap shrink-0 hover:opacity-80"
                    style={{ borderColor: 'var(--alice-border)' }}
                  >
                    <Download className="w-3 h-3" />
                    <span>{fmt}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {!activeScan ? (
            <p className="text-sm py-8 text-center" style={{ color: 'var(--alice-muted)' }}>
              Select a defensive SOC module and run an authorized audit to generate a report.
            </p>
          ) : (
            <div className="space-y-4 max-h-[430px] overflow-y-auto pr-1">
              <p className="text-sm leading-relaxed" dir="auto">
                {activeScan.summary}
              </p>

              <div className="space-y-2.5">
                {parsedFindings.map((f, idx) => (
                  <div key={idx} className="alice-surface-flat p-3.5 space-y-1.5">
                    <div className="flex items-center gap-2 text-xs font-semibold">
                      <SeverityIcon level={f.severity} />
                      <span>[{f.severity}]</span>
                      <span dir="auto">{f.title}</span>
                    </div>
                    <p className="text-xs leading-relaxed" dir="auto" style={{ color: 'var(--alice-muted)' }}>
                      {f.detail}
                    </p>
                    <p className="text-xs leading-relaxed" dir="auto">
                      <strong>Remediation:</strong> {f.remediation}
                    </p>
                  </div>
                ))}
              </div>

              {parsedRecs.length > 0 && (
                <div className="space-y-1.5 pt-2">
                  <div className="text-xs font-semibold">Hardening Recommendations</div>
                  <ul className="list-disc pl-5 text-xs space-y-1" style={{ color: 'var(--alice-muted)' }}>
                    {parsedRecs.map((rec, i) => (
                      <li key={i} dir="auto">
                        {rec}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
