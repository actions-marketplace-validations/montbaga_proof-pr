import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { parseGiteaRemote, makeGiteaApi, inGiteaActions } from '../scripts/lib/gitea.mjs';
import { detect, connect } from '../scripts/lib/scm.mjs';
import { postNote, publishPictures } from '../scripts/lib/post.mjs';
import { refresh, AUTO_MARKER } from '../scripts/lib/refresh.mjs';
import { gate } from '../scripts/lib/gate.mjs';
import { setupCi } from '../scripts/lib/setup.mjs';
import { shotsDir } from '../scripts/lib/shots.mjs';
import { encodePng } from '../scripts/lib/png.mjs';
import { MARKER } from '../scripts/lib/github.mjs';
import { makeRepo, goodNote } from './helpers.mjs';

// What a Gitea Actions run sets (from the Gitea runner's source): it also says GITHUB_ACTIONS=true.
const giteaRun = (extra = {}) => ({
  GITEA_ACTIONS: 'true',
  GITHUB_ACTIONS: 'true',
  GITHUB_SERVER_URL: 'https://git.example.org',
  GITHUB_API_URL: 'https://git.example.org/api/v1',
  GITHUB_REPOSITORY: 'acme/widgets',
  ...extra,
});

function fakeGitea({ headSha, me = 'gitea-actions', comments = [], draft = false, branchExists = false, existing = {} } = {}) {
  const calls = [];
  const r = '/repos/acme/widgets';
  const pr = () => ({ number: 7, draft, head: { sha: headSha, ref: 'fix', repo: { full_name: 'acme/widgets' } }, base: { ref: 'main' }, html_url: 'https://git.example.org/acme/widgets/pulls/7' });
  const api = async (method, path, body) => {
    calls.push(`${method} ${path}`);
    if (path === '/user') return { login: me };
    if (path === `${r}/pulls/7`) return pr();
    if (path === `${r}/pulls?state=open&page=1&limit=50`) return [{ number: 6, head: { ref: 'fix', repo: { full_name: 'stranger/widgets' } } }, null, pr()];
    if (method === 'GET' && path === `${r}/issues/7/comments`) return comments;
    if (method === 'POST' && path === `${r}/issues/7/comments`) {
      const c = { id: 300 + comments.length, user: { login: me }, body: body.body, html_url: `https://git.example.org/acme/widgets/pulls/7#issuecomment-${300 + comments.length}` };
      comments.push(c);
      return c;
    }
    if (method === 'PATCH' && path.startsWith(`${r}/issues/comments/`)) {
      const c = comments.find((x) => x.id === Number(path.split('/').pop()));
      c.body = body.body;
      return c;
    }
    if (path === `${r}/branches/proof-pr-assets`) {
      if (branchExists) return { name: 'proof-pr-assets' };
      const e = new Error('Gitea said 404: not found');
      e.status = 404;
      throw e;
    }
    if (method === 'POST' && path === `${r}/contents`) {
      const clash = body.files.find((f) => existing[f.path]);
      if (clash) {
        const e = new Error('Gitea said 422: repository file already exists');
        e.status = 422;
        throw e;
      }
      branchExists = true;
      return { commit: { sha: 'c0ffee' } };
    }
    if (method === 'GET' && path.startsWith(`${r}/contents/`)) {
      const file = decodeURIComponent(path.slice(`${r}/contents/`.length).split('?')[0]);
      if (existing[file]) return { path: file, last_commit_sha: existing[file] };
      const e = new Error('Gitea said 404: not found');
      e.status = 404;
      throw e;
    }
    throw new Error(`unexpected call ${method} ${path}`);
  };
  return { api, calls, comments, saved: () => branchExists };
}

test('tells Gitea and Forgejo Actions apart from GitHub Actions, so the login never goes to GitHub', () => {
  assert.equal(inGiteaActions(giteaRun()), true);
  assert.equal(inGiteaActions({ FORGEJO_ACTIONS: 'true', GITHUB_ACTIONS: 'true' }), true);
  // An older Forgejo runner only sets the GITHUB_ names; its API address still says /api/v1.
  assert.equal(inGiteaActions({ GITHUB_ACTIONS: 'true', GITHUB_API_URL: 'https://codeberg.org/api/v1' }), true);
  assert.equal(inGiteaActions({ GITHUB_ACTIONS: 'true', GITHUB_API_URL: 'https://api.github.com' }), false);
  assert.equal(inGiteaActions({ GITHUB_ACTIONS: 'true', GITHUB_API_URL: 'https://ghe.example.com/api/v3' }), false);

  const r = makeRepo();
  try {
    r.g('remote', 'add', 'origin', 'https://git.example.org/acme/widgets.git');
    const where = detect(r.dir, giteaRun());
    assert.equal(where.kind, 'gitea');
    assert.equal(where.apiBase, 'https://git.example.org/api/v1');
    assert.equal(where.display, 'acme/widgets');
    // Even with a GitHub token in the run, the client logs in to Gitea with the Gitea token only.
    const { client, reason } = connect(r.dir, { env: giteaRun({ GITHUB_TOKEN: 'gh-token' }) });
    assert.equal(client, null);
    assert.match(reason, /No Gitea or Forgejo login found/);
  } finally {
    r.cleanup();
  }
});

