import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseAzureRemote, makeAzureApi, getAzureToken } from '../scripts/lib/azure.mjs';
import { detect, ciDefaults, connect } from '../scripts/lib/scm.mjs';
import { postNote, publishPictures } from '../scripts/lib/post.mjs';
import { refresh, AUTO_MARKER } from '../scripts/lib/refresh.mjs';
import { shotsDir } from '../scripts/lib/shots.mjs';
import { encodePng } from '../scripts/lib/png.mjs';
import { MARKER } from '../scripts/lib/github.mjs';
import { makeRepo, goodNote } from './helpers.mjs';

const REPO_API = 'https://dev.azure.com/acme/Widgets/_apis/git/repositories/widgets';

function fakeAzure({ headSha, me = 'user-1' } = {}) {
  const threads = [];
  const calls = [];
  const attachments = [];
  const api = async (method, url, body) => {
    calls.push(`${method} ${url}`);
    // connectionData is a preview call: a plain "7.1" is refused with 400 by the real Azure DevOps.
    if (url === 'https://dev.azure.com/acme/_apis/connectionData?api-version=7.1-preview') return { authenticatedUser: { id: me } };
    if (url.startsWith(`${REPO_API}/pullrequests?searchCriteria.sourceRefName=refs%2Fheads%2Ffix`)) {
      return { value: [{ pullRequestId: 5, lastMergeSourceCommit: { commitId: headSha } }] };
    }
    if (url === `${REPO_API}/pullrequests/5`) return { pullRequestId: 5, lastMergeSourceCommit: { commitId: headSha } };
    if (method === 'GET' && url === `${REPO_API}/pullrequests/5/threads`) return { value: threads };
    if (method === 'POST' && url === `${REPO_API}/pullrequests/5/threads`) {
      const t = { id: 70 + threads.length, status: body.status, comments: [{ id: 1, content: body.comments[0].content, author: { id: me } }] };
      threads.push(t);
      return t;
    }
    if (method === 'PATCH' && url.startsWith(`${REPO_API}/pullrequests/5/threads/`)) {
      const t = threads.find((x) => url.includes(`/threads/${x.id}/`));
      t.comments[0].content = body.content;
      return t.comments[0];
    }
    if (method === 'POST' && url.startsWith(`${REPO_API}/pullRequests/5/attachments/`)) {
      assert.ok(Buffer.isBuffer(body), 'pictures are sent as the file itself');
      const name = decodeURIComponent(url.split('/attachments/')[1].split('?')[0]);
      // Like the real Azure DevOps: a name can be attached only once per pull request.
      if (attachments.some((a) => a.displayName === name)) {
        throw Object.assign(new Error(`Azure DevOps said 400: The attachment with file name '${name}' already exists.`), { status: 400 });
      }
      const a = { displayName: name, url: `${REPO_API}/pullRequests/5/attachments/${encodeURIComponent(name)}` };
      attachments.push(a);
      return a;
    }
    if (method === 'GET' && url.startsWith(`${REPO_API}/pullRequests/5/attachments?`)) return { value: attachments };
    throw new Error(`unexpected call ${method} ${url}`);
  };
  return { api, calls, threads };
}

test('reads every kind of Azure DevOps address', () => {
  const want = { org: 'acme', project: 'Widgets Team', repo: 'widgets' };
  const pick = (x) => ({ org: x.org, project: x.project, repo: x.repo });
  assert.deepEqual(pick(parseAzureRemote('https://dev.azure.com/acme/Widgets%20Team/_git/widgets')), want);
  assert.deepEqual(pick(parseAzureRemote('https://acme@dev.azure.com/acme/Widgets%20Team/_git/widgets')), want);
  assert.deepEqual(pick(parseAzureRemote('git@ssh.dev.azure.com:v3/acme/Widgets%20Team/widgets')), want);
  assert.deepEqual(pick(parseAzureRemote('https://acme.visualstudio.com/DefaultCollection/Widgets%20Team/_git/widgets')), want);
  assert.equal(parseAzureRemote('https://github.com/acme/widgets.git'), null);
});

