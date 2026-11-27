import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import type WebSocket from 'ws';
import { verifySessionToken } from './auth.ts';
import { db, PATHS } from './db.ts';

const DANGEROUS_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /\brm\s+(-[a-zA-Z]*[rf][a-zA-Z]*\s+)+(\/|~|\*)/, reason: 'Recursive root or wildcard deletion' },
  { pattern: /\bmkfs(\.[a-z0-9]+)?\b/, reason: 'Filesystem format command (mkfs)' },
  { pattern: /\bdd\s+.*\bof=\/dev\//, reason: 'Raw block device write via dd' },
  { pattern: /:\(\)\s*\{\s*:\|:\s*&\s*\}\s*;?\s*:/, reason: 'Fork bomb pattern' },
  { pattern: /\b(shutdown|reboot|poweroff|halt)\b/, reason: 'System power state change' },
  { pattern: /\bchmod\s+-R\s+777\s+\//, reason: 'Recursive world-writable root permissions' },
  { pattern: />\s*\/dev\/(sd|nvme|mmcblk|vd)/, reason: 'Direct device overwrite' },
];

export function detectDangerousCommand(command: string): string | null {
  for (const rule of DANGEROUS_PATTERNS) {
    if (rule.pattern.test(command)) {
      return rule.reason;
    }
  }
  return null;
}

function splitCommandArgs(input: string): string[] {
  const args: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let escapeNext = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (escapeNext) {
      current += ch;
      escapeNext = false;
      continue;
    }
    if (ch === '\\' && quote !== "'") {
      escapeNext = true;
      continue;
    }
    if ((ch === '"' || ch === "'") && (!quote || quote === ch)) {
      quote = quote === ch ? null : ch;
      continue;
    }
    if (/\s/.test(ch) && !quote) {
      if (current.length > 0) {
        args.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }
  if (current.length > 0) args.push(current);
  return args;
}

function resolveSafeWorkspaceCwd(requestedSubdir?: string): string {
  const base = PATHS.workspaceDir;
  if (!requestedSubdir || requestedSubdir === '.') return base;
  const resolved = path.resolve(base, requestedSubdir);
  if (resolved === base || resolved.startsWith(base + path.sep)) {
    return resolved;
  }
  return base;
}

interface PendingConfirm {
  command: string;
  cwd: string;
}

export function createTerminalWss(): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });

  wss.on('connection', (ws: WebSocket, req) => {
    const reqUrl = new URL(req.url || '/ws/terminal', 'http://localhost');
    const queryToken = reqUrl.searchParams.get('token') || '';
    let authenticated = Boolean(verifySessionToken(queryToken));
    let activeChild: ChildProcessWithoutNullStreams | null = null;
    let currentCwd = PATHS.workspaceDir;
    const pendingConfirms = new Map<string, PendingConfirm>();

    const send = (payload: Record<string, unknown>) => {
      if (ws.readyState === 1) {
        ws.send(JSON.stringify(payload));
      }
    };

    if (authenticated) {
      send({
        type: 'ready',
        cwd: currentCwd,
        message: 'ALICE Terminal connected (workspace sandbox ready).',
      });
    }

    const executeParsedCommand = (rawCommand: string) => {
      const tokens = splitCommandArgs(rawCommand.trim());
      if (tokens.length === 0) return;

      const cmd = tokens[0];
      const args = tokens.slice(1);

      if (cmd === 'cd') {
        const target = args[0] || '.';
        currentCwd = resolveSafeWorkspaceCwd(
          path.relative(PATHS.workspaceDir, path.resolve(currentCwd, target)),
        );
        send({ type: 'cwd', cwd: currentCwd });
        send({ type: 'exit', code: 0 });
        return;
      }

      if (cmd === 'clear') {
        send({ type: 'clear' });
        send({ type: 'exit', code: 0 });
        return;
      }

      if (activeChild) {
        send({ type: 'stderr', data: 'A process is already running. Interrupt it first.\n' });
        return;
      }

      db.prepare(
        'INSERT INTO terminal_history (id, command, exit_code, cwd, created_at) VALUES (?, ?, NULL, ?, ?)',
      ).run(`term-${crypto.randomUUID()}`, rawCommand, currentCwd, new Date().toISOString());

      try {
        const child = spawn(cmd, args, {
          cwd: currentCwd,
          shell: false,
          env: {
            ...process.env,
            TERM: 'xterm-256color',
          },
        });
        activeChild = child;

        child.stdout.on('data', (chunk: Buffer) => {
          send({ type: 'stdout', data: chunk.toString('utf8') });
        });

        child.stderr.on('data', (chunk: Buffer) => {
          send({ type: 'stderr', data: chunk.toString('utf8') });
        });

        child.on('error', (err) => {
          activeChild = null;
          send({ type: 'stderr', data: `Command failed: ${err.message}\n` });
          send({ type: 'exit', code: 127 });
        });

        child.on('close', (code) => {
          activeChild = null;
          send({ type: 'exit', code: code ?? 0 });
        });
      } catch (err) {
        activeChild = null;
        const msg = err instanceof Error ? err.message : 'Spawn error';
        send({ type: 'stderr', data: `${msg}\n` });
        send({ type: 'exit', code: 1 });
      }
    };

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      if (msg.type === 'auth') {
        const verified = verifySessionToken(String(msg.token || ''));
        if (!verified) {
          send({ type: 'error', message: 'Invalid session token' });
          ws.close(1008, 'Unauthorized');
          return;
        }
        authenticated = true;
        send({ type: 'ready', cwd: currentCwd, message: 'ALICE Terminal authenticated.' });
        return;
      }

      if (!authenticated) {
        send({ type: 'error', message: 'Authentication required' });
        return;
      }

      if (msg.type === 'kill') {
        if (activeChild) {
          activeChild.kill('SIGINT');
          setTimeout(() => {
            if (activeChild) activeChild.kill('SIGKILL');
          }, 800);
          send({ type: 'stderr', data: '^C Process interrupted by owner.\n' });
        }
        return;
      }

      if (msg.type === 'confirm_exec') {
        const confirmId = String(msg.confirmId || '');
        const pending = pendingConfirms.get(confirmId);
        if (!pending) {
          send({ type: 'stderr', data: 'Confirmation token expired or invalid.\n' });
          return;
        }
        pendingConfirms.delete(confirmId);
        executeParsedCommand(pending.command);
        return;
      }

      if (msg.type === 'exec') {
        const command = String(msg.command || '').trim();
        if (!command) return;

        const dangerReason = detectDangerousCommand(command);
        if (dangerReason) {
          const confirmId = crypto.randomUUID();
          pendingConfirms.set(confirmId, { command, cwd: currentCwd });
          send({
            type: 'confirm_required',
            confirmId,
            command,
            reason: dangerReason,
          });
          return;
        }

        executeParsedCommand(command);
      }
    });

    ws.on('close', () => {
      if (activeChild) {
        activeChild.kill('SIGTERM');
        activeChild = null;
      }
    });
  });

  return wss;
}
