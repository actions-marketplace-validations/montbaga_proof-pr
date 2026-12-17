import test from 'node:test';
import assert from 'node:assert/strict';
import { suggestTests, suggestPages, detectRunner, isRunnableTest, shotPlan, nextRoute, devServer, laravelRoutes, MAX_AUTO_PAGES } from '../scripts/lib/suggest.mjs';
import { changeSet } from '../scripts/lib/git.mjs';
import { gatherInfo, formatInfo } from '../scripts/lib/info.mjs';
import { makeRepo } from './helpers.mjs';

test('which files count as runnable tests', () => {
  assert.ok(isRunnableTest('tests/math.test.mjs'));
  assert.ok(isRunnableTest('src/a.spec.ts'));
  assert.ok(isRunnableTest('tests/test_api.py'));
  assert.ok(isRunnableTest('pkg/store_test.go'));
  assert.ok(!isRunnableTest('tests/helpers.mjs'));
  assert.ok(!isRunnableTest('tests/fixtures/data.json'));
});

test('suggests the changed test, plus older tests that use the changed file, with the right command', () => {
  const r = makeRepo();
  try {
    r.g('checkout', '-q', 'main');
    r.write('package.json', JSON.stringify({ scripts: { test: 'node --test "tests/*.test.mjs"' } }));
    r.write(
      'tests/sum.test.mjs',
      "import test from 'node:test';\nimport { addNumbers } from '../math.mjs';\ntest('x', () => addNumbers(1, 1));\n",
    );
    r.commit('older test');
    r.g('checkout', '-q', 'fix');
    r.g('merge', '-q', '--no-edit', 'main');
    const s = suggestTests(r.dir, changeSet(r.dir, 'main'));
    assert.equal(s.runner, 'node --test');
    assert.deepEqual(
      s.tests.map((t) => [t.file, t.why]),
      [
        ['tests/math.test.mjs', 'changed in this PR; named like math.mjs; uses math.mjs'],
        ['tests/sum.test.mjs', 'uses math.mjs'],
      ],
    );
    assert.equal(s.command, 'node --test tests/math.test.mjs tests/sum.test.mjs');
    assert.equal(s.whole, 'npm test');
    assert.match(formatInfo(gatherInfo(r.dir, { base: 'main' })), /prove --test "node --test tests\/math\.test\.mjs tests\/sum\.test\.mjs"/);
  } finally {
    r.cleanup();
  }
});

test('a style change suggests screenshots of the page that uses it', () => {
  const r = makeRepo();
  try {
    r.g('checkout', '-q', 'main');
    r.write('site/index.html', '<link rel="stylesheet" href="css/look.css">\n');
    r.write('site/css/look.css', 'h1 { color: black }\n');
    r.commit('site');
    r.g('checkout', '-q', 'fix');
    r.g('merge', '-q', '--no-edit', 'main');
    r.write('site/css/look.css', 'h1 { color: red }\n');
    r.commit('red');
    const p = suggestPages(r.dir, changeSet(r.dir, 'main'));
    assert.deepEqual(p.pages, ['site/index.html']);
    assert.equal(p.serve, null);
  } finally {
    r.cleanup();
  }
});

/** A site of `count` pages; the ones in `using` load shared.css (or shared.js). Returns the repo, on branch fix. */
function site(count, using, change) {
  const r = makeRepo();
  r.g('checkout', '-q', 'main');
  for (let i = 1; i <= count; i++) {
    const link = using.includes(i) ? '<link rel="stylesheet" href="../css/shared.css"><script src="../js/shared.js"></script>' : '';
    r.write(`site/pages/p${String(i).padStart(3, '0')}.html`, `<!doctype html>${link}<h1>Page ${i}</h1>\n`);
  }
  r.write('site/css/shared.scss', 'h1 { color: black }\n');
  r.write('site/js/shared.ts', 'export const x = 1;\n');
  r.write('server/api.js', 'export const api = 1;\n');
  r.commit('site');
  r.g('checkout', '-q', 'fix');
  r.g('merge', '-q', '--no-edit', 'main');
  change(r);
  r.commit('change');
  return r;
}