test('knows it is in Azure Pipelines, and reads the pull request number and target branch from it', () => {
  const r = makeRepo();
  try {
    const env = {
      TF_BUILD: 'True',
      SYSTEM_COLLECTIONURI: 'https://dev.azure.com/acme/',
      SYSTEM_TEAMPROJECT: 'Widgets',
      BUILD_REPOSITORY_NAME: 'widgets',
      SYSTEM_PULLREQUEST_PULLREQUESTID: '5',
      SYSTEM_PULLREQUEST_TARGETBRANCH: 'refs/heads/main',
    };
    const where = detect(r.dir, env);
    assert.deepEqual([where.kind, where.collection, where.project, where.repo, where.sign], ['azure', 'https://dev.azure.com/acme/', 'Widgets', 'widgets', '!']);
    assert.deepEqual(ciDefaults(env), { pr: '5', base: 'origin/main', fork: false });
  } finally {
    r.cleanup();
  }
});

test('Azure DevOps: posts the note as one closed thread (never blocks merging), then updates it', async () => {
  const r = makeRepo();
  try {
    r.g('remote', 'add', 'origin', 'https://dev.azure.com/acme/Widgets/_git/widgets');
    const { text } = goodNote(r);
    const file = join(r.dir, '.git', 'proof-pr', 'note.md');
    writeFileSync(file, text);
    const az = fakeAzure({ headSha: r.g('rev-parse', 'HEAD').trim() });

    const first = await postNote({ cwd: r.dir, file, base: 'main', yes: true, api: az.api, env: {} });
    assert.equal(first.action, 'created');
    assert.equal(first.url, 'https://dev.azure.com/acme/Widgets/_git/widgets/pullrequest/5?discussionId=70');
    assert.equal(az.threads[0].status, 'closed');
    const second = await postNote({ cwd: r.dir, file, base: 'main', yes: true, api: az.api, env: {} });
    assert.equal(second.action, 'updated');
    assert.equal(az.threads.length, 1);
    assert.ok(az.threads[0].comments[0].content.startsWith(`${MARKER}\n\n## What changed`));
  } finally {
    r.cleanup();
  }
});

test('Azure DevOps: pictures become attachments of the pull request', async () => {
  const r = makeRepo();
  try {
    r.g('remote', 'add', 'origin', 'https://dev.azure.com/acme/Widgets/_git/widgets');
    const id = 'cccccccccccc';
    mkdirSync(shotsDir(r.dir, id), { recursive: true });
    writeFileSync(join(shotsDir(r.dir, id), 'home-desktop-after.png'), encodePng({ width: 1, height: 1, data: new Uint8Array([5, 5, 5, 255]) }));
    const az = fakeAzure();
    const { client } = connect(r.dir, { env: {}, api: az.api });
    const out = await publishPictures(client, { root: r.dir, number: 5, text: `![After](proof-pr-shot://${id}/home-desktop-after.png)` });
    assert.equal(out, `![After](${REPO_API}/pullRequests/5/attachments/shots-${id}-home-desktop-after.png)`);

    // The checks comment attached it earlier in the same run; the AI note reuses it instead of failing.
    const again = await publishPictures(client, { root: r.dir, number: 5, text: `![After](proof-pr-shot://${id}/home-desktop-after.png)` });
    assert.equal(again, out);
  } finally {
    r.cleanup();
  }
});

