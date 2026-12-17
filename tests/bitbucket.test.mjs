import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseBitbucketRemote, makeBitbucketApi, getBitbucketAuth, toBitbucket, fromBitbucket } from '../scripts/lib/bitbucket.mjs';
import { detect, connect, ciDefaults } from '../scripts/lib/scm.mjs';
import { postNote, publishPictures } from '../scripts/lib/post.mjs';
import { refresh, postNoteIntoChecks, AUTO_MARKER } from '../scripts/lib/refresh.mjs';
import { setupCi } from '../scripts/lib/setup.mjs';
import { shotsDir } from '../scripts/lib/shots.mjs';
import { encodePng } from '../scripts/lib/png.mjs';
import { MARKER } from '../scripts/lib/github.mjs';
import { makeRepo, goodNote } from './helpers.mjs';

const ME = '{1111-me}';

/** Bitbucket keeps the raw text as sent; it shows HTML as plain text, so no "<!--" may reach it. */
function fakeBitbucket({ headSha, comments = [], draft = false, me = ME } = {}) {
  const calls = [];
  const r = '/repositories/acme/widgets';
  const pr = () => ({
    id: 7,
    draft,
    source: { branch: { name: 'fix' }, commit: { hash: headSha?.slice(0, 12) }, repository: { full_name: 'acme/widgets' } },
    links: { html: { href: 'https://bitbucket.org/acme/widgets/pull-requests/7' } },
  });
  const api = async (method, path, body) => {
    calls.push(`${method} ${path}`);
    if (path === '/user') {
      if (!me) {
        const e = new Error('Bitbucket said 403: forbidden');
        e.status = 403;
        throw e;
      }
      return { uuid: me };
    }
    if (path === `${r}/pullrequests/7`) return pr();
    if (path.startsWith(`${r}/pullrequests?state=OPEN&pagelen=50&q=`)) {
      assert.equal(decodeURIComponent(path.split('q=')[1]), 'source.branch.name = "fix"');
      return { values: [{ ...pr(), id: 6, source: { ...pr().source, repository: { full_name: 'stranger/widgets' } } }], next: 'https://api.bitbucket.org/2.0/page2' };
    }
    if (path === 'https://api.bitbucket.org/2.0/page2') return { values: [pr()] };
    if (method === 'GET' && path === `${r}/pullrequests/7/comments?pagelen=100`) {
      return { values: comments.slice(0, 2), next: comments.length > 2 ? 'https://api.bitbucket.org/2.0/comments-page2' : undefined };
    }
    if (path === 'https://api.bitbucket.org/2.0/comments-page2') return { values: comments.slice(2) };
    if (method === 'POST' && path === `${r}/pullrequests/7/comments`) {
      assert.doesNotMatch(body.content.raw, /<!--|<details>|<sub>/, 'no HTML reaches Bitbucket');
      const c = { id: 800 + comments.length, user: { uuid: me ?? '{bot}' }, content: { raw: body.content.raw }, links: { html: { href: `https://bitbucket.org/acme/widgets/pull-requests/7#comment-${800 + comments.length}` } } };
      comments.push(c);
      return c;
    }
    if (method === 'PUT' && path.startsWith(`${r}/pullrequests/7/comments/`)) {
      assert.doesNotMatch(body.content.raw, /<!--|<details>|<sub>/, 'no HTML reaches Bitbucket');
      const c = comments.find((x) => x.id === Number(path.split('/').pop()));
      c.content.raw = body.content.raw;
      return c;
    }
    if (method === 'POST' && path === `${r}/src`) {
      assert.ok(body instanceof FormData);
      assert.equal(body.get('branch'), 'proof-pr-assets');
      return { location: `https://api.bitbucket.org/2.0/repositories/acme/widgets/commit/${'d'.repeat(40)}` };
    }
    throw new Error(`unexpected call ${method} ${path}`);
  };
  return { api, calls, comments };
}

