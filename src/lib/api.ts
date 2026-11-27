// In-memory session token holder (never stored in localStorage/sessionStorage).
let memoryAuthToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return memoryAuthToken;
}

export async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (memoryAuthToken) {
    headers.set('Authorization', `Bearer ${memoryAuthToken}`);
  }
  if (!(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...init, headers });
  const text = await res.text();
  let data: unknown = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text };
  }

  if (!res.ok) {
    const errMsg =
      typeof data === 'object' && data !== null && 'error' in data
        ? String((data as { error: unknown }).error)
        : `Request failed (${res.status})`;
    throw new Error(errMsg);
  }

  return data as T;
}

let sharedTtsContext: AudioContext | null = null;
let currentActiveSource: AudioBufferSourceNode | null = null;
let currentHtmlAudio: HTMLAudioElement | null = null;
let currentHtmlAudioUrl: string | null = null;

/**
 * Call synchronously inside user click/submit handlers before async fetches
 * so Chrome, Safari, and Android WebView allow audio playback.
 */
export function unlockAliceAudio(): AudioContext | null {
  try {
    if (!sharedTtsContext || sharedTtsContext.state === 'closed') {
      sharedTtsContext = new AudioContext();
    }
    if (sharedTtsContext.state === 'suspended') {
      void sharedTtsContext.resume();
    }
    // Play a 1-sample silent buffer to unlock hardware output
    const silent = sharedTtsContext.createBuffer(1, 1, 22050);
    const src = sharedTtsContext.createBufferSource();
    src.buffer = silent;
    src.connect(sharedTtsContext.destination);
    src.start(0);
    return sharedTtsContext;
  } catch {
    return null;
  }
}

export function stopAliceVoice(): void {
  if (currentActiveSource) {
    try {
      currentActiveSource.stop();
    } catch {
      // Ignore already stopped
    }
    currentActiveSource = null;
  }
  if (currentHtmlAudio) {
    try {
      currentHtmlAudio.pause();
      currentHtmlAudio.currentTime = 0;
    } catch {
      // Ignore audio pause error
    }
    currentHtmlAudio = null;
  }
  if (currentHtmlAudioUrl) {
    URL.revokeObjectURL(currentHtmlAudioUrl);
    currentHtmlAudioUrl = null;
  }
}

export async function playAliceVoice(
  text: string,
  options: {
    voiceName?: string;
    speed?: number;
    pitch?: number;
    volume?: number;
    muted?: boolean;
  },
): Promise<void> {
  if (options.muted || !text.trim()) return;
  stopAliceVoice();

  const data = await apiFetch<{ audioBase64: string; mimeType: string }>('/api/voice/tts', {
    method: 'POST',
    body: JSON.stringify({
      text: text.slice(0, 1200),
      voiceName: options.voiceName || 'Kore',
    }),
  });

  const binary = atob(data.audioBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  const speed = Math.min(1.5, Math.max(0.75, options.speed || 1));
  const pitchRatio = Math.min(1.3, Math.max(0.75, options.pitch || 1));
  const volume = Math.min(1, Math.max(0, options.volume ?? 0.9));

  try {
    const ctx =
      sharedTtsContext && sharedTtsContext.state !== 'closed'
        ? sharedTtsContext
        : new AudioContext();
    sharedTtsContext = ctx;

    if (ctx.state === 'suspended') {
      await Promise.race([
        ctx.resume(),
        new Promise<void>((resolve) => setTimeout(resolve, 400)),
      ]);
    }
    if (ctx.state !== 'running') {
      throw new Error('AudioContext remained suspended');
    }

    const audioBuffer = await ctx.decodeAudioData(bytes.buffer.slice(0));
    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.playbackRate.value = speed;
    source.detune.value = (pitchRatio - 1) * 1200;

    const gain = ctx.createGain();
    gain.gain.value = volume;

    source.connect(gain);
    gain.connect(ctx.destination);
    currentActiveSource = source;

    const maxWaitMs = Math.ceil((audioBuffer.duration / speed) * 1000) + 1500;
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (currentActiveSource === source) currentActiveSource = null;
        resolve();
      };
      const timer = setTimeout(done, maxWaitMs);
      source.onended = done;
      source.start();
    });
  } catch {
    const blob = new Blob([bytes], { type: data.mimeType || 'audio/wav' });
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    audio.playbackRate = speed;
    audio.volume = volume;
    currentHtmlAudio = audio;
    currentHtmlAudioUrl = url;

    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        if (currentHtmlAudio === audio) currentHtmlAudio = null;
        if (currentHtmlAudioUrl === url) {
          URL.revokeObjectURL(url);
          currentHtmlAudioUrl = null;
        }
      };
      audio.onended = () => {
        cleanup();
        resolve();
      };
      audio.onerror = () => {
        cleanup();
        reject(new Error('Browser could not play generated audio.'));
      };
      audio.play().catch((err) => {
        cleanup();
        reject(err instanceof Error ? err : new Error('Audio playback blocked by browser.'));
      });
    });
  }
}
