import { spawnSync } from 'node:child_process';
import { AI_KEY_NAMES } from './ai-services.mjs';

const BIG = 256 * 1024 * 1024;

/** Logins that code being tested, or the AI, must never see. */
export const SECRET_ENV = [
  'GH_TOKEN',
  'GITHUB_TOKEN',
  'ACTIONS_RUNTIME_TOKEN',
  'ACTIONS_ID_TOKEN_REQUEST_TOKEN',
  'CI_JOB_TOKEN',
  'PROOF_PR_GITLAB_TOKEN',
  'GITLAB_TOKEN',
  'GL_TOKEN',
  'SYSTEM_ACCESSTOKEN',
  'PROOF_PR_AZURE_TOKEN',
  'AZURE_DEVOPS_EXT_PAT',
];

/** AI keys, from every known service: the AI step needs them, the code being tested never does. */
export const AI_KEY_ENV = AI_KEY_NAMES;

/** Run a program directly (no shell). Returns { code, out, err }. */
export function run(cmd, args, { cwd, input, env, raw = false } = {}) {
  const r = spawnSync(cmd, args, {
    cwd,
    input,
    env,
    maxBuffer: BIG,
    windowsHide: true,
    encoding: raw ? 'buffer' : 'utf8',
  });
  if (r.error) throw r.error;
  return { code: r.status, out: r.stdout, err: raw ? r.stderr.toString('utf8') : r.stderr };
}

/** Run a command line through the system shell, the way a person would type it. */
export function runShell(command, { cwd, timeoutMs }) {
  const env = { ...process.env };
  // If a test runner started proof-pr, its settings must not leak into the user's own tests.
  delete env.NODE_TEST_CONTEXT;
  // The code being tested never gets a GitHub or GitLab login, or the AI key, even in a pipeline.
  for (const k of [...SECRET_ENV, ...AI_KEY_ENV]) delete env[k];
  const start = Date.now();
  const r = spawnSync(command, {
    cwd,
    env,
    shell: true,
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: BIG,
    windowsHide: true,
  });
  const ms = Date.now() - start;
  const timedOut = r.error?.code === 'ETIMEDOUT';
  if (r.error && !timedOut) throw r.error;
  return { code: r.status, timedOut, ms, output: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}
