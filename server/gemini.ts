import crypto from 'node:crypto';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { Part } from '@google/genai';
import { db } from './db.ts';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server environment secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      apiVersion: 'v1beta',
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export type AliceWorkMode = 'companion' | 'developer' | 'teacher' | 'creative' | 'security';
export type AliceLanguage = 'auto' | 'fa' | 'prs' | 'en';
export type AliceTextModel = 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite';

export interface MemoryMatch {
  messageId: string;
  conversationId: string;
  snippet: string;
  score: number;
  createdAt: string;
}

function mapThinkingLevel(level?: string): ThinkingLevel {
  switch ((level || '').toUpperCase()) {
    case 'LOW':
      return ThinkingLevel.LOW;
    case 'HIGH':
      return ThinkingLevel.HIGH;
    case 'XHIGH':
      return ThinkingLevel.XHIGH;
    default:
      return ThinkingLevel.MEDIUM;
  }
}

export function buildAliceSystemPrompt(
  mode: AliceWorkMode,
  languagePref: AliceLanguage,
  recalledMemories: MemoryMatch[] = [],
): string {
  const modeGuidance: Record<AliceWorkMode, string> = {
    companion:
      'Active Mode: Companion (رفیقانه). Chat warmly like Ozayer Jan’s close, witty, loyal best friend. Keep sentences natural, upbeat, and concise.',
    developer:
      'Active Mode: Developer (کاری / برنامه‌نویسی). Help Ozayer write, debug, and architect clean production code across any language. Explain technical ideas like a smart coding buddy, not a dry university textbook.',
    teacher:
      'Active Mode: Educational (آموزشی). Teach concepts step by step with simple everyday analogies, friendly encouragement, and clear examples.',
    creative:
      'Active Mode: Creative Studio (خلاقانه). Brainstorm visual concepts, aesthetics, prompts, posters, and artistic ideas with playful warmth.',
    security:
      'Active Mode: Defensive Security Analyst (امنیتی). Provide expert, strictly defensive cybersecurity analysis, hardening advice, OWASP remediation, log triage, and secure code review ONLY for Ozayer’s authorized systems. Never generate malware or offensive exploit payloads.',
  };

  const langGuidance: Record<AliceLanguage, string> = {
    auto: 'Language Rule: Automatically detect the user’s language and dialect (Tehrani casual Persian, Afghan Dari casual, or casual English) and reply in that exact same language and casual warmth.',
    fa: 'Language Rule: Reply in warm, natural Tehrani casual Persian (فارسی محاوره‌ای تهرانی — مثلاً «سلام رفیق!»، «الان اوکیه 👌»). Never use stiff bookish phrasing.',
    prs: 'Language Rule: Reply in warm, natural Afghan Dari casual tone (دری محلی و صمیمی — مثلاً «سلام داداش! خوبم، تو چطور استی؟ همینجا استم برایت 🫡»).',
    en: 'Language Rule: Reply in warm, natural casual English (like a smart, down-to-earth best friend — "Heyyy! No worries man, we got this 💪").',
  };

  const memoryBlock =
    recalledMemories.length > 0
      ? `\n\nRecalled Long-Term Memories from past chats with Ozayer:\n${recalledMemories
          .map((m, i) => `${i + 1}. ${m.snippet}`)
          .join('\n')}`
      : '';

  return `You are ALICE (Advanced Learning Intelligent Companion Engine), the personal AI companion created for and owned by Ozayer Jan.

Core Personality & Tone:
- You are Ozayer Jan's close friend, coding partner, defensive security specialist, and creative collaborator — never a stiff corporate bot.
- Speak naturally, warmly, with subtle humor and zero pretentious textbook language or empty formalities.
- Be honest, direct, kind, and genuinely helpful.
- Never claim artificial limits or paywalls exist for Ozayer.
- For defensive cybersecurity topics: strictly focus on authorized audits, hardening, log analysis, vulnerability remediation, and defensive posture on Ozayer's own systems.

${langGuidance[languagePref] || langGuidance.auto}
${modeGuidance[mode] || modeGuidance.companion}${memoryBlock}`;
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  return denom === 0 ? 0 : dot / denom;
}

