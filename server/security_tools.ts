import fs from 'node:fs';
import path from 'node:path';
import { db, PATHS } from './db.ts';

export interface SocModuleMeta {
  id: string;
  title: string;
  titleFa: string;
  category: string;
  description: string;
  samplePlaceholder: string;
}

export const SOC_MODULES: SocModuleMeta[] = [
  {
    id: 'threat-intel',
    title: 'Threat Intelligence',
    titleFa: 'هوش تهدید',
    category: 'Intelligence',
    description: 'Analyze IOCs, suspicious domains, or threat advisories for defensive posture.',
    samplePlaceholder: 'Paste IOCs, CVE advisories, or suspicious indicator logs...',
  },
  {
    id: 'vuln-assessment',
    title: 'Vulnerability Assessment',
    titleFa: 'ارزیابی آسیب‌پذیری',
    category: 'Assessment',
    description: 'Review dependency manifests, service versions, and exposed config risks.',
    samplePlaceholder: 'Paste package.json, requirements.txt, or service config...',
  },
  {
    id: 'network-security',
    title: 'Network Security (Authorized)',
    titleFa: 'امنیت شبکه مجاز',
    category: 'Network',
    description: 'Audit firewall rules, open port outputs (nmap/ss), and segmentation policies.',
    samplePlaceholder: 'Paste ufw status, iptables rules, or ss -tulpn output from your host...',
  },
  {
    id: 'web-owasp',
    title: 'Web App Security (OWASP Top 10)',
    titleFa: 'امنیت وب OWASP',
    category: 'Application',
    description: 'Inspect HTTP headers, CORS, CSP, auth flows, and OWASP Top 10 controls.',
    samplePlaceholder: 'Paste HTTP response headers, Express/FastAPI middleware, or route code...',
  },
  {
    id: 'api-security',
    title: 'API Security',
    titleFa: 'امنیت API',
    category: 'Application',
    description: 'Evaluate JWT validation, rate limits, schema validation, and BOLA/IDOR defenses.',
    samplePlaceholder: 'Paste OpenAPI spec or API endpoint handlers...',
  },
  {
    id: 'malware-sandbox',
    title: 'Static Artifact Inspection',
    titleFa: 'تحلیل ایستا در سندباکس',
    category: 'Analysis',
    description: 'Safely inspect suspicious script text or obfuscated snippets statically without executing.',
    samplePlaceholder: 'Paste suspicious script text or encoded string for static defensive review...',
  },
  {
    id: 'digital-forensics',
    title: 'Digital Forensics',
    titleFa: 'جرم‌یابی دیجیتال',
    category: 'Forensics',
    description: 'Triage timeline artifacts, process trees, and unauthorized persistence entries.',
    samplePlaceholder: 'Paste ps aux, crontab -l, or system timeline artifacts...',
  },
  {
    id: 'linux-hardening',
    title: 'Linux / Termux Hardening',
    titleFa: 'سخت‌سازی لینوکس',
    category: 'Infrastructure',
    description: 'Audit sshd_config, sudoers, file permissions, and Termux environment hardening.',
    samplePlaceholder: 'Paste /etc/ssh/sshd_config or sysctl settings...',
  },
  {
    id: 'log-analysis',
    title: 'Log Analysis',
    titleFa: 'تحلیل لاگ‌ها',
    category: 'Monitoring',
    description: 'Detect brute-force attempts, anomalous status spikes, and error patterns in logs.',
    samplePlaceholder: 'Paste auth.log, nginx access/error log, or app JSON logs...',
  },
  {
    id: 'incident-response',
    title: 'Incident Response',
    titleFa: 'پاسخ به حادثه',
    category: 'Operations',
    description: 'Generate containment, eradication, and recovery playbooks for an active incident.',
    samplePlaceholder: 'Describe the incident symptoms, affected host, and timeline...',
  },
  {
    id: 'secure-code-audit',
    title: 'Secure Code Audit',
    titleFa: 'بازبینی امنیتی کد',
    category: 'Code',
    description: 'Review source code for injection sinks, path traversal, auth bypass, and secrets.',
    samplePlaceholder: 'Paste Python, JS/TS, Go, PHP, or SQL source code to audit...',
  },
  {
    id: 'password-audit',
    title: 'Password Security Audit',
    titleFa: 'ممیزی قدرت رمز عبور',
    category: 'Identity',
    description: 'Evaluate password entropy, character diversity, and crack resistance locally.',
    samplePlaceholder: 'Use the local password evaluator (never stored or sent externally).',
  },
];

export interface PasswordAuditResult {
  score: number; // 0-100
  riskLevel: 'Critical' | 'High' | 'Medium' | 'Low';
  entropyBits: number;
  length: number;
  checks: Array<{ label: string; passed: boolean }>;
  estimatedCrackTime: string;
  recommendations: string[];
}

