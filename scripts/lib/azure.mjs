import { run } from './run.mjs';

const dec = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** Organization, project and repository from any Azure DevOps (Azure Repos) remote address. */
export function parseAzureRemote(url) {
  const s = String(url).trim();
  let m = /^https?:\/\/(?:[^@/\s]+@)?dev\.azure\.com\/([^/\s]+)\/([^/\s]+)\/_git\/([^/\s?#]+?)\/?$/i.exec(s);
  if (m) return { org: dec(m[1]), project: dec(m[2]), repo: dec(m[3]), collection: `https://dev.azure.com/${m[1]}/`, host: 'dev.azure.com' };
  m = /^(?:ssh:\/\/)?[\w.-]+@(?:ssh\.dev\.azure\.com|vs-ssh\.visualstudio\.com):v3\/([^/\s]+)\/([^/\s]+)\/([^/\s]+?)\/?$/i.exec(s);
  if (m) return { org: dec(m[1]), project: dec(m[2]), repo: dec(m[3]), collection: `https://dev.azure.com/${m[1]}/`, host: 'dev.azure.com' };
  m = /^https?:\/\/(?:[^@/\s]+@)?([\w-]+)\.visualstudio\.com\/(?:DefaultCollection\/)?([^/\s]+)\/_git\/([^/\s?#]+?)\/?$/i.exec(s);
  if (m) {
    return { org: m[1], project: dec(m[2]), repo: dec(m[3]), collection: `https://${m[1]}.visualstudio.com/`, host: `${m[1]}.visualstudio.com` };
  }
  return null;
}

/**
 * Find an Azure DevOps login: PROOF_PR_AZURE_TOKEN or AZURE_DEVOPS_EXT_PAT (personal access tokens),
 * SYSTEM_ACCESSTOKEN (the pipeline's own login), then git's saved login.
 */
export function getAzureToken(root, host, env = process.env, repoPath = '') {
  for (const k of ['PROOF_PR_AZURE_TOKEN', 'AZURE_DEVOPS_EXT_PAT']) {
    if (env[k]?.trim()) return { token: env[k].trim(), scheme: 'basic', from: k };
  }
  if (env.SYSTEM_ACCESSTOKEN?.trim()) return { token: env.SYSTEM_ACCESSTOKEN.trim(), scheme: 'bearer', from: 'SYSTEM_ACCESSTOKEN' };
  const asked = [[false, `protocol=https\nhost=${host}\n\n`]];
  if (repoPath) asked.unshift([true, `protocol=https\nhost=${host}\npath=${repoPath}\n\n`]);
  for (const [withPath, input] of asked) {
    try {
      const r = run(
        'git',
        ['-c', `credential.useHttpPath=${withPath}`, '-c', `credential.https://${host}.useHttpPath=${withPath}`, 'credential', 'fill'],
        {
          cwd: root,
          input,
          env: { ...env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
        },
      );
      const m = /^password=(.+)$/m.exec(r.out ?? '');
      if (r.code === 0 && m) return { token: m[1].trim(), scheme: 'auto', from: "git's saved login" };
    } catch {}
  }
  return null;
}

const API_VERSION = '7.1';
const PREVIEW_NEEDED = /-preview flag must be supplied/i;
const RETRY = new Set([429, 500, 502, 503, 504]);
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const withVersion = (url) => (/[?&]api-version=/.test(url) ? url : `${url}${url.includes('?') ? '&' : '?'}api-version=${API_VERSION}`);
const asPreview = (url) => url.replace(/([?&]api-version=)([\d.]+)(?=&|$)/, '$1$2-preview');

/**
 * Azure DevOps answers a bad login with 203 and a sign-in page, not 401. Both count as "not logged in".
 * Some of its calls are still "preview" and refuse a plain version number; those are asked again as preview.
 */
export function makeAzureApi(token, scheme = 'bearer', fetchImpl = globalThis.fetch, { retryWaitMs } = {}) {
  const header = (s) => (s === 'basic' ? `Basic ${Buffer.from(`:${token}`).toString('base64')}` : `Bearer ${token}`);
  let current = scheme === 'auto' ? 'bearer' : scheme;
  const send = async (method, full, body, binary) => {
    const init = {
      method,
      headers: {
        Authorization: header(current),
        Accept: 'application/json',
        'User-Agent': 'proof-pr',
        ...(body !== undefined ? { 'Content-Type': binary ? 'application/octet-stream' : 'application/json' } : {}),
      },
      body: body === undefined ? undefined : binary ? body : JSON.stringify(body),
    };
    // A new comment thread is never sent twice: after a server error it may already be saved. Only "too many
    // requests" (429) means it was not, so only that is tried again.
    const once = method === 'POST' && /\/threads(\?|$)/.test(full);
    for (let attempt = 1; ; attempt++) {
      let res;
      try {
        res = await fetchImpl(full, init);
      } catch (e) {
        if (once || attempt >= 5 || e.name === 'TimeoutError') throw e;
        await sleep((retryWaitMs ?? 3000) * attempt);
        continue;
      }
      if (!RETRY.has(res.status) || attempt >= 5 || (once && res.status !== 429)) return res;
      const after = Number(res.headers?.get?.('retry-after'));
      const wait = retryWaitMs !== undefined ? retryWaitMs * attempt : Number.isFinite(after) && after > 0 ? Math.min(65000, after * 1000 + 500) : Math.min(65000, (res.status === 429 ? 10000 : 3000) * attempt);
      await sleep(wait);
    }
  };
  return async (method, url, body, { binary = false } = {}) => {
    let full = withVersion(url);
    let res = await send(method, full, body, binary);
    if ((res.status === 401 || res.status === 203) && scheme === 'auto' && current === 'bearer') {
      current = 'basic';
      res = await send(method, full, body, binary);
    }
    let text = await res.text();
    if (res.status === 400 && PREVIEW_NEEDED.test(text) && asPreview(full) !== full) {
      full = asPreview(full);
      res = await send(method, full, body, binary);
      text = await res.text();
    }
    if (res.status === 203 || res.status === 401) {
      const err = new Error('Azure DevOps said the login is not valid (401).');
      err.status = 401;
      throw err;
    }
    if (!res.ok) {
      let msg = text.slice(0, 300);
      try {
        msg = JSON.parse(text).message ?? msg;
      } catch {}
      const err = new Error(`Azure DevOps said ${res.status}: ${msg}`);
      err.status = res.status;
      throw err;
    }
    return text ? JSON.parse(text) : null;
  };
}

/** Pull requests, their comment threads and attachments, in the shape the rest of proof-pr uses. */
export function azureClient(api, { collection, project, repo }) {
  const repoApi = `${collection}${encodeURIComponent(project)}/_apis/git/repositories/${encodeURIComponent(repo)}`;
  const web = (id) => `${collection}${encodeURIComponent(project)}/_git/${encodeURIComponent(repo)}/pullrequest/${id}`;
  const shape = (pr) =>
    pr ? { number: pr.pullRequestId, headSha: pr.lastMergeSourceCommit?.commitId, url: web(pr.pullRequestId), draft: Boolean(pr.isDraft) } : null;
  const createComment = async (number, body) => {
    // A closed thread never counts as an open review comment, so it cannot block completing the pull request.
    const t = await api('POST', `${repoApi}/pullrequests/${number}/threads`, {
      comments: [{ parentCommentId: 0, content: body, commentType: 'text' }],
      status: 'closed',
    });
    return { url: `${web(number)}?discussionId=${t.id}` };
  };
  return {
    kind: 'azure',
    label: 'pull request',
    sign: '!',
    /** Who is posting. Only used to find this login's own comment; without it, the newest marked comment is used. */
    async me() {
      try {
        return (await api('GET', `${collection}_apis/connectionData?api-version=${API_VERSION}-preview`)).authenticatedUser?.id ?? null;
      } catch (e) {
        if ([400, 401, 403, 404].includes(e.status)) return null;
        throw e;
      }
    },
    async findChange({ number, branch }) {
      if (number) return shape(await api('GET', `${repoApi}/pullrequests/${Number(number)}`));
      const ref = encodeURIComponent(`refs/heads/${branch}`);
      return shape((await api('GET', `${repoApi}/pullrequests?searchCriteria.sourceRefName=${ref}&searchCriteria.status=active`)).value?.[0]);
    },
    async comments(number) {
      const threads = (await api('GET', `${repoApi}/pullrequests/${number}/threads`)).value ?? [];
      return threads
        .filter((t) => !t.isDeleted && t.comments?.length && !t.comments[0].isDeleted)
        .map((t) => ({ id: `${t.id}:${t.comments[0].id}`, author: t.comments[0].author?.id, body: t.comments[0].content ?? '' }));
    },
    createComment,
    async updateComment(number, id, body) {
      const [threadId, commentId] = String(id).split(':');
      await api('PATCH', `${repoApi}/pullrequests/${number}/threads/${threadId}/comments/${commentId}`, { content: body });
      return { url: `${web(number)}?discussionId=${threadId}` };
    },    /**
     * Pictures become attachments of the pull request itself. A name is used once per pull request, and each
     * name holds the run's id, so a picture already attached (by the checks comment in the same run) is reused.
     */
    async uploadPictures(files, { number } = {}) {
      if (!number) throw new Error('Azure DevOps needs the pull request number to attach pictures.');
      const attachments = `${repoApi}/pullRequests/${number}/attachments`;
      let existing = null;
      const out = {};
      for (const f of files) {
        const name = f.path.replace(/[\\/]/g, '-');
        try {
          const r = await api('POST', `${attachments}/${encodeURIComponent(name)}?api-version=${API_VERSION}-preview.1`, f.data, { binary: true });
          out[f.path] = r.url;
        } catch (e) {
          if (e.status !== 400 && e.status !== 409) throw e;
          existing ??= (await api('GET', `${attachments}?api-version=${API_VERSION}-preview.1`)).value ?? [];
          const same = existing.find((a) => a.displayName === name && !a.isDeleted);
          if (!same?.url) throw e;
          out[f.path] = same.url;
        }
      }
      return out;
    },
    reply: createComment,
  };
}
