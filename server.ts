import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import {
  changePasswordHandler,
  claimOwnerHandler,
  disable2faHandler,
  enable2faHandler,
  getAuthStatusHandler,
  listSessionsHandler,
  loginHandler,
  logoutHandler,
  logoutOtherSessionsHandler,
  requestOtpHandler,
  requireAuth,
  revokeSessionHandler,
  setup2faHandler,
} from './server/auth.ts';
import { db, getAllSettings, PATHS, setSetting } from './server/db.ts';
import {
  analyzeVaultFile,
  composeCreativeSvgArtwork,
  generateCodeAssist,
  recallSemanticMemories,
  runDefensiveSecurityAudit,
  saveAndIndexMessage,
  streamAliceChat,
  synthesizeAliceSpeech,
  transcribeUserAudio,
} from './server/gemini.ts';
import type { AliceLanguage, AliceTextModel, AliceWorkMode } from './server/gemini.ts';
import {
  auditPasswordLocally,
  createFullBackupSnapshot,
  SOC_MODULES,
} from './server/security_tools.ts';
import { createLiveVoiceWss } from './server/live_voice.ts';
import { createTerminalWss } from './server/terminal.ts';

dotenv.config();

const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '25mb' }));

// Basic security headers for iframe-compatible SPA
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

function resolveSafePath(baseDir: string, relativeOrName: string): string {
  const cleanName = relativeOrName.replace(/^\/+/, '');
  const resolved = path.resolve(baseDir, cleanName);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error('Invalid path outside permitted directory.');
  }
  return resolved;
}

// --- Public Auth Endpoints ---
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'ALICE NEXUS',
    aiConfigured: Boolean(process.env.GEMINI_API_KEY),
    timestamp: new Date().toISOString(),
  });
});
app.get('/api/auth/status', getAuthStatusHandler);
app.post('/api/auth/claim', claimOwnerHandler);
app.post('/api/auth/login', loginHandler);
app.post('/api/auth/request-otp', requestOtpHandler);

// --- Authenticated Owner Routes ---
app.post('/api/auth/logout', requireAuth, logoutHandler);
app.get('/api/auth/sessions', requireAuth, listSessionsHandler);
app.delete('/api/auth/sessions/:id', requireAuth, revokeSessionHandler);
app.post('/api/auth/logout-others', requireAuth, logoutOtherSessionsHandler);
app.post('/api/auth/2fa/setup', requireAuth, setup2faHandler);
app.post('/api/auth/2fa/enable', requireAuth, enable2faHandler);
app.post('/api/auth/2fa/disable', requireAuth, disable2faHandler);
app.post('/api/auth/change-password', requireAuth, changePasswordHandler);

// --- Dashboard & Settings ---
app.get('/api/dashboard/overview', requireAuth, (_req, res) => {
  const convCount = (db.prepare('SELECT COUNT(*) AS c FROM conversations').get() as { c: number }).c;
  const msgCount = (db.prepare('SELECT COUNT(*) AS c FROM messages').get() as { c: number }).c;
  const projCount = (db.prepare('SELECT COUNT(*) AS c FROM projects').get() as { c: number }).c;
  const scanCount = (db.prepare('SELECT COUNT(*) AS c FROM security_scans').get() as { c: number }).c;
  const artCount = (db.prepare('SELECT COUNT(*) AS c FROM creative_gallery').get() as { c: number }).c;
  const fileCount = (db.prepare('SELECT COUNT(*) AS c FROM vault_files').get() as { c: number }).c;
  const recentConversations = db
    .prepare('SELECT id, title, mode, updated_at FROM conversations ORDER BY updated_at DESC LIMIT 4')
    .all();
  const recentScans = db
    .prepare('SELECT id, module_id, target_label, risk_level, created_at FROM security_scans ORDER BY created_at DESC LIMIT 4')
    .all();

  res.json({
    stats: {
      conversations: convCount,
      messages: msgCount,
      projects: projCount,
      securityScans: scanCount,
      artworks: artCount,
      vaultFiles: fileCount,
    },
    recentConversations,
    recentScans,
  });
});

