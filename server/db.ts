import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const WORKSPACE_DIR = path.resolve(process.cwd(), 'workspace');
const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
const BACKUPS_DIR = path.resolve(process.cwd(), 'backups');

for (const dir of [DATA_DIR, WORKSPACE_DIR, UPLOADS_DIR, BACKUPS_DIR]) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export const PATHS = {
  dataDir: DATA_DIR,
  workspaceDir: WORKSPACE_DIR,
  uploadsDir: UPLOADS_DIR,
  backupsDir: BACKUPS_DIR,
  dbPath: path.join(DATA_DIR, 'alice_nexus.db'),
};

export const db = new DatabaseSync(PATHS.dbPath);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS owner_account (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    email TEXT NOT NULL,
    display_name TEXT NOT NULL DEFAULT 'Ozayer Jan',
    password_hash TEXT NOT NULL,
    totp_secret_enc TEXT,
    totp_enabled INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    device_label TEXT NOT NULL,
    ip_address TEXT NOT NULL,
    created_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    revoked INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS otp_codes (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'companion',
    language TEXT NOT NULL DEFAULT 'auto',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL,
    attachments_json TEXT NOT NULL DEFAULT '[]',
    recalled_from_json TEXT NOT NULL DEFAULT '[]',
    model_used TEXT NOT NULL DEFAULT 'gemini-4-hydrogen',
    created_at TEXT NOT NULL
  );

  CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
    message_id UNINDEXED,
    conversation_id UNINDEXED,
    content
  );

  CREATE TABLE IF NOT EXISTS memory_vectors (
    id TEXT PRIMARY KEY,
    message_id TEXT NOT NULL,
    conversation_id TEXT NOT NULL,
    summary_text TEXT NOT NULL,
    embedding_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    language TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS project_files (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    path TEXT NOT NULL,
    content TEXT NOT NULL,
    language TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(project_id, path)
  );

  CREATE TABLE IF NOT EXISTS file_versions (
    id TEXT PRIMARY KEY,
    file_id TEXT NOT NULL REFERENCES project_files(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    commit_message TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS security_scans (
    id TEXT PRIMARY KEY,
    module_id TEXT NOT NULL,
    target_label TEXT NOT NULL,
    risk_level TEXT NOT NULL,
    summary TEXT NOT NULL,
    findings_json TEXT NOT NULL,
    recommendations_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS creative_gallery (
    id TEXT PRIMARY KEY,
    prompt TEXT NOT NULL,
    style TEXT NOT NULL,
    aspect_ratio TEXT NOT NULL,
    quality TEXT NOT NULL,
    svg_markup TEXT,
    image_url TEXT,
    is_favorite INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS prompt_history (
    id TEXT PRIMARY KEY,
    prompt TEXT NOT NULL,
    style TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS vault_files (
    id TEXT PRIMARY KEY,
    original_name TEXT NOT NULL,
    stored_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    folder TEXT NOT NULL DEFAULT 'general',
    ai_analysis TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS terminal_history (
    id TEXT PRIMARY KEY,
    command TEXT NOT NULL,
    exit_code INTEGER,
    cwd TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS user_settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`);

function seedDefaults() {
  const now = new Date().toISOString();

  const defaultSettings: Record<string, unknown> = {
    theme: 'cute',
    autoTheme: true,
    language: 'auto',
    workMode: 'companion',
    model: 'gemini-4-hydrogen',
    thinkingLevel: 'MEDIUM',
    voiceName: 'Kore',
    voiceSpeed: 1.0,
    voicePitch: 1.0,
    voiceVolume: 0.9,
    voiceMuted: false,
    wakeWordEnabled: false,
  };

  const insertSetting = db.prepare(
    'INSERT OR IGNORE INTO user_settings (key, value_json, updated_at) VALUES (?, ?, ?)',
  );
  for (const [k, v] of Object.entries(defaultSettings)) {
    insertSetting.run(k, JSON.stringify(v), now);
  }

  const projectCountRow = db.prepare('SELECT COUNT(*) AS cnt FROM projects').get() as { cnt: number };
  if (projectCountRow.cnt === 0) {
    const starterProjectId = 'proj-alice-starter';
    db.prepare(
      'INSERT INTO projects (id, name, language, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(
      starterProjectId,
      'ALICE Python & Web Starter',
      'python',
      'Starter workspace for Termux automation, scripts, and HTML/JS previews.',
      now,
      now,
    );

    const files = [
      {
        id: 'file-main-py',
        path: 'main.py',
        language: 'python',
        content: `#!/usr/bin/env python3
"""ALICE NEXUS Starter Script for Ozayer Jan"""

def greet_owner(name: str = "Ozayer Jan") -> str:
    return f"Salam {name}! ALICE NEXUS workspace is ready."

if __name__ == "__main__":
    print(greet_owner())
`,
      },
      {
        id: 'file-index-html',
        path: 'preview.html',
        language: 'html',
        content: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <style>
    body { font-family: system-ui, sans-serif; background: #0f172a; color: #f8fafc; display: grid; place-items: center; min-height: 100vh; margin: 0; }
    .card { padding: 28px 36px; border: 1px solid rgba(148,163,184,0.25); border-radius: 16px; background: rgba(30,41,59,0.7); text-align: center; }
    h1 { margin: 0 0 8px; font-size: 1.5rem; }
    p { margin: 0; color: #94a3b8; }
  </style>
</head>
<body>
  <div class="card">
    <h1>ALICE NEXUS Live Preview</h1>
    <p>Edit preview.html in Programming Studio to see changes live.</p>
  </div>
</body>
</html>`,
      },
      {
        id: 'file-termux-sh',
        path: 'termux_setup.sh',
        language: 'bash',
        content: `#!/data/data/com.termux/files/usr/bin/bash
# ALICE NEXUS Termux Bootstrap Script
pkg update -y && pkg upgrade -y
pkg install -y python nodejs git openssl sqlite
echo "Termux environment ready for ALICE NEXUS!"
`,
      },
    ];

    const insertFile = db.prepare(
      'INSERT INTO project_files (id, project_id, path, content, language, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    );
    const insertVersion = db.prepare(
      'INSERT INTO file_versions (id, file_id, content, commit_message, created_at) VALUES (?, ?, ?, ?, ?)',
    );
    for (const f of files) {
      insertFile.run(f.id, starterProjectId, f.path, f.content, f.language, now);
      insertVersion.run(`ver-${f.id}-init`, f.id, f.content, 'Initial snapshot', now);

      const diskPath = path.join(PATHS.workspaceDir, f.path);
      if (!fs.existsSync(diskPath)) {
        fs.writeFileSync(diskPath, f.content, 'utf8');
      }
    }
  }

  const galleryCountRow = db.prepare('SELECT COUNT(*) AS cnt FROM creative_gallery').get() as { cnt: number };
  if (galleryCountRow.cnt === 0) {
    const samples = [
      {
        id: 'art-sample-cyber',
        prompt: 'Atmospheric architectural night cityscape with rain reflections',
        style: 'Cyberpunk',
        aspect_ratio: '16:9',
        quality: 'High',
        image_url: '/src/assets/images/studio_sample_cyberpunk_1795753396874.jpg',
        is_favorite: 1,
      },
      {
        id: 'art-sample-romantic',
        prompt: 'Soft morning sunlight through blush cherry blossoms on cream linen desk',
        style: 'Romantic',
        aspect_ratio: '4:3',
        quality: 'Print 300 DPI',
        image_url: '/src/assets/images/studio_sample_romantic_1795753397301.jpg',
        is_favorite: 1,
      },
      {
        id: 'art-sample-kawaii',
        prompt: 'Cozy anime coding desk at dusk with warm lamp, sketchbook, and cat',
        style: 'Cute/Kawaii',
        aspect_ratio: '1:1',
        quality: 'High',
        image_url: '/src/assets/images/studio_sample_kawaii_1795753397291.jpg',
        is_favorite: 1,
      },
    ];

    const insertArt = db.prepare(
      'INSERT INTO creative_gallery (id, prompt, style, aspect_ratio, quality, svg_markup, image_url, is_favorite, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const s of samples) {
      insertArt.run(s.id, s.prompt, s.style, s.aspect_ratio, s.quality, null, s.image_url, s.is_favorite, now);
    }
  }
}

seedDefaults();

export function getAllSettings(): Record<string, unknown> {
  const rows = db.prepare('SELECT key, value_json FROM user_settings').all() as Array<{
    key: string;
    value_json: string;
  }>;
  const result: Record<string, unknown> = {};
  for (const row of rows) {
    try {
      result[row.key] = JSON.parse(row.value_json);
    } catch {
      result[row.key] = row.value_json;
    }
  }
  return result;
}

export function setSetting(key: string, value: unknown): void {
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO user_settings (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at',
  ).run(key, JSON.stringify(value), now);
}
