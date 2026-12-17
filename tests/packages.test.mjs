import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { nodeInstall, phpProject, phpSetup } from '../scripts/lib/packages.mjs';
import { detectRunner } from '../scripts/lib/suggest.mjs';
import { setupCi } from '../scripts/lib/setup.mjs';

/** A git project with these files, committed. */
function project(files) {
  const dir = mkdtempSync(join(tmpdir(), 'proof-pr-pkg-'));
  const g = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' });
  g('init', '-q', '-b', 'main');
  g('config', 'user.email', 'test@example.com');
  g('config', 'user.name', 'Test');
  g('config', 'commit.gpgsign', 'false');
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    writeFileSync(join(dir, f), text);
  }
  g('add', '-A');
  g('commit', '-q', '-m', 'start');
  return { dir, read: (f) => readFileSync(join(dir, f), 'utf8'), cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}
const pkg = (extra = {}) => JSON.stringify({ devDependencies: { vitest: '^3.0.0' }, ...extra });
const install = (files) => {
  const p = project(files);
  try {
    return nodeInstall(p.dir);
  } finally {
    p.cleanup();
  }
};

test('packages are installed with the tool the lock file belongs to, and package-lock.json keeps "npm ci"', () => {
  assert.equal(install({ 'package.json': pkg(), 'package-lock.json': '{}' }).command, 'npm ci');
  assert.equal(install({ 'package.json': pkg(), 'npm-shrinkwrap.json': '{}' }).command, 'npm ci');
  assert.equal(install({ 'package.json': pkg({ packageManager: 'pnpm@9.15.0' }), 'package-lock.json': '{}' }).command, 'npm ci', 'a lock file decides, not the field');
  assert.equal(install({ 'package.json': JSON.stringify({ scripts: { test: 'node --test' } }) }), null, 'no packages, nothing to install');
  assert.equal(install({ 'README.md': 'x' }), null);

  // pnpm: the version from "packageManager", else the one that writes this lock file. --force: Corepack's shortcuts may be there.
  assert.equal(
    install({ 'package.json': pkg({ packageManager: 'pnpm@9.15.0+sha512.abc' }), 'pnpm-lock.yaml': "lockfileVersion: '9.0'\n" }).command,
    'npm install -g --force --no-audit --no-fund pnpm@9.15.0 && pnpm install --frozen-lockfile',
  );
  assert.equal(install({ 'package.json': pkg(), 'pnpm-lock.yaml': "lockfileVersion: '9.0'\n" }).copy, 'pnpm install --frozen-lockfile', 'one more copy needs only the install');
  assert.match(install({ 'package.json': pkg(), 'pnpm-lock.yaml': "lockfileVersion: '6.0'\n" }).command, / pnpm@8 && /);
  assert.match(install({ 'package.json': pkg(), 'pnpm-lock.yaml': 'lockfileVersion: 5.4\n' }).command, / pnpm@7 && /);

  // Yarn 1 is often there already; Yarn 2 and newer come through Corepack.
  const classic = install({ 'package.json': pkg(), 'yarn.lock': '# yarn lockfile v1\n' });
  assert.equal(classic.command, '(command -v yarn > /dev/null || npm install -g --force --no-audit --no-fund yarn) && yarn install --frozen-lockfile');
  const berry = install({ 'package.json': pkg({ packageManager: 'yarn@4.5.0' }), 'yarn.lock': '__metadata:\n  version: 8\n', '.yarnrc.yml': 'nodeLinker: node-modules\n' });
  assert.deepEqual([berry.command, berry.pnp], ['corepack enable && yarn install --immutable', false]);
  assert.equal(install({ 'package.json': pkg(), 'yarn.lock': '__metadata:\n  version: 8\n' }).pnp, true, "Yarn's default is Plug'n'Play");

  assert.equal(install({ 'package.json': pkg(), 'bun.lock': '{}' }).command, 'npm install -g --force --no-audit --no-fund bun@latest && bun install --frozen-lockfile');
  assert.equal(install({ 'package.json': pkg(), 'bun.lockb': 'x' }).tool, 'bun');

  // No lock file: "npm ci" would stop with an error.
  assert.equal(install({ 'package.json': pkg() }).command, 'npm install --no-audit --no-fund');
  assert.equal(install({ 'package.json': pkg({ packageManager: 'pnpm@10.2.0' }) }).command, 'npm install -g --force --no-audit --no-fund pnpm@10.2.0 && pnpm install');
});