app.get('/api/settings', requireAuth, (_req, res) => {
  res.json({ settings: getAllSettings() });
});

app.put('/api/settings', requireAuth, (req, res) => {
  const body = req.body as Record<string, unknown>;
  if (!body || typeof body !== 'object') {
    res.status(400).json({ error: 'Invalid settings payload.' });
    return;
  }
  const allowedKeys = [
    'theme',
    'autoTheme',
    'language',
    'workMode',
    'model',
    'thinkingLevel',
    'voiceName',
    'voiceSpeed',
    'voicePitch',
    'voiceVolume',
    'voiceMuted',
    'wakeWordEnabled',
  ];
  for (const key of allowedKeys) {
    if (key in body) {
      setSetting(key, body[key]);
    }
  }
  res.json({ settings: getAllSettings() });
});

app.post('/api/backup/export', requireAuth, (_req, res) => {
  const snap = createFullBackupSnapshot();
  res.json({
    ok: true,
    fileName: snap.fileName,
    sizeBytes: snap.sizeBytes,
  });
});

app.get('/api/backup/download/:fileName', requireAuth, (req, res) => {
  try {
    const fileName = path.basename(String(req.params.fileName || ''));
    const fullPath = resolveSafePath(PATHS.backupsDir, fileName);
    if (!fs.existsSync(fullPath)) {
      res.status(404).json({ error: 'Backup not found.' });
      return;
    }
    res.download(fullPath, fileName);
  } catch {
    res.status(400).json({ error: 'Invalid backup filename.' });
  }
});

// --- AI Core Chat & Memory ---
app.get('/api/conversations', requireAuth, (_req, res) => {
  const rows = db
    .prepare('SELECT id, title, mode, language, created_at, updated_at FROM conversations ORDER BY updated_at DESC')
    .all();
  res.json({ conversations: rows });
});

