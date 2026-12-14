import { existsSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { git, listFiles, isTestFile } from './git.mjs';

// Files that are tests you can run (not helpers or fixtures that live next to them).
const RUNNABLE = /\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)test_[^/]*\.py$|_test\.(go|py)$|_spec\.rb$|Tests?\.(java|cs|kt)$/;
const IN_TEST_DIR = /(^|\/)(tests?|__tests__|specs?)\/[^/]+\.([cm]?[jt]sx?|py|rb)$/;
const HELPER = /(^|\/)(helpers?|fixtures?|utils?|setup|conftest|support|mocks?|__mocks__)([./]|$)/i;
const SOURCE = /\.([cm]?[jt]sx?|py|go|rb|rs|java|kt|cs|php|vue|svelte|swift)$/i;
// Names too common to say anything about which test uses a file.
const GENERIC = new Set(
  'index main app utils util helpers helper types config constants styles style init mod lib common shared test tests src'.split(' '),
);
const WEIGHT = { changed: 3, uses: 2, named: 1 };

export const isRunnableTest = (p) => RUNNABLE.test(p) || (IN_TEST_DIR.test(p) && !HELPER.test(p));
const quote = (p) => (/[\s"']/.test(p) ? `"${p}"` : p);

export function detectRunner(root, files) {
  const pkgFile = join(root, 'package.json');
  if (existsSync(pkgFile)) {
    let script = '';
    try {
      script = JSON.parse(readFileSync(pkgFile, 'utf8')).scripts?.test ?? '';
    } catch {}
    const npm = (name, make) => ({ name, whole: 'npm test', make });
    if (/\bnode\b[^&|;]*--test\b/.test(script)) return npm('node --test', (f) => `node --test ${f.join(' ')}`);
    if (/\bvitest\b/.test(script)) return npm('vitest', (f) => `npx vitest run ${f.join(' ')}`);
    if (/\bjest\b/.test(script)) return npm('jest', (f) => `npx jest ${f.join(' ')}`);
    if (/\bmocha\b/.test(script)) return npm('mocha', (f) => `npx mocha ${f.join(' ')}`);
    if (/\bplaywright test\b/.test(script)) return npm('playwright', (f) => `npx playwright test ${f.join(' ')}`);
    if (script && !/no test specified/.test(script)) return npm('npm test', null);
  }
  if (files.some((f) => /(^|\/)(conftest\.py|pytest\.ini)$/.test(f) || /(^|\/)test_[^/]*\.py$|_test\.py$/.test(f))) {
    return { name: 'pytest', whole: 'python -m pytest', make: (f) => `python -m pytest ${f.join(' ')}` };
  }
  if (files.includes('go.mod')) {
    return {
      name: 'go test',
      whole: 'go test ./...',
      make: (f) => `go test ${[...new Set(f.map((x) => `./${posix.dirname(x.replace(/"/g, ''))}`))].join(' ')}`,
    };
  }
  if (files.includes('Cargo.toml')) return { name: 'cargo test', whole: 'cargo test', make: null };
  if (files.some((f) => /_spec\.rb$/.test(f))) {
    return { name: 'rspec', whole: 'bundle exec rspec', make: (f) => `bundle exec rspec ${f.join(' ')}` };
  }
  return null;
}

/** Which tests prove this change best, and the command that runs just those. */
export function suggestTests(root, ch) {
  const files = listFiles(root, ch.headSha);
  const tests = new Set(files.filter(isRunnableTest));
  const picks = new Map();
  const add = (file, kind, why) => {
    const p = picks.get(file) ?? { file, score: 0, why: [] };
    if (!p.why.includes(why)) {
      p.why.push(why);
      p.score += WEIGHT[kind];
    }
    picks.set(file, p);
  };

  for (const f of ch.files) if (f.status !== 'D' && tests.has(f.path)) add(f.path, 'changed', 'changed in this PR');

  for (const s of ch.files.filter((f) => f.status !== 'D' && !isTestFile(f.path) && SOURCE.test(f.path))) {
    const stem = posix.basename(s.path).replace(/\.[^.]+$/, '');
    if (stem.length < 3 || GENERIC.has(stem.toLowerCase())) continue;
    for (const t of tests) {
      if (posix.basename(t).toLowerCase().includes(stem.toLowerCase())) add(t, 'named', `named like ${s.path}`);
    }
    const hits = git(root, ['grep', '-l', '-I', '-w', '-F', '-e', stem, ch.headSha, '--'], { allowFail: true });
    for (const line of hits.out.split('\n')) {
      const p = line.slice(ch.headSha.length + 1).trim();
      if (tests.has(p)) add(p, 'uses', `uses ${s.path}`);
    }
  }

  const ranked = [...picks.values()].sort((a, b) => b.score - a.score || a.file.localeCompare(b.file));
  const chosen = ranked.slice(0, 8);
  const runner = detectRunner(root, files);
  let command = runner?.whole ?? null;
  if (runner?.make && chosen.length) command = runner.make(chosen.map((t) => quote(t.file)));
  return {
    tests: chosen.map((t) => ({ file: t.file, why: t.why.join('; ') })),
    more: Math.max(0, ranked.length - chosen.length),
    command,
    whole: runner?.whole ?? null,
    runner: runner?.name ?? null,
  };
}

/** If the PR changes how pages look, which pages to photograph. */
export function suggestPages(root, ch) {
  const ui = ch.files.filter((f) => f.status !== 'D' && /\.(html?|css|scss|sass|less|jsx|tsx|vue|svelte)$/i.test(f.path));
  if (!ui.length) return null;
  const pages = new Set(ui.filter((f) => /\.html?$/i.test(f.path)).map((f) => f.path));
  if (!pages.size) {
    const all = new Set(listFiles(root, ch.headSha));
    for (const f of ui) {
      for (let d = posix.dirname(f.path); ; d = posix.dirname(d)) {
        const candidate = d === '.' ? 'index.html' : `${d}/index.html`;
        if (all.has(candidate)) {
          pages.add(candidate);
          break;
        }
        if (d === '.' || d === '/') break;
      }
    }
  }
  let serve = null;
  const pkgFile = join(root, 'package.json');
  if (existsSync(pkgFile)) {
    try {
      const scripts = JSON.parse(readFileSync(pkgFile, 'utf8')).scripts ?? {};
      const dev = scripts.dev ?? scripts.start ?? '';
      const port = /\bvite\b/.test(dev) ? 5173 : /\bastro\b/.test(dev) ? 4321 : /\b(next|react-scripts|nuxt|remix)\b/.test(dev) ? 3000 : null;
      if (port) serve = { command: `npm run ${scripts.dev ? 'dev' : 'start'}`, port };
    } catch {}
  }
  return { changed: ui.map((f) => f.path), pages: [...pages].slice(0, 5), serve };
}
