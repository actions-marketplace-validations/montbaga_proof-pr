import { existsSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { git, listFiles, isTestFile } from './git.mjs';
import { phpProject } from './packages.mjs';

// Files that are tests you can run (not helpers or fixtures that live next to them).
const RUNNABLE = /\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)test_[^/]*\.py$|_test\.(go|py)$|_spec\.rb$|Tests?\.(java|cs|kt)$|Test\.php$/;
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
    const nodeTest = /(?:^|[&|;]\s*)([^&|;]*?\bnode\b[^&|;]*?--test)\b/.exec(script);
    if (nodeTest) {
      const cmd = nodeTest[1].trim().replace(/\s+/g, ' ');
      return npm('node --test', (f) => `${cmd} ${f.join(' ')}`);
    }
    if (/\btsx\b[^&|;]*--test\b/.test(script)) return npm('tsx --test', (f) => `npx tsx --test ${f.join(' ')}`);
    if (/\bvitest\b/.test(script)) return npm('vitest', (f) => `npx vitest run ${f.join(' ')}`);
    if (/\bjest\b/.test(script)) return npm('jest', (f) => `npx jest ${f.join(' ')}`);
    if (/\bmocha\b/.test(script)) return npm('mocha', (f) => `npx mocha ${f.join(' ')}`);
    if (/\bplaywright test\b/.test(script)) return npm('playwright', (f) => `npx playwright test ${f.join(' ')}`);
    if (script && !/no test specified/.test(script)) return npm('npm test', null);
  }
  // PHP with Composer. "php ..." works in sh and in the Windows command prompt, where vendor/bin/... would not.
  const php = phpProject(root);
  if (php && (php.phpunit || php.pest)) {
    const cmd = php.laravel ? 'php artisan test' : php.pest ? 'php vendor/bin/pest' : 'php vendor/bin/phpunit';
    return { name: cmd, whole: cmd, make: (f) => `${cmd} ${f.join(' ')}` };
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
  const subset = Boolean(runner?.make && chosen.length);
  const command = subset ? runner.make(chosen.map((t) => quote(t.file))) : (runner?.whole ?? null);
  return {
    tests: chosen.map((t) => ({ file: t.file, why: t.why.join('; ') })),
    more: Math.max(0, ranked.length - chosen.length),
    command,
    subset,
    whole: runner?.whole ?? null,
    runner: runner?.name ?? null,
  };
}

const PAGE = /\.html?$/i;
const STYLE_OR_COMPONENT = /\.(css|scss|sass|less|jsx|tsx|vue|svelte)$/i;
const ASSET = /\.(css|scss|sass|less|m?js|jsx|tsx?|vue|svelte)$/i;
const NOT_A_PAGE = /(^|\/)(node_modules|\.claude|dist|build|out|vendor|coverage)\//;

/**
 * Which pages a change can make look different: pages it edits, and every page that loads a changed file
 * (a page naming styles.css, app.js, ...). One changed stylesheet used by 100 pages finds all 100. Test files
 * and code no page loads do not count. Null when no page can look different.
 */
export function suggestPages(root, ch) {
  const live = ch.files.filter((f) => f.status !== 'D' && !isTestFile(f.path) && !NOT_A_PAGE.test(f.path));
  const changedPages = live.filter((f) => PAGE.test(f.path)).map((f) => f.path);
  const assets = live.filter((f) => ASSET.test(f.path)).map((f) => f.path);
  if (!changedPages.length && !assets.length) return null;
  const pages = new Set(changedPages);

  // Pages that load a changed file, found by its name. A stylesheet written as .scss is loaded as .css, and a
  // .ts or .jsx file as .js.
  const names = new Set();
  for (const a of assets) {
    const name = posix.basename(a);
    const stem = name.replace(/\.[^.]+$/, '');
    names.add(name);
    if (/\.(scss|sass|less)$/i.test(name)) names.add(`${stem}.css`);
    if (/\.(tsx?|jsx|mjs)$/i.test(name)) names.add(`${stem}.js`);
  }
  if (names.size) {
    const r = git(root, ['grep', '-l', '-F', ...[...names].flatMap((n) => ['-e', n]), ch.headSha, '--', '*.html', '*.htm'], { allowFail: true });
    for (const line of r.code === 0 ? r.out.split('\n') : []) {
      const p = line.slice(ch.headSha.length + 1).trim();
      if (p && !NOT_A_PAGE.test(p)) pages.add(p);
    }
  }

  // Styles or components that no page names (a bundled app): the nearest index.html above them.
  const unnamed = assets.filter((a) => STYLE_OR_COMPONENT.test(a));
  if (!pages.size && unnamed.length) {
    const all = new Set(listFiles(root, ch.headSha));
    for (const a of unnamed) {
      for (let d = posix.dirname(a); ; d = posix.dirname(d)) {
        const candidate = d === '.' ? 'index.html' : `${d}/index.html`;
        if (all.has(candidate)) {
          pages.add(candidate);
          break;
        }
        if (d === '.' || d === '/') break;
      }
    }
  }
  if (!pages.size && !unnamed.length) return null;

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
  const list = [...pages].sort();
  return { changed: [...changedPages, ...assets], pages: list, total: list.length, serve };
}

// "auto" photographs every page a change can make look different, up to MAX_AUTO_PAGES. Phone-size pictures
// too when there are no more than PHONE_UP_TO pages, so a change to 100 pages still finishes in a few minutes.
export const MAX_AUTO_PAGES = 100;
export const PHONE_UP_TO = 10;

/**
 * What to photograph for this change. setting: the "shots" setting.
 * - a list: exactly those pages;  - false: nothing;
 * - "auto": the pages this change can make look different (see suggestPages). Nothing when no page can, so a
 *   site with thousands of pages is still quick.
 */
export function shotPlan(setting, root, ch) {
  if (setting === false) return { list: [], off: true };
  if (setting !== 'auto') return { list: [].concat(setting ?? []) };
  const s = suggestPages(root, ch);
  if (!s?.pages.length) return { list: [], noPage: true };
  if (s.serve) return { list: [], serve: s.serve };
  const pages = s.pages.slice(0, MAX_AUTO_PAGES);
  return { list: [{ page: pages, phone: pages.length <= PHONE_UP_TO }], more: s.total - pages.length };
}

/** Does the project have web pages? Then setup-ci turns automatic screenshots on. */
export function hasWebPages(files) {
  return files.some((f) => PAGE.test(f) && !NOT_A_PAGE.test(f));
}