test('Azure Pipelines: one automatic comment per pull request', async () => {
  const r = makeRepo();
  try {
    r.write('.proof-pr.json', JSON.stringify({ test: 'node --test tests/math.test.mjs' }));
    r.commit('settings');
    const env = {
      TF_BUILD: 'True',
      SYSTEM_COLLECTIONURI: 'https://dev.azure.com/acme/',
      SYSTEM_TEAMPROJECT: 'Widgets',
      BUILD_REPOSITORY_NAME: 'widgets',
      SYSTEM_PULLREQUEST_PULLREQUESTID: '5',
      SYSTEM_PULLREQUEST_TARGETBRANCH: 'refs/heads/main',
    };
    const az = fakeAzure({ me: 'build-service' });
    assert.equal((await refresh({ cwd: r.dir, base: 'main', api: az.api, env })).status, 'created');
    assert.equal((await refresh({ cwd: r.dir, base: 'main', api: az.api, env })).status, 'updated');
    assert.equal(az.threads.length, 1);
    assert.ok(az.threads[0].comments[0].content.startsWith(AUTO_MARKER));
    assert.match(az.threads[0].comments[0].content, /✅ Passed/);
  } finally {
    r.cleanup();
  }
});

test('Azure DevOps login: a sign-in page (203) counts as a failed login, and git\'s saved login tries both kinds', async () => {
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push(init.headers.Authorization.split(' ')[0]);
    const ok = init.headers.Authorization.startsWith('Basic');
    return { ok, status: ok ? 200 : 203, text: async () => (ok ? '{"value":[]}' : '<html>sign in</html>') };
  };
  const auto = makeAzureApi('tok', 'auto', fetchImpl);
  assert.deepEqual(await auto('GET', 'https://dev.azure.com/acme/_apis/x'), { value: [] });
  assert.deepEqual(seen, ['Bearer', 'Basic']);
  const bearerOnly = makeAzureApi('tok', 'bearer', fetchImpl);
  await assert.rejects(bearerOnly('GET', 'https://dev.azure.com/acme/_apis/x'), /login is not valid/);
});

test('Azure DevOps: git saved login is asked for with the repository path, which the credential helper needs', () => {
  const r = makeRepo();
  try {
    r.g('remote', 'add', 'origin', 'https://dev.azure.com/acme/Widgets/_git/widgets');
    const helper = '!f() { grep -q "^path=acme/Widgets/_git/widgets$" && printf "username=u\\npassword=saved-token\\n"; }; f';
    const env = {
      ...process.env,
      GIT_CONFIG_COUNT: '2',
      GIT_CONFIG_KEY_0: 'credential.helper',
      GIT_CONFIG_VALUE_0: '',
      GIT_CONFIG_KEY_1: 'credential.helper',
      GIT_CONFIG_VALUE_1: helper,
    };
    for (const k of [
      'PROOF_PR_PLATFORM',
      'GITHUB_ACTIONS',
      'GITHUB_REPOSITORY',
      'TF_BUILD',
      'GITLAB_CI',
      'PROOF_PR_AZURE_TOKEN',
      'AZURE_DEVOPS_EXT_PAT',
      'SYSTEM_ACCESSTOKEN',
    ]) {
      delete env[k];
    }
    assert.equal(getAzureToken(r.dir, 'dev.azure.com', env), null);
    assert.equal(getAzureToken(r.dir, 'dev.azure.com', env, 'acme/Widgets/_git/widgets').token, 'saved-token');
    assert.ok(connect(r.dir, { env }).client);
  } finally {
    r.cleanup();
  }
});

test('Azure DevOps API waits and retries on 429 rate limits and 503 errors', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    if (calls <= 2) {
      return { ok: false, status: calls === 1 ? 429 : 503, headers: { get: () => '0' }, text: async () => '{"message":"throttled"}' };
    }
    return { ok: true, status: 200, headers: { get: () => null }, text: async () => '{"ok":true}' };
  };
  const api = makeAzureApi('tok', 'bearer', fetchImpl, { retryWaitMs: 1 });
  assert.deepEqual(await api('GET', 'https://dev.azure.com/acme/_apis/x'), { ok: true });
  assert.equal(calls, 3);
});