app.post('/api/conversations', requireAuth, (req, res) => {
  const id = `conv-${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  const title = String(req.body?.title || 'New Chat with ALICE').slice(0, 80);
  const mode = String(req.body?.mode || 'companion');
  const language = String(req.body?.language || 'auto');

  db.prepare(
    'INSERT INTO conversations (id, title, mode, language, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(id, title, mode, language, now, now);

  res.json({
    conversation: { id, title, mode, language, created_at: now, updated_at: now },
  });
});

app.delete('/api/conversations/:id', requireAuth, (req, res) => {
  const id = String(req.params.id || '');
  db.prepare('DELETE FROM messages_fts WHERE conversation_id = ?').run(id);
  db.prepare('DELETE FROM memory_vectors WHERE conversation_id = ?').run(id);
  db.prepare('DELETE FROM conversations WHERE id = ?').run(id);
  res.json({ ok: true });
});

app.get('/api/conversations/:id/messages', requireAuth, (req, res) => {
  const id = String(req.params.id || '');
  const rows = db
    .prepare(
      'SELECT id, conversation_id, role, content, attachments_json, recalled_from_json, model_used, created_at FROM messages WHERE conversation_id = ? ORDER BY created_at ASC',
    )
    .all(id);
  res.json({ messages: rows });
});

app.get('/api/memory/search', requireAuth, async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) {
    res.json({ matches: [] });
    return;
  }
  const matches = await recallSemanticMemories(q);
  res.json({ matches });
});

const chatStreamSchema = z
  .object({
    conversationId: z.string().min(1),
    message: z.string().default(''),
    mode: z.enum(['companion', 'developer', 'teacher', 'creative', 'security']).default('companion'),
    language: z.enum(['auto', 'fa', 'prs', 'en']).default('auto'),
    model: z.enum(['gemini-4-hydrogen', 'gemini-3.1-flash-lite']).default('gemini-4-hydrogen'),
    thinkingLevel: z.enum(['LOW', 'MEDIUM', 'HIGH']).default('MEDIUM'),
    attachments: z
      .array(
        z.object({
          name: z.string(),
          mimeType: z.string(),
          base64Data: z.string().optional(),
          textContent: z.string().optional(),
          previewDataUrl: z.string().optional(),
        }),
      )
      .optional(),
  })
  .refine((d) => d.message.trim().length > 0 || Boolean(d.attachments && d.attachments.length > 0), {
    message: 'Message or attachment is required.',
  });

app.post('/api/chat/stream', requireAuth, async (req, res) => {
  const parsed = chatStreamSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid chat request payload.' });
    return;
  }

  const data = parsed.data;
  const effectiveMessage = data.message.trim() || 'لطفاً فایل یا تصویر پیوست‌شده را بررسی کن.';
  const conv = db
    .prepare('SELECT id, title FROM conversations WHERE id = ?')
    .get(data.conversationId) as { id: string; title: string } | undefined;
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }

  // Update conversation title on first message
  const msgCount = (
    db.prepare('SELECT COUNT(*) AS c FROM messages WHERE conversation_id = ?').get(data.conversationId) as {
      c: number;
    }
  ).c;
  if (msgCount === 0) {
    db.prepare('UPDATE conversations SET title = ?, mode = ?, language = ? WHERE id = ?').run(
      effectiveMessage.slice(0, 48),
      data.mode,
      data.language,
      data.conversationId,
    );
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  const sendEvent = (event: string, payload: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
  };

  try {
    const storedAttachments = (data.attachments || []).map((a) => ({
      name: a.name,
      mimeType: a.mimeType,
      ...(a.previewDataUrl && a.previewDataUrl.startsWith('data:image/') && a.previewDataUrl.length <= 350_000
        ? { previewDataUrl: a.previewDataUrl }
        : {}),
    }));

    const userMsgId = await saveAndIndexMessage({
      conversationId: data.conversationId,
      role: 'user',
      content: effectiveMessage,
      attachments: storedAttachments,
      modelUsed: data.model,
    });

    const result = await streamAliceChat({
      conversationId: data.conversationId,
      excludeMessageId: userMsgId,
      userMessage: effectiveMessage,
      mode: data.mode as AliceWorkMode,
      language: data.language as AliceLanguage,
      model: data.model as AliceTextModel,
      thinkingLevel: data.thinkingLevel,
      attachments: data.attachments,
      onChunk: (chunk) => {
        sendEvent('chunk', { text: chunk });
      },
    });

    const assistantMsgId = await saveAndIndexMessage({
      conversationId: data.conversationId,
      role: 'assistant',
      content: result.fullText,
      recalledFrom: result.recalled,
      modelUsed: result.modelUsed,
    });

    sendEvent('done', {
      messageId: assistantMsgId,
      recalled: result.recalled,
      modelUsed: result.modelUsed,
    });
    res.end();
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'AI Core streaming error';
    sendEvent('error', { error: errMsg });
    res.end();
  }
});

// --- Voice TTS & STT ---
app.post('/api/voice/tts', requireAuth, async (req, res) => {
  try {
    const text = String(req.body?.text || '').trim();
    const voiceName = String(req.body?.voiceName || 'Kore');
    if (!text) {
      res.status(400).json({ error: 'Text is required for speech synthesis.' });
      return;
    }
    const audio = await synthesizeAliceSpeech({ text, voiceName });
    res.json(audio);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'TTS generation failed';
    res.status(500).json({ error: msg });
  }
});

app.post('/api/voice/stt', requireAuth, async (req, res) => {
  try {
    const base64Audio = String(req.body?.base64Audio || '');
    const mimeType = String(req.body?.mimeType || 'audio/webm');
    if (!base64Audio) {
      res.status(400).json({ error: 'Audio data is required.' });
      return;
    }
    const transcript = await transcribeUserAudio({ base64Audio, mimeType });
    res.json({ transcript });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Audio transcription failed';
    res.status(500).json({ error: msg });
  }
});

// --- Programming Studio ---
app.get('/api/studio/projects', requireAuth, (_req, res) => {
  const rows = db.prepare('SELECT * FROM projects ORDER BY updated_at DESC').all();
  res.json({ projects: rows });
});

app.post('/api/studio/projects', requireAuth, (req, res) => {
  const name = String(req.body?.name || '').trim();
  const language = String(req.body?.language || 'python').trim();
  const description = String(req.body?.description || '').trim();
  if (!name) {
    res.status(400).json({ error: 'Project name is required.' });
    return;
  }
  const id = `proj-${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO projects (id, name, language, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(id, name, language, description, now, now);

  const extMap: Record<string, string> = {
    python: 'py',
    javascript: 'js',
    typescript: 'ts',
    bash: 'sh',
    html: 'html',
    go: 'go',
    rust: 'rs',
    sql: 'sql',
    cpp: 'cpp',
    c: 'c',
    java: 'java',
  };
  const ext = extMap[language.toLowerCase()] || 'txt';
  const fileId = `file-${crypto.randomUUID()}`;
  const filePath = `main.${ext}`;
  const starterContent = `// ${name} (${language})\n`;
  db.prepare(
    'INSERT INTO project_files (id, project_id, path, content, language, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(fileId, id, filePath, starterContent, language, now);
  db.prepare(
    'INSERT INTO file_versions (id, file_id, content, commit_message, created_at) VALUES (?, ?, ?, ?, ?)',
  ).run(`ver-${crypto.randomUUID()}`, fileId, starterContent, 'Initial file', now);

  res.json({ project: { id, name, language, description, created_at: now, updated_at: now } });
});

app.get('/api/studio/projects/:id/files', requireAuth, (req, res) => {
  const projectId = String(req.params.id || '');
  const files = db
    .prepare('SELECT * FROM project_files WHERE project_id = ? ORDER BY path ASC')
    .all(projectId);
  res.json({ files });
});

app.post('/api/studio/projects/:id/files', requireAuth, (req, res) => {
  const projectId = String(req.params.id || '');
  const filePath = String(req.body?.path || '').trim().replace(/^\/+/, '');
  const content = String(req.body?.content ?? '');
  const language = String(req.body?.language || 'plaintext');
  if (!filePath || filePath.includes('..')) {
    res.status(400).json({ error: 'Valid relative file path is required.' });
    return;
  }

  const now = new Date().toISOString();
  const existing = db
    .prepare('SELECT id FROM project_files WHERE project_id = ? AND path = ?')
    .get(projectId, filePath) as { id: string } | undefined;

  let fileId: string;
  if (existing) {
    fileId = existing.id;
    db.prepare(
      'UPDATE project_files SET content = ?, language = ?, updated_at = ? WHERE id = ?',
    ).run(content, language, now, fileId);
  } else {
    fileId = `file-${crypto.randomUUID()}`;
    db.prepare(
      'INSERT INTO project_files (id, project_id, path, content, language, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(fileId, projectId, filePath, content, language, now);
  }

  db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(now, projectId);

  // Sync safely inside workspace directory for direct terminal execution
  try {
    const diskTarget = resolveSafePath(PATHS.workspaceDir, filePath);
    fs.mkdirSync(path.dirname(diskTarget), { recursive: true });
    fs.writeFileSync(diskTarget, content, 'utf8');
  } catch {
    // Ignore invalid subpath sync
  }

  const fileRow = db.prepare('SELECT * FROM project_files WHERE id = ?').get(fileId);
  res.json({ file: fileRow });
});

app.delete('/api/studio/files/:fileId', requireAuth, (req, res) => {
  const fileId = String(req.params.fileId || '');
  db.prepare('DELETE FROM project_files WHERE id = ?').run(fileId);
  res.json({ ok: true });
});

app.get('/api/studio/files/:fileId/versions', requireAuth, (req, res) => {
  const fileId = String(req.params.fileId || '');
  const versions = db
    .prepare('SELECT * FROM file_versions WHERE file_id = ? ORDER BY created_at DESC LIMIT 30')
    .all(fileId);
  res.json({ versions });
});

app.post('/api/studio/files/:fileId/versions', requireAuth, (req, res) => {
  const fileId = String(req.params.fileId || '');
  const content = String(req.body?.content ?? '');
  const commitMessage = String(req.body?.commitMessage || 'Saved snapshot').slice(0, 120);
  const id = `ver-${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO file_versions (id, file_id, content, commit_message, created_at) VALUES (?, ?, ?, ?, ?)',
  ).run(id, fileId, content, commitMessage, now);
  res.json({ version: { id, file_id: fileId, content, commit_message: commitMessage, created_at: now } });
});

app.post('/api/studio/ai-assist', requireAuth, async (req, res) => {
  try {
    const action = (req.body?.action || 'generate') as 'generate' | 'debug' | 'explain' | 'refactor';
    const prompt = String(req.body?.prompt || '').trim();
    const language = String(req.body?.language || 'python');
    const currentCode = String(req.body?.currentCode || '');
    const errorOutput = req.body?.errorOutput ? String(req.body.errorOutput) : undefined;
    const replyLanguage = (req.body?.replyLanguage || 'auto') as AliceLanguage;
    if (!prompt && !currentCode) {
      res.status(400).json({ error: 'Provide a prompt or code to analyze.' });
      return;
    }
    const result = await generateCodeAssist({
      action,
      prompt: prompt || `Perform ${action} on the current file.`,
      language,
      currentCode,
      errorOutput,
      replyLanguage,
    });
    res.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Code assistant failed';
    res.status(500).json({ error: msg });
  }
});

app.get('/api/terminal/history', requireAuth, (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q) {
    const rows = db
      .prepare(
        'SELECT * FROM terminal_history WHERE command LIKE ? ORDER BY created_at DESC LIMIT 50',
      )
      .all(`%${q}%`);
    res.json({ history: rows });
    return;
  }
  const rows = db
    .prepare('SELECT * FROM terminal_history ORDER BY created_at DESC LIMIT 50')
    .all();
  res.json({ history: rows });
});

// --- Cybersecurity SOC ---
app.get('/api/soc/modules', requireAuth, (_req, res) => {
  res.json({ modules: SOC_MODULES });
});

app.get('/api/soc/scans', requireAuth, (_req, res) => {
  const rows = db.prepare('SELECT * FROM security_scans ORDER BY created_at DESC LIMIT 40').all();
  res.json({ scans: rows });
});

app.post('/api/soc/audit', requireAuth, async (req, res) => {
  try {
    const moduleId = String(req.body?.moduleId || 'secure-code-audit');
    const targetLabel = String(req.body?.targetLabel || 'Authorized Local Host').slice(0, 120);
    const inputArtifact = String(req.body?.inputArtifact || '').trim();
    const authorizedConfirmed = Boolean(req.body?.authorizedConfirmed);
    const language = (req.body?.language || 'auto') as AliceLanguage;

    if (!authorizedConfirmed) {
      res.status(400).json({
        error: 'Confirm that this target belongs to Ozayer Jan or has written authorization.',
      });
      return;
    }
    if (!inputArtifact) {
      res.status(400).json({ error: 'Provide configuration, code, or log artifact to audit.' });
      return;
    }

    const audit = await runDefensiveSecurityAudit({
      moduleId,
      targetLabel,
      inputArtifact,
      language,
    });

    const id = `scan-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    db.prepare(
      'INSERT INTO security_scans (id, module_id, target_label, risk_level, summary, findings_json, recommendations_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      id,
      moduleId,
      targetLabel,
      audit.riskLevel,
      audit.summary,
      JSON.stringify(audit.findings),
      JSON.stringify(audit.recommendations),
      now,
    );

    res.json({
      scan: {
        id,
        module_id: moduleId,
        target_label: targetLabel,
        risk_level: audit.riskLevel,
        summary: audit.summary,
        findings_json: JSON.stringify(audit.findings),
        recommendations_json: JSON.stringify(audit.recommendations),
        created_at: now,
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Security audit failed';
    res.status(500).json({ error: msg });
  }
});

app.post('/api/soc/password-audit', requireAuth, (req, res) => {
  const candidate = String(req.body?.password || '');
  if (!candidate) {
    res.status(400).json({ error: 'Enter a password string to evaluate locally.' });
    return;
  }
  // Never logged or saved to DB
  const result = auditPasswordLocally(candidate);
  res.json({ result });
});

// --- Creative Studio ---
app.get('/api/creative/gallery', requireAuth, (req, res) => {
  const q = String(req.query.q || '').trim();
  const style = String(req.query.style || '').trim();
  let rows = db.prepare('SELECT * FROM creative_gallery ORDER BY created_at DESC').all() as Array<{
    id: string;
    prompt: string;
    style: string;
    aspect_ratio: string;
    quality: string;
    svg_markup: string | null;
    image_url: string | null;
    is_favorite: number;
    created_at: string;
  }>;

  if (q) {
    const low = q.toLowerCase();
    rows = rows.filter(
      (r) => r.prompt.toLowerCase().includes(low) || r.style.toLowerCase().includes(low),
    );
  }
  if (style && style !== 'All') {
    rows = rows.filter((r) => r.style.toLowerCase() === style.toLowerCase());
  }
  res.json({ gallery: rows });
});

app.get('/api/creative/history', requireAuth, (_req, res) => {
  const history = db
    .prepare('SELECT * FROM prompt_history ORDER BY created_at DESC LIMIT 30')
    .all();
  res.json({ history });
});

app.post('/api/creative/generate', requireAuth, async (req, res) => {
  try {
    const prompt = String(req.body?.prompt || '').trim();
    const style = String(req.body?.style || 'Cyberpunk');
    const aspectRatio = String(req.body?.aspectRatio || '1:1');
    const quality = String(req.body?.quality || 'Print 300 DPI');
    if (!prompt) {
      res.status(400).json({ error: 'Describe what you want ALICE Creative Studio to compose.' });
      return;
    }

    const artwork = await composeCreativeSvgArtwork({ prompt, style, aspectRatio });
    const id = `art-${crypto.randomUUID()}`;
    const now = new Date().toISOString();

    db.prepare(
      'INSERT INTO creative_gallery (id, prompt, style, aspect_ratio, quality, svg_markup, image_url, is_favorite, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, 0, ?)',
    ).run(id, artwork.enhancedPrompt, style, aspectRatio, quality, artwork.svgMarkup, now);

    db.prepare(
      'INSERT INTO prompt_history (id, prompt, style, created_at) VALUES (?, ?, ?, ?)',
    ).run(`ph-${crypto.randomUUID()}`, prompt, style, now);

    res.json({
      artwork: {
        id,
        prompt: artwork.enhancedPrompt,
        style,
        aspect_ratio: aspectRatio,
        quality,
        svg_markup: artwork.svgMarkup,
        image_url: null,
        is_favorite: 0,
        created_at: now,
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Artwork generation failed';
    res.status(500).json({ error: msg });
  }
});

app.patch('/api/creative/:id/favorite', requireAuth, (req, res) => {
  const id = String(req.params.id || '');
  const row = db
    .prepare('SELECT is_favorite FROM creative_gallery WHERE id = ?')
    .get(id) as { is_favorite: number } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Artwork not found.' });
    return;
  }
  const nextVal = row.is_favorite === 1 ? 0 : 1;
  db.prepare('UPDATE creative_gallery SET is_favorite = ? WHERE id = ?').run(nextVal, id);
  res.json({ is_favorite: nextVal });
});

app.delete('/api/creative/:id', requireAuth, (req, res) => {
  const id = String(req.params.id || '');
  db.prepare('DELETE FROM creative_gallery WHERE id = ?').run(id);
  res.json({ ok: true });
});

// --- File Manager Vault ---
function classifyFolder(mime: string, name: string): string {
  const lower = name.toLowerCase();
  if (mime.startsWith('image/')) return 'images';
  if (mime.startsWith('audio/')) return 'audio';
  if (
    mime.includes('pdf') ||
    mime.includes('word') ||
    lower.endsWith('.docx') ||
    lower.endsWith('.txt') ||
    lower.endsWith('.md')
  ) {
    return 'documents';
  }
  if (
    lower.endsWith('.py') ||
    lower.endsWith('.ts') ||
    lower.endsWith('.tsx') ||
    lower.endsWith('.js') ||
    lower.endsWith('.json') ||
    lower.endsWith('.html') ||
    lower.endsWith('.css') ||
    lower.endsWith('.sh')
  ) {
    return 'code';
  }
  if (lower.endsWith('.zip') || lower.endsWith('.tar') || lower.endsWith('.gz')) {
    return 'archives';
  }
  return 'general';
}

app.get('/api/files', requireAuth, (req, res) => {
  const folder = String(req.query.folder || 'all');
  const q = String(req.query.q || '').trim().toLowerCase();
  let rows = db.prepare('SELECT * FROM vault_files ORDER BY created_at DESC').all() as Array<{
    id: string;
    original_name: string;
    stored_name: string;
    mime_type: string;
    size_bytes: number;
    folder: string;
    ai_analysis: string | null;
    created_at: string;
  }>;
  if (folder !== 'all') {
    rows = rows.filter((r) => r.folder === folder);
  }
  if (q) {
    rows = rows.filter((r) => r.original_name.toLowerCase().includes(q));
  }
  res.json({ files: rows });
});

app.post('/api/files/upload', requireAuth, upload.single('file'), (req, res) => {
  const file = req.file;
  if (!file) {
    res.status(400).json({ error: 'No file uploaded.' });
    return;
  }

  const originalName = path.basename(file.originalname || 'upload.bin').slice(0, 180);
  const storedName = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${originalName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  const targetPath = resolveSafePath(PATHS.uploadsDir, storedName);
  fs.writeFileSync(targetPath, file.buffer);

  const id = `vault-${crypto.randomUUID()}`;
  const folder = classifyFolder(file.mimetype, originalName);
  const now = new Date().toISOString();

  db.prepare(
    'INSERT INTO vault_files (id, original_name, stored_name, mime_type, size_bytes, folder, ai_analysis, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)',
  ).run(id, originalName, storedName, file.mimetype || 'application/octet-stream', file.size, folder, now);

  res.json({
    file: {
      id,
      original_name: originalName,
      stored_name: storedName,
      mime_type: file.mimetype || 'application/octet-stream',
      size_bytes: file.size,
      folder,
      ai_analysis: null,
      created_at: now,
    },
  });
});

app.get('/api/files/:id/download', requireAuth, (req, res) => {
  const id = String(req.params.id || '');
  const row = db.prepare('SELECT * FROM vault_files WHERE id = ?').get(id) as
    | { original_name: string; stored_name: string }
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'File not found.' });
    return;
  }
  const diskPath = resolveSafePath(PATHS.uploadsDir, row.stored_name);
  if (!fs.existsSync(diskPath)) {
    res.status(404).json({ error: 'Stored file missing on disk.' });
    return;
  }
  res.download(diskPath, row.original_name);
});

app.get('/api/files/:id/preview', requireAuth, (req, res) => {
  const id = String(req.params.id || '');
  const row = db.prepare('SELECT * FROM vault_files WHERE id = ?').get(id) as
    | { original_name: string; stored_name: string; mime_type: string }
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'File not found.' });
    return;
  }
  const diskPath = resolveSafePath(PATHS.uploadsDir, row.stored_name);
  if (!fs.existsSync(diskPath)) {
    res.status(404).json({ error: 'File missing.' });
    return;
  }
  if (row.mime_type.startsWith('image/') || row.mime_type.startsWith('audio/')) {
    const b64 = fs.readFileSync(diskPath).toString('base64');
    res.json({ kind: 'media', dataUrl: `data:${row.mime_type};base64,${b64}` });
    return;
  }
  if (
    row.mime_type.startsWith('text/') ||
    row.mime_type.includes('json') ||
    row.mime_type.includes('javascript') ||
    row.mime_type.includes('xml') ||
    /\.(py|ts|tsx|js|md|txt|json|sh|html|css|sql|yaml|yml)$/i.test(row.original_name)
  ) {
    const text = fs.readFileSync(diskPath, 'utf8').slice(0, 60000);
    res.json({ kind: 'text', text });
    return;
  }
  res.json({ kind: 'binary', message: 'Binary preview unavailable. Use AI Analysis or Download.' });
});

app.post('/api/files/:id/analyze', requireAuth, async (req, res) => {
  try {
    const id = String(req.params.id || '');
    const row = db.prepare('SELECT * FROM vault_files WHERE id = ?').get(id) as
      | { original_name: string; stored_name: string; mime_type: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    const diskPath = resolveSafePath(PATHS.uploadsDir, row.stored_name);
    if (!fs.existsSync(diskPath)) {
      res.status(404).json({ error: 'Stored file missing.' });
      return;
    }

    const buf = fs.readFileSync(diskPath);
    const isBinaryMedia =
      row.mime_type.startsWith('image/') ||
      row.mime_type.startsWith('audio/') ||
      row.mime_type === 'application/pdf';

    const analysis = await analyzeVaultFile({
      fileName: row.original_name,
      mimeType: row.mime_type,
      base64Data: isBinaryMedia ? buf.toString('base64') : undefined,
      textContent: !isBinaryMedia ? buf.toString('utf8') : undefined,
      language: (req.body?.language || 'auto') as AliceLanguage,
    });

    db.prepare('UPDATE vault_files SET ai_analysis = ? WHERE id = ?').run(analysis, id);
    res.json({ analysis });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'File analysis failed';
    res.status(500).json({ error: msg });
  }
});

app.delete('/api/files/:id', requireAuth, (req, res) => {
  const id = String(req.params.id || '');
  const row = db.prepare('SELECT stored_name FROM vault_files WHERE id = ?').get(id) as
    | { stored_name: string }
    | undefined;
  if (row) {
    try {
      const diskPath = resolveSafePath(PATHS.uploadsDir, row.stored_name);
      if (fs.existsSync(diskPath)) fs.unlinkSync(diskPath);
    } catch {
      // Ignore cleanup error
    }
  }
  db.prepare('DELETE FROM vault_files WHERE id = ?').run(id);
  res.json({ ok: true });
});

async function startServer() {
  const server = http.createServer(app);
  const terminalWss = createTerminalWss();
  const liveVoiceWss = createLiveVoiceWss();

  server.on('upgrade', (request, socket, head) => {
    const pathname = new URL(request.url || '/', 'http://localhost').pathname;
    if (pathname === '/ws/terminal') {
      terminalWss.handleUpgrade(request, socket, head, (ws) => {
        terminalWss.emit('connection', ws, request);
      });
    } else if (pathname === '/ws/live') {
      liveVoiceWss.handleUpgrade(request, socket, head, (ws) => {
        liveVoiceWss.emit('connection', ws, request);
      });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (isProd && fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT || 3000);
  server.listen(port, '0.0.0.0', () => {
    console.log(`ALICE NEXUS server running on http://0.0.0.0:${port}`);
  });
}

startServer();