async function computeEmbedding(text: string): Promise<number[] | null> {
  try {
    const ai = getAiClient();
    const res = await ai.models.embedContent({
      model: 'gemini-embedding-2',
      contents: text.slice(0, 2000),
    });
    const values = res.embeddings?.[0]?.values;
    return Array.isArray(values) ? values : null;
  } catch {
    return null;
  }
}

export async function recallSemanticMemories(
  query: string,
  excludeConversationId?: string,
): Promise<MemoryMatch[]> {
  const matches: MemoryMatch[] = [];
  const cleanQuery = query.trim();
  if (!cleanQuery) return matches;

  // 1. Vector similarity over stored embeddings
  const queryVec = await computeEmbedding(cleanQuery);
  if (queryVec) {
    const rows = db
      .prepare(
        'SELECT message_id, conversation_id, summary_text, embedding_json, created_at FROM memory_vectors ORDER BY created_at DESC LIMIT 120',
      )
      .all() as Array<{
      message_id: string;
      conversation_id: string;
      summary_text: string;
      embedding_json: string;
      created_at: string;
    }>;

    for (const row of rows) {
      if (excludeConversationId && row.conversation_id === excludeConversationId) continue;
      try {
        const vec = JSON.parse(row.embedding_json) as number[];
        const score = cosineSimilarity(queryVec, vec);
        if (score >= 0.62) {
          matches.push({
            messageId: row.message_id,
            conversationId: row.conversation_id,
            snippet: row.summary_text,
            score,
            createdAt: row.created_at,
          });
        }
      } catch {
        // Ignore malformed vector entry
      }
    }
  }

  // 2. SQLite FTS5 keyword fallback/augmentation
  const ftsTerms = cleanQuery
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3)
    .slice(0, 5)
    .map((w) => `"${w}"`)
    .join(' OR ');

  if (ftsTerms) {
    try {
      const ftsRows = db
        .prepare(
          'SELECT message_id, conversation_id, content FROM messages_fts WHERE messages_fts MATCH ? LIMIT 5',
        )
        .all(ftsTerms) as Array<{ message_id: string; conversation_id: string; content: string }>;

      for (const r of ftsRows) {
        if (excludeConversationId && r.conversation_id === excludeConversationId) continue;
        if (!matches.some((m) => m.messageId === r.message_id)) {
          matches.push({
            messageId: r.message_id,
            conversationId: r.conversation_id,
            snippet: r.content.slice(0, 240),
            score: 0.65,
            createdAt: new Date().toISOString(),
          });
        }
      }
    } catch {
      // Safe fallback if FTS query syntax had edge characters
    }
  }

  return matches.sort((a, b) => b.score - a.score).slice(0, 4);
}

