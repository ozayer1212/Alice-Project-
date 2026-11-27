import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Phone, PhoneOff, Send, Volume2, VolumeX, X } from 'lucide-react';
import { getAuthToken, unlockAliceAudio } from '../lib/api';
import type { AliceSettings } from '../types';

interface LiveVoicePanelProps {
  settings: AliceSettings;
  onUpdateSettings: (patch: Partial<AliceSettings>) => void;
  onClose?: () => void;
  inline?: boolean;
}

interface TranscriptEntry {
  id: string;
  speaker: 'Ozayer' | 'ALICE';
  text: string;
}

function downsampleTo16kPcmBase64(input: Float32Array, inputSampleRate: number): string {
  const targetRate = 16000;
  let samples: Float32Array;
  if (inputSampleRate === targetRate) {
    samples = input;
  } else {
    const ratio = inputSampleRate / targetRate;
    const newLength = Math.max(1, Math.floor(input.length / ratio));
    samples = new Float32Array(newLength);
    for (let i = 0; i < newLength; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(input.length, Math.floor((i + 1) * ratio));
      let sum = 0;
      let count = 0;
      for (let j = start; j < end; j++) {
        sum += input[j];
        count++;
      }
      samples[i] = count > 0 ? sum / count : input[start] || 0;
    }
  }

  const int16 = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64PcmToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const sampleCount = Math.floor(bytes.length / 2);
  const view = new DataView(bytes.buffer);
  const float32 = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

export const LiveVoicePanel: React.FC<LiveVoicePanelProps> = ({
  settings,
  onUpdateSettings,
  onClose,
  inline = false,
}) => {
  const [status, setStatus] = useState<'idle' | 'connecting' | 'connected' | 'error'>('idle');
  const [micActive, setMicActive] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [transcripts, setTranscripts] = useState<TranscriptEntry[]>([]);
  const [textInput, setTextInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [micNotice, setMicNotice] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextStartTimeRef = useRef<number>(0);

  const micMutedRef = useRef(micMuted);
  micMutedRef.current = micMuted;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  useEffect(() => {
    if (gainNodeRef.current) {
      gainNodeRef.current.gain.value = settings.voiceMuted ? 0 : settings.voiceVolume;
    }
  }, [settings.voiceMuted, settings.voiceVolume]);

  const stopPlaybackQueue = () => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // Ignore already-stopped source
      }
    }
    activeSourcesRef.current.clear();
    if (outputCtxRef.current) {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    }
  };

  const cleanupCall = () => {
    stopPlaybackQueue();
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (inputCtxRef.current) {
      void inputCtxRef.current.close();
      inputCtxRef.current = null;
    }
    if (outputCtxRef.current) {
      void outputCtxRef.current.close();
      outputCtxRef.current = null;
    }
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    setMicActive(false);
    setStatus('idle');
  };

  useEffect(() => {
    return () => {
      cleanupCall();
    };
  }, []);

  const schedulePcmChunk = (base64Pcm: string) => {
    const ctx = outputCtxRef.current;
    const gain = gainNodeRef.current;
    if (!ctx || !gain) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const floatData = base64PcmToFloat32(base64Pcm);
    if (floatData.length === 0) return;

    const buffer = ctx.createBuffer(1, floatData.length, 24000);
    buffer.getChannelData(0).set(floatData);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = Math.min(1.4, Math.max(0.75, settingsRef.current.voiceSpeed || 1));
    source.detune.value = (Math.min(1.3, Math.max(0.75, settingsRef.current.voicePitch || 1)) - 1) * 1200;
    source.connect(gain);

    const now = ctx.currentTime;
    if (nextStartTimeRef.current < now) {
      nextStartTimeRef.current = now;
    }
    source.start(nextStartTimeRef.current);
    nextStartTimeRef.current += buffer.duration / source.playbackRate.value;

    activeSourcesRef.current.add(source);
    source.onended = () => {
      activeSourcesRef.current.delete(source);
    };
  };

  const startCall = async () => {
    // Unlock audio synchronously inside user click gesture
    unlockAliceAudio();
    const inputCtx = new AudioContext();
    let outputCtx: AudioContext;
    try {
      outputCtx = new AudioContext({ sampleRate: 24000 });
    } catch {
      outputCtx = new AudioContext();
    }
    void inputCtx.resume();
    void outputCtx.resume();
    try {
      const silent = outputCtx.createBuffer(1, 1, 24000);
      const silentSrc = outputCtx.createBufferSource();
      silentSrc.buffer = silent;
      silentSrc.connect(outputCtx.destination);
      silentSrc.start(0);
    } catch {
      // Ignore silent unlock fallback error
    }
    inputCtxRef.current = inputCtx;
    outputCtxRef.current = outputCtx;

    const gain = outputCtx.createGain();
    gain.gain.value = settingsRef.current.voiceMuted ? 0 : settingsRef.current.voiceVolume;
    gain.connect(outputCtx.destination);
    gainNodeRef.current = gain;
    nextStartTimeRef.current = outputCtx.currentTime;

    setError(null);
    setMicNotice(null);
    setStatus('connecting');
    setTranscripts([]);

    // Request mic gracefully (if mic is blocked/missing, still allow live voice output via text!)
    let capturedStream: MediaStream | null = null;
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('navigator.mediaDevices.getUserMedia is unavailable');
      }
      console.info('[ALICE LiveVoice] Requesting microphone stream via getUserMedia...');
      capturedStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = capturedStream;
      setMicActive(true);
      console.info('[ALICE LiveVoice] Microphone stream acquired:', {
        tracks: capturedStream.getAudioTracks().map((t) => ({
          label: t.label,
          readyState: t.readyState,
        })),
      });
    } catch (micErr) {
      const errName = micErr instanceof Error ? micErr.name : 'UnknownError';
      const errMsg = micErr instanceof Error ? micErr.message : String(micErr);
      console.warn('[ALICE LiveVoice] Microphone capture unavailable:', {
        name: errName,
        message: errMsg,
        isSecureContext: window.isSecureContext,
      });
      setMicNotice('Microphone unavailable or denied — you can still type below and hear ALICE speak live.');
      setMicActive(false);
    }

    const token = getAuthToken() || '';
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const qs = new URLSearchParams({
      token,
      voice: settingsRef.current.voiceName,
      mode: settingsRef.current.workMode,
      language: settingsRef.current.language,
    });
    const wsUrl = `${proto}//${window.location.host}/ws/live?${qs.toString()}`;
    console.info('[ALICE LiveVoice] Opening WebSocket connection...', {
      host: window.location.host,
      voice: settingsRef.current.voiceName,
      mode: settingsRef.current.workMode,
      language: settingsRef.current.language,
    });
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      console.info('[ALICE LiveVoice] WebSocket transport opened, awaiting Gemini Live ready...');
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data) as {
          type: string;
          data?: string;
          text?: string;
          message?: string;
        };
        if (msg.type === 'ready') {
          console.info('[ALICE LiveVoice] Gemini Live session ready.', {
            hasMicStream: Boolean(capturedStream),
          });
          setStatus('connected');
          if (capturedStream && inputCtxRef.current) {
            const source = inputCtxRef.current.createMediaStreamSource(capturedStream);
            const processor = inputCtxRef.current.createScriptProcessor(4096, 1, 1);
            const silentGain = inputCtxRef.current.createGain();
            silentGain.gain.value = 0;

            source.connect(processor);
            processor.connect(silentGain);
            silentGain.connect(inputCtxRef.current.destination);
            processorRef.current = processor;

            const sr = inputCtxRef.current.sampleRate;
            processor.onaudioprocess = (e) => {
              if (micMutedRef.current || ws.readyState !== 1) return;
              const base64 = downsampleTo16kPcmBase64(e.inputBuffer.getChannelData(0), sr);
              ws.send(JSON.stringify({ type: 'audio', audio: base64 }));
            };
          }
        } else if (msg.type === 'audio' && msg.data) {
          schedulePcmChunk(msg.data);
        } else if (msg.type === 'interrupted') {
          stopPlaybackQueue();
        } else if (msg.type === 'input_transcript' && msg.text) {
          const textVal = msg.text;
          setTranscripts((prev) => {
            const last = prev[prev.length - 1];
            if (last && last.speaker === 'Ozayer') {
              return [...prev.slice(0, -1), { ...last, text: `${last.text}${textVal}` }];
            }
            return [...prev, { id: `in-${Date.now()}`, speaker: 'Ozayer', text: textVal }];
          });
        } else if (msg.type === 'output_transcript' && msg.text) {
          const textVal = msg.text;
          setTranscripts((prev) => {
            const last = prev[prev.length - 1];
            if (last && last.speaker === 'ALICE') {
              return [...prev.slice(0, -1), { ...last, text: `${last.text}${textVal}` }];
            }
            return [...prev, { id: `out-${Date.now()}`, speaker: 'ALICE', text: textVal }];
          });
        } else if (msg.type === 'error') {
          console.error('[ALICE LiveVoice] Server reported Live Voice error:', msg.message);
          setError(msg.message || 'Voice stream failed');
          setStatus('error');
        }
      } catch {
        // Ignore malformed WS frames
      }
    };

    ws.onerror = (ev) => {
      console.error('[ALICE LiveVoice] WebSocket error event:', ev);
      setError('Could not connect to live voice server.');
      setStatus('error');
    };

    ws.onclose = (ev) => {
      console.info('[ALICE LiveVoice] WebSocket closed:', { code: ev.code, reason: ev.reason });
      setStatus((prev) => (prev === 'error' ? 'error' : 'idle'));
    };
  };

  const handleSendTextToLive = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = textInput.trim();
    if (!trimmed || !wsRef.current || wsRef.current.readyState !== 1) return;
    unlockAliceAudio();
    if (outputCtxRef.current?.state === 'suspended') {
      void outputCtxRef.current.resume();
    }
    wsRef.current.send(JSON.stringify({ type: 'text', text: trimmed }));
    setTranscripts((prev) => [...prev, { id: `in-${Date.now()}`, speaker: 'Ozayer', text: trimmed }]);
    setTextInput('');
  };

  const body = (
    <div className="alice-surface p-6 space-y-5 w-full">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="alice-display text-lg font-bold">ALICE Real-Time Voice Call</h3>
          <p className="text-xs mt-0.5" style={{ color: 'var(--alice-muted)' }}>
            <span>Status: {status}</span>
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span>Voice: {settings.voiceName}</span>
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span>فارسی / دری / English</span>
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={() => {
              cleanupCall();
              onClose();
            }}
            aria-label="Close voice call"
            className="p-1.5 rounded-lg border hover:opacity-80"
            style={{ borderColor: 'var(--alice-border)' }}
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {micNotice && (
        <div className="p-2.5 rounded-lg text-xs border" style={{ borderColor: 'var(--alice-border)', color: 'var(--alice-muted)' }}>
          {micNotice}
        </div>
      )}

      {/* Live Transcripts */}
      <div
        className="h-52 overflow-y-auto p-3.5 rounded-xl border space-y-2.5 text-xs"
        style={{
          borderColor: 'var(--alice-border)',
          backgroundColor: 'var(--alice-surface-elevated)',
        }}
      >
        {transcripts.length === 0 ? (
          <div className="h-full flex items-center justify-center text-center" style={{ color: 'var(--alice-muted)' }}>
            {status === 'connected'
              ? micActive
                ? 'Connected! Speak naturally to ALICE or type below.'
                : 'Connected! Type below to hear ALICE reply live.'
              : status === 'connecting'
                ? 'Connecting two-way voice stream...'
                : 'Press Start Voice Call to talk live with ALICE.'}
          </div>
        ) : (
          transcripts.map((t) => (
            <div key={t.id} dir="auto" className="leading-relaxed">
              <strong style={{ color: t.speaker === 'ALICE' ? 'var(--alice-accent)' : 'inherit' }}>
                {t.speaker}:{' '}
              </strong>
              <span>{t.text}</span>
            </div>
          ))
        )}
      </div>

      {status === 'connected' && (
        <form onSubmit={handleSendTextToLive} className="flex gap-2">
          <input
            type="text"
            value={textInput}
            dir="auto"
            onChange={(e) => setTextInput(e.target.value)}
            placeholder="Say or type something live..."
            className="flex-1 px-3 py-2 text-xs rounded-lg border bg-transparent"
            style={{ borderColor: 'var(--alice-border)' }}
          />
          <button
            type="submit"
            className="px-3.5 py-2 text-xs font-semibold rounded-lg inline-flex items-center gap-1"
            style={{ backgroundColor: 'var(--alice-accent)', color: 'var(--alice-accent-text)' }}
          >
            <Send className="w-3.5 h-3.5" />
            <span>Speak</span>
          </button>
        </form>
      )}

      {error && (
        <div
          role="alert"
          className="p-3 rounded-xl text-xs border text-red-700 dark:text-red-300"
          style={{
            backgroundColor: 'rgba(220, 38, 38, 0.1)',
            borderColor: 'rgba(220, 38, 38, 0.35)',
          }}
        >
          {error}
        </div>
      )}

      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setMicMuted((m) => {
                const next = !m;
                if (next && wsRef.current && wsRef.current.readyState === 1) {
                  wsRef.current.send(JSON.stringify({ type: 'end_turn' }));
                }
                return next;
              });
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg border"
            style={{ borderColor: 'var(--alice-border)' }}
          >
            {micMuted ? <MicOff className="w-3.5 h-3.5 text-red-400" /> : <Mic className="w-3.5 h-3.5" />}
            <span>{micMuted ? 'Mic Muted' : 'Mic On'}</span>
          </button>

          <button
            type="button"
            onClick={() => onUpdateSettings({ voiceMuted: !settings.voiceMuted })}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg border"
            style={{ borderColor: 'var(--alice-border)' }}
          >
            {settings.voiceMuted ? (
              <VolumeX className="w-3.5 h-3.5 text-red-400" />
            ) : (
              <Volume2 className="w-3.5 h-3.5" />
            )}
            <span>{settings.voiceMuted ? 'Speaker Muted' : 'Speaker On'}</span>
          </button>
        </div>

        {status === 'connected' || status === 'connecting' ? (
          <button
            type="button"
            onClick={cleanupCall}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-red-600 text-white"
          >
            <PhoneOff className="w-3.5 h-3.5" />
            <span>End Call</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void startCall()}
            className="alice-btn-3d inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl"
            style={{
              backgroundColor: 'var(--alice-accent)',
              color: 'var(--alice-accent-text)',
            }}
          >
            <Phone className="w-3.5 h-3.5" />
            <span>Start Voice Call</span>
          </button>
        )}
      </div>
    </div>
  );

  if (inline) return body;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="w-full max-w-lg">{body}</div>
    </div>
  );
};
