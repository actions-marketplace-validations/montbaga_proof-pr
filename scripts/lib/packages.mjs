import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (root, file) => {
  try {
    return readFileSync(join(root, file), 'utf8');
  } catch {
    return null;
  }
};
const readJson = (root, file) => {
  try {
    return JSON.parse(read(root, file));
  } catch {
    return null;
  }
};
const quiet = '--no-audit --no-fund';
// --force: Corepack may already have put its own pnpm and pnpx shortcuts there, and npm would stop at them.
const globally = `npm install -g --force ${quiet}`;

/** The tool named in package.json's "packageManager" field, like "pnpm@9.15.0+sha512...": { name, version }. */
function packageManager(pkg) {
  const m = /^(npm|pnpm|yarn|bun)@(\d[\w.-]*)/.exec(String(pkg?.packageManager ?? ''));
  return m ? { name: m[1], version: m[2] } : null;
}

/** pnpm's lock file says which pnpm wrote it. */
function pnpmFromLock(text) {
  const v = /^lockfileVersion:\s*['"]?(\d+)/m.exec(text ?? '')?.[1];
  return { 9: '9', 6: '8', 5: '7' }[v] ?? 'latest';
}

/** Yarn 2 and newer: lock file with __metadata. Plug'n'Play (no node_modules) unless .yarnrc.yml says otherwise. */
function yarnKind(root) {
  const lock = read(root, 'yarn.lock') ?? '';
  const rc = read(root, '.yarnrc.yml');
  const berry = /^__metadata:/m.test(lock) || rc !== null;
  const pnp = berry && !/^\s*nodeLinker:\s*['"]?(node-modules|pnpm)\b/m.test(rc ?? '');
  return { berry, pnp };
}

/**
 * How a pipeline installs a Node project's packages, with the tool its lock file belongs to. Null when package.json
 * has no packages. A project with package-lock.json keeps "npm ci".
 * Returns { tool, command, copy, pnp }: command is one shell line for the pipeline, copy only installs the packages
 * (for one more copy of the code, once the tool is there), and pnp is true for Yarn Plug'n'Play.
 * committed: the files git has, for a copy of the code. A lock file the pipeline's own install just wrote is not in it.
 */
export function nodeInstall(root, { committed } = {}) {
  const pkg = readJson(root, 'package.json');
  if (!pkg || !Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).length) return null;
  const has = (f) => (committed ? committed.has(f) : existsSync(join(root, f)));
  const field = packageManager(pkg);
  const pin = (name, fallback) => (field?.name === name ? `${name}@${field.version}` : `${name}@${fallback}`);
  const steps = (tool, ...lines) => ({ tool, command: lines.join(' && '), copy: lines.at(-1), pnp: false });

  if (has('package-lock.json') || has('npm-shrinkwrap.json')) return steps('npm', 'npm ci');
  if (has('pnpm-lock.yaml')) {
    return steps('pnpm', `${globally} ${pin('pnpm', pnpmFromLock(read(root, 'pnpm-lock.yaml')))}`, 'pnpm install --frozen-lockfile');
  }
  if (has('yarn.lock')) {
    const { berry, pnp } = yarnKind(root);
    if (berry) return { ...steps('yarn', 'corepack enable', 'yarn install --immutable'), pnp };
    return steps('yarn', `(command -v yarn > /dev/null || ${globally} yarn)`, 'yarn install --frozen-lockfile');
  }
  if (has('bun.lock') || has('bun.lockb')) return steps('bun', `${globally} ${pin('bun', 'latest')}`, 'bun install --frozen-lockfile');

  // No lock file: the tool package.json names, else npm. Without a lock file, "npm ci" would stop with an error.
  if (field?.name === 'pnpm') return steps('pnpm', `${globally} ${pin('pnpm', 'latest')}`, 'pnpm install');
  if (field?.name === 'yarn') return steps('yarn', 'corepack enable', 'yarn install');
  if (field?.name === 'bun') return steps('bun', `${globally} ${pin('bun', 'latest')}`, 'bun install');
  return steps('npm', `npm install ${quiet}`);
}

/** A PHP project with Composer: is it Laravel, and does it test with Pest or PHPUnit? Null when there is no composer.json. */
export function phpProject(root) {
  const composer = readJson(root, 'composer.json');
  if (!composer) return null;
  const all = { ...composer.require, ...composer['require-dev'] };
  const has = (f) => existsSync(join(root, f));
  return {
    laravel: has('artisan'),
    pest: 'pestphp/pest' in all,
    phpunit: 'phpunit/phpunit' in all || has('phpunit.xml') || has('phpunit.xml.dist'),
    envExample: has('.env.example'),
  };
}

/**
 * Prepares each copy of a PHP project (old and new) before its tests. Each copy gets its own vendor folder: a shared
 * one would make Composer's autoloader load the app's own classes from the wrong copy. A Laravel app also needs a
 * .env with a key. The commands work in sh and in the Windows command prompt.
 */
export function phpSetup(php) {
  const lines = ['composer install --no-interaction --prefer-dist --no-progress'];
  if (php.laravel && php.envExample) {
    lines.push(`php -r "file_exists('.env') || copy('.env.example', '.env');"`, 'php artisan key:generate --force');
  }
  return lines.join(' && ');
}

/** Debian packages for PHP and Composer in the pipeline's container (node:22-trixie has PHP 8.4). */
export const PHP_APT = 'php-cli php-mbstring php-xml php-curl php-zip php-sqlite3 php-intl php-bcmath unzip composer';