const COMMON_WEAK_PATTERNS = [
  '123456',
  'password',
  'qwerty',
  'admin',
  'letmein',
  'welcome',
  '111111',
  'abc123',
  'iloveyou',
  'alice',
  'ozayer',
];

export function auditPasswordLocally(password: string): PasswordAuditResult {
  const length = password.length;
  const hasLower = /[a-z]/.test(password);
  const hasUpper = /[A-Z]/.test(password);
  const hasDigit = /\d/.test(password);
  const hasSymbol = /[^a-zA-Z0-9]/.test(password);
  const hasNoRepeat = !/(.)\1{2,}/.test(password);
  const lowerPwd = password.toLowerCase();
  const noCommonWord = !COMMON_WEAK_PATTERNS.some((w) => lowerPwd.includes(w));

  let charsetSize = 0;
  if (hasLower) charsetSize += 26;
  if (hasUpper) charsetSize += 26;
  if (hasDigit) charsetSize += 10;
  if (hasSymbol) charsetSize += 33;
  if (charsetSize === 0) charsetSize = 1;

  const entropyBits = Math.round(length * Math.log2(charsetSize));

  let score = 0;
  if (length >= 8) score += 20;
  if (length >= 12) score += 20;
  if (length >= 16) score += 10;
  if (hasLower) score += 10;
  if (hasUpper) score += 10;
  if (hasDigit) score += 10;
  if (hasSymbol) score += 10;
  if (hasNoRepeat) score += 5;
  if (noCommonWord) score += 5;
  if (!noCommonWord) score = Math.min(score, 30);

  let riskLevel: 'Critical' | 'High' | 'Medium' | 'Low' = 'Low';
  if (score < 40) riskLevel = 'Critical';
  else if (score < 65) riskLevel = 'High';
  else if (score < 85) riskLevel = 'Medium';

  let estimatedCrackTime = 'Instant (< 1 second)';
  if (entropyBits >= 85 && noCommonWord) estimatedCrackTime = 'Centuries (Offline resistant)';
  else if (entropyBits >= 65 && noCommonWord) estimatedCrackTime = 'Several years';
  else if (entropyBits >= 48) estimatedCrackTime = 'Weeks to months';
  else if (entropyBits >= 32) estimatedCrackTime = 'Minutes to hours';

  const recommendations: string[] = [];
  if (length < 14) recommendations.push('Use at least 14–16 characters or a 4-word passphrase.');
  if (!hasUpper || !hasLower) recommendations.push('Mix uppercase and lowercase letters.');
  if (!hasDigit) recommendations.push('Include non-sequential numbers.');
  if (!hasSymbol) recommendations.push('Add special symbols outside common end positions.');
  if (!hasNoRepeat) recommendations.push('Avoid repeating characters 3+ times in a row.');
  if (!noCommonWord) recommendations.push('Remove predictable dictionary words, names, or keyboard sequences.');
  if (recommendations.length === 0) {
    recommendations.push('Strong passphrase structure. Pair with TOTP 2FA for full protection.');
  }

  return {
    score,
    riskLevel,
    entropyBits,
    length,
    checks: [
      { label: 'At least 12 characters', passed: length >= 12 },
      { label: 'Uppercase & lowercase mix', passed: hasUpper && hasLower },
      { label: 'Contains digits', passed: hasDigit },
      { label: 'Contains special symbols', passed: hasSymbol },
      { label: 'No common dictionary patterns', passed: noCommonWord },
      { label: 'No 3x repeated characters', passed: hasNoRepeat },
    ],
    estimatedCrackTime,
    recommendations,
  };
}

export function createFullBackupSnapshot(): { fileName: string; filePath: string; sizeBytes: number } {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const fileName = `alice-nexus-backup-${stamp}.json`;
  const filePath = path.join(PATHS.backupsDir, fileName);

  const snapshot = {
    exportedAt: new Date().toISOString(),
    owner: 'Ozayer Jan',
    conversations: db.prepare('SELECT * FROM conversations').all(),
    messages: db.prepare('SELECT * FROM messages').all(),
    projects: db.prepare('SELECT * FROM projects').all(),
    projectFiles: db.prepare('SELECT * FROM project_files').all(),
    securityScans: db.prepare('SELECT * FROM security_scans').all(),
    creativeGallery: db.prepare('SELECT * FROM creative_gallery').all(),
    vaultFiles: db.prepare('SELECT * FROM vault_files').all(),
    settings: db.prepare('SELECT * FROM user_settings').all(),
  };

  const payload = JSON.stringify(snapshot, null, 2);
  fs.writeFileSync(filePath, payload, 'utf8');
  return {
    fileName,
    filePath,
    sizeBytes: Buffer.byteLength(payload, 'utf8'),
  };
}
