import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { installSkill, uninstallSkill, skillHome } from '../scripts/lib/install.mjs';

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