test('reads Bitbucket addresses, and knows it is in Bitbucket Pipelines', () => {
  assert.deepEqual(parseBitbucketRemote('https://monty@bitbucket.org/acme/widgets.git'), { workspace: 'acme', repo: 'widgets' });
  assert.deepEqual(parseBitbucketRemote('git@bitbucket.org:acme/widgets.git'), { workspace: 'acme', repo: 'widgets' });
  assert.deepEqual(parseBitbucketRemote('https://x-token-auth:secret@bitbucket.org/acme/widgets'), { workspace: 'acme', repo: 'widgets' });
  assert.equal(parseBitbucketRemote('https://github.com/acme/widgets.git'), null);

  const r = makeRepo();
  try {
    const env = { BITBUCKET_BUILD_NUMBER: '12', BITBUCKET_WORKSPACE: 'acme', BITBUCKET_REPO_SLUG: 'widgets', BITBUCKET_PR_ID: '7', BITBUCKET_PR_DESTINATION_BRANCH: 'develop', CI: 'true' };
    const where = detect(r.dir, env);
    assert.equal(where.kind, 'bitbucket');
    assert.equal(where.display, 'acme/widgets');
    assert.deepEqual(ciDefaults(env), { pr: '7', base: 'origin/develop', fork: false });
    assert.match(connect(r.dir, { env }).reason, /PROOF_PR_BITBUCKET_TOKEN/);
  } finally {
    r.cleanup();
  }
});

test('Bitbucket login: an access token is sent as a bearer token; with an email, the API token way', () => {
  assert.equal(getBitbucketAuth({}), null);
  assert.equal(getBitbucketAuth({ PROOF_PR_BITBUCKET_TOKEN: ' tok ' }).header, 'Bearer tok');
  assert.equal(
    getBitbucketAuth({ PROOF_PR_BITBUCKET_TOKEN: 'tok', PROOF_PR_BITBUCKET_EMAIL: 'me@example.com' }).header,
    `Basic ${Buffer.from('me@example.com:tok').toString('base64')}`,
  );
});

test('Bitbucket: hidden markers travel as Markdown link definitions and come back exactly', () => {
  const sha = 'a'.repeat(40);
  const body = [
    AUTO_MARKER,
    '',
    '## AI note',
    '',
    '<!-- proof-pr:freshness -->',
    'There is no AI note yet.',
    '<!-- /proof-pr:freshness -->',
    '',
    `<!-- proof-pr:explanation commit=${sha} -->`,
    '### What changed',
    '<!-- /proof-pr:explanation -->',
    '',
    '---',
    '',
    '<details><summary>Test output</summary>',
    '',
    '```text',
    'ok',
    '```',
    '',
    '</details>',
    '<sub>Written by a model.</sub>',
    '',
    `<!-- proof-pr:commit ${sha} -->`,
    '',
  ].join('\n');
  const sent = toBitbucket(body);
  assert.doesNotMatch(sent, /<!--|<details>|<\/details>|<sub>/);
  assert.ok(sent.startsWith('[//]: # (proof-pr:auto)\n'));
  // Each hidden line stands alone, with an empty line before and after, so Markdown never shows it.
  for (const line of sent.split('\n').map((l, i, all) => [l, all[i - 1], all[i + 1]])) {
    if (line[0].startsWith('[//]: #')) {
      if (line[1] !== undefined) assert.equal(line[1], '', `empty line before ${line[0]}`);
      if (line[2] !== undefined) assert.equal(line[2], '', `empty line after ${line[0]}`);
    }
  }
  assert.match(sent, /\*\*Test output\*\*/);
  const back = fromBitbucket(sent);
  assert.equal(back, fromBitbucket(toBitbucket(back)), 'sending again changes nothing');
  assert.ok(back.startsWith(`${AUTO_MARKER}\n\n## AI note`));
  assert.match(back, /<!-- proof-pr:freshness -->\nThere is no AI note yet\.\n<!-- \/proof-pr:freshness -->/);
  assert.match(back, new RegExp(`<!-- proof-pr:explanation commit=${sha} -->\\n### What changed\\n<!-- /proof-pr:explanation -->`));
  assert.match(back, new RegExp(`<!-- proof-pr:commit ${sha} -->`));
  // Bitbucket may drop the last line break; the markers still come back.
  assert.match(fromBitbucket(sent.trimEnd()), new RegExp(`<!-- proof-pr:commit ${sha} -->$`));
});