test('one changed stylesheet finds every page that loads it, and only those, however many', () => {
  const using = [2, 5, 7, 11, 12];
  const r = site(14, using, (x) => x.write('site/css/shared.scss', 'h1 { color: red }\n'));
  try {
    const p = suggestPages(r.dir, changeSet(r.dir, 'main'));
    assert.deepEqual(p.pages, using.map((i) => `site/pages/p${String(i).padStart(3, '0')}.html`), 'shared.scss is loaded as shared.css');
    assert.equal(p.total, 5);
  } finally {
    r.cleanup();
  }
  const js = site(6, [1, 3], (x) => x.write('site/js/shared.ts', 'export const x = 2;\n'));
  try {
    assert.deepEqual(suggestPages(js.dir, changeSet(js.dir, 'main')).pages, ['site/pages/p001.html', 'site/pages/p003.html'], 'shared.ts is loaded as shared.js');
  } finally {
    js.cleanup();
  }
});

test('code no page loads, and test files, need no screenshots', () => {
  const r = site(4, [1], (x) => x.write('server/api.js', 'export const api = 2;\n'));
  try {
    assert.equal(suggestPages(r.dir, changeSet(r.dir, 'main')), null);
    assert.deepEqual(shotPlan('auto', r.dir, changeSet(r.dir, 'main')), { list: [], noPage: true });
  } finally {
    r.cleanup();
  }
});

test('"auto" photographs every changed page up to 100, phone size too for up to 10 pages; a list or false is used as it is', () => {
  const few = site(12, [1, 2, 3], (x) => x.write('site/css/shared.scss', 'h1 { color: red }\n'));
  try {
    const plan = shotPlan('auto', few.dir, changeSet(few.dir, 'main'));
    assert.deepEqual(plan.list, [{ page: ['site/pages/p001.html', 'site/pages/p002.html', 'site/pages/p003.html'], phone: true }]);
    assert.equal(plan.more, 0);
    assert.deepEqual(shotPlan(false, few.dir, null), { list: [], off: true });
    assert.deepEqual(shotPlan([{ page: 'a.html' }], few.dir, null), { list: [{ page: 'a.html' }] });
  } finally {
    few.cleanup();
  }
  const all = Array.from({ length: 120 }, (_, i) => i + 1);
  const big = site(120, all, (x) => x.write('site/css/shared.scss', 'h1 { color: red }\n'));
  try {
    const plan = shotPlan('auto', big.dir, changeSet(big.dir, 'main'));
    assert.equal(plan.list[0].page.length, MAX_AUTO_PAGES);
    assert.equal(plan.list[0].phone, false, 'more than 10 pages: desktop only, so it stays quick');
    assert.equal(plan.more, 20);
  } finally {
    big.cleanup();
  }
});

test('Next.js files are turned into the address of the page they draw', () => {
  const cases = {
    'app/page.tsx': '/',
    'app/blog/page.tsx': '/blog',
    'src/app/(shop)/cart/page.jsx': '/cart',
    'app/@modal/login/page.tsx': '/login',
    'app/docs/page.mdx': '/docs',
    'pages/index.tsx': '/',
    'pages/about.tsx': '/about',
    'src/pages/blog/index.js': '/blog',
    'app/posts/[id]/page.tsx': null,
    'pages/posts/[slug].tsx': null,
    'pages/_app.tsx': null,
    'pages/api/hello.ts': null,
    'app/layout.tsx': null,
    'components/Nav.tsx': null,
  };
  for (const [file, route] of Object.entries(cases)) assert.equal(nextRoute(file), route, file);
});

