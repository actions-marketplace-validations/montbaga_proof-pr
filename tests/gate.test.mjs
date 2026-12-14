import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gate } from '../scripts/lib/gate.mjs';

function setup(event, { permission = 'write', headRepo = 'acme/widgets', hasAi = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'proof-pr-gate-'));
  writeFileSync(join(dir, 'event.json'), JSON.stringify({ repository: { full_name: 'acme/widgets' }, ...event }));
  const calls = [];
  const replies = [];
  const api = async (method, path, body) => {
    calls.push(`${method} ${path}`);
    if (path.startsWith('/repos/acme/widgets/collaborators/')) return { permission, role_name: permission };
    if (path === '/repos/acme/widgets/pulls/7') return { number: 7, head: { sha: 'abc123', repo: { full_name: headRepo } }, base: { ref: 'main' } };
    if (path.endsWith('/reactions')) return {};
    if (path === '/repos/acme/widgets/issues/7/comments') {
      replies.push(body.body);
      return {};
    }
    throw new Error(`unexpected call ${method} ${path}`);
  };
  const env = {
    GITHUB_EVENT_PATH: join(dir, 'event.json'),
    GITHUB_OUTPUT: join(dir, 'output.txt'),
    GITHUB_REPOSITORY: 'acme/widgets',
    HAS_AI_KEY: String(hasAi),
  };
  return { env, api, calls, replies, output: () => readFileSync(env.GITHUB_OUTPUT, 'utf8'), cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

const comment = (body, user = 'alice') => ({
  issue: { number: 7, pull_request: { url: 'x' } },
  comment: { id: 123, body, user: { login: user }, author_association: 'CONTRIBUTOR' },
});

test('a push to a PR runs the checks, and lets the checks decide about the AI note ("auto")', async () => {
  const s = setup({ pull_request: { number: 7, head: { sha: 'abc123' }, base: { ref: 'main' } } });
  try {
    const r = await gate({ env: s.env, api: s.api });
    assert.deepEqual([r.run, r.ai, r.note, r.pr, r.sha, r.base], ['true', 'false', 'auto', 7, 'abc123', 'main']);
    assert.equal(s.calls.length, 0);
    assert.match(s.output(), /^run=true\nai=false\nnote=auto\npr=7\nsha=abc123\nbase=main\n/);
    assert.equal(r.ai, 'false', 'older workflows read "ai" as "someone asked", so a push never sets it');
  } finally {
    s.cleanup();
  }
});

test('a PR marked ready for review runs too; without an AI key there is no AI step at all', async () => {
  const s = setup({ action: 'ready_for_review', pull_request: { number: 7, head: { sha: 'abc123' }, base: { ref: 'main' } } });
  try {
    const r = await gate({ env: s.env, api: s.api });
    assert.equal(r.note, 'auto');
    assert.match(r.why, /marked ready for review/);
  } finally {
    s.cleanup();
  }
  const n = setup({ pull_request: { number: 7, head: { sha: 'abc123' }, base: { ref: 'main' } } }, { hasAi: false });
  try {
    assert.equal((await gate({ env: n.env, api: n.api })).note, 'skip');
  } finally {
    n.cleanup();
  }
});

test('"/proof-pr" from a team member runs the checks and the AI note, and marks the comment as seen', async () => {
  const s = setup(comment('/proof-pr'));
  try {
    const r = await gate({ env: s.env, api: s.api });
    assert.deepEqual([r.run, r.ai, r.note, r.sha, r.base], ['true', 'true', 'request', 'abc123', 'main']);
    assert.ok(s.calls.includes('POST /repos/acme/widgets/issues/comments/123/reactions'));
    assert.deepEqual(s.replies, []);
  } finally {
    s.cleanup();
  }
});

test('"/proof-pr refresh" runs the checks only', async () => {
  const s = setup(comment('/proof-pr refresh'));
  try {
    const r = await gate({ env: s.env, api: s.api });
    assert.deepEqual([r.run, r.ai, r.note], ['true', 'false', 'skip']);
  } finally {
    s.cleanup();
  }
});

test('without an AI key, "/proof-pr" refreshes the checks and says the AI note is off', async () => {
  const s = setup(comment('/proof-pr'), { hasAi: false });
  try {
    const r = await gate({ env: s.env, api: s.api });
    assert.deepEqual([r.run, r.ai, r.note], ['true', 'false', 'skip']);
    assert.match(s.replies[0], /AI note is turned off .*PROOF_PR_AI_KEY/);
  } finally {
    s.cleanup();
  }
});

test('someone without write access cannot start it, and gets no reply', async () => {
  const s = setup(comment('/proof-pr', 'stranger'), { permission: 'read' });
  try {
    const r = await gate({ env: s.env, api: s.api });
    assert.equal(r.run, 'false');
    assert.match(r.why, /stranger does not have write access/);
    assert.deepEqual(s.calls, ['GET /repos/acme/widgets/collaborators/stranger/permission']);
  } finally {
    s.cleanup();
  }
});

test('a comment on a PR from a fork is refused, because its code would run with this repo\'s secrets', async () => {
  const s = setup(comment('/proof-pr'), { headRepo: 'stranger/widgets' });
  try {
    const r = await gate({ env: s.env, api: s.api });
    assert.equal(r.run, 'false');
    assert.match(s.replies[0], /forks/);
  } finally {
    s.cleanup();
  }
});

test('other comments are ignored', async () => {
  const s = setup(comment('looks good, but /proof-pr later'));
  try {
    assert.equal((await gate({ env: s.env, api: s.api })).run, 'false');
    assert.equal(s.calls.length, 0);
  } finally {
    s.cleanup();
  }
});
