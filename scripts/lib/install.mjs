import { existsSync, readFileSync, rmSync, cpSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ITEMS = ['SKILL.md', 'README.md', 'LICENSE.md', 'package.json', 'scripts', 'templates'];

/** Where Claude Code looks for personal skills: ~/.claude/skills/proof-pr. */
export const skillHome = (home = homedir()) => join(home, '.claude', 'skills', 'proof-pr');

const isProofPr = (dir) => {
  try {
    return /^name:\s*proof-pr\s*$/m.test(readFileSync(join(dir, 'SKILL.md'), 'utf8'));
  } catch {
    return false;
  }
};

/** Copy proof-pr into the skills folder, so /proof-pr works in Claude Code. Replaces an older proof-pr only. */
export function installSkill({ dest = skillHome(), source = SOURCE } = {}) {
  if (existsSync(dest)) {
    if (!isProofPr(dest)) throw new Error(`${dest} exists but is not proof-pr. Nothing was changed.`);
    if (resolve(dest) === resolve(source)) return { dest, same: true };
    rmSync(dest, { recursive: true, force: true });
  }
  mkdirSync(dest, { recursive: true });
  for (const item of ITEMS) {
    if (existsSync(join(source, item))) cpSync(join(source, item), join(dest, item), { recursive: true });
  }
  return { dest, same: false };
}

/** Remove proof-pr from the skills folder. Projects set up with setup-ci keep their own copy. */
export function uninstallSkill({ dest = skillHome() } = {}) {
  if (!existsSync(dest)) return { dest, removed: false };
  if (!isProofPr(dest)) throw new Error(`${dest} is not proof-pr. Nothing was removed.`);
  rmSync(dest, { recursive: true, force: true });
  return { dest, removed: true };
}
