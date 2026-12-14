import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { shotsDir } from './shots.mjs';

// Shows a note the way reviewers will see it on GitHub, with the pictures, before anything is posted.
// Everything from the note is escaped; only the few tags proof-pr itself writes are rebuilt.

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function inline(src, picture) {
  const codes = [];
  let s = src.replace(/(`+)(.+?)\1(?!`)/g, (_, _ticks, code) => {
    codes.push(`<code>${esc(code.trim())}</code>`);
    return `\u0000${codes.length - 1}\u0000`;
  });
  s = esc(s);
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, url) => {
    const href = picture(url);
    return href ? `<img alt="${alt}" src="${esc(href)}">` : `[picture: ${alt}]`;
  });
  s = s.replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>');
  s = s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => codes[Number(i)]);
}

const cells = (row) =>
  row
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());

export function renderNote(md, picture = () => null) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const html = [];
  let para = [];
  const flush = () => {
    if (para.length) html.push(`<p>${inline(para.join(' '), picture)}</p>`);
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = /^(`{3,}|~{3,})/.exec(line);
    if (fence) {
      flush();
      const body = [];
      for (i++; i < lines.length && !lines[i].startsWith(fence[1]); i++) body.push(lines[i]);
      html.push(`<pre><code>${esc(body.join('\n'))}</code></pre>`);
      continue;
    }
    if (/^\s*<!--.*-->\s*$/.test(line) || !line.trim()) {
      flush();
      continue;
    }
    const details = /^\s*<details>(?:<summary>(.*?)<\/summary>)?\s*$/.exec(line);
    if (details) {
      flush();
      html.push(`<details>${details[1] ? `<summary>${inline(details[1], picture)}</summary>` : ''}`);
      continue;
    }
    if (/^\s*<\/details>\s*$/.test(line)) {
      flush();
      html.push('</details>');
      continue;
    }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      flush();
      html.push('<hr>');
      continue;
    }
    const sub = /^\s*<sub>(.*)<\/sub>\s*$/.exec(line);
    if (sub) {
      flush();
      html.push(`<p><sub>${inline(sub[1], picture)}</sub></p>`);
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      html.push(`<h${heading[1].length}>${inline(heading[2], picture)}</h${heading[1].length}>`);
      continue;
    }
    if (/^\s*[-*]\s+/.test(line)) {
      flush();
      const items = [];
      for (; i < lines.length && /^\s*[-*]\s+/.test(lines[i]); i++) items.push(lines[i].replace(/^\s*[-*]\s+/, ''));
      i--;
      html.push(`<ul>${items.map((t) => `<li>${inline(t, picture)}</li>`).join('')}</ul>`);
      continue;
    }
    if (/^\s*\|/.test(line) && /^\s*\|?\s*:?-{3,}/.test(lines[i + 1] ?? '')) {
      flush();
      const head = cells(line);
      const rows = [];
      for (i += 2; i < lines.length && /^\s*\|/.test(lines[i]); i++) rows.push(cells(lines[i]));
      i--;
      html.push(
        `<table><thead><tr>${head.map((c) => `<th>${inline(c, picture)}</th>`).join('')}</tr></thead><tbody>${rows
          .map((r) => `<tr>${r.map((c) => `<td>${inline(c, picture)}</td>`).join('')}</tr>`)
          .join('')}</tbody></table>`,
      );
      continue;
    }
    para.push(line);
  }
  flush();
  return html.join('\n');
}

export function previewPage(root, md, { target, repo }) {
  const picture = (url) => {
    const local = /^proof-pr-shot:\/\/([0-9a-f]{12})\/([\w.-]+\.png)$/.exec(url);
    if (local) {
      const file = join(shotsDir(root, local[1]), local[2]);
      return existsSync(file) ? pathToFileURL(file).href : null;
    }
    return /^https:\/\//.test(url) ? url : null;
  };
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src file: https: data:; style-src 'unsafe-inline'">
<title>proof-pr preview</title>
<style>
:root { --bg: #ffffff; --fg: #1f2328; --muted: #59636e; --line: #d1d9e0; --code: #f6f8fa; --banner: #fff8c5; }
@media (prefers-color-scheme: dark) { :root { --bg: #0d1117; --fg: #e6edf3; --muted: #9198a1; --line: #3d444d; --code: #151b23; --banner: #3b2e00; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--fg); font: 15px/1.6 -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; }
.banner { background: var(--banner); border-bottom: 1px solid var(--line); padding: 12px 16px; font-size: 14px; }
.banner strong { display: block; }
main { max-width: 920px; margin: 24px auto; padding: 0 16px; }
.comment { border: 1px solid var(--line); border-radius: 8px; padding: 8px 20px 16px; overflow-wrap: anywhere; }
h2 { border-bottom: 1px solid var(--line); padding-bottom: 6px; font-size: 1.4em; margin: 24px 0 12px; }
h3 { font-size: 1.15em; margin: 20px 0 8px; }
code { background: var(--code); padding: 2px 5px; border-radius: 5px; font: 85% ui-monospace, Consolas, monospace; }
pre { background: var(--code); padding: 12px 14px; border-radius: 6px; overflow-x: auto; }
pre code { background: none; padding: 0; }
table { border-collapse: collapse; display: block; overflow-x: auto; margin: 12px 0; }
th, td { border: 1px solid var(--line); padding: 6px 12px; vertical-align: top; }
td img, th img { max-width: 100%; }
img { max-width: 100%; height: auto; }
details { margin: 8px 0; }
summary { cursor: pointer; color: var(--muted); }
a { color: #4493f8; }
</style>
</head>
<body>
<div class="banner"><strong>Preview only. Nothing has been posted.</strong>This is how the comment will look on ${esc(target)} in ${esc(repo)}.</div>
<main><div class="comment">
${renderNote(md, picture)}
</div></main>
</body>
</html>
`;
}
