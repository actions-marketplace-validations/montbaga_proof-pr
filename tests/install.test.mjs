import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { installSkill, uninstallSkill, skillHome } from '../scripts/lib/install.mjs';
import { setupCi } from '../scripts/lib/setup.mjs';
import { VERSION } from '../scripts/lib/version.mjs';
import { run } from '../scripts/lib/run.mjs';
import { makeRepo } from './helpers.mjs';

const TOOL_DIR = join(fileURLToPath(new URL('.', import.meta.url)), '..');

test('the copy setup-ci puts into a project runs on its own, as the pipeline runs it', () => {
  const r = makeRepo();
  try {
    r.g('remote', 'add', 'origin', 'https://github.com/acme/widgets.git');
    setupCi(r.dir, { env: {} });
    const cli = join(r.dir, '.claude', 'skills', 'proof-pr', 'scripts', 'proof-pr.mjs');
    for (const args of [['version'], ['--help']]) {
      const out = run(process.execPath, [cli, ...args], { cwd: r.dir });
      assert.equal(out.code, 0, `${args.join(' ')}: ${out.err}`);
    }
    assert.equal(run(process.execPath, [cli, 'version'], { cwd: r.dir }).out.trim(), VERSION);
  } finally {
    r.cleanup();
  }
});

test('the version in the code matches package.json', () => {
  assert.equal(VERSION, JSON.parse(readFileSync(join(TOOL_DIR, 'package.json'), 'utf8')).version);
});

test('install copies the skill for Claude Code, replaces an older proof-pr, and uninstall removes it', () => {
  const home = mkdtempSync(join(tmpdir(), 'proof-pr-home-'));
  try {
    const dest = skillHome(home);
    assert.equal(dest, join(home, '.claude', 'skills', 'proof-pr'));
    installSkill({ dest });
    for (const f of ['SKILL.md', 'LICENSE.md', 'package.json', 'scripts/proof-pr.mjs', 'scripts/lib/note.mjs', 'templates/note.md']) {
      assert.ok(existsSync(join(dest, f)), f);
    }
    writeFileSync(join(dest, 'old-file.txt'), 'from an older version');
    installSkill({ dest });
    assert.equal(existsSync(join(dest, 'old-file.txt')), false, 'an older proof-pr is replaced');

    assert.deepEqual(uninstallSkill({ dest }).removed, true);
    assert.equal(existsSync(dest), false);
    assert.deepEqual(uninstallSkill({ dest }).removed, false, 'nothing to remove is fine');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('install and uninstall never touch a folder that is not proof-pr', () => {
  const home = mkdtempSync(join(tmpdir(), 'proof-pr-home-'));
  try {
    const dest = skillHome(home);
    mkdirSync(dest, { recursive: true });
    writeFileSync(join(dest, 'SKILL.md'), '---\nname: something-else\n---\n');
    assert.throws(() => installSkill({ dest }), /is not proof-pr\. Nothing was changed/);
    assert.throws(() => uninstallSkill({ dest }), /is not proof-pr\. Nothing was removed/);
    assert.equal(readFileSync(join(dest, 'SKILL.md'), 'utf8'), '---\nname: something-else\n---\n');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