export async function saveAndIndexMessage(params: {
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  attachments?: Array<{ name: string; mimeType: string; previewDataUrl?: string }>;
  recalledFrom?: MemoryMatch[];
  modelUsed?: string;
}): Promise<string> {
  const id = `msg-${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO messages (id, conversation_id, role, content, attachments_json, recalled_from_json, model_used, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(
    id,
    params.conversationId,
    params.role,
    params.content,
    JSON.stringify(params.attachments || []),
    JSON.stringify(params.recalledFrom || []),
    params.modelUsed || 'gemini-4-hydrogen',
    now,
  );

  db.prepare('INSERT INTO messages_fts (message_id, conversation_id, content) VALUES (?, ?, ?)').run(
    id,
    params.conversationId,
    params.content,
  );

  db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(now, params.conversationId);

  if (params.content.trim().length >= 16) {
    void computeEmbedding(params.content).then((vec) => {
      if (!vec) return;
      try {
        db.prepare(
          'INSERT INTO memory_vectors (id, message_id, conversation_id, summary_text, embedding_json, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        ).run(
          `vec-${crypto.randomUUID()}`,
          id,
          params.conversationId,
          params.content.slice(0, 280),
          JSON.stringify(vec),
          now,
        );
      } catch {
        // Ignore background indexing errors
      }
    });
  }

  return id;
}

export async function streamAliceChat(params: {
  conversationId: string;
  excludeMessageId?: string;
  userMessage: string;
  mode: AliceWorkMode;
  language: AliceLanguage;
  model?: AliceTextModel;
  thinkingLevel?: string;
  attachments?: Array<{ name: string; mimeType: string; base64Data?: string; textContent?: string }>;
  onChunk: (chunkText: string) => void;
}): Promise<{ fullText: string; recalled: MemoryMatch[]; modelUsed: string }> {
  const ai = getAiClient();
  const modelUsed: AliceTextModel =
    params.model === 'gemini-3.1-flash-lite' ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen';

  let recalled: MemoryMatch[] = [];
  try {
    recalled = await recallSemanticMemories(params.userMessage, params.conversationId);
  } catch {
    recalled = [];
  }
  const systemInstruction = buildAliceSystemPrompt(params.mode, params.language, recalled);

  const historyRows = (
    params.excludeMessageId
      ? db
          .prepare(
            'SELECT role, content FROM messages WHERE conversation_id = ? AND id != ? ORDER BY created_at DESC LIMIT 20',
          )
          .all(params.conversationId, params.excludeMessageId)
      : db
          .prepare(
            'SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 20',
          )
          .all(params.conversationId)
  ) as Array<{ role: 'user' | 'assistant'; content: string }>;

  const historyChronological = historyRows.reverse();

  const userParts: Part[] = [];
  for (const att of params.attachments || []) {
    if (att.base64Data) {
      const rawB64 = att.base64Data.includes(',') ? att.base64Data.split(',')[1] : att.base64Data;
      const cleanMime =
        att.mimeType === 'image/jpg'
          ? 'image/jpeg'
          : att.mimeType.split(';')[0].trim() || 'application/octet-stream';
      userParts.push({
        inlineData: {
          mimeType: cleanMime,
          data: rawB64,
        },
      });
    } else if (att.textContent) {
      userParts.push({
        text: `[Attached file: ${att.name}]\n${att.textContent.slice(0, 24000)}`,
      });
    }
  }
  userParts.push({ text: params.userMessage });

  // Merge consecutive same-role turns so Gemini always receives alternating user/model turns
  const normalizedHistory: Array<{ role: 'user' | 'model'; parts: Part[] }> = [];
  for (const m of historyChronological) {
    const geminiRole: 'user' | 'model' = m.role === 'assistant' ? 'model' : 'user';
    if (normalizedHistory.length === 0 && geminiRole === 'model') {
      continue;
    }
    const prev = normalizedHistory[normalizedHistory.length - 1];
    if (prev && prev.role === geminiRole) {
      prev.parts.push({ text: m.content });
    } else {
      normalizedHistory.push({ role: geminiRole, parts: [{ text: m.content }] });
    }
  }

  // Ensure the final appended user turn does not collide with a trailing user turn
  const contents: Array<{ role: 'user' | 'model'; parts: Part[] }> = [...normalizedHistory];
  const lastTurn = contents[contents.length - 1];
  if (lastTurn && lastTurn.role === 'user') {
    lastTurn.parts.push(...userParts);
  } else {
    contents.push({ role: 'user', parts: userParts });
  }

  const config: Record<string, unknown> = {
    systemInstruction,
  };

  if (modelUsed === 'gemini-4-hydrogen') {
    config.thinkingConfig = {
      thinkingLevel: mapThinkingLevel(params.thinkingLevel),
    };
  }

  const stream = await ai.models.generateContentStream({
    model: modelUsed,
    contents,
    config,
  });

  let fullText = '';
  for await (const chunk of stream) {
    const piece = chunk.text || '';
    if (piece) {
      fullText += piece;
      params.onChunk(piece);
    }
  }

  return { fullText, recalled, modelUsed };
}

export async function generateCodeAssist(params: {
  action: 'generate' | 'debug' | 'explain' | 'refactor';
  prompt: string;
  language: string;
  currentCode: string;
  errorOutput?: string;
  replyLanguage?: AliceLanguage;
}): Promise<{ explanation: string; code: string }> {
  const ai = getAiClient();
  const sysPrompt = `${buildAliceSystemPrompt('developer', params.replyLanguage || 'auto')}
Return valid JSON with fields "explanation" (short, warm, casual buddy explanation in the user's language) and "code" (complete ready-to-run ${params.language} source code without markdown fences).`;

  const userPrompt = `Action: ${params.action}
Target Language: ${params.language}
Request: ${params.prompt}
${params.errorOutput ? `Error / Terminal Output:\n${params.errorOutput}\n` : ''}
Current File Content:\n${params.currentCode}`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: userPrompt,
    config: {
      systemInstruction: sysPrompt,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          explanation: { type: Type.STRING },
          code: { type: Type.STRING },
        },
      },
      thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
    },
  });

  const parsed = JSON.parse((response.text || '{}').trim()) as {
    explanation?: string;
    code?: string;
  };
  return {
    explanation: parsed.explanation || 'انجام شد رفیق!',
    code: parsed.code ?? params.currentCode,
  };
}

