import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  FileCode2,
  FolderPlus,
  History,
  Play,
  Plus,
  RotateCcw,
  Save,
  Search,
  Square,
  Terminal as TerminalIcon,
  Trash2,
  Wand2,
} from 'lucide-react';
import { apiFetch, getAuthToken } from '../lib/api';
import type { AliceSettings, FileVersion, StudioFile, StudioProject } from '../types';

interface ProgrammingStudioViewProps {
  settings: AliceSettings;
}

interface TerminalLine {
  id: string;
  stream: 'stdout' | 'stderr' | 'meta';
  text: string;
}

const LANGUAGES = [
  'python',
  'javascript',
  'typescript',
  'bash',
  'powershell',
  'html',
  'css',
  'sql',
  'c',
  'cpp',
  'java',
  'kotlin',
  'php',
  'go',
  'rust',
  'ruby',
  'swift',
];

export const ProgrammingStudioView: React.FC<ProgrammingStudioViewProps> = ({ settings }) => {
  const [projects, setProjects] = useState<StudioProject[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string>('');
  const [files, setFiles] = useState<StudioFile[]>([]);
  const [activeFile, setActiveFile] = useState<StudioFile | null>(null);
  const [code, setCode] = useState('');
  const [dirty, setDirty] = useState(false);

  const [newProjectName, setNewProjectName] = useState('');
  const [newProjectLang, setNewProjectLang] = useState('python');
  const [showNewProject, setShowNewProject] = useState(false);

  const [newFileName, setNewFileName] = useState('');
  const [showNewFile, setShowNewFile] = useState(false);

  // Version control
  const [versions, setVersions] = useState<FileVersion[]>([]);
  const [showVersions, setShowVersions] = useState(false);
  const [commitMsg, setCommitMsg] = useState('');

  // AI Assist
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiExplanation, setAiExplanation] = useState('');
  const [aiBusy, setAiBusy] = useState(false);

  // Terminal & Preview
  const [bottomTab, setBottomTab] = useState<'terminal' | 'preview' | 'history'>('terminal');
  const [termLines, setTermLines] = useState<TerminalLine[]>([]);
  const [termCmd, setTermCmd] = useState('');
  const [termCwd, setTermCwd] = useState('./workspace');
  const [termRunning, setTermRunning] = useState(false);
  const [termHistory, setTermHistory] = useState<Array<{ id: string; command: string; created_at: string }>>([]);
  const [historySearch, setHistorySearch] = useState('');
  const [pendingConfirm, setPendingConfirm] = useState<{
    confirmId: string;
    command: string;
    reason: string;
  } | null>(null);

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const termEndRef = useRef<HTMLDivElement | null>(null);

  const loadProjects = async () => {
    const res = await apiFetch<{ projects: StudioProject[] }>('/api/studio/projects');
    setProjects(res.projects);
    if (!activeProjectId && res.projects.length > 0) {
      setActiveProjectId(res.projects[0].id);
    }
  };

  useEffect(() => {
    void loadProjects();
  }, []);

  useEffect(() => {
    if (!activeProjectId) return;
    apiFetch<{ files: StudioFile[] }>(`/api/studio/projects/${activeProjectId}/files`).then((res) => {
      setFiles(res.files);
      if (res.files.length > 0) {
        setActiveFile(res.files[0]);
        setCode(res.files[0].content);
        setDirty(false);
      } else {
        setActiveFile(null);
        setCode('');
      }
    });
  }, [activeProjectId]);

  // Connect WebSocket terminal
  useEffect(() => {
    const token = getAuthToken() || '';
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/terminal?token=${encodeURIComponent(token)}`);
    wsRef.current = ws;

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data) as {
          type: string;
          data?: string;
          cwd?: string;
          message?: string;
          code?: number;
          confirmId?: string;
          command?: string;
          reason?: string;
        };
        if (msg.type === 'ready') {
          if (msg.cwd) setTermCwd(msg.cwd);
          setTermLines((prev) => [
            ...prev,
            { id: `m-${Date.now()}`, stream: 'meta', text: msg.message || 'Terminal ready.\n' },
          ]);
        } else if (msg.type === 'stdout' && msg.data) {
          setTermLines((prev) => [
            ...prev,
            { id: `o-${Date.now()}-${Math.random()}`, stream: 'stdout', text: msg.data! },
          ]);
        } else if (msg.type === 'stderr' && msg.data) {
          setTermLines((prev) => [
            ...prev,
            { id: `e-${Date.now()}-${Math.random()}`, stream: 'stderr', text: msg.data! },
          ]);
        } else if (msg.type === 'cwd' && msg.cwd) {
          setTermCwd(msg.cwd);
        } else if (msg.type === 'clear') {
          setTermLines([]);
        } else if (msg.type === 'exit') {
          setTermRunning(false);
          setTermLines((prev) => [
            ...prev,
            {
              id: `x-${Date.now()}`,
              stream: 'meta',
              text: `[Process exited with code ${msg.code ?? 0}]\n`,
            },
          ]);
        } else if (msg.type === 'confirm_required' && msg.confirmId && msg.command) {
          setTermRunning(false);
          setPendingConfirm({
            confirmId: msg.confirmId,
            command: msg.command,
            reason: msg.reason || 'Potentially destructive operation',
          });
        }
      } catch {
        // Ignore malformed frames
      }
    };

    return () => {
      ws.close();
    };
  }, []);

  useEffect(() => {
    termEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [termLines]);

  const loadTermHistory = async (q = '') => {
    const res = await apiFetch<{ history: Array<{ id: string; command: string; created_at: string }> }>(
      `/api/terminal/history?q=${encodeURIComponent(q)}`,
    );
    setTermHistory(res.history);
  };

  useEffect(() => {
    if (bottomTab === 'history') {
      void loadTermHistory(historySearch);
    }
  }, [bottomTab, historySearch]);

  const handleSaveFile = async (): Promise<StudioFile | null> => {
    if (!activeProjectId || !activeFile) return null;
    const res = await apiFetch<{ file: StudioFile }>(`/api/studio/projects/${activeProjectId}/files`, {
      method: 'POST',
      body: JSON.stringify({
        path: activeFile.path,
        content: code,
        language: activeFile.language,
      }),
    });
    setFiles((prev) => prev.map((f) => (f.id === res.file.id ? res.file : f)));
    setActiveFile(res.file);
    setDirty(false);
    setStatusMsg(`Saved ${res.file.path}`);
    return res.file;
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjectName.trim()) return;
    const res = await apiFetch<{ project: StudioProject }>('/api/studio/projects', {
      method: 'POST',
      body: JSON.stringify({ name: newProjectName, language: newProjectLang }),
    });
    setProjects((prev) => [res.project, ...prev]);
    setActiveProjectId(res.project.id);
    setNewProjectName('');
    setShowNewProject(false);
  };

  const handleCreateFile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId || !newFileName.trim()) return;
    const ext = newFileName.split('.').pop()?.toLowerCase() || 'txt';
    const langMap: Record<string, string> = {
      py: 'python',
      js: 'javascript',
      ts: 'typescript',
      sh: 'bash',
      html: 'html',
      css: 'css',
      sql: 'sql',
      go: 'go',
      rs: 'rust',
      c: 'c',
      cpp: 'cpp',
    };
    const res = await apiFetch<{ file: StudioFile }>(`/api/studio/projects/${activeProjectId}/files`, {
      method: 'POST',
      body: JSON.stringify({
        path: newFileName.trim(),
        content: '',
        language: langMap[ext] || 'plaintext',
      }),
    });
    setFiles((prev) => [...prev, res.file]);
    setActiveFile(res.file);
    setCode('');
    setDirty(false);
    setNewFileName('');
    setShowNewFile(false);
  };

  const handleDeleteFile = async (fileId: string) => {
    await apiFetch(`/api/studio/files/${fileId}`, { method: 'DELETE' });
    const next = files.filter((f) => f.id !== fileId);
    setFiles(next);
    if (activeFile?.id === fileId) {
      setActiveFile(next[0] || null);
      setCode(next[0]?.content || '');
    }
  };

  const handleLoadVersions = async () => {
    if (!activeFile) return;
    const res = await apiFetch<{ versions: FileVersion[] }>(
      `/api/studio/files/${activeFile.id}/versions`,
    );
    setVersions(res.versions);
    setShowVersions(true);
  };

  const handleSaveSnapshot = async () => {
    if (!activeFile) return;
    await handleSaveFile();
    await apiFetch(`/api/studio/files/${activeFile.id}/versions`, {
      method: 'POST',
      body: JSON.stringify({
        content: code,
        commitMessage: commitMsg.trim() || 'Manual snapshot',
      }),
    });
    setCommitMsg('');
    await handleLoadVersions();
    setStatusMsg('Version snapshot saved.');
  };

  const handleAiAssist = async (action: 'generate' | 'debug' | 'explain' | 'refactor') => {
    if (!activeFile) return;
    setAiBusy(true);
    setStatusMsg(null);
    const lastStderr = termLines
      .filter((l) => l.stream === 'stderr')
      .slice(-6)
      .map((l) => l.text)
      .join('');

    try {
      const res = await apiFetch<{ explanation: string; code: string }>('/api/studio/ai-assist', {
        method: 'POST',
        body: JSON.stringify({
          action,
          prompt: aiPrompt,
          language: activeFile.language,
          currentCode: code,
          errorOutput: lastStderr || undefined,
          replyLanguage: settings.language,
        }),
      });
      setAiExplanation(res.explanation);
      if (action !== 'explain' && res.code) {
        setCode(res.code);
        setDirty(true);
      }
    } catch (err) {
      setAiExplanation(err instanceof Error ? err.message : 'AI assist failed');
    } finally {
      setAiBusy(false);
    }
  };

  const execTerminalCommand = (commandStr: string) => {
    if (!wsRef.current || wsRef.current.readyState !== 1) return;
    setTermRunning(true);
    setTermLines((prev) => [
      ...prev,
      { id: `cmd-${Date.now()}`, stream: 'meta', text: `$ ${commandStr}\n` },
    ]);
    wsRef.current.send(JSON.stringify({ type: 'exec', command: commandStr }));
  };

  const handleRunActiveFile = async () => {
    if (!activeFile) return;
    await handleSaveFile();

    if (activeFile.language === 'html' || activeFile.path.endsWith('.html')) {
      setBottomTab('preview');
      return;
    }

    setBottomTab('terminal');
    const runnerMap: Record<string, string> = {
      python: `python3 ${activeFile.path}`,
      javascript: `node ${activeFile.path}`,
      typescript: `npx tsx ${activeFile.path}`,
      bash: `bash ${activeFile.path}`,
    };
    const cmd = runnerMap[activeFile.language.toLowerCase()];
    if (cmd) {
      execTerminalCommand(cmd);
    } else {
      setTermLines((prev) => [
        ...prev,
        {
          id: `info-${Date.now()}`,
          stream: 'meta',
          text: `Saved ${activeFile.path} to workspace. Run your custom compiler/interpreter command below.\n`,
        },
      ]);
    }
  };

  const lineCount = useMemo(() => Math.max(1, code.split('\n').length), [code]);

  return (
    <div className="space-y-4">
      {/* Studio Toolbar */}
      <div className="alice-surface px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Select Project"
            value={activeProjectId}
            onChange={(e) => setActiveProjectId(e.target.value)}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border bg-transparent"
            style={{ borderColor: 'var(--alice-border)' }}
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setShowNewProject((s) => !s)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border whitespace-nowrap shrink-0"
            style={{ borderColor: 'var(--alice-border)' }}
          >
            <FolderPlus className="w-3.5 h-3.5" />
            <span>New Project</span>
          </button>

          {activeFile && (
            <select
              aria-label="File Language"
              value={activeFile.language}
              onChange={(e) => {
                setActiveFile({ ...activeFile, language: e.target.value });
                setDirty(true);
              }}
              className="px-2.5 py-1.5 text-xs rounded-lg border bg-transparent"
              style={{ borderColor: 'var(--alice-border)' }}
            >
              {LANGUAGES.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {statusMsg && (
            <span className="text-xs alice-mono" style={{ color: 'var(--alice-muted)' }}>
              {statusMsg}
            </span>
          )}
          <button
            type="button"
            onClick={() => void handleLoadVersions()}
            disabled={!activeFile}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border whitespace-nowrap shrink-0"
            style={{ borderColor: 'var(--alice-border)' }}
          >
            <History className="w-3.5 h-3.5" />
            <span>Versions</span>
          </button>
          <button
            type="button"
            onClick={() => void handleSaveFile()}
            disabled={!activeFile}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border whitespace-nowrap shrink-0"
            style={{ borderColor: 'var(--alice-border)' }}
          >
            <Save className="w-3.5 h-3.5" />
            <span>{dirty ? 'Save*' : 'Saved'}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleRunActiveFile()}
            disabled={!activeFile}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0"
            style={{
              backgroundColor: 'var(--alice-accent)',
              color: 'var(--alice-accent-text)',
            }}
          >
            <Play className="w-3.5 h-3.5" />
            <span>Run</span>
          </button>
        </div>
      </div>

      {showNewProject && (
        <form onSubmit={handleCreateProject} className="alice-surface p-4 flex flex-wrap items-center gap-3">
          <input
            type="text"
            placeholder="Project name..."
            value={newProjectName}
            onChange={(e) => setNewProjectName(e.target.value)}
            className="flex-1 min-w-[200px] px-3 py-2 text-xs rounded-lg border bg-transparent"
            style={{ borderColor: 'var(--alice-border)' }}
          />
          <select
            value={newProjectLang}
            onChange={(e) => setNewProjectLang(e.target.value)}
            className="px-3 py-2 text-xs rounded-lg border bg-transparent"
            style={{ borderColor: 'var(--alice-border)' }}
          >
            {LANGUAGES.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="px-4 py-2 text-xs font-semibold rounded-lg"
            style={{ backgroundColor: 'var(--alice-accent)', color: 'var(--alice-accent-text)' }}
          >
            Create Project
          </button>
        </form>
      )}

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* File Explorer */}
        <aside className="lg:col-span-3 alice-surface p-3 flex flex-col gap-3 max-h-[540px]">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-semibold">Workspace Files</span>
            <button
              type="button"
              onClick={() => setShowNewFile((s) => !s)}
              className="p-1 rounded hover:opacity-80"
              aria-label="New file"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          {showNewFile && (
            <form onSubmit={handleCreateFile} className="flex gap-1.5">
              <input
                type="text"
                value={newFileName}
                onChange={(e) => setNewFileName(e.target.value)}
                placeholder="app.py"
                className="flex-1 px-2.5 py-1.5 text-xs rounded border bg-transparent"
                style={{ borderColor: 'var(--alice-border)' }}
              />
              <button
                type="submit"
                className="px-2.5 py-1.5 text-xs rounded font-medium"
                style={{ backgroundColor: 'var(--alice-accent)', color: 'var(--alice-accent-text)' }}
              >
                Add
              </button>
            </form>
          )}

          <div className="flex-1 overflow-y-auto space-y-1">
            {files.map((f) => (
              <div
                key={f.id}
                onClick={() => {
                  setActiveFile(f);
                  setCode(f.content);
                  setDirty(false);
                }}
                className="group flex items-center justify-between px-2.5 py-2 rounded-lg text-xs cursor-pointer"
                style={{
                  backgroundColor:
                    activeFile?.id === f.id ? 'var(--alice-surface-elevated)' : 'transparent',
                }}
              >
                <span className="inline-flex items-center gap-2 truncate alice-mono">
                  <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-75" />
                  <span className="truncate">{f.path}</span>
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleDeleteFile(f.id);
                  }}
                  aria-label="Delete file"
                  className="opacity-0 group-hover:opacity-70 hover:!opacity-100"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          {/* AI Buddy Code Panel */}
          <div className="border-t pt-3 space-y-2" style={{ borderColor: 'var(--alice-border)' }}>
            <div className="flex items-center gap-1.5 text-xs font-semibold">
              <Wand2 className="w-3.5 h-3.5" style={{ color: 'var(--alice-accent)' }} />
              <span>ALICE Code Buddy</span>
            </div>
            <textarea
              rows={2}
              value={aiPrompt}
              dir="auto"
              onChange={(e) => setAiPrompt(e.target.value)}
              placeholder="Ask ALICE to write, fix, or explain code..."
              className="w-full p-2 text-xs rounded-lg border bg-transparent resize-none"
              style={{ borderColor: 'var(--alice-border)' }}
            />
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={aiBusy}
                onClick={() => void handleAiAssist('generate')}
                className="px-2 py-1.5 text-[11px] font-medium rounded border hover:opacity-80"
                style={{ borderColor: 'var(--alice-border)' }}
              >
                Generate
              </button>
              <button
                type="button"
                disabled={aiBusy}
                onClick={() => void handleAiAssist('debug')}
                className="px-2 py-1.5 text-[11px] font-medium rounded border hover:opacity-80"
                style={{ borderColor: 'var(--alice-border)' }}
              >
                Debug / Fix
              </button>
              <button
                type="button"
                disabled={aiBusy}
                onClick={() => void handleAiAssist('explain')}
                className="px-2 py-1.5 text-[11px] font-medium rounded border hover:opacity-80"
                style={{ borderColor: 'var(--alice-border)' }}
              >
                Explain
              </button>
              <button
                type="button"
                disabled={aiBusy}
                onClick={() => void handleAiAssist('refactor')}
                className="px-2 py-1.5 text-[11px] font-medium rounded border hover:opacity-80"
                style={{ borderColor: 'var(--alice-border)' }}
              >
                Refactor
              </button>
            </div>
            {aiExplanation && (
              <div
                className="p-2.5 rounded-lg text-xs leading-relaxed max-h-32 overflow-y-auto"
                dir="auto"
                style={{ backgroundColor: 'var(--alice-surface-elevated)' }}
              >
                {aiExplanation}
              </div>
            )}
          </div>
        </aside>

        {/* Code Editor + Terminal / Preview */}
        <div className="lg:col-span-9 flex flex-col gap-4">
          {/* Code Editor */}
          <div className="alice-surface overflow-hidden flex flex-col h-[310px]">
            <div
              className="px-4 py-2 border-b flex items-center justify-between text-xs"
              style={{ borderColor: 'var(--alice-border)', color: 'var(--alice-muted)' }}
            >
              <span className="alice-mono">{activeFile?.path || 'No file selected'}</span>
              <span className="alice-mono">{lineCount} lines</span>
            </div>
            <div className="flex-1 flex overflow-hidden">
              <div
                aria-hidden="true"
                className="py-3 px-2.5 text-right select-none alice-mono text-xs leading-6 overflow-hidden border-r"
                style={{
                  borderColor: 'var(--alice-border)',
                  color: 'var(--alice-muted)',
                  minWidth: '42px',
                }}
              >
                {Array.from({ length: lineCount }).map((_, idx) => (
                  <div key={idx}>{idx + 1}</div>
                ))}
              </div>
              <textarea
                value={code}
                spellCheck={false}
                onChange={(e) => {
                  setCode(e.target.value);
                  setDirty(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Tab') {
                    e.preventDefault();
                    const el = e.currentTarget;
                    const start = el.selectionStart;
                    const end = el.selectionEnd;
                    const next = code.slice(0, start) + '  ' + code.slice(end);
                    setCode(next);
                    setDirty(true);
                    requestAnimationFrame(() => {
                      el.selectionStart = el.selectionEnd = start + 2;
                    });
                  }
                }}
                className="flex-1 p-3 alice-mono text-xs leading-6 bg-transparent focus:outline-none resize-none overflow-auto"
              />
            </div>
          </div>

          {/* Version History Drawer */}
          {showVersions && (
            <div className="alice-surface p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold">Version Snapshots · {activeFile?.path}</h4>
                <button type="button" onClick={() => setShowVersions(false)} className="text-xs underline">
                  Close
                </button>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={commitMsg}
                  onChange={(e) => setCommitMsg(e.target.value)}
                  placeholder="Snapshot note..."
                  className="flex-1 px-3 py-1.5 text-xs rounded-lg border bg-transparent"
                  style={{ borderColor: 'var(--alice-border)' }}
                />
                <button
                  type="button"
                  onClick={() => void handleSaveSnapshot()}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg"
                  style={{ backgroundColor: 'var(--alice-accent)', color: 'var(--alice-accent-text)' }}
                >
                  Save Snapshot
                </button>
              </div>
              <div className="max-h-36 overflow-y-auto divide-y" style={{ borderColor: 'var(--alice-border)' }}>
                {versions.map((v) => (
                  <div key={v.id} className="py-2 flex items-center justify-between text-xs">
                    <div>
                      <span className="font-medium">{v.commit_message}</span>
                      <span className="mx-2 opacity-60">·</span>
                      <span className="alice-mono opacity-70">
                        {new Date(v.created_at).toLocaleString()}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCode(v.content);
                        setDirty(true);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-medium hover:underline"
                      style={{ color: 'var(--alice-accent)' }}
                    >
                      <RotateCcw className="w-3 h-3" /> Restore
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Terminal / Preview / History */}
          <div className="alice-surface overflow-hidden flex flex-col h-[260px]">
            <div
              className="px-4 py-2 border-b flex items-center justify-between gap-3"
              style={{ borderColor: 'var(--alice-border)' }}
            >
              <div className="flex items-center gap-1">
                {(['terminal', 'preview', 'history'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setBottomTab(tab)}
                    className="px-3 py-1 text-xs font-medium rounded-md capitalize whitespace-nowrap shrink-0"
                    style={{
                      backgroundColor:
                        bottomTab === tab ? 'var(--alice-surface-elevated)' : 'transparent',
                      color: bottomTab === tab ? 'var(--alice-accent)' : 'var(--alice-muted)',
                    }}
                  >
                    {tab === 'terminal' ? 'Live Terminal' : tab === 'preview' ? 'HTML Preview' : 'Cmd History'}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <span className="text-[11px] alice-mono hidden sm:inline" style={{ color: 'var(--alice-muted)' }}>
                  {termCwd}
                </span>
                {termRunning && (
                  <button
                    type="button"
                    onClick={() => wsRef.current?.send(JSON.stringify({ type: 'kill' }))}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded bg-red-600 text-white"
                  >
                    <Square className="w-3 h-3" /> Interrupt
                  </button>
                )}
              </div>
            </div>

            {bottomTab === 'terminal' && (
              <>
                <div className="flex-1 p-3 overflow-y-auto alice-mono text-xs space-y-0.5 bg-black/25">
                  {termLines.map((line) => (
                    <pre
                      key={line.id}
                      className="whitespace-pre-wrap break-words m-0"
                      style={{
                        color:
                          line.stream === 'stderr'
                            ? '#f87171'
                            : line.stream === 'meta'
                              ? 'var(--alice-accent)'
                              : '#e2e8f0',
                      }}
                    >
                      {line.text}
                    </pre>
                  ))}
                  <div ref={termEndRef} />
                </div>

                {pendingConfirm && (
                  <div className="p-3 bg-red-950/70 border-t border-red-500/40 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 text-red-200">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>
                        Confirm sensitive command ({pendingConfirm.reason}):{' '}
                        <code className="alice-mono">{pendingConfirm.command}</code>
                      </span>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setPendingConfirm(null)}
                        className="px-3 py-1 rounded border border-red-300/40 text-red-100"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          wsRef.current?.send(
                            JSON.stringify({
                              type: 'confirm_exec',
                              confirmId: pendingConfirm.confirmId,
                            }),
                          );
                          setTermRunning(true);
                          setPendingConfirm(null);
                        }}
                        className="px-3 py-1 rounded bg-red-600 text-white font-semibold"
                      >
                        Confirm & Execute
                      </button>
                    </div>
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!termCmd.trim()) return;
                    execTerminalCommand(termCmd);
                    setTermCmd('');
                  }}
                  className="px-3 py-2 border-t flex items-center gap-2"
                  style={{ borderColor: 'var(--alice-border)' }}
                >
                  <TerminalIcon className="w-3.5 h-3.5 opacity-60 shrink-0" />
                  <input
                    type="text"
                    value={termCmd}
                    onChange={(e) => setTermCmd(e.target.value)}
                    placeholder="Run command (e.g., ls, python3 main.py, node -v)..."
                    className="flex-1 text-xs alice-mono bg-transparent focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1 text-xs font-medium rounded"
                    style={{ backgroundColor: 'var(--alice-accent)', color: 'var(--alice-accent-text)' }}
                  >
                    Run
                  </button>
                </form>
              </>
            )}

            {bottomTab === 'preview' && (
              <iframe
                title="ALICE HTML Live Preview"
                sandbox="allow-scripts"
                srcDoc={code}
                className="w-full h-full bg-white"
              />
            )}

            {bottomTab === 'history' && (
              <div className="flex-1 p-3 flex flex-col gap-2 overflow-hidden">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-2 opacity-60" />
                  <input
                    type="text"
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    placeholder="Search command history..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs rounded border bg-transparent"
                    style={{ borderColor: 'var(--alice-border)' }}
                  />
                </div>
                <div className="flex-1 overflow-y-auto divide-y" style={{ borderColor: 'var(--alice-border)' }}>
                  {termHistory.map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => {
                        setTermCmd(h.command);
                        setBottomTab('terminal');
                      }}
                      className="w-full py-1.5 text-left flex items-center justify-between text-xs hover:opacity-80"
                    >
                      <span className="alice-mono truncate">{h.command}</span>
                      <span className="alice-mono text-[11px] opacity-60 shrink-0 ml-2">
                        {new Date(h.created_at).toLocaleTimeString()}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