test('Azure DevOps: a new comment is not sent twice after a server error, only after "too many requests"', async () => {
  const thread = 'https://dev.azure.com/acme/Widgets/_apis/git/repositories/widgets/pullrequests/5/threads';
  const answer = (status) => ({ ok: status < 300, status, headers: { get: () => '0' }, text: async () => (status < 300 ? '{"id":1}' : '{"message":"busy"}') });
  let calls = 0;
  const failing = makeAzureApi('tok', 'bearer', async () => (calls++, answer(503)), { retryWaitMs: 1 });
  await assert.rejects(failing('POST', thread, { comments: [] }), /503/);
  assert.equal(calls, 1, 'it may already be saved, so it is not sent again');

  calls = 0;
  const limited = makeAzureApi('tok', 'bearer', async () => (calls++, answer(calls === 1 ? 429 : 200)), { retryWaitMs: 1 });
  assert.deepEqual(await limited('POST', thread, { comments: [] }), { id: 1 });
  assert.equal(calls, 2, '429 means it was not saved, so it is sent again');
});

test('Azure DevOps: a call that is still "preview" is asked again as preview, as Azure DevOps says', async () => {
  const seen = [];
  const fetchImpl = async (url) => {
    seen.push(url);
    const preview = /api-version=7\.1-preview(&|$)/.test(url);
    const refusal = '{"message":"The requested version \\"7.1\\" of the resource is under preview. The -preview flag must be supplied in the api-version for such requests."}';
    return { ok: preview, status: preview ? 200 : 400, text: async () => (preview ? '{"id":"me"}' : refusal) };
  };
  const api = makeAzureApi('tok', 'bearer', fetchImpl);
  assert.deepEqual(await api('GET', 'https://dev.azure.com/acme/_apis/thing?x=1'), { id: 'me' });
  assert.deepEqual(seen, ['https://dev.azure.com/acme/_apis/thing?x=1&api-version=7.1', 'https://dev.azure.com/acme/_apis/thing?x=1&api-version=7.1-preview']);

  // Any other 400 is a real error, and is not sent again.
  const other = makeAzureApi('tok', 'bearer', async () => ({ ok: false, status: 400, text: async () => '{"message":"Bad thread"}' }));
  await assert.rejects(other('POST', 'https://dev.azure.com/acme/_apis/y', {}), /400: Bad thread/);
});

test('Azure Pipelines: a comment that could not be posted shows as a warning on the run', async () => {
  const { pipelineWarning } = await import('../scripts/lib/scm.mjs');
  assert.equal(pipelineWarning('Could not post; no [rights]', { TF_BUILD: 'True' }), '##vso[task.logissue type=warning]Could not post%3B no [rights%5D');
  assert.equal(pipelineWarning('Could not post', { GITHUB_ACTIONS: 'true' }), '::warning::Could not post');
  assert.equal(pipelineWarning('Could not post', {}), 'Warning: Could not post');

  const r = makeRepo();
  try {
    r.write('.proof-pr.json', JSON.stringify({ test: 'node --test tests/math.test.mjs' }));
    r.commit('settings');
    const env = {
      TF_BUILD: 'True',
      SYSTEM_COLLECTIONURI: 'https://dev.azure.com/acme/',
      SYSTEM_TEAMPROJECT: 'Widgets',
      BUILD_REPOSITORY_NAME: 'widgets',
      SYSTEM_PULLREQUEST_PULLREQUESTID: '5',
      SYSTEM_PULLREQUEST_TARGETBRANCH: 'refs/heads/main',
    };
    const az = fakeAzure();
    const broken = async (method, url, body) => {
      if (method === 'POST' && url.endsWith('/threads')) throw Object.assign(new Error('Azure DevOps said 403: no rights'), { status: 403 });
      return az.api(method, url, body);
    };
    const out = await refresh({ cwd: r.dir, base: 'main', api: broken, env });
    assert.equal(out.status, 'summary-only');
    assert.equal(out.postFailed, true);
    assert.match(out.reason, /Could not post the comment \(Azure DevOps said 403: no rights\)/);
  } finally {
    r.cleanup();
  }
});
