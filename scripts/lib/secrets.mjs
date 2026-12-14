// Things that must never be posted in public (errors), and things worth a second look (warnings).
const SECRETS = [
  { name: 'GitHub token', level: 'error', re: /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})/g },
  { name: 'Anthropic key', level: 'error', re: /\bsk-ant-[A-Za-z0-9_-]{20,}/g },
  { name: 'OpenAI-style key', level: 'error', re: /\bsk-(?:proj-|live-)?[A-Za-z0-9_-]{24,}/g },
  { name: 'AWS access key', level: 'error', re: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g },
  { name: 'Google API key', level: 'error', re: /\bAIza[0-9A-Za-z_-]{35}/g },
  { name: 'Slack token', level: 'error', re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/g },
  { name: 'Groq key', level: 'error', re: /\bgsk_[A-Za-z0-9]{20,}/g },
  { name: 'Stripe key', level: 'error', re: /\b[rs]k_live_[A-Za-z0-9]{16,}/g },
  { name: 'npm token', level: 'error', re: /\bnpm_[A-Za-z0-9]{36}\b/g },
  { name: 'Private key', level: 'error', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
  { name: 'Login token (JWT)', level: 'error', re: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g },
  {
    name: 'Password or key written in the text',
    level: 'warning',
    re: /\b(?:password|passwd|secret|api[_-]?key|access[_-]?token)\b\s*[:=]\s*["'][^"'\s]{8,}["']/gi,
  },
];

const PRIVATE = [
  { name: 'A folder path from your computer', re: /\b[A-Za-z]:\\Users\\[^\\\s`'"]+/g },
  { name: 'A folder path from your computer', re: /(?<![\w.])\/(?:home|Users)\/[^/\s`'"]+/g },
  {
    name: 'A local or private network address',
    re: /\b(?:localhost|127\.0\.0\.1|0\.0\.0\.0|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b/g,
  },
  {
    name: 'An email address',
    re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    skip: (m) => /^git@|noreply|no-reply|@example\.(com|org|net)$/i.test(m),
  },
];

// Values that say they are fake, like "sk-proj-test-not-a-real-key", are not secrets.
const FAKE = /not[-_]?a[-_]?real|fake|dummy|example|placeholder|redacted|x{6,}|\*{4,}|0{8,}/i;

export function findSecrets(text) {
  const hits = [];
  for (const p of SECRETS) {
    for (const m of text.matchAll(p.re)) {
      const start = m.index;
      const end = start + m[0].length;
      if (FAKE.test(m[0])) continue;
      if (hits.some((h) => start < h.end && end > h.start)) continue;
      hits.push({ name: p.name, level: p.level, match: m[0], start, end });
    }
  }
  return hits;
}

export function findPrivate(text) {
  const seen = new Set();
  const hits = [];
  for (const p of PRIVATE) {
    for (const m of text.matchAll(p.re)) {
      if (p.skip?.(m[0]) || seen.has(m[0])) continue;
      seen.add(m[0]);
      hits.push({ name: p.name, match: m[0] });
    }
  }
  return hits;
}

/** Replace every real secret with [hidden]. */
export function redact(text) {
  const hits = findSecrets(text)
    .filter((h) => h.level === 'error')
    .sort((a, b) => b.start - a.start);
  let out = text;
  for (const h of hits) out = `${out.slice(0, h.start)}[hidden]${out.slice(h.end)}`;
  return out;
}

/** Show only a hint of a secret, never the whole thing. */
export const mask = (s) => (s.length <= 8 ? '****' : `${s.slice(0, 4)}...${s.slice(-2)}`);