test('reads Gitea and Forgejo addresses, also on a sub-path and with a port', () => {
  assert.deepEqual(parseGiteaRemote('https://git.example.org/acme/widgets.git'), { server: 'https://git.example.org', host: 'git.example.org', owner: 'acme', repo: 'widgets' });
  assert.deepEqual(parseGiteaRemote('https://me@git.example.org:3000/gitea/acme/widgets'), {
    server: 'https://git.example.org:3000/gitea',
    host: 'git.example.org:3000',
    owner: 'acme',
    repo: 'widgets',
  });
  assert.deepEqual(parseGiteaRemote('git@codeberg.org:acme/widgets.git'), { server: 'https://codeberg.org', host: 'codeberg.org', owner: 'acme', repo: 'widgets' });
  assert.deepEqual(parseGiteaRemote('ssh://git@git.example.org:2222/acme/widgets.git'), { server: 'https://git.example.org', host: 'git.example.org', owner: 'acme', repo: 'widgets' });
  assert.equal(parseGiteaRemote('https://git.example.org/justone'), null);

  const r = makeRepo();
  try {
    r.g('remote', 'add', 'origin', 'git@git.example.org:acme/widgets.git');
    assert.equal(detect(r.dir, {}), null, 'an unknown server is not guessed');
    const where = detect(r.dir, { PROOF_PR_PLATFORM: 'forgejo', PROOF_PR_GITEA_URL: 'https://git.example.org/forge/' });
    assert.equal(where.kind, 'gitea');
    assert.equal(where.apiBase, 'https://git.example.org/forge/api/v1');
    r.g('remote', 'set-url', 'origin', 'https://codeberg.org/acme/widgets.git');
    assert.equal(detect(r.dir, {}).kind, 'gitea', 'Codeberg is known by name');
  } finally {
    r.cleanup();
  }
});

test('Gitea: posts the note as one pull request comment, then updates that same comment', async () => {
  const r = makeRepo();
  try {
    r.g('remote', 'add', 'origin', 'https://codeberg.org/acme/widgets.git');
    const { text } = goodNote(r);
    const file = join(r.dir, '.git', 'proof-pr', 'note.md');
    writeFileSync(file, text);
    const headSha = r.g('rev-parse', 'HEAD').trim();
    const gt = fakeGitea({ headSha, me: 'alice' });

    const preview = await postNote({ cwd: r.dir, file, base: 'main', env: {} });
    assert.equal(preview.status, 'preview');
    assert.match(preview.target, /the open pull request for branch "fix"/);

    const first = await postNote({ cwd: r.dir, file, base: 'main', yes: true, api: gt.api, env: {} });
    assert.equal(first.status, 'posted');
    assert.equal(first.action, 'created');
    assert.equal(first.url, 'https://git.example.org/acme/widgets/pulls/7#issuecomment-300');
    assert.ok(gt.calls.includes('GET /repos/acme/widgets/pulls?state=open&page=1&limit=50'), 'found by branch, not from a fork with the same branch name');
    const second = await postNote({ cwd: r.dir, file, base: 'main', yes: true, api: gt.api, env: {} });
    assert.equal(second.action, 'updated');
    assert.equal(gt.comments.length, 1);
    assert.ok(gt.comments[0].body.startsWith(`${MARKER}\n\n## What changed`));
  } finally {
    r.cleanup();
  }
});