test('an app with its own server is photographed on it: the pages the change draws, else the home page', () => {
  const app = (pkg, files, change) => {
    const r = makeRepo();
    r.g('checkout', '-q', 'main');
    r.write('package.json', JSON.stringify(pkg));
    for (const [f, text] of Object.entries(files)) r.write(f, text);
    r.commit('app');
    r.g('checkout', '-q', 'fix');
    r.g('merge', '-q', '--no-edit', 'main');
    change(r);
    r.commit('change');
    return r;
  };
  const next = { scripts: { dev: 'next dev' }, dependencies: { next: '^16.0.0' } };
  const nextFiles = { 'app/page.tsx': 'x', 'app/blog/page.tsx': 'x', 'components/Nav.tsx': 'x', 'lib/db.ts': 'x' };
  const plan = (r) => shotPlan('auto', r.dir, changeSet(r.dir, 'main'));
  const cases = [
    [next, nextFiles, (r) => (r.write('app/blog/page.tsx', 'y'), r.write('lib/db.ts', 'y')), ['/blog']],
    [next, nextFiles, (r) => (r.write('app/blog/page.tsx', 'y'), r.write('components/Nav.tsx', 'y')), ['/', '/blog'], 'a shared part shows on the home page'],
    [next, nextFiles, (r) => r.write('components/Nav.tsx', 'y'), ['/']],
    [{ scripts: { dev: 'vite' } }, { 'index.html': '<div id="root">', 'src/App.tsx': 'x' }, (r) => r.write('src/App.tsx', 'y'), ['/']],
    // A pages folder means addresses only in Next.js.
    [{ scripts: { dev: 'vite' } }, { 'index.html': '<div id="root">', 'src/pages/Home.tsx': 'x' }, (r) => r.write('src/pages/Home.tsx', 'y'), ['/']],
  ];
  for (const [pkg, files, change, pages] of cases) {
    const r = app(pkg, files, change);
    try {
      const port = pkg.scripts.dev === 'vite' ? 5173 : 3000;
      assert.deepEqual(plan(r), { list: [{ serve: 'npm run dev', port, page: pages, phone: true }], more: 0 });
    } finally {
      r.cleanup();
    }
  }
  // A linked node_modules becomes an install in each copy; the project's own setup still runs after it.
  const own = app(next, { ...nextFiles, 'package-lock.json': '{}' }, (r) => r.write('app/page.tsx', 'y'));
  try {
    const ch = changeSet(own.dir, 'main');
    const [shot] = shotPlan('auto', own.dir, ch, { link: ['node_modules', 'data'], setup: 'npx prisma generate' }).list;
    assert.deepEqual([shot.page, shot.link, shot.setup], [['/'], ['data'], 'npm ci && npx prisma generate']);
    assert.deepEqual(shotPlan('auto', own.dir, ch, { link: ['node_modules'], servers: false }).list, [], 'no server unless the project asked for "auto"');
    // Pages set by hand get the same, unless they say how to get the packages themselves.
    const byHand = [{ serve: 'npm run dev', port: 3000, page: '/shop' }, { serve: 'npm run dev', port: 3000, page: '/', setup: 'make' }, { page: 'a.html' }];
    assert.deepEqual(
      shotPlan(byHand, own.dir, ch, { link: ['node_modules'] }).list.map((s) => [s.link, s.setup]),
      [[[], 'npm ci'], [undefined, 'make'], [undefined, undefined]],
    );
  } finally {
    own.cleanup();
  }
  const data = app(next, nextFiles, (r) => r.write('lib/db.ts', 'y'));
  try {
    assert.deepEqual(plan(data), { list: [], noPage: true }, 'code no page draws');
  } finally {
    data.cleanup();
  }
  const remix = app({ scripts: { dev: 'remix vite:dev' } }, { 'app/root.tsx': 'x' }, (r) => r.write('app/root.tsx', 'y'));
  try {
    assert.equal(devServer(remix.dir).port, 5173, 'Remix runs on Vite');
  } finally {
    remix.cleanup();
  }
  // Laravel's "npm run dev" serves only styles and scripts; its pages come from PHP.
  const laravel = app({ scripts: { dev: 'vite' } }, { 'composer.json': '{}', 'resources/css/app.css': 'x' }, (r) => r.write('resources/css/app.css', 'y'));
  try {
    assert.equal(devServer(laravel.dir), null);
  } finally {
    laravel.cleanup();
  }
});

test("Laravel routes are read from routes/web.php: the page's address, its view or controller", () => {
  const web = [
    '<?php',
    'use App\\Http\\Controllers\\ShopController;',
    "Route::get('/', function () {",
    "    return view('welcome');",
    '});',
    "Route::view('/about', 'pages.about')->name('about');",
    "Route::get('shop', [ShopController::class, 'index']);",
    "Route::get('/legacy', 'Admin\\LegacyController@show');",
    "Route::get('/posts/{post}', fn () => view('post'));",
    "Route::post('/cart', fn () => view('cart'));",
    "Route::middleware('auth')->group(function () {",
    "    Route::get('/dashboard', fn () => view('dashboard'));",
    '});',
  ].join('\n');
  assert.deepEqual(laravelRoutes(web), [
    { uri: '/', view: 'welcome', controller: null },
    { uri: '/about', view: 'pages.about', controller: null },
    { uri: '/shop', view: null, controller: 'ShopController' },
    { uri: '/legacy', view: null, controller: 'LegacyController' },
    { uri: '/dashboard', view: 'dashboard', controller: null },
  ]);
});