test('Bitbucket: posts the note as one comment, then updates it; the short commit hash is compared as a prefix', async () => {
  const r = makeRepo();
  try {
    r.g('remote', 'add', 'origin', 'git@bitbucket.org:acme/widgets.git');
    const { text } = goodNote(r);
    const file = join(r.dir, '.git', 'proof-pr', 'note.md');
    writeFileSync(file, text);
    const headSha = r.g('rev-parse', 'HEAD').trim();
    const bb = fakeBitbucket({ headSha, me: null });

    const preview = await postNote({ cwd: r.dir, file, base: 'main', env: {} });
    assert.equal(preview.status, 'preview');
    assert.equal(preview.assetsBranch, 'proof-pr-assets');

    const first = await postNote({ cwd: r.dir, file, base: 'main', yes: true, api: bb.api, env: {} });
    assert.equal(first.status, 'posted', first.reason);
    assert.equal(first.action, 'created');
    assert.equal(first.pr, 7, 'found by branch on the second page, not the fork with the same branch name');
    assert.equal(first.url, 'https://bitbucket.org/acme/widgets/pull-requests/7#comment-800');
    const second = await postNote({ cwd: r.dir, file, base: 'main', yes: true, api: bb.api, env: {} });
    assert.equal(second.action, 'updated');
    assert.equal(bb.comments.length, 1);
    assert.ok(fromBitbucket(bb.comments[0].content.raw).startsWith(`${MARKER}\n\n## What changed`));

    const elsewhere = fakeBitbucket({ headSha: 'b'.repeat(40) });
    const blocked = await postNote({ cwd: r.dir, file, base: 'main', yes: true, api: elsewhere.api, env: {} });
    assert.equal(blocked.status, 'blocked');
    assert.match(blocked.reason, /pull request #7 is at bbbbbbb/);
  } finally {
    r.cleanup();
  }
});

test('Bitbucket: pictures are committed to their own branch and linked at that commit', async () => {
  const r = makeRepo();
  try {
    r.g('remote', 'add', 'origin', 'git@bitbucket.org:acme/widgets.git');
    const id = 'dddddddddddd';
    mkdirSync(shotsDir(r.dir, id), { recursive: true });
    writeFileSync(join(shotsDir(r.dir, id), 'home-desktop-after.png'), encodePng({ width: 1, height: 1, data: new Uint8Array([7, 7, 7, 255]) }));
    const bb = fakeBitbucket();
    const { client } = connect(r.dir, { env: {}, api: bb.api });
    const out = await publishPictures(client, { root: r.dir, text: `![After](proof-pr-shot://${id}/home-desktop-after.png)` });
    assert.equal(out, `![After](https://bitbucket.org/acme/widgets/raw/${'d'.repeat(40)}/shots/${id}/home-desktop-after.png)`);
  } finally {
    r.cleanup();
  }
});

test('Bitbucket Pipelines: one automatic comment per pull request, and the AI note goes into it', async () => {
  const r = makeRepo();
  try {
    r.write('.proof-pr.json', JSON.stringify({ test: 'node --test tests/math.test.mjs' }));
    r.commit('settings');
    const head = r.g('rev-parse', 'HEAD').trim();
    const env = { BITBUCKET_BUILD_NUMBER: '3', BITBUCKET_WORKSPACE: 'acme', BITBUCKET_REPO_SLUG: 'widgets', BITBUCKET_PR_ID: '7', BITBUCKET_PR_DESTINATION_BRANCH: 'main' };
    // Someone's own note, posted from their computer, sits between the pages of comments.
    const theirs = { id: 1, user: { uuid: '{someone}' }, content: { raw: 'Looks good' } };
    const bb = fakeBitbucket({ headSha: head, comments: [theirs, { id: 2, user: { uuid: '{x}' }, content: { raw: 'ok' } }] });
    const first = await refresh({ cwd: r.dir, base: 'main', api: bb.api, env });
    assert.equal(first.status, 'created');
    const auto = () => bb.comments.find((c) => c.id >= 800);
    assert.ok(fromBitbucket(auto().content.raw).startsWith(AUTO_MARKER));
    assert.match(auto().content.raw, /✅ Passed/);
    assert.match(auto().content.raw, /open Pipelines, click Run pipeline, pick this branch and `custom: proof-pr-note`, and enter 7 as PR_ID/);
    const second = await refresh({ cwd: r.dir, base: 'main', api: bb.api, env });
    assert.equal(second.status, 'updated', 'its own comment was found on the second page of comments');
    assert.equal(bb.comments.filter((c) => c.id >= 800).length, 1);

    // The AI note goes into the same comment, above the checks.
    const { text } = goodNote(r);
    const notePath = join(r.dir, '.git', 'proof-pr', 'note.md');
    writeFileSync(notePath, text);
    const merged = await postNoteIntoChecks({ cwd: r.dir, file: notePath, base: 'main', api: bb.api, env });
    assert.equal(merged.status, 'merged', merged.reason);
    const back = fromBitbucket(auto().content.raw);
    assert.match(back, new RegExp(`<!-- proof-pr:freshness -->\\nThe AI note was written for this exact commit`));
    assert.match(back, /<!-- proof-pr:explanation commit=[0-9a-f]{40} -->\n### What changed/);
    assert.equal(theirs.content.raw, 'Looks good', "other people's comments are never changed");
  } finally {
    r.cleanup();
  }
});

test('setup-ci for Bitbucket: pipeline file, and a bitbucket-pipelines.yml of your own is never changed', () => {
  const r = makeRepo();
  try {
    r.g('remote', 'add', 'origin', 'https://acme@bitbucket.org/acme/widgets.git');
    const res = setupCi(r.dir, { env: {}, test: 'php artisan test' });
    assert.equal(res.kind, 'bitbucket');
    assert.deepEqual(res.written, ['.claude/skills/proof-pr/', '.proof-pr.json', 'bitbucket-pipelines.yml']);
    const p = readFileSync(join(r.dir, 'bitbucket-pipelines.yml'), 'utf8');
    assert.match(p, /pull-requests:\n {4}'\*\*':/);
    assert.match(p, /git checkout -q --detach "\$BITBUCKET_COMMIT"/, 'the proof runs on the pull request, not the merge Bitbucket made');
    assert.match(p, /git fetch -q --no-tags origin "\+refs\/heads\/\$BITBUCKET_PR_DESTINATION_BRANCH:refs\/remotes\/origin\/\$BITBUCKET_PR_DESTINATION_BRANCH"/);
    assert.match(p, /--unshallow/);
    const auto = p.slice(p.indexOf('\n  pull-requests:'), p.indexOf('\n  custom:'));
    assert.match(auto, /- PROOF_PR_AI_KEY= node \S+ refresh \|\| true\n/, 'the checks never see the AI key, and never fail the build');
    assert.match(auto, /then PROOF_PR_BITBUCKET_TOKEN= node \S+ note --reuse-only --auto; fi/, 'the AI step has no Bitbucket login');
    assert.match(auto, /- PROOF_PR_AI_KEY= node \S+ post --yes --if-note --into-checks \|\| true\n/);
    const manual = p.slice(p.indexOf('\n  custom:'));
    assert.match(manual, /- name: PR_ID/);
    assert.match(manual, /export BITBUCKET_PR_ID="\$PR_ID" BITBUCKET_PR_DESTINATION_BRANCH="\$TARGET_BRANCH"/);
    assert.match(manual, /refresh --note request/);
    assert.match(manual, /note --reuse-only \|\| NOTE_FAILED=1\n\s+- PROOF_PR_AI_KEY= node \S+ post --yes --if-note --into-checks\n\s+- exit \$\{NOTE_FAILED:-0\}/);
    assert.doesNotMatch(p, /chromium|npm ci/, 'no browser or packages for a project without pages or packages');
    assert.ok(res.next.some((n) => /PROOF_PR_BITBUCKET_TOKEN/.test(n) && /Pull requests: Write/.test(n)));

    // The team's own pipeline file stays as it is; proof-pr's part goes next to it.
    r.write('bitbucket-pipelines.yml', 'pipelines:\n  default:\n    - step:\n        script:\n          - make\n');
    const again = setupCi(r.dir, { env: {}, force: true });
    assert.equal(readFileSync(join(r.dir, 'bitbucket-pipelines.yml'), 'utf8'), 'pipelines:\n  default:\n    - step:\n        script:\n          - make\n');
    assert.ok(existsSync(join(r.dir, 'bitbucket-pipelines.proof-pr.yml')));
    assert.ok(again.written.includes('bitbucket-pipelines.proof-pr.yml'));
    assert.ok(again.next.some((n) => /Copy the "pull-requests" and "custom" parts/.test(n)));
  } finally {
    r.cleanup();
  }
});

test('Bitbucket API: follows only Bitbucket\'s own page links, and a new comment is not sent twice after a server error', async () => {
  const answer = (status, data) => ({ ok: status < 300, status, headers: { get: () => '0' }, text: async () => JSON.stringify(data) });
  let calls = 0;
  const failing = makeBitbucketApi('Bearer tok', async () => (calls++, answer(500, { type: 'error', error: { message: 'Something went wrong' } })), { retryWaitMs: 1 });
  await assert.rejects(failing('POST', '/repositories/acme/widgets/pullrequests/7/comments', { content: { raw: 'x' } }), /Bitbucket said 500: Something went wrong/);
  assert.equal(calls, 1);
  await assert.rejects(failing('GET', 'https://evil.example.com/2.0/next'), /not sending the login/);
});