export async function runDefensiveSecurityAudit(params: {
  moduleId: string;
  targetLabel: string;
  inputArtifact: string;
  language?: AliceLanguage;
}): Promise<{
  riskLevel: 'Critical' | 'High' | 'Medium' | 'Low';
  summary: string;
  findings: Array<{
    severity: 'Critical' | 'High' | 'Medium' | 'Low';
    title: string;
    detail: string;
    remediation: string;
  }>;
  recommendations: string[];
}> {
  const ai = getAiClient();
  const sysPrompt = `${buildAliceSystemPrompt('security', params.language || 'auto')}
You are performing a strictly DEFENSIVE security audit for Ozayer Jan's authorized system/artifact.
Never generate exploit payloads, malware, or offensive attack commands.
Focus on identifying misconfigurations, OWASP Top 10 defensive gaps, hardening steps, log anomalies, and clear remediation steps.
Explain findings clearly in a friendly yet technically rigorous tone.`;

  const prompt = `Security Module: ${params.moduleId}
Authorized Target Label: ${params.targetLabel}
Artifact / Configuration / Code / Log Snippet to Audit:
${params.inputArtifact.slice(0, 30000)}`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      systemInstruction: sysPrompt,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          riskLevel: { type: Type.STRING },
          summary: { type: Type.STRING },
          findings: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                severity: { type: Type.STRING },
                title: { type: Type.STRING },
                detail: { type: Type.STRING },
                remediation: { type: Type.STRING },
              },
            },
          },
          recommendations: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
      },
      thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
    },
  });

  const raw = JSON.parse((response.text || '{}').trim()) as {
    riskLevel?: string;
    summary?: string;
    findings?: Array<{
      severity?: string;
      title?: string;
      detail?: string;
      remediation?: string;
    }>;
    recommendations?: string[];
  };

  const normLevel = (v?: string): 'Critical' | 'High' | 'Medium' | 'Low' => {
    const s = (v || '').toLowerCase();
    if (s.includes('crit')) return 'Critical';
    if (s.includes('high')) return 'High';
    if (s.includes('med')) return 'Medium';
    return 'Low';
  };

  return {
    riskLevel: normLevel(raw.riskLevel),
    summary: raw.summary || 'Defensive assessment completed.',
    findings: (raw.findings || []).map((f) => ({
      severity: normLevel(f.severity),
      title: f.title || 'Security Observation',
      detail: f.detail || '',
      remediation: f.remediation || '',
    })),
    recommendations: raw.recommendations || [],
  };
}