test('a Laravel app is photographed on its own server: the pages a change draws, with each copy built and its database made', () => {
  const web = (extra = '') => `<?php\nRoute::get('/', function () {\n    return view('welcome');\n});\nRoute::view('/about', 'pages.about');\n${extra}`;
  const laravel = (change) => {
    const r = makeRepo();
    r.g('checkout', '-q', 'main');
    r.write('composer.json', JSON.stringify({ require: { 'laravel/framework': '^13.0' } }));
    r.write('artisan', '#!/usr/bin/env php\n');
    r.write('.env.example', 'APP_KEY=\n');
    r.write('package.json', JSON.stringify({ scripts: { build: 'vite build', dev: 'vite' }, devDependencies: { vite: '^7.0.0' } }));
    r.write('package-lock.json', '{}');
    r.write('routes/web.php', web());
    r.write('resources/views/welcome.blade.php', '<h1>Hi</h1>\n');
    r.write('resources/views/pages/about.blade.php', '<h1>About</h1>\n');
    r.write('resources/views/layouts/app.blade.php', '@yield("content")\n');
    r.write('app/Support/Cart.php', '<?php\n');
    r.commit('laravel');
    r.g('checkout', '-q', 'fix');
    r.g('merge', '-q', '--no-edit', 'main');
    change(r);
    r.commit('change');
    return r;
  };
  const plan = (r, opts = { link: ['node_modules'], setup: 'composer install' }) => shotPlan('auto', r.dir, changeSet(r.dir, 'main'), opts);
  const cases = [
    [(r) => r.write('resources/views/pages/about.blade.php', '<h1>About us</h1>\n'), ['/about']],
    [(r) => r.write('resources/views/layouts/app.blade.php', '<main>@yield("content")</main>\n'), ['/'], 'a layout shows on the home page'],
    [(r) => (r.write('routes/web.php', web("Route::view('/faq', 'faq');\n")), r.write('resources/views/faq.blade.php', 'Q\n')), ['/', '/faq'], 'a new page'],
  ];
  for (const [change, pages] of cases) {
    const r = laravel(change);
    try {
      const { list } = plan(r);
      assert.deepEqual(list[0].page, pages);
      assert.equal(list[0].serve, 'php artisan serve --host=127.0.0.1 --port=8000');
      assert.equal(list[0].port, 8000);
      assert.deepEqual(list[0].link, [], 'each copy builds with its own packages');
      assert.equal(list[0].setup, 'composer install && npm ci && npm run build && php artisan migrate --force --no-interaction');
    } finally {
      r.cleanup();
    }
  }
  // A lock file the pipeline's own install wrote is not in the copies, so "npm ci" would stop there.
  const unlocked = laravel((r) => (r.g('rm', '-q', 'package-lock.json'), r.write('resources/views/welcome.blade.php', '<h1>Hello</h1>\n')));
  try {
    unlocked.write('package-lock.json', '{}');
    assert.equal(plan(unlocked).list[0].setup, 'composer install && npm install --no-audit --no-fund && npm run build && php artisan migrate --force --no-interaction');
  } finally {
    unlocked.cleanup();
  }
  const hidden = laravel((r) => r.write('app/Support/Cart.php', '<?php // fixed\n'));
  try {
    assert.deepEqual(plan(hidden), { list: [], noPage: true }, 'code no page shows');
    assert.deepEqual(plan(hidden, { link: ['node_modules'], servers: false }), { list: [], noPage: true });
  } finally {
    hidden.cleanup();
  }
});

test('keeps node flags like --import tsx, and skips vendor html templates', () => {
  const r = makeRepo();
  try {
    r.g('checkout', '-q', 'main');
    r.write('package.json', JSON.stringify({ scripts: { test: 'node --import tsx --test "tests/*.test.mjs"' } }));
    r.write('vendor/pkg/template.html', '<script src="math.js"></script>\n');
    r.write('site/index.html', '<script src="math.js"></script>\n');
    r.commit('setup');
    r.g('checkout', '-q', 'fix');
    r.g('merge', '-q', '--no-edit', 'main');
    r.write('site/math.ts', 'export const x = 1;\n');
    r.commit('ts change');
    const runner = detectRunner(r.dir, ['tests/math.test.mjs']);
    assert.equal(runner.make(['tests/math.test.mjs']), 'node --import tsx --test tests/math.test.mjs');
    const s = suggestTests(r.dir, changeSet(r.dir, 'main'));
    assert.equal(s.subset, true);
    const pages = suggestPages(r.dir, changeSet(r.dir, 'main'));
    assert.deepEqual(pages.pages, ['site/index.html']);
  } finally {
    r.cleanup();
  }
});
