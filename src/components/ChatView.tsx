import React, { useEffect, useRef, useState } from 'react';
import {
  Brain,
  Download,
  Image as ImageIcon,
  Mic,
  MicOff,
  Paperclip,
  Phone,
  Plus,
  Search,
  Send,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { apiFetch, getAuthToken, playAliceVoice, stopAliceVoice, unlockAliceAudio } from '../lib/api';
import { LiveVoicePanel } from './LiveVoicePanel';
import type {
  AliceLang,
  AliceSettings,
  ChatAttachment,
  ChatMessage,
  Conversation,
  RecalledMemory,
  TextModelId,
  WorkMode,
} from '../types';

interface ChatViewProps {
  settings: AliceSettings;
  onUpdateSettings: (patch: Partial<AliceSettings>) => void;
  draftPrompt?: string | null;
  onConsumeDraft?: () => void;
}

export const ChatView: React.FC<ChatViewProps> = ({
  settings,
  onUpdateSettings,
  draftPrompt,
  onConsumeDraft,
}) => {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [streamingText, setStreamingText] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);

  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [memoryQuery, setMemoryQuery] = useState('');
  const [memoryHits, setMemoryHits] = useState<Array<{ snippet: string; score: number }>>([]);
  const [error, setError] = useState<string | null>(null);

  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [liveVoiceOpen, setLiveVoiceOpen] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const skipNextFetchConvRef = useRef<string | null>(null);

  const loadConversations = async () => {
    const res = await apiFetch<{ conversations: Conversation[] }>('/api/conversations');
    setConversations(res.conversations);
    setActiveConvId((prev) => prev || (res.conversations[0]?.id ?? null));
  };

  useEffect(() => {
    void loadConversations().catch((e) =>
      setError(e instanceof Error ? e.message : 'Failed to load chats'),
    );
  }, []);

  useEffect(() => {
    if (draftPrompt) {
      setInput(draftPrompt);
      onConsumeDraft?.();
    }
  }, [draftPrompt]);

  useEffect(() => {
    if (!activeConvId) {
      setMessages([]);
      return;
    }
    if (skipNextFetchConvRef.current === activeConvId) {
      skipNextFetchConvRef.current = null;
      return;
    }
    apiFetch<{ messages: ChatMessage[] }>(`/api/conversations/${activeConvId}/messages`)
      .then((res) => setMessages(res.messages))
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load messages'));
  }, [activeConvId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingText]);

  const handleNewChat = async (skipAutoFetch = false) => {
    setError(null);
    const res = await apiFetch<{ conversation: Conversation }>('/api/conversations', {
      method: 'POST',
      body: JSON.stringify({
        title: 'New Chat with ALICE',
        mode: settings.workMode,
        language: settings.language,
      }),
    });
    if (skipAutoFetch) {
      skipNextFetchConvRef.current = res.conversation.id;
    }
    setConversations((prev) => [res.conversation, ...prev]);
    setActiveConvId(res.conversation.id);
    if (!skipAutoFetch) {
      setMessages([]);
    }
    return res.conversation.id;
  };

  const handleDeleteChat = async (id: string) => {
    await apiFetch(`/api/conversations/${id}`, { method: 'DELETE' });
    const next = conversations.filter((c) => c.id !== id);
    setConversations(next);
    if (activeConvId === id) {
      setActiveConvId(next[0]?.id || null);
    }
  };

  const inferMimeType = (file: File): string => {
    if (file.type && file.type !== 'application/octet-stream') return file.type;
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
    if (lower.endsWith('.png')) return 'image/png';
    if (lower.endsWith('.webp')) return 'image/webp';
    if (lower.endsWith('.gif')) return 'image/gif';
    if (lower.endsWith('.bmp')) return 'image/bmp';
    if (lower.endsWith('.heic')) return 'image/heic';
    if (lower.endsWith('.pdf')) return 'application/pdf';
    if (lower.endsWith('.mp3')) return 'audio/mpeg';
    if (lower.endsWith('.wav')) return 'audio/wav';
    if (lower.endsWith('.webm')) return 'audio/webm';
    return file.type || 'application/octet-stream';
  };

  const readFileAsDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error || new Error(`Could not read ${file.name}`));
      reader.readAsDataURL(file);
    });

  const prepareImageAttachment = async (file: File, mimeType: string): Promise<ChatAttachment> => {
    const rawDataUrl = await readFileAsDataUrl(file);
    const rawBase64 = rawDataUrl.includes(',') ? rawDataUrl.split(',')[1] : rawDataUrl;

    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image decode fallback'));
        el.src = rawDataUrl;
      });

      const maxSendDim = 1600;
      const scaleSend = Math.min(1, maxSendDim / Math.max(img.width, img.height, 1));
      const needsResize = scaleSend < 1 || file.size > 900_000;

      let sendMime = mimeType;
      let sendDataUrl = rawDataUrl;
      if (needsResize) {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scaleSend));
        canvas.height = Math.max(1, Math.round(img.height * scaleSend));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          sendMime = mimeType === 'image/png' && file.size <= 1_500_000 ? 'image/png' : 'image/jpeg';
          sendDataUrl = canvas.toDataURL(sendMime, 0.85);
        }
      }

      // Compact thumbnail for chat history display
      const thumbScale = Math.min(1, 480 / Math.max(img.width, img.height, 1));
      let previewDataUrl = sendDataUrl;
      if (thumbScale < 1 || sendDataUrl.length > 220_000) {
        const thumbCanvas = document.createElement('canvas');
        thumbCanvas.width = Math.max(1, Math.round(img.width * thumbScale));
        thumbCanvas.height = Math.max(1, Math.round(img.height * thumbScale));
        const tCtx = thumbCanvas.getContext('2d');
        if (tCtx) {
          tCtx.drawImage(img, 0, 0, thumbCanvas.width, thumbCanvas.height);
          previewDataUrl = thumbCanvas.toDataURL('image/jpeg', 0.78);
        }
      }

      const finalBase64 = sendDataUrl.includes(',') ? sendDataUrl.split(',')[1] : sendDataUrl;
      return {
        name: file.name || 'image.jpg',
        mimeType: sendMime,
        base64Data: finalBase64,
        previewDataUrl,
      };
    } catch {
      return {
        name: file.name || 'image',
        mimeType,
        base64Data: rawBase64,
        previewDataUrl: rawDataUrl.length <= 350_000 ? rawDataUrl : undefined,
      };
    }
  };

  const processPickedFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    setError(null);

    for (const file of files) {
      const mimeType = inferMimeType(file);
      try {
        if (mimeType.startsWith('image/')) {
          const prepared = await prepareImageAttachment(file, mimeType);
          setAttachments((prev) => [...prev, prepared]);
        } else if (mimeType.startsWith('audio/') || mimeType === 'application/pdf') {
          const dataUrl = await readFileAsDataUrl(file);
          const b64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
          setAttachments((prev) => [...prev, { name: file.name, mimeType, base64Data: b64 }]);
        } else {
          const text = await file.text();
          setAttachments((prev) => [...prev, { name: file.name, mimeType, textContent: text }]);
        }
      } catch (err) {
        console.error('[ALICE Chat] Failed to attach file:', file.name, err);
        setError(err instanceof Error ? err.message : `Could not attach ${file.name}`);
      }
    }
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      await processPickedFiles(e.target.files);
    }
    e.target.value = '';
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items || []);
    const pastedFiles: File[] = [];
    for (const item of items) {
      if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f) pastedFiles.push(f);
      }
    }
    if (pastedFiles.length > 0) {
      e.preventDefault();
      await processPickedFiles(pastedFiles);
    }
  };

  const handleSearchMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memoryQuery.trim()) {
      setMemoryHits([]);
      return;
    }
    try {
      const res = await apiFetch<{ matches: Array<{ snippet: string; score: number }> }>(
        `/api/memory/search?q=${encodeURIComponent(memoryQuery)}`,
      );
      setMemoryHits(res.matches);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Memory search failed');
    }
  };

  const toggleVoiceRecording = async () => {
    unlockAliceAudio();
    if (isRecording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      return;
    }

    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const rawType = recorder.mimeType || 'audio/webm';
        const cleanMime = rawType.split(';')[0].trim() || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: cleanMime });
        if (blob.size < 200) {
          setError('Voice recording was too short — please hold or wait a moment while speaking.');
          return;
        }
        setIsTranscribing(true);
        const reader = new FileReader();
        reader.onload = async () => {
          const dataUrl = String(reader.result || '');
          const base64Audio = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
          try {
            const res = await apiFetch<{ transcript: string }>('/api/voice/stt', {
              method: 'POST',
              body: JSON.stringify({ base64Audio, mimeType: cleanMime }),
            });
            const spokenText = (res.transcript || '').trim();
            setIsTranscribing(false);
            if (spokenText) {
              await sendMessageText(spokenText, true);
            } else {
              setError('Could not hear speech clearly. Please try again.');
            }
          } catch (err) {
            setIsTranscribing(false);
            setError(err instanceof Error ? err.message : 'Speech transcription failed');
          }
        };
        reader.readAsDataURL(blob);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch {
      setError('Microphone permission is required for voice input.');
    }
  };

  const handleSpeakMessage = async (msgId: string, text: string, forceSpeak = false) => {
    unlockAliceAudio();
    if (speakingId === msgId) {
      stopAliceVoice();
      setSpeakingId(null);
      return;
    }
    setError(null);
    setSpeakingId(msgId);
    try {
      await playAliceVoice(text, {
        voiceName: settings.voiceName,
        speed: settings.voiceSpeed,
        pitch: settings.voicePitch,
        volume: forceSpeak ? Math.max(0.25, settings.voiceVolume) : settings.voiceVolume,
        muted: forceSpeak ? false : settings.voiceMuted,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Voice playback error');
    } finally {
      setSpeakingId((curr) => (curr === msgId ? null : curr));
    }
  };

  const handleExportChat = (format: 'md' | 'txt') => {
    if (messages.length === 0) {
      setError('No messages to export in this conversation.');
      return;
    }
    const currentConv = conversations.find((c) => c.id === activeConvId);
    const title = currentConv?.title || 'ALICE Conversation';
    const dateStr = new Date().toISOString().slice(0, 10);

    let fileContent = '';
    let fileName = '';
    let mimeType = '';

    if (format === 'md') {
      fileName = `alice-chat-${dateStr}.md`;
      mimeType = 'text/markdown;charset=utf-8';
      fileContent = `# ALICE Conversation: ${title}\n\n**Date**: ${new Date().toLocaleString()}\n**Mode**: ${settings.workMode}\n\n---\n\n`;
      for (const m of messages) {
        const speaker = m.role === 'user' ? 'Ozayer Jan' : 'ALICE';
        const time = new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        fileContent += `### ${speaker} (${time})\n\n${m.content}\n\n`;
      }
    } else {
      fileName = `alice-chat-${dateStr}.txt`;
      mimeType = 'text/plain;charset=utf-8';
      fileContent = `=== ALICE Conversation: ${title} ===\nDate: ${new Date().toLocaleString()}\nMode: ${settings.workMode}\n\n`;
      for (const m of messages) {
        const speaker = m.role === 'user' ? 'Ozayer Jan' : 'ALICE';
        const time = new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        fileContent += `[${speaker} - ${time}]\n${m.content}\n\n----------------------------------------\n\n`;
      }
    }

    const blob = new Blob([fileContent], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const sendMessageText = async (messageToSend: string, speakReplyOverride = false) => {
    if (isStreaming) return;
    unlockAliceAudio();

    setError(null);
    setIsStreaming(true);
    setStreamingText('');

    try {
      let convId = activeConvId;
      if (!convId) {
        convId = await handleNewChat(true);
      }

      const sentAttachments = [...attachments];
      const savedAttachmentMeta = sentAttachments.map((a) => ({
        name: a.name,
        mimeType: a.mimeType,
        ...(a.previewDataUrl ? { previewDataUrl: a.previewDataUrl } : {}),
      }));
      const optimisticUser: ChatMessage = {
        id: `local-${Date.now()}`,
        conversation_id: convId,
        role: 'user',
        content: messageToSend,
        attachments_json: JSON.stringify(savedAttachmentMeta),
        created_at: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, optimisticUser]);
      setInput('');
      setAttachments([]);

      const token = getAuthToken();
      const response = await fetch('/api/chat/stream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          conversationId: convId,
          message: messageToSend,
          mode: settings.workMode,
          language: settings.language,
          model: settings.model,
          thinkingLevel: settings.thinkingLevel,
          attachments: sentAttachments,
        }),
      });

      if (!response.ok || !response.body) {
        let errText = `Chat stream failed (${response.status})`;
        try {
          const errJson = (await response.json()) as { error?: string };
          if (errJson.error) errText = errJson.error;
        } catch {
          // Ignore non-JSON error body
        }
        throw new Error(errText);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let accumulated = '';
      let currentEvent = 'message';
      let finalized = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const rawLine of lines) {
          const line = rawLine.trimEnd();
          if (line.startsWith('event: ')) {
            currentEvent = line.slice(7).trim();
          } else if (line.startsWith('data: ')) {
            const payload = JSON.parse(line.slice(6)) as {
              text?: string;
              error?: string;
              recalled?: RecalledMemory[];
              messageId?: string;
            };
            if (currentEvent === 'chunk' && payload.text) {
              accumulated += payload.text;
              setStreamingText(accumulated);
            } else if (currentEvent === 'error' && payload.error) {
              throw new Error(payload.error);
            } else if (currentEvent === 'done') {
              finalized = true;
              const finalMsg: ChatMessage = {
                id: payload.messageId || `ast-${Date.now()}`,
                conversation_id: convId,
                role: 'assistant',
                content: accumulated,
                recalled_from_json: JSON.stringify(payload.recalled || []),
                model_used: settings.model,
                created_at: new Date().toISOString(),
              };
              setMessages((prev) => [...prev, finalMsg]);
              setStreamingText('');
              if ((speakReplyOverride || (autoSpeak && !settings.voiceMuted)) && accumulated) {
                void handleSpeakMessage(finalMsg.id, accumulated, speakReplyOverride);
              }
            }
          }
        }
      }

      if (!finalized && accumulated) {
        const fallbackId = `ast-${Date.now()}`;
        setMessages((prev) => [
          ...prev,
          {
            id: fallbackId,
            conversation_id: convId,
            role: 'assistant',
            content: accumulated,
            model_used: settings.model,
            created_at: new Date().toISOString(),
          },
        ]);
        setStreamingText('');
        if ((speakReplyOverride || (autoSpeak && !settings.voiceMuted)) && accumulated) {
          void handleSpeakMessage(fallbackId, accumulated, speakReplyOverride);
        }
      }

      await loadConversations();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to receive reply from ALICE');
      setStreamingText('');
    } finally {
      setIsStreaming(false);
    }
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = input.trim();
    if ((!trimmed && attachments.length === 0) || isStreaming) return;
    await sendMessageText(trimmed || 'لطفاً فایل یا تصویر پیوست‌شده را بررسی کن.', false);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 h-[calc(100vh-148px)] min-h-[560px]">
      {/* Sidebar: Conversations + Semantic Memory */}
      <aside className="lg:col-span-3 alice-surface p-4 flex flex-col gap-4 overflow-hidden">
        <div className="flex items-center justify-between">
          <h3 className="alice-display text-sm font-semibold">Conversations</h3>
          <button
            type="button"
            onClick={() => void handleNewChat(false)}
            className="alice-btn-3d inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
            style={{
              backgroundColor: 'var(--alice-accent)',
              color: 'var(--alice-accent-text)',
            }}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Chat</span>
          </button>
        </div>

        {/* Long-term Memory Search */}
        <form onSubmit={handleSearchMemory} className="relative">
          <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 opacity-60" />
          <input
            type="text"
            value={memoryQuery}
            onChange={(e) => setMemoryQuery(e.target.value)}
            placeholder="Search long-term memory..."
            className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border bg-transparent focus:outline-none"
            style={{ borderColor: 'var(--alice-border)' }}
          />
        </form>

        {memoryHits.length > 0 && (
          <div className="alice-surface-flat p-2.5 space-y-2 max-h-36 overflow-y-auto">
            <div className="flex items-center justify-between text-xs font-medium" style={{ color: 'var(--alice-accent)' }}>
              <span className="inline-flex items-center gap-1">
                <Brain className="w-3.5 h-3.5" /> Memory Matches
              </span>
              <button type="button" onClick={() => setMemoryHits([])} className="opacity-70 hover:opacity-100">
                Clear
              </button>
            </div>
            {memoryHits.map((m, idx) => (
              <p key={idx} className="text-xs leading-snug" dir="auto" style={{ color: 'var(--alice-muted)' }}>
                {m.snippet}
              </p>
            ))}
          </div>
        )}

        <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
          {conversations.length === 0 ? (
            <p className="text-xs py-4 text-center" style={{ color: 'var(--alice-muted)' }}>
              Start a conversation with ALICE.
            </p>
          ) : (
            conversations.map((conv) => (
              <div
                key={conv.id}
                className={`group flex items-center justify-between px-3 py-2.5 rounded-lg text-sm cursor-pointer transition-colors ${
                  activeConvId === conv.id ? 'font-semibold' : 'opacity-80 hover:opacity-100'
                }`}
                style={{
                  backgroundColor:
                    activeConvId === conv.id ? 'var(--alice-surface-elevated)' : 'transparent',
                }}
                onClick={() => setActiveConvId(conv.id)}
              >
                <div className="min-w-0 pr-2">
                  <div className="truncate text-xs" dir="auto">
                    {conv.title}
                  </div>
                  <div className="text-[11px] mt-0.5" style={{ color: 'var(--alice-muted)' }}>
                    {conv.mode} · {new Date(conv.updated_at).toLocaleDateString()}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleDeleteChat(conv.id);
                  }}
                  aria-label="Delete conversation"
                  className="opacity-0 group-hover:opacity-70 hover:!opacity-100 p-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </aside>

      {/* Main Chat Canvas */}
      <section className="lg:col-span-9 alice-surface flex flex-col overflow-hidden">
        {/* Controls Bar */}
        <div
          className="px-4 py-3 border-b flex flex-wrap items-center justify-between gap-3"
          style={{ borderColor: 'var(--alice-border)' }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Persona Work Mode"
              value={settings.workMode}
              onChange={(e) => onUpdateSettings({ workMode: e.target.value as WorkMode })}
              className="px-2.5 py-1.5 text-xs rounded-lg border bg-transparent focus:outline-none"
              style={{ borderColor: 'var(--alice-border)' }}
            >
              <option value="companion">Mode: Companion (رفیقانه)</option>
              <option value="developer">Mode: Developer (کاری)</option>
              <option value="teacher">Mode: Educational (آموزشی)</option>
              <option value="creative">Mode: Creative (خلاقانه)</option>
              <option value="security">Mode: Security (امنیتی)</option>
            </select>

            <select
              aria-label="Language Preference"
              value={settings.language}
              onChange={(e) => onUpdateSettings({ language: e.target.value as AliceLang })}
              className="px-2.5 py-1.5 text-xs rounded-lg border bg-transparent focus:outline-none"
              style={{ borderColor: 'var(--alice-border)' }}
            >
              <option value="auto">Lang: Auto Detect</option>
              <option value="fa">فارسی محاوره‌ای</option>
              <option value="prs">دری افغانستان</option>
              <option value="en">English (Casual)</option>
            </select>

            <select
              aria-label="Model"
              value={settings.model}
              onChange={(e) => onUpdateSettings({ model: e.target.value as TextModelId })}
              className="px-2.5 py-1.5 text-xs rounded-lg border bg-transparent focus:outline-none"
              style={{ borderColor: 'var(--alice-border)' }}
            >
              <option value="gemini-4-hydrogen">Model: Gemini 4 Hydrogen</option>
              <option value="gemini-3.1-flash-lite">Model: Gemini 3.1 Flash Lite</option>
            </select>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleExportChat('md')}
              className="alice-btn-3d-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl border whitespace-nowrap shrink-0"
              style={{ borderColor: 'var(--alice-border)' }}
              title="Export Conversation as Markdown (.md)"
            >
              <Download className="w-3.5 h-3.5" style={{ color: 'var(--alice-accent)' }} />
              <span>Export .md</span>
            </button>

            <button
              type="button"
              onClick={() => handleExportChat('txt')}
              className="alice-btn-3d-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl border whitespace-nowrap shrink-0"
              style={{ borderColor: 'var(--alice-border)' }}
              title="Export Conversation as Plain Text (.txt)"
            >
              <Download className="w-3.5 h-3.5" style={{ color: 'var(--alice-accent-2)' }} />
              <span>Export .txt</span>
            </button>

            <button
              type="button"
              onClick={() => setLiveVoiceOpen(true)}
              className="alice-btn-3d inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
              style={{
                backgroundColor: 'var(--alice-accent)',
                color: 'var(--alice-accent-text)',
              }}
            >
              <Phone className="w-3.5 h-3.5" />
              <span>Live Voice Call</span>
            </button>

            <button
              type="button"
              onClick={() => {
                unlockAliceAudio();
                setAutoSpeak((v) => !v);
              }}
              className="alice-btn-3d-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-xl border whitespace-nowrap shrink-0"
              style={{
                borderColor: autoSpeak ? 'var(--alice-accent)' : 'var(--alice-border)',
                color: autoSpeak ? 'var(--alice-accent)' : 'var(--alice-muted)',
              }}
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>{autoSpeak ? 'Auto Voice: On' : 'Auto Voice: Off'}</span>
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

        {/* Message List */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {messages.length === 0 && !streamingText && (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto space-y-2">
              <h4 className="alice-display text-lg font-semibold">سلام رفیق! من ALICE هستم</h4>
              <p className="text-sm leading-relaxed" style={{ color: 'var(--alice-muted)' }} dir="auto">
                به فارسی تهرانی، دری افغانستان یا انگلیسی خودمانی باهام حرف بزن — یا کد، تصویر، PDF و صوت بفرست تا با هم بررسیش کنیم.
              </p>
            </div>
          )}

          {messages.map((msg) => {
            const isUser = msg.role === 'user';
            let recalled: RecalledMemory[] = [];
            try {
              recalled = msg.recalled_from_json ? JSON.parse(msg.recalled_from_json) : [];
            } catch {
              recalled = [];
            }
            let msgAttachments: Array<{ name: string; mimeType: string; previewDataUrl?: string }> = [];
            try {
              msgAttachments = msg.attachments_json ? JSON.parse(msg.attachments_json) : [];
            } catch {
              msgAttachments = [];
            }
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
              >
                <div
                  className="max-w-[84%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap space-y-2"
                  dir="auto"
                  style={
                    isUser
                      ? {
                          backgroundColor: 'var(--alice-accent)',
                          color: 'var(--alice-accent-text)',
                        }
                      : {
                          backgroundColor: 'var(--alice-surface-elevated)',
                          border: '1px solid var(--alice-border)',
                        }
                  }
                >
                  {msgAttachments.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {msgAttachments.map((att, idx) =>
                        att.previewDataUrl ? (
                          <img
                            key={`${att.name}-${idx}`}
                            src={att.previewDataUrl}
                            alt={att.name}
                            referrerPolicy="no-referrer"
                            className="max-h-52 rounded-xl object-cover border border-white/30 shadow-sm"
                          />
                        ) : (
                          <span
                            key={`${att.name}-${idx}`}
                            className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg bg-black/15"
                          >
                            {att.mimeType.startsWith('image/') ? (
                              <ImageIcon className="w-3.5 h-3.5" />
                            ) : (
                              <Paperclip className="w-3.5 h-3.5" />
                            )}
                            <span className="truncate max-w-[180px]">{att.name}</span>
                          </span>
                        ),
                      )}
                    </div>
                  )}
                  {msg.content && <div>{msg.content}</div>}
                </div>

                <div
                  className="flex items-center gap-2 mt-1.5 px-1 text-[11px]"
                  style={{ color: 'var(--alice-muted)' }}
                >
                  <span>{isUser ? 'Ozayer Jan' : 'ALICE'}</span>
                  <span aria-hidden="true">·</span>
                  <span
                    className="alice-mono font-medium"
                    title={`Exact timestamp: ${new Date(msg.created_at).toISOString()}`}
                  >
                    {new Date(msg.created_at).toLocaleString([], {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}
                  </span>
                  {recalled.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Recalled {recalled.length} memory</span>
                    </>
                  )}
                  {!isUser && (
                    <button
                      type="button"
                      onClick={() => void handleSpeakMessage(msg.id, msg.content, true)}
                      className="inline-flex items-center gap-1 hover:underline ml-1"
                      style={{ color: 'var(--alice-accent)' }}
                    >
                      <Volume2 className="w-3 h-3" />
                      <span>{speakingId === msg.id ? 'Stop' : 'Listen'}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {streamingText && (
            <div className="flex flex-col items-start">
              <div
                className="max-w-[84%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap"
                dir="auto"
                style={{
                  backgroundColor: 'var(--alice-surface-elevated)',
                  border: '1px solid var(--alice-border)',
                }}
              >
                {streamingText}
              </div>
            </div>
          )}

          <div ref={bottomRef} />
        </div>

        {error && (
          <div
            role="alert"
            className="mx-4 mb-2 p-3 rounded-xl text-xs border text-red-700 dark:text-red-300"
            style={{
              backgroundColor: 'rgba(220, 38, 38, 0.1)',
              borderColor: 'rgba(220, 38, 38, 0.35)',
            }}
          >
            {error}
          </div>
        )}

        {/* Attachment Preview Strip */}
        {attachments.length > 0 && (
          <div className="px-4 py-2.5 flex flex-wrap gap-2.5 border-t" style={{ borderColor: 'var(--alice-border)' }}>
            {attachments.map((att, i) => (
              <div
                key={i}
                className="alice-surface-flat inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-xs"
              >
                {att.previewDataUrl ? (
                  <img
                    src={att.previewDataUrl}
                    alt={att.name}
                    referrerPolicy="no-referrer"
                    className="w-10 h-10 rounded-lg object-cover shrink-0"
                  />
                ) : (
                  <Paperclip className="w-3.5 h-3.5 shrink-0 opacity-70" />
                )}
                <span className="truncate max-w-[160px] font-medium">{att.name}</span>
                <button
                  type="button"
                  onClick={() => setAttachments((p) => p.filter((_, idx) => idx !== i))}
                  aria-label="Remove attachment"
                  className="p-0.5 rounded-md hover:opacity-75"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Composer */}
        <form
          onSubmit={handleSend}
          className="p-3 border-t flex items-end gap-2"
          style={{ borderColor: 'var(--alice-border)' }}
        >
          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={handleFilePick}
          />
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={handleFilePick}
          />
          <button
            type="button"
            onClick={() => imageInputRef.current?.click()}
            className="alice-btn-3d-secondary p-2.5 rounded-xl border shrink-0"
            style={{ borderColor: 'var(--alice-border)' }}
            aria-label="Send photo or image"
            title="ارسال عکس"
          >
            <ImageIcon className="w-4 h-4" style={{ color: 'var(--alice-accent)' }} />
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="alice-btn-3d-secondary p-2.5 rounded-xl border shrink-0"
            style={{ borderColor: 'var(--alice-border)' }}
            aria-label="Attach file, PDF, or audio"
            title="پیوست فایل"
          >
            <Paperclip className="w-4 h-4" />
          </button>

          <button
            type="button"
            disabled={isTranscribing || isStreaming}
            onClick={() => void toggleVoiceRecording()}
            className="alice-btn-3d-secondary inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border text-xs font-medium whitespace-nowrap shrink-0 disabled:opacity-50"
            style={{
              borderColor: isRecording ? '#ef4444' : 'var(--alice-border)',
              backgroundColor: isRecording ? 'rgba(239, 68, 68, 0.14)' : undefined,
              color: isRecording ? '#dc2626' : 'inherit',
            }}
            aria-label={isRecording ? 'Stop and send voice' : 'Record voice message'}
          >
            {isRecording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            <span>
              {isTranscribing ? 'Transcribing...' : isRecording ? 'Send Voice' : 'Voice'}
            </span>
          </button>

          <textarea
            rows={1}
            value={input}
            dir="auto"
            onChange={(e) => setInput(e.target.value)}
            onPaste={(e) => void handlePaste(e)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
            placeholder="پیام بنویس یا عکس بفرست (فارسی / دری / English)..."
            className="flex-1 resize-none px-3.5 py-2.5 text-sm rounded-xl border bg-white/30 dark:bg-white/5 focus:outline-none max-h-36"
            style={{ borderColor: 'var(--alice-border)' }}
          />

          <button
            type="submit"
            disabled={isStreaming || (!input.trim() && attachments.length === 0)}
            className="alice-btn-3d inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-semibold whitespace-nowrap shrink-0 disabled:opacity-40"
            style={{
              backgroundColor: 'var(--alice-accent)',
              color: 'var(--alice-accent-text)',
            }}
          >
            <Send className="w-4 h-4" />
            <span>{isStreaming ? 'Thinking...' : 'Send'}</span>
          </button>
        </form>
      </section>
    </div>
  );
};