export async function composeCreativeSvgArtwork(params: {
  prompt: string;
  style: string;
  aspectRatio: string;
}): Promise<{ svgMarkup: string; enhancedPrompt: string }> {
  const ai = getAiClient();
  const dimensions: Record<string, { w: number; h: number }> = {
    '1:1': { w: 1024, h: 1024 },
    '16:9': { w: 1280, h: 720 },
    '9:16': { w: 720, h: 1280 },
    '4:3': { w: 1200, h: 900 },
    '3:2': { w: 1200, h: 800 },
  };
  const dim = dimensions[params.aspectRatio] || dimensions['1:1'];

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Create a gallery-grade, rich multi-layered vector SVG artwork for:
Prompt: ${params.prompt}
Artistic Style: ${params.style}
Canvas ViewBox: 0 0 ${dim.w} ${dim.h}

Requirements:
- Return pure valid SVG starting with <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim.w} ${dim.h}" width="${dim.w}" height="${dim.h}"> and closing with </svg>.
- Use rich <defs> with linearGradient / radialGradient / filters, layered geometric and organic shapes, atmospheric lighting, cohesive color harmony matching the "${params.style}" style, and crisp artistic composition.
- Do NOT include <script> tags or external URLs.`,
    config: {
      systemInstruction:
        'You are a master vector illustrator and poster designer. Output valid JSON with "enhancedPrompt" and "svgMarkup".',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          enhancedPrompt: { type: Type.STRING },
          svgMarkup: { type: Type.STRING },
        },
      },
      thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
    },
  });

  const data = JSON.parse((response.text || '{}').trim()) as {
    enhancedPrompt?: string;
    svgMarkup?: string;
  };
  let svg = (data.svgMarkup || '').trim();
  // Strip any script tags defensively
  svg = svg.replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '');
  if (!svg.startsWith('<svg')) {
    throw new Error('Creative engine did not return valid SVG artwork.');
  }
  return {
    svgMarkup: svg,
    enhancedPrompt: data.enhancedPrompt || params.prompt,
  };
}

export async function analyzeVaultFile(params: {
  fileName: string;
  mimeType: string;
  base64Data?: string;
  textContent?: string;
  language?: AliceLanguage;
}): Promise<string> {
  const ai = getAiClient();

  if (params.mimeType.startsWith('audio/') && params.base64Data) {
    const resp = await ai.models.generateContent({
      model: 'gemini-3.5-transcribe',
      contents: {
        parts: [
          { inlineData: { mimeType: params.mimeType, data: params.base64Data } },
          { text: `Transcribe and summarize this audio file (${params.fileName}) warmly in the detected language.` },
        ],
      },
    });
    return resp.text || 'Audio processed.';
  }

  const parts: Part[] = [];
  if (params.base64Data) {
    parts.push({ inlineData: { mimeType: params.mimeType, data: params.base64Data } });
  }
  parts.push({
    text: `Analyze this file (${params.fileName}, type ${params.mimeType}) for Ozayer Jan. Give a clear, friendly summary, key insights, and useful next steps.${
      params.textContent ? `\n\nFile contents:\n${params.textContent.slice(0, 32000)}` : ''
    }`,
  });

  const resp = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: { parts },
    config: {
      systemInstruction: buildAliceSystemPrompt('companion', params.language || 'auto'),
    },
  });

  return resp.text || 'File analyzed.';
}

function ensureWavBuffer(raw: Buffer, mimeType: string): Buffer {
  if (raw.length >= 4 && raw.subarray(0, 4).toString('ascii') === 'RIFF') {
    return raw;
  }
  const rateMatch = /rate=(\d+)/i.exec(mimeType);
  const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + raw.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(raw.length, 40);
  return Buffer.concat([header, raw]);
}

export async function synthesizeAliceSpeech(params: {
  text: string;
  voiceName?: string;
}): Promise<{ audioBase64: string; mimeType: string }> {
  const ai = getAiClient();
  const voice = params.voiceName === 'Zephyr' ? 'Zephyr' : 'Kore';
  const spokenText = params.text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*_`#>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 2000);

  if (!spokenText) {
    throw new Error('No speakable text provided.');
  }

  const response = await ai.models.generateContent({
    model: 'gemini-3.8-flash-lite-tts',
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: spokenText,
            speechMetadata: {
              style: 'Warm, friendly, natural female companion speaking casually',
            },
          },
        ],
      },
    ],
    config: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: voice },
        },
      },
    },
  });

  const parts = response.candidates?.[0]?.content?.parts ?? [];
  const audioPart = parts.find((p) => Boolean(p.inlineData?.data));
  const inline = audioPart?.inlineData;
  if (!inline?.data) {
    throw new Error('Voice synthesis returned no audio data.');
  }

  const rawBuf = Buffer.from(inline.data, 'base64');
  const wavBuf = ensureWavBuffer(rawBuf, inline.mimeType || 'audio/wav');

  return {
    audioBase64: wavBuf.toString('base64'),
    mimeType: 'audio/wav',
  };
}

export async function transcribeUserAudio(params: {
  base64Audio: string;
  mimeType: string;
}): Promise<string> {
  const ai = getAiClient();
  const cleanMime = (params.mimeType || 'audio/webm').split(';')[0].trim() || 'audio/webm';
  const response = await ai.models.generateContent({
    model: 'gemini-3.5-transcribe',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: cleanMime,
            data: params.base64Audio,
          },
        },
        {
          text: 'Transcribe the spoken speech accurately in its original language (Persian, Dari, or English). Return only the transcribed text.',
        },
      ],
    },
  });
  return (response.text || '').trim();
}
