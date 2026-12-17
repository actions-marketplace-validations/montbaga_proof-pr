import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { parseGiteaRemote, makeGiteaApi, inGiteaActions } from '../scripts/lib/gitea.mjs';
import { detect, connect, upsert } from '../scripts/lib/scm.mjs';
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

function fakeGitea({ headSha, me = 'gitea-actions', comments = [], draft = false } = {}) {
  const calls = [];
  const r = '/repos/acme/widgets';
  const assets = new Map(); // comment id -> its attachments
  let nextAsset = 1;
  const pr = () => ({ number: 7, draft, head: { sha: headSha, ref: 'fix', repo: { full_name: 'acme/widgets' } }, base: { ref: 'main' }, html_url: 'https://git.example.org/acme/widgets/pulls/7' });
  const api = async (method, path, body) => {
    calls.push(`${method} ${path}`);
    const asset = /^\/repos\/acme\/widgets\/issues\/comments\/(\d+)\/assets(?:\/(\d+))?(?:\?name=(.+))?$/.exec(path);
    if (asset) {
      const list = assets.get(Number(asset[1])) ?? [];
      assets.set(Number(asset[1]), list);
      if (method === 'GET') return [...list];
      if (method === 'POST') {
        assert.ok(body instanceof FormData, 'a picture is sent as a file');
        const a = { id: nextAsset, name: decodeURIComponent(asset[3]), browser_download_url: `https://git.example.org/attachments/uuid-${nextAsset++}` };
        list.push(a);
        return a;
      }
      if (method === 'DELETE') {
        list.splice(list.findIndex((a) => a.id === Number(asset[2])), 1);
        return {};
      }
    }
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
    throw new Error(`unexpected call ${method} ${path}`);
  };
  return { api, calls, comments, assets };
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

test("Gitea and Forgejo: pictures are attached to proof-pr's own comment, reused, and removed once not shown", async () => {
  const r = makeRepo();
  try {
    r.g('remote', 'add', 'origin', 'https://codeberg.org/acme/widgets.git');
    const png = encodePng({ width: 1, height: 1, data: new Uint8Array([5, 5, 5, 255]) });
    const pictures = (id, names) => {
      mkdirSync(shotsDir(r.dir, id), { recursive: true });
      for (const n of names) writeFileSync(join(shotsDir(r.dir, id), n), png);
      return `${AUTO_MARKER}\n\n${names.map((n) => `![${n}](proof-pr-shot://${id}/${n})`).join(' ')}`;
    };
    const id = 'cccccccccccc';
    const text = pictures(id, ['home-desktop-after.png', 'home-phone-after.png']);
    const gt = fakeGitea();
    const { client } = connect(r.dir, { env: {}, api: gt.api });
    const opts = { root: r.dir, number: 7, marker: AUTO_MARKER, me: 'gitea-actions' };

    // No comment yet: proof-pr makes its comment first, so the pictures have one to belong to.
    const body = await publishPictures(client, { ...opts, text });
    assert.equal(gt.comments.length, 1);
    const own = gt.comments[0];
    assert.ok(own.body.startsWith(AUTO_MARKER));
    assert.deepEqual(gt.assets.get(own.id).map((a) => a.name), [`shots-${id}-home-desktop-after.png`, `shots-${id}-home-phone-after.png`]);
    assert.equal(body, `${AUTO_MARKER}\n\n![home-desktop-after.png](https://git.example.org/attachments/uuid-1) ![home-phone-after.png](https://git.example.org/attachments/uuid-2)`);
    assert.ok(!gt.calls.some((c) => /contents|branches/.test(c)), 'nothing is written to the repository');
    assert.equal((await upsert(client, 7, body, { marker: AUTO_MARKER, me: 'gitea-actions' })).action, 'updated', 'the same comment is filled in');
    assert.equal(gt.comments.length, 1);

    // The note in the same run shows the same pictures: they are reused, not attached twice.
    assert.equal(await publishPictures(client, { ...opts, text }), body);
    assert.equal(gt.assets.get(own.id).length, 2);

    // A later push: pictures the comment no longer shows are removed. A file proof-pr did not name is left alone.
    gt.assets.get(own.id).push({ id: 99, name: 'design.pdf', browser_download_url: 'https://git.example.org/attachments/other' });
    const next = await publishPictures(client, { ...opts, text: pictures('dddddddddddd', ['home-desktop-after.png']) });
    await upsert(client, 7, next, { marker: AUTO_MARKER, me: 'gitea-actions' });
    assert.deepEqual(gt.assets.get(own.id).map((a) => a.name), ['design.pdf', 'shots-dddddddddddd-home-desktop-after.png']);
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

/** Runs the gate as Gitea Actions would, for a "/proof-pr" comment by someone with these permissions. */
async function giteaGate(permissions) {
  const dir = mkdtempSync(join(tmpdir(), 'proof-pr-gate-'));
  try {
    writeFileSync(
      join(dir, 'event.json'),
      JSON.stringify({
        repository: { full_name: 'acme/widgets', permissions },
        issue: { number: 7, pull_request: { merged: false } },
        comment: { id: 55, body: '/proof-pr', user: { login: 'alice' } },
      }),
    );
    const env = giteaRun({ GITHUB_EVENT_PATH: join(dir, 'event.json'), GITHUB_OUTPUT: join(dir, 'out.txt'), HAS_AI_KEY: 'false', PROOF_PR_GITEA_TOKEN: 'gitea-token' });
    const seen = [];
    const fetchImpl = async (url, init) => {
      seen.push([init.method, url, init.headers.Authorization]);
      const json = (status, data) => ({ ok: status < 300, status, headers: { get: () => null }, text: async () => JSON.stringify(data) });
      // As on a real server: the run's login is not an admin, so it may not ask what someone else may do.
      if (url.endsWith('/collaborators/alice/permission')) return json(403, { message: 'Only admins can query all permissions' });
      if (url.endsWith('/issues/comments/55/reactions')) return json(201, { content: 'eyes' });
      if (url.endsWith('/pulls/7')) return json(200, { number: 7, head: { sha: 'abc', repo: { full_name: 'acme/widgets' } }, base: { ref: 'main' } });
      if (url.endsWith('/issues/7/comments')) return json(201, { id: 1 });
      return json(404, { message: 'not found' });
    };
    const realFetch = globalThis.fetch;
    globalThis.fetch = fetchImpl;
    try {
      const res = await gate({ env });
      return { res, seen, out: readFileSync(join(dir, 'out.txt'), 'utf8') };
    } finally {
      globalThis.fetch = realFetch;
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('Gitea Actions: "/proof-pr" from someone who can write runs, checked with Gitea, never GitHub', async () => {
  const { res, seen, out } = await giteaGate({ admin: false, push: true, pull: true });
  assert.equal(res.run, 'true');
  assert.equal(res.note, 'skip', 'no AI key: the checks only');
  assert.match(out, /run=true/);
  assert.ok(seen.length > 0);
  for (const [, url, auth] of seen) {
    assert.ok(url.startsWith('https://git.example.org/api/v1/'), `${url} is on the Gitea server`);
    assert.equal(auth, 'token gitea-token');
  }
  assert.ok(!seen.some(([, u]) => u.includes('/permission')), 'the permissions come from the event, not a call the run may not make');
  assert.ok(seen.find(([m, u]) => m === 'POST' && u.endsWith('/issues/7/comments')), 'says the AI note is off');
});

test('Gitea Actions: "/proof-pr" from someone who can only read, or with no permissions in the event, does not run', async () => {
  for (const permissions of [{ admin: false, push: false, pull: true }, undefined]) {
    const { res, seen } = await giteaGate(permissions);
    assert.equal(res.run, 'false', JSON.stringify(permissions));
    assert.match(res.why, /alice does not have write access/);
    assert.ok(!seen.some(([m]) => m === 'POST'), 'no reaction and no reply');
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
    assert.match(wf, /contents: read/);
    assert.doesNotMatch(wf, /contents: write/, 'the pictures are attachments, so the run never writes to the repository');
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

  // A long answer with git's output, as Forgejo gives it, becomes one short line for the comment.
  const git = "PushRejected Error: exit status 1 - remote: \nremote: Forgejo: User 'bot' is not allowed to push.   \nremote: Forgejo: User 'bot' is not allowed to push.   \n";
  const refusing = makeGiteaApi('tok', 'https://git.example.org/api/v1', async () => ({ ok: false, status: 403, headers: { get: () => null }, text: async () => JSON.stringify({ message: git }) }));
  await assert.rejects(refusing('GET', '/user'), (e) => e.message === "Gitea said 403: PushRejected Error: exit status 1 - remote: Forgejo: User 'bot' is not allowed to push.");
});
