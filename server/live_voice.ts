import { GoogleGenAI, Modality } from '@google/genai';
import type { LiveServerMessage } from '@google/genai';
import { WebSocketServer } from 'ws';
import type WebSocket from 'ws';
import { verifySessionToken } from './auth.ts';
import { buildAliceSystemPrompt } from './gemini.ts';
import type { AliceLanguage, AliceWorkMode } from './gemini.ts';

export function createLiveVoiceWss(): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });

  wss.on('connection', async (clientWs: WebSocket, req) => {
    const reqUrl = new URL(req.url || '/ws/live', 'http://localhost');
    const token = reqUrl.searchParams.get('token') || '';
    const voiceName = reqUrl.searchParams.get('voice') === 'Zephyr' ? 'Zephyr' : 'Kore';
    const mode = (reqUrl.searchParams.get('mode') || 'companion') as AliceWorkMode;
    const language = (reqUrl.searchParams.get('language') || 'auto') as AliceLanguage;

    if (!verifySessionToken(token)) {
      clientWs.send(JSON.stringify({ type: 'error', message: 'Unauthorized voice session.' }));
      clientWs.close(1008, 'Unauthorized');
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      clientWs.send(
        JSON.stringify({
          type: 'error',
          message: 'GEMINI_API_KEY is not configured in server environment secrets.',
        }),
      );
      clientWs.close(1011, 'Missing API Key');
      return;
    }

    const ai = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        apiVersion: 'v1beta',
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });

    const systemInstruction = `${buildAliceSystemPrompt(mode, language)}
You are now in a real-time two-way voice conversation with Ozayer Jan. Keep spoken replies warm, natural, conversational, and concise — like a real friend on a voice call.`;

    let liveSession: Awaited<ReturnType<typeof ai.live.connect>> | null = null;
    let isClosed = false;
    let sentReady = false;
    const pendingClientMessages: Array<{ type?: string; audio?: string; text?: string }> = [];

    const sendClient = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === 1) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const forwardToGemini = (msg: { type?: string; audio?: string; text?: string }) => {
      if (!liveSession || isClosed) return;
      if (msg.type === 'audio' && msg.audio) {
        liveSession.sendRealtimeInput({
          audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
        });
      } else if (msg.type === 'end_turn') {
        liveSession.sendRealtimeInput({ audioStreamEnd: true });
      } else if (msg.type === 'text' && msg.text) {
        liveSession.sendClientContent({
          turns: [{ role: 'user', parts: [{ text: msg.text }] }],
          turnComplete: true,
        });
      }
    };

    clientWs.on('message', (raw) => {
      if (isClosed) return;
      try {
        const msg = JSON.parse(raw.toString()) as { type?: string; audio?: string; text?: string };
        if (!liveSession) {
          pendingClientMessages.push(msg);
          return;
        }
        forwardToGemini(msg);
      } catch (err) {
        console.error('[ALICE Live Send Error]', err);
      }
    });

    clientWs.on('close', () => {
      isClosed = true;
      try {
        liveSession?.close();
      } catch {
        // Ignore cleanup error
      }
    });

    try {
      liveSession = await ai.live.connect({
        model: 'gemini-3.8-live',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction,
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              sendClient({ type: 'input_transcript', text: content.inputTranscription.text });
            }
            if (content?.outputTranscription?.text) {
              sendClient({ type: 'output_transcript', text: content.outputTranscription.text });
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                sendClient({ type: 'audio', data: part.inlineData.data });
              }
            }
            if (content?.interrupted) {
              sendClient({ type: 'interrupted' });
            }
            if (content?.turnComplete) {
              sendClient({ type: 'turn_complete' });
            }
          },
          onerror: (err) => {
            const errDetail =
              err?.message ||
              (err?.error instanceof Error ? err.error.message : undefined) ||
              'Live voice stream error';
            console.error('[ALICE Live Voice Error]', errDetail);
            sendClient({
              type: 'error',
              message: errDetail,
            });
          },
          onclose: (ev) => {
            if (!isClosed) {
              sendClient({
                type: 'closed',
                reason: ev?.reason || '',
              });
            }
          },
        },
      });

      if (isClosed) {
        liveSession.close();
        return;
      }

      for (const queued of pendingClientMessages) {
        forwardToGemini(queued);
      }
      pendingClientMessages.length = 0;

      if (!sentReady) {
        sentReady = true;
        sendClient({ type: 'ready', voiceName });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to connect live voice session';
      console.error('[ALICE Live Connect Failed]', msg);
      sendClient({ type: 'error', message: msg });
      setTimeout(() => clientWs.close(), 50);
      return;
    }
  });

  return wss;
}
