import React, { useEffect, useState } from 'react';
import {
  Download,
  Heart,
  Image as ImageIcon,
  MessageSquare,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { CreativeItem } from '../types';

interface CreativeStudioViewProps {
  onSendToChat: (promptText: string) => void;
}

const STYLES = [
  'Cute/Kawaii',
  'Romantic',
  'Cyberpunk',
  'Photorealistic',
  'Anime',
  'Minimal',
  'Vintage',
  'Poster',
  'Banner',
  'Ads',
];

const RATIOS = ['1:1', '16:9', '9:16', '4:3', '3:2'];

export const CreativeStudioView: React.FC<CreativeStudioViewProps> = ({ onSendToChat }) => {
  const [gallery, setGallery] = useState<CreativeItem[]>([]);
  const [history, setHistory] = useState<Array<{ id: string; prompt: string; style: string }>>([]);
  const [prompt, setPrompt] = useState('');
  const [style, setStyle] = useState('Cyberpunk');
  const [aspectRatio, setAspectRatio] = useState('1:1');
  const [quality, setQuality] = useState('Print 300 DPI');

  const [searchQuery, setSearchQuery] = useState('');
  const [styleFilter, setStyleFilter] = useState('All');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadGallery = async () => {
    const res = await apiFetch<{ gallery: CreativeItem[] }>(
      `/api/creative/gallery?q=${encodeURIComponent(searchQuery)}&style=${encodeURIComponent(styleFilter)}`,
    );
    setGallery(res.gallery);
  };

  const loadHistory = async () => {
    const res = await apiFetch<{ history: Array<{ id: string; prompt: string; style: string }> }>(
      '/api/creative/history',
    );
    setHistory(res.history);
  };

  useEffect(() => {
    void loadGallery();
  }, [searchQuery, styleFilter]);

  useEffect(() => {
    void loadHistory();
  }, []);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || generating) return;
    setError(null);
    setGenerating(true);
    try {
      const res = await apiFetch<{ artwork: CreativeItem }>('/api/creative/generate', {
        method: 'POST',
        body: JSON.stringify({ prompt, style, aspectRatio, quality }),
      });
      setGallery((prev) => [res.artwork, ...prev]);
      await loadHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Artwork composition failed');
    } finally {
      setGenerating(false);
    }
  };

  const handleToggleFav = async (id: string) => {
    const res = await apiFetch<{ is_favorite: number }>(`/api/creative/${id}/favorite`, {
      method: 'PATCH',
    });
    setGallery((prev) =>
      prev.map((item) => (item.id === id ? { ...item, is_favorite: res.is_favorite } : item)),
    );
  };

  const handleDelete = async (id: string) => {
    await apiFetch(`/api/creative/${id}`, { method: 'DELETE' });
    setGallery((prev) => prev.filter((item) => item.id !== id));
  };

  const exportArtwork = async (item: CreativeItem, format: 'png' | 'jpg' | 'svg') => {
    const baseName = `alice-studio-${item.id.slice(0, 8)}`;

    if (format === 'svg' && item.svg_markup) {
      const blob = new Blob([item.svg_markup], { type: 'image/svg+xml' });
      triggerDownload(blob, `${baseName}.svg`);
      return;
    }

    const canvas = document.createElement('canvas');
    // 300 DPI print scale target (up to 3000px)
    const scale = item.quality.includes('300 DPI') ? 2.5 : 1.5;
    const img = new Image();
    img.crossOrigin = 'anonymous';

    const src = item.svg_markup
      ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(item.svg_markup)}`
      : item.image_url || '';
    if (!src) return;

    await new Promise<void>((resolve, reject) => {
      img.onload = () => {
        canvas.width = Math.round((img.naturalWidth || 1024) * scale);
        canvas.height = Math.round((img.naturalHeight || 1024) * scale);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          if (format === 'jpg') {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
          }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        }
        canvas.toBlob(
          (blob) => {
            if (blob) triggerDownload(blob, `${baseName}.${format}`);
            resolve();
          },
          format === 'jpg' ? 'image/jpeg' : 'image/png',
          0.95,
        );
      };
      img.onerror = () => reject(new Error('Could not export image'));
      img.src = src;
    });
  };

  return (
    <div className="space-y-6">
      {/* Studio Composer */}
      <form onSubmit={handleGenerate} className="alice-surface p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="alice-display text-xl font-bold">ALICE Creative Studio</h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--alice-muted)' }}>
              Unlimited vector posters, banners, and art compositions with 300 DPI PNG/JPG/SVG export.
            </p>
          </div>
          <span className="text-xs font-medium" style={{ color: 'var(--alice-accent)' }}>
            No Daily Limit
          </span>
        </div>

        <textarea
          rows={3}
          value={prompt}
          dir="auto"
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Describe your artwork, poster, banner, or scene in Persian, Dari, or English..."
          className="w-full p-3.5 text-sm rounded-lg border bg-transparent resize-none"
          style={{ borderColor: 'var(--alice-border)' }}
        />

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs mb-1" style={{ color: 'var(--alice-muted)' }}>
              Artistic Style
            </label>
            <select
              value={style}
              onChange={(e) => setStyle(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border bg-transparent"
              style={{ borderColor: 'var(--alice-border)' }}
            >
              {STYLES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs mb-1" style={{ color: 'var(--alice-muted)' }}>
              Aspect Ratio
            </label>
            <select
              value={aspectRatio}
              onChange={(e) => setAspectRatio(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border bg-transparent"
              style={{ borderColor: 'var(--alice-border)' }}
            >
              {RATIOS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs mb-1" style={{ color: 'var(--alice-muted)' }}>
              Export Resolution
            </label>
            <select
              value={quality}
              onChange={(e) => setQuality(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border bg-transparent"
              style={{ borderColor: 'var(--alice-border)' }}
            >
              <option value="High">High Quality</option>
              <option value="Print 300 DPI">Print Ready (300 DPI)</option>
            </select>
          </div>

          <div className="flex items-end">
            <button
              type="submit"
              disabled={generating || !prompt.trim()}
              className="w-full py-2.5 px-4 inline-flex items-center justify-center gap-2 text-xs font-semibold rounded-lg disabled:opacity-50"
              style={{
                backgroundColor: 'var(--alice-accent)',
                color: 'var(--alice-accent-text)',
              }}
            >
              <Sparkles className="w-4 h-4" />
              <span>{generating ? 'Composing...' : 'Create Artwork'}</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="p-2.5 rounded-xl text-xs border border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {history.length > 0 && (
          <div className="pt-2 border-t flex items-center gap-2 overflow-x-auto" style={{ borderColor: 'var(--alice-border)' }}>
            <span className="text-xs shrink-0" style={{ color: 'var(--alice-muted)' }}>
              Recent Prompts:
            </span>
            {history.slice(0, 6).map((h) => (
              <button
                key={h.id}
                type="button"
                onClick={() => {
                  setPrompt(h.prompt);
                  setStyle(h.style);
                }}
                className="text-xs px-2.5 py-1 rounded border truncate max-w-[200px] shrink-0 hover:opacity-80"
                style={{ borderColor: 'var(--alice-border)' }}
              >
                {h.prompt}
              </button>
            ))}
          </div>
        )}
      </form>

      {/* Gallery Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-4 h-4 absolute left-3 top-2.5 opacity-60" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search gallery..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border bg-transparent"
            style={{ borderColor: 'var(--alice-border)' }}
          />
        </div>

        <select
          aria-label="Filter gallery by style"
          value={styleFilter}
          onChange={(e) => setStyleFilter(e.target.value)}
          className="px-3 py-2 text-xs rounded-lg border bg-transparent"
          style={{ borderColor: 'var(--alice-border)' }}
        >
          <option value="All">All Styles</option>
          {STYLES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      {/* Gallery Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        {gallery.map((item) => (
          <article key={item.id} className="alice-surface overflow-hidden flex flex-col">
            <div className="aspect-[4/3] w-full bg-black/20 flex items-center justify-center overflow-hidden">
              {item.svg_markup ? (
                <img
                  src={`data:image/svg+xml;utf8,${encodeURIComponent(item.svg_markup)}`}
                  alt={item.prompt}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                />
              ) : item.image_url ? (
                <img
                  src={item.image_url}
                  alt={item.prompt}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="flex flex-col items-center gap-2 opacity-60">
                  <ImageIcon className="w-8 h-8" />
                  <span className="text-xs">{item.style}</span>
                </div>
              )}
            </div>

            <div className="p-4 flex-1 flex flex-col justify-between gap-3">
              <div>
                <div className="text-[11px] mb-1" style={{ color: 'var(--alice-muted)' }}>
                  <span>{item.style}</span>
                  <span className="mx-1.5" aria-hidden="true">·</span>
                  <span className="alice-mono">{item.aspect_ratio}</span>
                  <span className="mx-1.5" aria-hidden="true">·</span>
                  <span>{item.quality}</span>
                </div>
                <p className="text-xs leading-relaxed line-clamp-2" dir="auto">
                  {item.prompt}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t" style={{ borderColor: 'var(--alice-border)' }}>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void exportArtwork(item, 'png')}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border hover:opacity-80"
                    style={{ borderColor: 'var(--alice-border)' }}
                  >
                    <Download className="w-3 h-3" /> PNG
                  </button>
                  <button
                    type="button"
                    onClick={() => void exportArtwork(item, 'jpg')}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border hover:opacity-80"
                    style={{ borderColor: 'var(--alice-border)' }}
                  >
                    JPG
                  </button>
                  {item.svg_markup && (
                    <button
                      type="button"
                      onClick={() => void exportArtwork(item, 'svg')}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border hover:opacity-80"
                      style={{ borderColor: 'var(--alice-border)' }}
                    >
                      SVG
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onSendToChat(`Let's discuss this artwork concept: "${item.prompt}" (${item.style})`)}
                    aria-label="Send to ALICE Chat"
                    className="p-1.5 rounded border hover:opacity-80"
                    style={{ borderColor: 'var(--alice-border)' }}
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleFav(item.id)}
                    aria-label="Favorite artwork"
                    className="p-1.5 rounded border hover:opacity-80"
                    style={{ borderColor: 'var(--alice-border)' }}
                  >
                    <Heart
                      className="w-3.5 h-3.5"
                      fill={item.is_favorite ? '#ec4899' : 'none'}
                      color={item.is_favorite ? '#ec4899' : 'currentColor'}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(item.id)}
                    aria-label="Delete artwork"
                    className="p-1.5 rounded border hover:opacity-80"
                    style={{ borderColor: 'var(--alice-border)' }}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
};

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
