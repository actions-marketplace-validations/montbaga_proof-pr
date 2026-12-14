import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { postNote } from '../scripts/lib/post.mjs';
import { parseRemote, MARKER } from '../scripts/lib/github.mjs';
import { makeRepo, goodNote } from './helpers.mjs';

function fakeGitHub({ me = 'alice', headSha, comments = [] }) {
  const calls = [];
  const api = async (method, path, body) => {
    calls.push(`${method} ${path}`);
    if (path === '/user') return { login: me };
    if (path.startsWith('/repos/acme/widgets/pulls?')) return [{ number: 7, head: { sha: headSha } }];
    if (path === '/repos/acme/widgets/pulls/7') return { number: 7, head: { sha: headSha } };
    if (method === 'GET' && path.startsWith('/repos/acme/widgets/issues/7/comments')) return comments;
    if (method === 'POST' && path === '/repos/acme/widgets/issues/7/comments') {
      const c = { id: 500 + comments.length, user: { login: me }, body: body.body, html_url: `https://github.com/acme/widgets/pull/7#c${500 + comments.length}` };
      comments.push(c);
      return c;
    }
    if (method === 'PATCH') {
      const c = comments.find((x) => x.id === Number(path.split('/').pop()));
      c.body = body.body;
      return c;
    }
    throw new Error(`unexpected call ${method} ${path}`);
  };
  return { api, calls, comments };
}

function setup() {
  const r = makeRepo();
  r.g('remote', 'add', 'origin', 'https://github.com/acme/widgets.git');
  const { text } = goodNote(r);
  const file = join(r.dir, '.git', 'proof-pr', 'note.md');
  writeFileSync(file, text);
  const headSha = r.g('rev-parse', 'HEAD').trim();
  return { r, file, headSha };
}

test('without --yes it is only a preview and nothing is sent', async () => {
  const { r, file } = setup();
  try {
    const api = async () => {
      throw new Error('must not call GitHub');
    };
    const res = await postNote({ cwd: r.dir, file, base: 'main', env: {}, api });
    assert.equal(res.status, 'preview');
    assert.equal(res.repo, 'acme/widgets');
    assert.match(res.target, /branch "fix"/);
  } finally {
    r.cleanup();
  }
});

test('posts one comment, then updates that same comment, and leaves other people alone', async () => {
  const { r, file, headSha } = setup();
  try {
    const someoneElse = { id: 1, user: { login: 'bob' }, body: `${MARKER}\n\nbob's note` };
    const gh = fakeGitHub({ headSha, comments: [someoneElse] });
    const first = await postNote({ cwd: r.dir, file, base: 'main', env: {}, yes: true, api: gh.api });
    assert.equal(first.status, 'posted');
    assert.equal(first.action, 'created');
    const second = await postNote({ cwd: r.dir, file, base: 'main', env: {}, yes: true, api: gh.api });
    assert.equal(second.action, 'updated');
    assert.equal(gh.comments.length, 2);
    assert.equal(someoneElse.body, `${MARKER}\n\nbob's note`);
    assert.ok(gh.comments[1].body.startsWith(`${MARKER}\n\n## What changed`));
    assert.ok(!gh.calls.some((c) => /PATCH \/repos\/acme\/widgets\/pulls/.test(c)), 'never edits the PR description');
  } finally {
    r.cleanup();
  }
});

test('refuses when the PR on GitHub is at different code than the proof', async () => {
  const { r, file } = setup();
  try {
    const gh = fakeGitHub({ headSha: 'f'.repeat(40) });
    const res = await postNote({ cwd: r.dir, file, base: 'main', env: {}, yes: true, api: gh.api });
    assert.equal(res.status, 'blocked');
    assert.match(res.reason, /Push \(or pull\) first/);
    assert.ok(!gh.calls.some((c) => c.startsWith('POST')));
  } finally {
    r.cleanup();
  }
});

test('refuses a note with errors before talking to GitHub', async () => {
  const { r, file } = setup();
  try {
    writeFileSync(file, `${'x'}\n\`inventedHelper\` does it all.\n`);
    const api = async () => {
      throw new Error('must not call GitHub');
    };
    const res = await postNote({ cwd: r.dir, file, base: 'main', env: {}, yes: true, api });
    assert.equal(res.status, 'blocked');
    assert.ok(res.check.errors.some((e) => e.includes('inventedHelper')));
  } finally {
    r.cleanup();
  }
});

test('reads GitHub addresses in every common form', () => {
  for (const url of [
    'https://github.com/acme/widgets.git',
    'https://github.com/acme/widgets',
    'git@github.com:acme/widgets.git',
    'ssh://git@github.com/acme/widgets.git',
    'https://someone@github.com/acme/widgets.git\n',
  ]) {
    assert.deepEqual(parseRemote(url), { owner: 'acme', repo: 'widgets' }, url);
  }
  assert.equal(parseRemote('https://gitlab.com/acme/widgets.git'), null);
});