test('Gitea: pictures are saved on their own branch, and a picture saved earlier in the run is reused', async () => {
  const r = makeRepo();
  try {
    r.g('remote', 'add', 'origin', 'https://codeberg.org/acme/widgets.git');
    const id = 'cccccccccccc';
    mkdirSync(shotsDir(r.dir, id), { recursive: true });
    const png = encodePng({ width: 1, height: 1, data: new Uint8Array([5, 5, 5, 255]) });
    writeFileSync(join(shotsDir(r.dir, id), 'home-desktop-after.png'), png);
    writeFileSync(join(shotsDir(r.dir, id), 'home-phone-after.png'), png);
    const text = `![After](proof-pr-shot://${id}/home-desktop-after.png) ![Phone](proof-pr-shot://${id}/home-phone-after.png)`;

    const gt = fakeGitea();
    const { client } = connect(r.dir, { env: {}, api: gt.api });
    const out = await publishPictures(client, { root: r.dir, text });
    assert.equal(
      out,
      `![After](https://codeberg.org/acme/widgets/raw/commit/c0ffee/shots/${id}/home-desktop-after.png) ![Phone](https://codeberg.org/acme/widgets/raw/commit/c0ffee/shots/${id}/home-phone-after.png)`,
    );
    assert.equal(gt.saved(), true, 'the proof-pr-assets branch was made');

    // The note in the same run links the same pictures: they are found, not saved twice.
    const again = fakeGitea({ branchExists: true, existing: { [`shots/${id}/home-desktop-after.png`]: 'beef01' } });
    const { client: c2 } = connect(r.dir, { env: {}, api: again.api });
    const out2 = await publishPictures(c2, { root: r.dir, text });
    assert.match(out2, /raw\/commit\/beef01\/shots\/cccccccccccc\/home-desktop-after\.png/);
    assert.match(out2, /raw\/commit\/c0ffee\/shots\/cccccccccccc\/home-phone-after\.png/);
  } finally {
    r.cleanup();
  }
});

test('Gitea Actions: one automatic comment per pull request, and the comment says how to ask for a note', async () => {
  const r = makeRepo();
  try {
    r.write('.proof-pr.json', JSON.stringify({ test: 'node --test tests/math.test.mjs' }));
    r.commit('settings');
    const eventFile = join(r.dir, '.git', 'event.json');
    writeFileSync(
      eventFile,
      JSON.stringify({ pull_request: { number: 7, base: { ref: 'main' }, head: { repo: { full_name: 'acme/widgets' } } }, repository: { full_name: 'acme/widgets' } }),
    );
    const env = giteaRun({ GITHUB_EVENT_PATH: eventFile });
    const gt = fakeGitea({ headSha: r.g('rev-parse', 'HEAD').trim() });
    const first = await refresh({ cwd: r.dir, base: 'main', api: gt.api, env });
    assert.equal(first.status, 'created');
    assert.ok(gt.comments[0].body.startsWith(AUTO_MARKER));
    assert.match(gt.comments[0].body, /✅ Passed/);
    assert.match(gt.comments[0].body, /For one, comment `\/proof-pr` on this pull request\./);
    const second = await refresh({ cwd: r.dir, base: 'main', api: gt.api, env });
    assert.equal(second.status, 'updated');
    assert.equal(gt.comments.length, 1);

    const draft = fakeGitea({ draft: true });
    const d = await refresh({ cwd: r.dir, base: 'main', api: draft.api, env: { ...env, PROOF_PR_AI_KEY_SET: 'true' } });
    assert.equal(d.plan.write, false);
    assert.match(draft.comments[0].body, /marked ready for review \(Gitea starts a run on the next push\)/);
  } finally {
    r.cleanup();
  }
});