test('PHP: Laravel runs "php artisan test", other projects Pest or PHPUnit, and each copy gets its own Composer packages', () => {
  const laravel = project({
    'composer.json': JSON.stringify({ require: { 'laravel/framework': '^13.0' }, 'require-dev': { 'phpunit/phpunit': '^12.5' } }),
    artisan: '#!/usr/bin/env php\n',
    '.env.example': 'APP_KEY=\n',
    'tests/Unit/MathTest.php': '<?php\n',
  });
  const pest = project({ 'composer.json': JSON.stringify({ 'require-dev': { 'pestphp/pest': '^4.0' } }), 'tests/Unit/MathTest.php': '<?php\n' });
  const plain = project({ 'composer.json': JSON.stringify({}), 'phpunit.xml.dist': '<phpunit/>', 'tests/MathTest.php': '<?php\n' });
  const untested = project({ 'composer.json': JSON.stringify({ require: { php: '^8.2' } }) });
  try {
    const run = (p) => detectRunner(p.dir, []);
    assert.equal(run(laravel).whole, 'php artisan test');
    assert.equal(run(laravel).make(['tests/Unit/MathTest.php', 'tests/Unit/CartTest.php']), 'php artisan test tests/Unit/MathTest.php tests/Unit/CartTest.php');
    assert.equal(run(pest).whole, 'php vendor/bin/pest');
    assert.equal(run(plain).whole, 'php vendor/bin/phpunit');
    assert.equal(run(untested), null);

    assert.equal(
      phpSetup(phpProject(laravel.dir)),
      `composer install --no-interaction --prefer-dist --no-progress && php -r "file_exists('.env') || copy('.env.example', '.env');" && php artisan key:generate --force`,
    );
    assert.equal(phpSetup(phpProject(plain.dir)), 'composer install --no-interaction --prefer-dist --no-progress');
  } finally {
    for (const p of [laravel, pest, plain, untested]) p.cleanup();
  }
});

test('setup-ci for a Laravel app: PHP in the container, Composer per copy of the code, and no shared vendor folder', () => {
  const files = {
    'composer.json': JSON.stringify({ require: { 'laravel/framework': '^13.0' }, 'require-dev': { 'phpunit/phpunit': '^12.5' } }),
    artisan: '#!/usr/bin/env php\n',
    '.env.example': 'APP_KEY=\n',
    'tests/Feature/ExampleTest.php': '<?php\n',
    'package.json': JSON.stringify({ scripts: { dev: 'vite' }, devDependencies: { vite: '^7.0.0' } }),
    'package-lock.json': '{}',
  };
  for (const platform of ['gitea', 'gitlab', 'bitbucket', 'github', 'azure']) {
    const p = project(files);
    try {
      const r = setupCi(p.dir, { platform, env: {} });
      const cfg = JSON.parse(p.read('.proof-pr.json'));
      assert.equal(cfg.test, 'auto', platform);
      assert.match(cfg.setup, /^composer install .* && php artisan key:generate --force$/, platform);
      assert.deepEqual(cfg.link, ['node_modules'], `${platform}: vendor is never shared between the copies`);
      const pipeline = r.written.filter((w) => /\.ya?ml$/.test(w)).map((w) => p.read(w)).join('\n');
      assert.match(pipeline, /npm ci/, platform);
      if (['github', 'azure'].includes(platform)) {
        // GitHub's and Microsoft's Ubuntu machines come with PHP and Composer.
        assert.doesNotMatch(pipeline, /apt-get|trixie/, platform);
      } else {
        assert.match(pipeline, /node:22-trixie/, platform);
        assert.doesNotMatch(pipeline, /node:22-bookworm/, platform);
        assert.match(pipeline, /apt-get install .* php-cli .* composer > \/dev\/null/, platform);
      }
    } finally {
      p.cleanup();
    }
  }

  // A setup the team wrote stays.
  const own = project({ ...files, '.proof-pr.json': JSON.stringify({ setup: 'make prepare' }) });
  try {
    setupCi(own.dir, { platform: 'gitea', env: {} });
    assert.equal(JSON.parse(own.read('.proof-pr.json')).setup, 'make prepare');
  } finally {
    own.cleanup();
  }
});

test("setup-ci uses the project's install tool on every platform, and warns about Yarn Plug'n'Play", () => {
  for (const platform of ['github', 'gitlab', 'azure', 'gitea', 'bitbucket']) {
    const p = project({ 'package.json': pkg({ scripts: { test: 'vitest' } }), 'pnpm-lock.yaml': "lockfileVersion: '9.0'\n", 'a.test.js': 'x' });
    try {
      const r = setupCi(p.dir, { platform, env: {} });
      const pipeline = r.written.filter((w) => /\.ya?ml$/.test(w)).map((w) => p.read(w)).join('\n');
      assert.match(pipeline, /pnpm@9 && pnpm install --frozen-lockfile/, platform);
      assert.doesNotMatch(pipeline, /npm ci|trixie/, platform);
    } finally {
      p.cleanup();
    }
  }
  const pnp = project({ 'package.json': pkg({ packageManager: 'yarn@4.5.0', scripts: { test: 'vitest' } }), 'yarn.lock': '__metadata:\n  version: 8\n' });
  try {
    const r = setupCi(pnp.dir, { platform: 'github', env: {} });
    assert.ok(r.warnings.some((w) => /Plug'n'Play/.test(w)));
    assert.equal(JSON.parse(pnp.read('.proof-pr.json')).link, undefined, 'there is no node_modules folder to share');
  } finally {
    pnp.cleanup();
  }
});
