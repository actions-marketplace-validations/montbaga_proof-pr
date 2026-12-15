import { basename } from 'node:path';
import { run } from './run.mjs';

/** group/sub/project and the host from any GitLab remote address. */
export function parseGitLabRemote(url) {
  const s = String(url).trim();
  const m =
    /^(?:ssh:\/\/)?[\w.-]+@([^:/\s]+)(?::\d+)?[:/](.+?)(?:\.git)?\/?$/.exec(s) ??
    /^https?:\/\/(?:[^@/\s]+@)?([^/\s:]+)(?::\d+)?\/(.+?)(?:\.git)?\/?$/.exec(s);
  if (!m || !m[2].includes('/')) return null;
  return { host: m[1], path: m[2] };
}

/** Find a GitLab login: PROOF_PR_GITLAB_TOKEN, GITLAB_TOKEN, GL_TOKEN, then git's saved login. */
export function getGitLabToken(root, host, env = process.env) {
  for (const k of ['PROOF_PR_GITLAB_TOKEN', 'GITLAB_TOKEN', 'GL_TOKEN']) {
    if (env[k]?.trim()) return { token: env[k].trim(), from: k };
  }
  try {
    const r = run('glab', ['config', 'get', 'token', '--host', host], { env });
    if (r.code === 0 && r.out.trim()) return { token: r.out.trim(), from: 'the glab tool' };
  } catch {}
  try {
    const r = run('git', ['credential', 'fill'], {
      cwd: root,
      input: `protocol=https\nhost=${host}\n\n`,
      env: { ...env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
    });
    const m = /^password=(.+)$/m.exec(r.out ?? '');
    if (r.code === 0 && m) return { token: m[1].trim(), from: "git's saved login" };
  } catch {}
  return null;
}

const RETRY = new Set([429, 500, 502, 503, 504]);
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

function retryDelay(res, attempt, waitMs) {
  if (waitMs !== undefined) return waitMs * attempt;
  const after = Number(res.headers?.get?.('retry-after'));
  if (Number.isFinite(after) && after > 0) return Math.min(65000, after * 1000 + 500);
  const reset = Number(res.headers?.get?.('ratelimit-reset'));
  if (Number.isFinite(reset) && reset > 0) return Math.min(65000, Math.max(1000, reset * 1000 - Date.now() + 1000));
  return Math.min(65000, (res.status === 429 ? 15000 : 3000) * attempt);
}

export function makeGitLabApi(token, base, fetchImpl = globalThis.fetch, { retryWaitMs } = {}) {
  return async (method, path, body) => {
    const form = typeof FormData !== 'undefined' && body instanceof FormData;
    const init = {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'User-Agent': 'proof-pr',
        ...(body && !form ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? (form ? body : JSON.stringify(body)) : undefined,
    };
    // A new comment is never sent twice: after a server error it may already be saved. Only "too many
    // requests" (429) means it was not, so only that is tried again.
    const once = method === 'POST' && /\/notes(\?|$)/.test(path);
    let res;
    for (let attempt = 1; ; attempt++) {
      try {
        res = await fetchImpl(`${base}${path}`, init);
      } catch (e) {
        if (once || attempt >= 5 || e.name === 'TimeoutError') throw e;
        await sleep((retryWaitMs ?? 3000) * attempt);
        continue;
      }
      if (!RETRY.has(res.status) || attempt >= 5 || (once && res.status !== 429)) break;
      await sleep(retryDelay(res, attempt, retryWaitMs));
    }
    const text = await res.text();
    if (!res.ok) {
      let msg = text;
      try {
        const j = JSON.parse(text);
        msg = j.message ?? j.error ?? text;
      } catch {}
      const err = new Error(`GitLab said ${res.status}: ${typeof msg === 'string' ? msg : JSON.stringify(msg)}`);
      err.status = res.status;
      throw err;
    }
    return text ? JSON.parse(text) : null;
  };
}

/** Merge requests, their comments ("notes") and picture uploads, in the shape the rest of proof-pr uses. */
export function gitlabClient(api, { project }) {
  const p = `/projects/${project}`;
  const urls = new Map();
  const mrUrl = async (iid) => {
    if (!urls.has(iid)) urls.set(iid, (await api('GET', `${p}/merge_requests/${iid}`)).web_url);
    return urls.get(iid);
  };
  const shape = (mr) => {
    if (!mr) return null;
    urls.set(mr.iid, mr.web_url);
    return { number: mr.iid, headSha: mr.sha, url: mr.web_url, draft: Boolean(mr.draft ?? mr.work_in_progress) };
  };
  return {
    kind: 'gitlab',
    label: 'merge request',
    sign: '!',
    async me() {
      try {
        return (await api('GET', '/user')).username;
      } catch (e) {
        if (e.status === 401 || e.status === 403) return null;
        throw e;
      }
    },
    async findChange({ number, branch }) {
      if (number) return shape(await api('GET', `${p}/merge_requests/${Number(number)}`));
      const list = await api('GET', `${p}/merge_requests?state=opened&source_branch=${encodeURIComponent(branch)}`);
      return shape(list[0]);
    },
    async comments(number) {
      const all = [];
      for (let page = 1; ; page++) {
        const list = await api('GET', `${p}/merge_requests/${number}/notes?per_page=100&page=${page}&sort=asc&order_by=created_at`);
        all.push(...list.filter((n) => !n.system).map((n) => ({ id: n.id, author: n.author?.username, body: n.body })));
        if (list.length < 100) break;
      }
      return all;
    },
    async createComment(number, body) {
      const n = await api('POST', `${p}/merge_requests/${number}/notes`, { body });
      return { url: `${await mrUrl(number)}#note_${n.id}` };
    },
    async updateComment(number, id, body) {
      await api('PUT', `${p}/merge_requests/${number}/notes/${id}`, { body });
      return { url: `${await mrUrl(number)}#note_${id}` };
    },    /** GitLab keeps uploaded pictures with the project; notes can show them by their /uploads/ link. */
    async uploadPictures(files) {
      const out = {};
      for (const f of files) {
        const form = new FormData();
        form.append('file', new Blob([f.data], { type: 'image/png' }), basename(f.path));
        out[f.path] = (await api('POST', `${p}/uploads`, form)).url;
      }
      return out;
    },
    async reply(number, body) {
      await api('POST', `${p}/merge_requests/${number}/notes`, { body });
    },
  };
}
