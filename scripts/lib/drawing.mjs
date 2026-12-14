import { isTestFile } from './git.mjs';

// The drawing in an AI-written note must show the change itself: changed files, and lines that really
// changed. A drawing that points at the wrong part of the code (a heading, when the sentence under it
// changed) is caught here, whatever model wrote it.

export const DRAWING_MARKER = '<!-- proof-pr:drawing -->';

const norm = (s) => s.replace(/\s+/g, ' ').trim();
// "+ foo()   # what it does": the note after the line is allowed, and is not part of the code.
const withoutNote = (s) => s.replace(/\s{2,}(#|\/\/)\s.*$/, '');

/** Is this text in one of the lines, allowing "..." for shortened parts? */
function inLines(content, lines) {
  const parts = content
    .split(/\s*(?:\.\.\.|…)\s*/)
    .map(norm)
    .filter((p) => p.length >= 3);
  if (!parts.length) return true;
  return lines.some((line) => {
    const n = norm(line);
    let at = 0;
    for (const p of parts) {
      const i = n.indexOf(p, at);
      if (i === -1) return false;
      at = i + p.length;
    }
    return true;
  });
}

function isChangedFile(text, ch) {
  const c = text.replace(/^[\s│├└─|`*>]+/, '').replace(/[`/]+$/, '').trim();
  if (!c) return false;
  const files = ch.files.flatMap((f) => [f.path, f.oldPath].filter(Boolean));
  return files.some((f) => f === c || f.endsWith(`/${c}`) || f.startsWith(`${c}/`));
}

/** What is wrong with a drawing, compared with the real change. Empty when it is right. */
export function drawingProblems(drawing, ch) {
  const added = ch.added.map((l) => l.text);
  const removed = ch.removed.map((l) => l.text);
  const problems = [];
  for (const raw of String(drawing ?? '').split('\n')) {
    if (!raw.trim()) continue;
    const sign = raw[0] === '+' || raw[0] === '-' ? raw[0] : '';
    const content = withoutNote(sign ? raw.slice(1) : raw).trim();
    if (!content || /^(\.\.\.|…)$/.test(content)) continue;
    if (sign === '+' && !inLines(content, added)) {
      problems.push(`The drawing shows "+ ${content}", but no added line in the change says that. Copy changed lines exactly.`);
    } else if (sign === '-' && !inLines(content, removed)) {
      problems.push(`The drawing shows "- ${content}", but no removed line in the change says that. Copy changed lines exactly.`);
    } else if (!sign && !isChangedFile(content, ch) && !inLines(content, [...added, ...removed])) {
      problems.push(`The drawing shows "${content}", which is neither a changed file nor a changed line.`);
    }
  }
  return problems;
}

/** Show the part of a long line around where it changed. */
function around(line, from, to, room = 40) {
  const start = Math.max(0, from - room);
  const end = Math.min(line.length, to + room);
  return `${start > 0 ? '...' : ''}${line.slice(start, end).trim()}${end < line.length ? '...' : ''}`;
}

function pairView(oldLine, newLine) {
  let a = 0;
  while (a < oldLine.length && a < newLine.length && oldLine[a] === newLine[a]) a++;
  let b = 0;
  while (b < oldLine.length - a && b < newLine.length - a && oldLine[oldLine.length - 1 - b] === newLine[newLine.length - 1 - b]) b++;
  return [around(oldLine, a, oldLine.length - b), around(newLine, a, newLine.length - b)];
}

const short = (line) => (line.trim().length > 100 ? `${line.trim().slice(0, 100)}...` : line.trim());

/**
 * Make a drawing easy to read: when a long line was changed, show only the part around the change
 * (so the one new word stands out), and cut very long added or removed lines.
 */
export function tidyDrawing(drawing, { long = 80, cut = 140 } = {}) {
  const lines = String(drawing ?? '').split('\n');
  const out = [];
  for (let i = 0; i < lines.length; ) {
    if (!lines[i].startsWith('-') && !lines[i].startsWith('+')) {
      out.push(lines[i++]);
      continue;
    }
    const removed = [];
    while (i < lines.length && lines[i].startsWith('-')) removed.push(lines[i++].slice(1).trim());
    const added = [];
    while (i < lines.length && lines[i].startsWith('+')) added.push(lines[i++].slice(1).trim());
    const pairs = Math.min(removed.length, added.length);
    const minus = [];
    const plus = [];
    for (let k = 0; k < pairs; k++) {
      if (removed[k].length > long || added[k].length > long) {
        const [o, n] = pairView(removed[k], added[k]);
        minus.push(o);
        plus.push(n);
      } else {
        minus.push(removed[k]);
        plus.push(added[k]);
      }
    }
    const clip = (t) => (t.length > cut ? `${t.slice(0, cut - 20)}...` : t);
    minus.push(...removed.slice(pairs).map(clip));
    plus.push(...added.slice(pairs).map(clip));
    out.push(...minus.map((t) => `- ${t}`), ...plus.map((t) => `+ ${t}`));
  }
  return out.join('\n');
}
const useful = (t) => t.trim().length >= 3 && /[A-Za-z0-9]/.test(t);

/** A correct drawing made by the tool from the change itself: up to 3 files, a few changed lines each. */
export function autoDrawing(ch, { maxFiles = 3, maxLines = 4 } = {}) {
  const byFile = new Map();
  for (const l of ch.removed) if (useful(l.text)) (byFile.get(l.file) ?? byFile.set(l.file, { removed: [], added: [] }).get(l.file)).removed.push(l.text);
  for (const l of ch.added) if (useful(l.text)) (byFile.get(l.file) ?? byFile.set(l.file, { removed: [], added: [] }).get(l.file)).added.push(l.text);
  const files = ch.files
    .map((f) => f.path)
    .filter((p) => byFile.has(p))
    .sort((x, y) => Number(isTestFile(x)) - Number(isTestFile(y)))
    .slice(0, maxFiles);
  const out = [];
  for (const path of files) {
    const { removed, added } = byFile.get(path);
    out.push(` ${path}`);
    const lines = [];
    const pairs = Math.min(removed.length, added.length);
    for (let i = 0; i < pairs && lines.length + 2 <= maxLines; i++) {
      const [o, n] = pairView(removed[i], added[i]);
      lines.push(`- ${o}`, `+ ${n}`);
    }
    for (const r of removed.slice(pairs)) if (lines.length < maxLines) lines.push(`- ${short(r)}`);
    for (const a of added.slice(pairs)) if (lines.length < maxLines) lines.push(`+ ${short(a)}`);
    out.push(...lines);
  }
  return out.join('\n');
}
