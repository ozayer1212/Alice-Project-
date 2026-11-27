import React, { useEffect, useRef, useState } from 'react';
import {
  Brain,
  Download,
  FileText,
  Folder,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiFetch, getAuthToken } from '../lib/api';
import type { AliceSettings, VaultFile } from '../types';

interface FileManagerViewProps {
  settings: AliceSettings;
}

const FOLDERS = ['all', 'images', 'audio', 'documents', 'code', 'archives', 'general'];

export const FileManagerView: React.FC<FileManagerViewProps> = ({ settings }) => {
  const [files, setFiles] = useState<VaultFile[]>([]);
  const [folder, setFolder] = useState('all');
  const [search, setSearch] = useState('');
  const [selectedFile, setSelectedFile] = useState<VaultFile | null>(null);
  const [preview, setPreview] = useState<{ kind: string; dataUrl?: string; text?: string; message?: string } | null>(
    null,
  );
  const [uploading, setUploading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadFiles = async () => {
    const res = await apiFetch<{ files: VaultFile[] }>(
      `/api/files?folder=${encodeURIComponent(folder)}&q=${encodeURIComponent(search)}`,
    );
    setFiles(res.files);
  };

  useEffect(() => {
    void loadFiles();
  }, [folder, search]);

  const handleSelectFile = async (file: VaultFile) => {
    setSelectedFile(file);
    setPreview(null);
    try {
      const res = await apiFetch<{ kind: string; dataUrl?: string; text?: string; message?: string }>(
        `/api/files/${file.id}/preview`,
      );
      setPreview(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Preview unavailable');
    }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await apiFetch<{ file: VaultFile }>('/api/files/upload', {
        method: 'POST',
        body: form,
      });
      setFiles((prev) => [res.file, ...prev]);
      await handleSelectFile(res.file);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleDownload = async (file: VaultFile) => {
    const token = getAuthToken();
    const res = await fetch(`/api/files/${file.id}/download`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.original_name;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleAnalyze = async () => {
    if (!selectedFile) return;
    setAnalyzing(true);
    setError(null);
    try {
      const res = await apiFetch<{ analysis: string }>(`/api/files/${selectedFile.id}/analyze`, {
        method: 'POST',
        body: JSON.stringify({ language: settings.language }),
      });
      const updated = { ...selectedFile, ai_analysis: res.analysis };
      setSelectedFile(updated);
      setFiles((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI analysis failed');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleDelete = async (id: string) => {
    await apiFetch(`/api/files/${id}`, { method: 'DELETE' });
    setFiles((prev) => prev.filter((f) => f.id !== id));
    if (selectedFile?.id === id) {
      setSelectedFile(null);
      setPreview(null);
    }
  };

  const formatBytes = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="alice-surface p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 opacity-60" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search vault files..."
              className="pl-8 pr-3 py-1.5 text-xs rounded-lg border bg-transparent"
              style={{ borderColor: 'var(--alice-border)' }}
            />
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {FOLDERS.map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFolder(f)}
                className="px-2.5 py-1.5 text-xs rounded-md capitalize whitespace-nowrap shrink-0"
                style={{
                  backgroundColor: folder === f ? 'var(--alice-surface-elevated)' : 'transparent',
                  color: folder === f ? 'var(--alice-accent)' : 'var(--alice-muted)',
                }}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        <div>
          <input ref={fileInputRef} type="file" className="hidden" onChange={handleUpload} />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0"
            style={{
              backgroundColor: 'var(--alice-accent)',
              color: 'var(--alice-accent-text)',
            }}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{uploading ? 'Uploading...' : 'Upload File'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl text-xs border border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* File List */}
        <div className="lg:col-span-5 alice-surface p-4 space-y-2 max-h-[540px] overflow-y-auto">
          {files.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <Folder className="w-8 h-8 mx-auto opacity-50" />
              <p className="text-xs" style={{ color: 'var(--alice-muted)' }}>
                No files in this folder yet. Upload images, PDFs, audio, archives, or source code.
              </p>
            </div>
          ) : (
            files.map((f) => (
              <div
                key={f.id}
                onClick={() => void handleSelectFile(f)}
                className="flex items-center justify-between p-3 rounded-lg cursor-pointer transition-colors"
                style={{
                  backgroundColor:
                    selectedFile?.id === f.id ? 'var(--alice-surface-elevated)' : 'transparent',
                }}
              >
                <div className="flex items-center gap-2.5 min-w-0 pr-3">
                  <FileText className="w-4 h-4 shrink-0 opacity-70" />
                  <div className="min-w-0">
                    <div className="text-xs font-medium truncate">{f.original_name}</div>
                    <div className="text-[11px]" style={{ color: 'var(--alice-muted)' }}>
                      <span>{f.folder}</span>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span className="alice-mono">{formatBytes(f.size_bytes)}</span>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDownload(f);
                    }}
                    aria-label="Download file"
                    className="p-1.5 rounded hover:opacity-80"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDelete(f.id);
                    }}
                    aria-label="Delete file"
                    className="p-1.5 rounded hover:opacity-80"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Preview & AI Analysis */}
        <div className="lg:col-span-7 alice-surface p-5 space-y-4">
          {!selectedFile ? (
            <div className="py-16 text-center text-sm" style={{ color: 'var(--alice-muted)' }}>
              Select a file from the vault to preview its contents or run ALICE AI analysis.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3" style={{ borderColor: 'var(--alice-border)' }}>
                <div className="min-w-0">
                  <h3 className="alice-display text-base font-semibold truncate">
                    {selectedFile.original_name}
                  </h3>
                  <div className="text-xs mt-0.5" style={{ color: 'var(--alice-muted)' }}>
                    <span>{selectedFile.mime_type}</span>
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    <span className="alice-mono">{formatBytes(selectedFile.size_bytes)}</span>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={analyzing}
                  onClick={() => void handleAnalyze()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0"
                  style={{
                    backgroundColor: 'var(--alice-accent)',
                    color: 'var(--alice-accent-text)',
                  }}
                >
                  <Brain className="w-3.5 h-3.5" />
                  <span>{analyzing ? 'Analyzing...' : 'Analyze with ALICE'}</span>
                </button>
              </div>

              {preview?.kind === 'media' && preview.dataUrl && (
                <div className="rounded-lg overflow-hidden border p-2 bg-black/20" style={{ borderColor: 'var(--alice-border)' }}>
                  {selectedFile.mime_type.startsWith('image/') ? (
                    <img
                      src={preview.dataUrl}
                      alt={selectedFile.original_name}
                      referrerPolicy="no-referrer"
                      className="max-h-64 mx-auto object-contain rounded"
                    />
                  ) : (
                    <audio controls src={preview.dataUrl} className="w-full" />
                  )}
                </div>
              )}

              {preview?.kind === 'text' && preview.text !== undefined && (
                <pre
                  className="p-3 rounded-lg text-xs alice-mono overflow-auto max-h-56 border bg-black/20"
                  style={{ borderColor: 'var(--alice-border)' }}
                >
                  {preview.text}
                </pre>
              )}

              {preview?.kind === 'binary' && (
                <p className="text-xs" style={{ color: 'var(--alice-muted)' }}>
                  {preview.message}
                </p>
              )}

              {selectedFile.ai_analysis && (
                <div className="alice-surface-flat p-4 space-y-1.5">
                  <div className="text-xs font-semibold" style={{ color: 'var(--alice-accent)' }}>
                    ALICE Content Analysis
                  </div>
                  <p className="text-xs leading-relaxed whitespace-pre-wrap" dir="auto">
                    {selectedFile.ai_analysis}
                  </p>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
