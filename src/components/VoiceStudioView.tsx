import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Square, Volume2 } from 'lucide-react';
import { apiFetch, playAliceVoice, stopAliceVoice, unlockAliceAudio } from '../lib/api';
import type { AliceSettings } from '../types';
import { LiveVoicePanel } from './LiveVoicePanel';

interface VoiceStudioViewProps {
  settings: AliceSettings;
  onUpdateSettings: (patch: Partial<AliceSettings>) => void;
}

function selectSupportedRecorderMime(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined;
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  return candidates.find((mime) => {
    try {
      return MediaRecorder.isTypeSupported(mime);
    } catch {
      return false;
    }
  });
}

export const VoiceStudioView: React.FC<VoiceStudioViewProps> = ({
  settings,
  onUpdateSettings,
}) => {
  const [ttsText, setTtsText] = useState('سلام رفیق! من ALICE هستم، هر چی میخوای بگو برات بخونم یا با هم حرف بزنیم!');
  const [speaking, setSpeaking] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [error, setError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const speechRecRef = useRef<{ stop: () => void } | null>(null);

  useEffect(() => {
    const win = window as unknown as {
      SpeechRecognition?: unknown;
      webkitSpeechRecognition?: unknown;
    };
    const diag = {
      isSecureContext: window.isSecureContext,
      origin: window.location.origin,
      inIframe: window.self !== window.top,
      hasMediaDevices: Boolean(navigator.mediaDevices),
      hasGetUserMedia: Boolean(navigator.mediaDevices?.getUserMedia),
      hasMediaRecorder: typeof MediaRecorder !== 'undefined',
      supportedMime: selectSupportedRecorderMime() || 'default',
      hasSpeechRecognition: Boolean(win.SpeechRecognition || win.webkitSpeechRecognition),
      language: settings.language,
      wakeWordEnabled: settings.wakeWordEnabled,
    };
    console.info('[ALICE VoiceStudio] Environment capability diagnostic:', diag);

    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'microphone' as PermissionName })
        .then((perm) => {
          console.info('[ALICE VoiceStudio] Microphone permission state:', perm.state);
        })
        .catch((permErr) => {
          console.debug('[ALICE VoiceStudio] Permissions API microphone query unsupported:', permErr);
        });
    }

    return () => {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop();
        } catch {
          // Ignore unmount stop error
        }
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      if (speechRecRef.current) {
        try {
          speechRecRef.current.stop();
        } catch {
          // Ignore unmount speechRec stop error
        }
        speechRecRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    console.debug('[ALICE VoiceStudio] Synced settings state:', {
      voiceName: settings.voiceName,
      voiceSpeed: settings.voiceSpeed,
      voicePitch: settings.voicePitch,
      voiceVolume: settings.voiceVolume,
      voiceMuted: settings.voiceMuted,
      wakeWordEnabled: settings.wakeWordEnabled,
      language: settings.language,
    });
  }, [
    settings.voiceName,
    settings.voiceSpeed,
    settings.voicePitch,
    settings.voiceVolume,
    settings.voiceMuted,
    settings.wakeWordEnabled,
    settings.language,
  ]);

  const handleSpeak = async (textToSpeak: string) => {
    if (!textToSpeak.trim()) return;
    unlockAliceAudio();
    if (speaking) {
      stopAliceVoice();
      setSpeaking(false);
      return;
    }
    setError(null);
    setSpeaking(true);
    try {
      console.info('[ALICE VoiceStudio] Requesting TTS playback...', {
        voiceName: settings.voiceName,
        textLen: textToSpeak.length,
      });
      await playAliceVoice(textToSpeak, {
        voiceName: settings.voiceName,
        speed: settings.voiceSpeed,
        pitch: settings.voicePitch,
        volume: Math.max(0.25, settings.voiceVolume),
        muted: false,
      });
    } catch (err) {
      console.error('[ALICE VoiceStudio] TTS playback failed:', err);
      setError(err instanceof Error ? err.message : 'Voice playback failed');
    } finally {
      setSpeaking(false);
    }
  };

  const startBrowserSpeechFallback = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onstart: (() => void) | null;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: ((ev: { error?: string; message?: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onstart: (() => void) | null;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: ((ev: { error?: string; message?: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      console.error('[ALICE VoiceStudio] Neither MediaRecorder nor SpeechRecognition is available.');
      setError('Audio recording and speech recognition are unsupported in this browser.');
      return;
    }

    const langMap: Record<string, string> = {
      fa: 'fa-IR',
      prs: 'fa-AF',
      en: 'en-US',
      auto: navigator.language || 'fa-IR',
    };
    const rec = new SpeechRec();
    rec.continuous = false;
    rec.interimResults = false;
    rec.lang = langMap[settings.language] || 'fa-IR';

    rec.onstart = () => {
      console.info('[ALICE VoiceStudio] Fallback SpeechRecognition started.', { lang: rec.lang });
      setRecording(true);
    };
    rec.onresult = (ev) => {
      const idx = ev.results.length - 1;
      const text = ev.results[idx]?.[0]?.transcript || '';
      console.info('[ALICE VoiceStudio] Fallback SpeechRecognition result:', text);
      setTranscript(text);
    };
    rec.onerror = (ev) => {
      console.error('[ALICE VoiceStudio] Fallback SpeechRecognition error:', ev);
      setError(`Speech recognition error: ${ev?.error || 'unknown'}`);
      setRecording(false);
    };
    rec.onend = () => {
      console.debug('[ALICE VoiceStudio] Fallback SpeechRecognition ended.');
      speechRecRef.current = null;
      setRecording(false);
    };
    speechRecRef.current = rec;
    try {
      rec.start();
    } catch (err) {
      console.error('[ALICE VoiceStudio] Failed to start fallback SpeechRecognition:', err);
      setError(err instanceof Error ? err.message : 'Could not initialize speech recognition.');
      setRecording(false);
    }
  };

  const handleToggleRecord = async () => {
    if (recording) {
      console.info('[ALICE VoiceStudio] Stopping active voice recording...');
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      if (speechRecRef.current) {
        speechRecRef.current.stop();
      }
      setRecording(false);
      return;
    }

    unlockAliceAudio();
    setError(null);

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      console.error('[ALICE VoiceStudio] navigator.mediaDevices.getUserMedia is unavailable.', {
        isSecureContext: window.isSecureContext,
        protocol: window.location.protocol,
      });
      setError(
        window.isSecureContext
          ? 'Browser microphone API is unavailable in this environment.'
          : 'Microphone access requires HTTPS or localhost (insecure context).',
      );
      return;
    }

    if (typeof MediaRecorder === 'undefined') {
      console.warn('[ALICE VoiceStudio] MediaRecorder undefined, falling back to browser SpeechRecognition.');
      startBrowserSpeechFallback();
      return;
    }

    try {
      console.info('[ALICE VoiceStudio] Requesting microphone stream via getUserMedia...');
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;

      const tracks = stream.getAudioTracks();
      console.info('[ALICE VoiceStudio] Microphone stream acquired:', {
        trackCount: tracks.length,
        tracks: tracks.map((t) => ({
          label: t.label,
          readyState: t.readyState,
          enabled: t.enabled,
          muted: t.muted,
          settings: t.getSettings?.(),
        })),
      });

      if (tracks.length === 0) {
        throw new Error('No active audio input tracks returned from microphone.');
      }

      tracks[0].onended = () => {
        console.warn('[ALICE VoiceStudio] Audio track ended unexpectedly while recording.');
      };

      const preferredMime = selectSupportedRecorderMime();
      console.info('[ALICE VoiceStudio] Creating MediaRecorder...', {
        preferredMime: preferredMime || 'browser-default',
      });
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);
      chunksRef.current = [];

      recorder.onerror = (ev) => {
        console.error('[ALICE VoiceStudio] MediaRecorder runtime error:', ev);
        setError('Microphone recorder encountered an error while capturing audio.');
        setRecording(false);
      };

      recorder.ondataavailable = (ev) => {
        console.debug('[ALICE VoiceStudio] Audio chunk available:', {
          size: ev.data.size,
          type: ev.data.type,
        });
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        console.info('[ALICE VoiceStudio] MediaRecorder stopped. Processing chunks...', {
          chunkCount: chunksRef.current.length,
          mimeType: recorder.mimeType,
        });
        stream.getTracks().forEach((t) => t.stop());
        if (streamRef.current === stream) {
          streamRef.current = null;
        }
        const rawType = recorder.mimeType || preferredMime || 'audio/webm';
        const cleanMime = rawType.split(';')[0].trim() || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: cleanMime });
        console.info('[ALICE VoiceStudio] Built recorded audio Blob:', {
          sizeBytes: blob.size,
          cleanMime,
        });

        if (blob.size < 200) {
          console.warn('[ALICE VoiceStudio] Recorded audio too short/empty:', blob.size);
          setError('Recording was too short or silent. Please speak for at least a second.');
          return;
        }
        setTranscribing(true);
        const reader = new FileReader();
        reader.onerror = () => {
          console.error('[ALICE VoiceStudio] FileReader failed to read audio Blob:', reader.error);
          setTranscribing(false);
          setError('Failed to read recorded audio buffer.');
        };
        reader.onload = async () => {
          const dataUrl = String(reader.result || '');
          const base64Audio = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
          console.info('[ALICE VoiceStudio] Sending audio to /api/voice/stt...', {
            mimeType: cleanMime,
            base64Len: base64Audio.length,
          });
          try {
            const res = await apiFetch<{ transcript: string }>('/api/voice/stt', {
              method: 'POST',
              body: JSON.stringify({ base64Audio, mimeType: cleanMime }),
            });
            console.info('[ALICE VoiceStudio] STT response received:', {
              transcriptLen: (res.transcript || '').length,
            });
            setTranscript(res.transcript || '');
          } catch (err) {
            console.error('[ALICE VoiceStudio] /api/voice/stt request failed:', err);
            setError(err instanceof Error ? err.message : 'Speech transcription failed');
          } finally {
            setTranscribing(false);
          }
        };
        reader.readAsDataURL(blob);
      };

      recorderRef.current = recorder;
      recorder.start(250);
      console.info('[ALICE VoiceStudio] MediaRecorder started (timeslice=250ms).', {
        state: recorder.state,
        mimeType: recorder.mimeType,
      });
      setRecording(true);
    } catch (err) {
      const errName = err instanceof Error ? err.name : 'UnknownError';
      const errMsg = err instanceof Error ? err.message : String(err);
      console.error('[ALICE VoiceStudio] Voice input initialization failed:', {
        name: errName,
        message: errMsg,
        err,
      });

      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        setError('Microphone permission was denied or blocked by browser/iframe settings.');
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        setError('No microphone device was found on this system.');
      } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
        setError('Microphone is busy (if Live Voice Call is active, end the call before recording here).');
      } else {
        setError(`Voice recording initialization failed (${errName}): ${errMsg}`);
      }
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Real-time Two-Way Voice Call */}
        <div className="lg:col-span-7">
          <LiveVoicePanel settings={settings} onUpdateSettings={onUpdateSettings} inline />
        </div>

        {/* Voice Tuning & Settings */}
        <div className="lg:col-span-5 alice-surface p-6 space-y-4">
          <h3 className="alice-display text-lg font-semibold">Voice Persona & Tuning</h3>
          <p className="text-xs" style={{ color: 'var(--alice-muted)' }}>
            Warm, casual female companion voice supporting Persian, Dari, and English.
          </p>

          <div className="space-y-3 text-xs">
            <div>
              <label className="block mb-1" style={{ color: 'var(--alice-muted)' }}>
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
              <label className="block mb-1" style={{ color: 'var(--alice-muted)' }}>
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
              <label className="block mb-1" style={{ color: 'var(--alice-muted)' }}>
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
              <label className="block mb-1" style={{ color: 'var(--alice-muted)' }}>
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

            <div className="pt-2 space-y-2">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.voiceMuted}
                  onChange={(e) => onUpdateSettings({ voiceMuted: e.target.checked })}
                />
                <span>Mute Voice Output</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.wakeWordEnabled}
                  onChange={(e) => onUpdateSettings({ wakeWordEnabled: e.target.checked })}
                />
                <span>Wake-word ("Hey ALICE") Active</span>
              </label>
            </div>
          </div>
        </div>
      </div>

      {/* TTS & STT Console */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="alice-surface p-6 space-y-4">
          <h3 className="alice-display text-base font-semibold">Speak with ALICE Voice (TTS)</h3>
          <textarea
            rows={3}
            value={ttsText}
            dir="auto"
            onChange={(e) => setTtsText(e.target.value)}
            placeholder="Write Persian, Dari, or English text for ALICE to speak..."
            className="w-full p-3 text-sm rounded-lg border bg-transparent resize-none"
            style={{ borderColor: 'var(--alice-border)' }}
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!ttsText.trim()}
              onClick={() => void handleSpeak(ttsText)}
              className="alice-btn-3d inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl disabled:opacity-50"
              style={{ backgroundColor: 'var(--alice-accent)', color: 'var(--alice-accent-text)' }}
            >
              <Volume2 className="w-4 h-4" />
              <span>{speaking ? 'Stop' : 'Speak Now'}</span>
            </button>
            {speaking && (
              <button
                type="button"
                onClick={() => {
                  stopAliceVoice();
                  setSpeaking(false);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg border"
                style={{ borderColor: 'var(--alice-border)' }}
              >
                <Square className="w-3.5 h-3.5" />
                <span>Stop</span>
              </button>
            )}
          </div>
        </div>

        <div className="alice-surface p-6 space-y-4">
          <h3 className="alice-display text-base font-semibold">Voice-to-Text Transcription (STT)</h3>
          <p className="text-xs" style={{ color: 'var(--alice-muted)' }}>
            Record your voice in Persian, Dari, or English and transcribe it accurately.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={transcribing}
              onClick={() => void handleToggleRecord()}
              className="alice-btn-3d inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl disabled:opacity-50"
              style={{
                backgroundColor: recording ? '#dc2626' : 'var(--alice-accent)',
                color: '#ffffff',
              }}
            >
              {recording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              <span>
                {transcribing
                  ? 'Transcribing...'
                  : recording
                    ? 'Stop Recording'
                    : 'Record Speech'}
              </span>
            </button>
          </div>
          {transcript && (
            <div className="space-y-2">
              <div className="alice-surface-flat p-3.5 text-sm leading-relaxed" dir="auto">
                {transcript}
              </div>
              <button
                type="button"
                onClick={() => void handleSpeak(transcript)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border"
                style={{ borderColor: 'var(--alice-border)' }}
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>Play Back with ALICE Voice</span>
              </button>
            </div>
          )}
        </div>
      </div>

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
    </div>
  );
};
