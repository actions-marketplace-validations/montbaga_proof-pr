import { run } from './run.mjs';
import { makeRest, inBatches } from './rest.mjs';
import { ASSETS_BRANCH } from './github.mjs';

/** Gitea and Forgejo Actions also set GITHUB_ACTIONS=true. Their API address (…/api/v1) tells them apart from GitHub. */
export function inGiteaActions(env = process.env) {
  return (
    env.GITEA_ACTIONS === 'true' ||
    env.FORGEJO_ACTIONS === 'true' ||
    (env.GITHUB_ACTIONS === 'true' && /\/api\/v1\/?$/.test(env.GITHUB_API_URL ?? ''))
  );
}

/** The server, owner and repository from a Gitea or Forgejo remote, also when the server is on a sub-path. */
export function parseGiteaRemote(url) {
  const s = String(url).trim();
  let m = /^(https?):\/\/(?:[^@/\s]+@)?([^/\s]+)((?:\/[^/\s]+)*?)\/([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(s);
  if (m) return { server: `${m[1].toLowerCase()}://${m[2]}${m[3]}`, host: m[2], owner: m[4], repo: m[5] };
  m = /^(?:ssh:\/\/)?[\w.-]+@([^:/\s]+)(?::\d+)?[:/](?:[^\s]*\/)?([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/.exec(s);
  if (m) return { server: `https://${m[1]}`, host: m[1], owner: m[2], repo: m[3] };
  return null;
}

/** Find a Gitea or Forgejo login: PROOF_PR_GITEA_TOKEN, GITEA_TOKEN, FORGEJO_TOKEN, then git's saved login. */
export function getGiteaToken(root, server, env = process.env) {
  for (const k of ['PROOF_PR_GITEA_TOKEN', 'GITEA_TOKEN', 'FORGEJO_TOKEN']) {
    if (env[k]?.trim()) return { token: env[k].trim(), from: k };
  }
  let where;
  try {
    where = new URL(server);
  } catch {
    return null;
  }
  try {
    const r = run('git', ['credential', 'fill'], {
      cwd: root,
      input: `protocol=${where.protocol.replace(':', '')}\nhost=${where.host}\n\n`,
      env: { ...env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
    });
    const m = /^password=(.+)$/m.exec(r.out ?? '');
    if (r.code === 0 && m) return { token: m[1].trim(), from: "git's saved login" };
  } catch {}
  return null;
}

export function makeGiteaApi(token, base, fetchImpl = globalThis.fetch, { retryWaitMs } = {}) {
  return makeRest({ name: 'Gitea', base, auth: `token ${token}`, fetchImpl, retryWaitMs, onceFor: /\/comments$/ });
}

const notFound = (e) => e.status === 404;

/**
 * Pictures go on their own branch (never the pull request's), like on GitHub, and links point at the exact commit.
 * A picture saved earlier in the same run (the checks comment and the note share pictures) is not saved again.
 */
async function savePictures(api, { r, web, files }) {
  const out = {};
  const path = (p) => p.split('/').map(encodeURIComponent).join('/');
  const link = (sha, p) => `${web}/raw/commit/${sha}/${path(p)}`;
  const branchExists = async () => {
    try {
      await api('GET', `${r}/branches/${ASSETS_BRANCH}`);
      return true;
    } catch (e) {
      if (notFound(e)) return false;
      throw e;
    }
  };
  const save = async (batch) => {
    const res = await api('POST', `${r}/contents`, {
      message: 'proof-pr: screenshots for a pull request comment',
      ...((await branchExists()) ? { branch: ASSETS_BRANCH } : { new_branch: ASSETS_BRANCH }),
      files: batch.map((f) => ({ operation: 'create', path: f.path, content: f.data.toString('base64') })),
    });
    for (const f of batch) out[f.path] = link(res.commit.sha, f.path);
  };
  for (const batch of inBatches(files, 4 * 1024 * 1024)) {
    try {
      await save(batch);
    } catch (e) {
      if (e.status !== 422 && e.status !== 409) throw e;
      const missing = [];
      for (const f of batch) {
        try {
          const c = await api('GET', `${r}/contents/${path(f.path)}?ref=${ASSETS_BRANCH}`);
          out[f.path] = c.last_commit_sha ? link(c.last_commit_sha, f.path) : `${web}/raw/branch/${ASSETS_BRANCH}/${path(f.path)}`;
        } catch (err) {
          if (!notFound(err)) throw err;
          missing.push(f);
        }
      }
      if (missing.length) await save(missing);
    }
  }
  return out;
}

/** Pull requests and their comments on Gitea or Forgejo, in the shape the rest of proof-pr uses. */
export function giteaClient(api, { owner, repo, server }) {
  const r = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const web = `${server.replace(/\/+$/, '')}/${owner}/${repo}`;
  const full = `${owner}/${repo}`.toLowerCase();
  const shape = (pr) => (pr ? { number: pr.number, headSha: pr.head?.sha, url: pr.html_url, draft: Boolean(pr.draft) } : null);
  const commentUrl = (number, id) => `${web}/pulls/${number}#issuecomment-${id}`;
  return {
    kind: 'gitea',
    label: 'pull request',
    sign: '#',
    /** Who is posting. Only used to find this login's own comment; without it, the newest marked comment is used. */
    async me() {
      try {
        return (await api('GET', '/user')).login ?? null;
      } catch (e) {
        if ([401, 403, 404].includes(e.status)) return null;
        throw e;
      }
    },
    async findChange({ number, branch }) {
      if (number) return shape(await api('GET', `${r}/pulls/${Number(number)}`));
      for (let page = 1; page <= 40; page++) {
        const list = (await api('GET', `${r}/pulls?state=open&page=${page}&limit=50`)) ?? [];
        const pr = list.find((p) => p?.head?.ref === branch && String(p.head.repo?.full_name ?? '').toLowerCase() === full);
        if (pr) return shape(pr);
        if (!list.length) break;
      }
      return null;
    },
    async comments(number) {
      return ((await api('GET', `${r}/issues/${number}/comments`)) ?? []).map((c) => ({ id: c.id, author: c.user?.login, body: c.body }));
    },
    async createComment(number, body) {
      const c = await api('POST', `${r}/issues/${number}/comments`, { body });
      return { url: c.html_url ?? commentUrl(number, c.id) };
    },
    async updateComment(number, id, body) {
      const c = await api('PATCH', `${r}/issues/comments/${id}`, { body });
      return { url: c?.html_url ?? commentUrl(number, id) };
    },
    uploadPictures: (files) => savePictures(api, { r, web, files }),
    async reply(number, body) {
      await api('POST', `${r}/issues/${number}/comments`, { body });
    },
  };
}
