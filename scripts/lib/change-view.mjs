import { git, isTestFile } from './git.mjs';

// What the AI model gets to read of a change. Big pull requests do not fit small models,
// so it gets the files that matter most in full first, and the rest by name only.

// Files a reader learns nothing from: generated, locked, built or binary.
const NOISE =
  /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|Cargo\.lock|poetry\.lock|uv\.lock|go\.sum|Gemfile\.lock|composer\.lock)$|(^|\/)(dist|build|out|vendor|node_modules|coverage)\/|\.min\.(js|css)$|\.(map|svg|png|jpe?g|gif|webp|ico|pdf|woff2?|ttf|eot|zip|gz|mp4|webm|mp3|wav)$/i;
const DOCS = /\.(md|txt|rst|adoc)$|(^|\/)docs?\//i;
const CONFIG = /\.(json|ya?ml|toml|ini|cfg|lock)$|(^|\/)\.[^/]+$/i;

export function fileRank(path) {
  if (NOISE.test(path)) return 4;
  if (isTestFile(path)) return 1;
  if (DOCS.test(path) || CONFIG.test(path)) return 2;
  return 0;
}

const rank = (f) => fileRank(f.path);

/**
 * The change as the model sees it, within a budget of characters.
 * Returns { text, shown, skipped } where skipped lists files given by name only.
 */
export function changeForModel(root, ch, { budget = 60000, perFile = 12000 } = {}) {
  const files = [...ch.files].sort((a, b) => rank(a) - rank(b) || b.added + b.removed - (a.added + a.removed));
  const parts = [];
  const skipped = [];
  let used = 0;
  for (const f of files) {
    const label = `${f.status} ${f.oldPath ? `${f.oldPath} -> ` : ''}${f.path} (+${f.added} -${f.removed})`;
    if (rank(f) === 4 || used >= budget) {
      skipped.push(label);
      continue;
    }
    const paths = f.oldPath ? [f.oldPath, f.path] : [f.path];
    let diff = git(root, ['diff', '--no-color', '--no-ext-diff', '-M', ch.baseSha, ch.headSha, '--', ...paths]);
    const room = Math.min(perFile, budget - used);
    if (diff.length > room) {
      const lines = diff.slice(0, room).split('\n');
      lines.pop();
      const hidden = diff.split('\n').length - lines.length;
      diff = `${lines.join('\n')}\n(... ${hidden} more lines of this file are not shown)`;
    }
    parts.push(diff.trimEnd());
    used += diff.length;
  }
  let text = parts.join('\n');
  if (skipped.length) {
    text += `\n\n(Not shown, by name only: ${skipped.length} file(s), such as lock files, built files, pictures, or files that did not fit.)\n${skipped.map((s) => `  ${s}`).join('\n')}`;
  }
  return { text, shown: parts.length, skipped: skipped.length };
}