test('Gitea Actions: "/proof-pr" from a team member is checked with Gitea, never GitHub', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'proof-pr-gate-'));
  try {
    writeFileSync(
      join(dir, 'event.json'),
      JSON.stringify({
        repository: { full_name: 'acme/widgets' },
        issue: { number: 7, pull_request: { merged: false } },
        comment: { id: 55, body: '/proof-pr', user: { login: 'alice' } },
      }),
    );
    const env = giteaRun({ GITHUB_EVENT_PATH: join(dir, 'event.json'), GITHUB_OUTPUT: join(dir, 'out.txt'), HAS_AI_KEY: 'false', PROOF_PR_GITEA_TOKEN: 'gitea-token' });
    const seen = [];
    const fetchImpl = async (url, init) => {
      seen.push([init.method, url, init.headers.Authorization]);
      const json = (status, data) => ({ ok: status < 300, status, headers: { get: () => null }, text: async () => JSON.stringify(data) });
      if (url.endsWith('/collaborators/alice/permission')) return json(200, { permission: 'owner' });
      if (url.endsWith('/issues/comments/55/reactions')) return json(201, { content: 'eyes' });
      if (url.endsWith('/pulls/7')) return json(200, { number: 7, head: { sha: 'abc', repo: { full_name: 'acme/widgets' } }, base: { ref: 'main' } });
      if (url.endsWith('/issues/7/comments')) return json(201, { id: 1 });
      return json(404, { message: 'not found' });
    };
    const realFetch = globalThis.fetch;
    globalThis.fetch = fetchImpl;
    let res;
    try {
      res = await gate({ env });
    } finally {
      globalThis.fetch = realFetch;
    }
    assert.equal(res.run, 'true');
    assert.equal(res.note, 'skip', 'no AI key: the checks only');
    assert.ok(seen.length > 0);
    for (const [, url, auth] of seen) {
      assert.ok(url.startsWith('https://git.example.org/api/v1/'), `${url} is on the Gitea server`);
      assert.equal(auth, 'token gitea-token');
    }
    const reply = seen.find(([m, u]) => m === 'POST' && u.endsWith('/issues/7/comments'));
    assert.ok(reply, 'says the AI note is off');
    assert.match(readFileSync(join(dir, 'out.txt'), 'utf8'), /run=true/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('setup-ci for Gitea: the workflow passes only the Gitea token, and the AI step gets no login', () => {
  const r = makeRepo();
  try {
    r.g('remote', 'add', 'origin', 'https://codeberg.org/acme/widgets.git');
    r.write('site/index.html', '<!doctype html><h1>Hi</h1>\n');
    r.commit('a page');
    const res = setupCi(r.dir, { env: {}, test: 'node --test' });
    assert.equal(res.kind, 'gitea');
    assert.deepEqual(res.written, ['.claude/skills/proof-pr/', '.proof-pr.json', '.gitea/workflows/proof-pr.yml']);
    const wf = readFileSync(join(r.dir, '.gitea/workflows/proof-pr.yml'), 'utf8');
    assert.match(wf, /container: node:22-bookworm/);
    assert.match(wf, /uses: actions\/checkout@v4/);
    assert.match(wf, /apt-get install -y -qq --no-install-recommends chromium/, 'screenshots need a browser in the container');
    assert.match(wf, /contents: write/);
    assert.doesNotMatch(wf, /GH_TOKEN|GITHUB_TOKEN/, 'no login meant for GitHub');
    assert.match(wf, /PROOF_PR_GITEA_TOKEN: \$\{\{ secrets\.GITEA_TOKEN \}\}/);
    const aiStep = wf.slice(wf.indexOf('Write the note with your AI model'), wf.indexOf('Post the note'));
    assert.match(aiStep, /PROOF_PR_AI_KEY: \$\{\{ secrets\.PROOF_PR_AI_KEY \}\}/);
    assert.doesNotMatch(aiStep, /GITEA_TOKEN/);
    const checksStep = wf.slice(wf.indexOf('Refresh the checks comment'), wf.indexOf('Write the note with your AI model'));
    assert.doesNotMatch(checksStep, /PROOF_PR_AI_KEY:/, 'the checks run the PR code, so they never get the key');
    assert.ok(res.next.some((n) => /ubuntu-latest/.test(n)));
    assert.equal(setupCi(r.dir, { env: {}, platform: 'forgejo' }).kind, 'gitea');
    assert.throws(() => setupCi(r.dir, { env: {}, platform: 'svn' }), /Unknown platform "svn"/);
  } finally {
    r.cleanup();
  }
});

test('Gitea API: the login goes to the Gitea server only, and a new comment is not sent twice after a server error', async () => {
  const answer = (status) => ({ ok: status < 300, status, headers: { get: () => '0' }, text: async () => (status < 300 ? '{"id":7}' : '{"message":"busy"}') });
  let calls = 0;
  const failing = makeGiteaApi('tok', 'https://git.example.org/api/v1', async () => (calls++, answer(502)), { retryWaitMs: 1 });
  await assert.rejects(failing('POST', '/repos/acme/widgets/issues/7/comments', { body: 'x' }), /Gitea said 502: busy/);
  assert.equal(calls, 1);
  await assert.rejects(failing('GET', 'https://evil.example.com/api/v1/user'), /not sending the login/);

  calls = 0;
  const flaky = makeGiteaApi('tok', 'https://git.example.org/api/v1/', async () => (calls++, answer(calls < 3 ? 503 : 200)), { retryWaitMs: 1 });
  assert.deepEqual(await flaky('GET', '/user'), { id: 7 });
  assert.equal(calls, 3);
});
