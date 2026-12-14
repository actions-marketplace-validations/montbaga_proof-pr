import { run } from './run.mjs';

export const MARKER = '<!-- proof-pr -->';

export function parseRemote(url) {
  const m = /github\.com[:/]+([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?\s*$/i.exec(String(url).trim());
  return m ? { owner: m[1], repo: m[2] } : null;
}

/**
 * Find a GitHub login without asking the user to paste anything.
 * Order: GH_TOKEN, GITHUB_TOKEN, the gh tool, then git's own saved login.
 * The token is only kept in memory and only sent to api.github.com.
 */
export function getToken(root) {
  for (const k of ['GH_TOKEN', 'GITHUB_TOKEN']) {
    if (process.env[k]?.trim()) return { token: process.env[k].trim(), from: k };
  }
  try {
    const r = run('gh', ['auth', 'token']);
    if (r.code === 0 && r.out.trim()) return { token: r.out.trim(), from: 'the gh tool' };
  } catch {}
  try {
    const r = run('git', ['credential', 'fill'], {
      cwd: root,
      input: 'protocol=https\nhost=github.com\n\n',
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
    });
    const m = /^password=(.+)$/m.exec(r.out ?? '');
    if (r.code === 0 && m) return { token: m[1].trim(), from: "git's saved login" };
  } catch {}
  return null;
}

export function makeApi(token, fetchImpl = globalThis.fetch) {
  return async (method, path, body) => {
    const res = await fetchImpl(`https://api.github.com${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'proof-pr',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    if (!res.ok) {
      let msg = text;
      try {
        msg = JSON.parse(text).message;
      } catch {}
      const err = new Error(`GitHub said ${res.status}: ${msg}`);
      err.status = res.status;
      throw err;
    }
    return text ? JSON.parse(text) : null;
  };
}

/** Who the login belongs to. A GitHub Action's own login cannot ask, so it gets the Actions bot name. */
export async function whoAmI(api) {
  try {
    return (await api('GET', '/user')).login;
  } catch (e) {
    if (e.status === 403 || e.status === 401) return 'github-actions[bot]';
    throw e;
  }
}

export async function listComments(api, { owner, repo, pr }) {
  const all = [];
  for (let page = 1; ; page++) {
    const list = await api('GET', `/repos/${owner}/${repo}/issues/${pr}/comments?per_page=100&page=${page}`);
    all.push(...list);
    if (list.length < 100) break;
  }
  return all;
}

export const ASSETS_BRANCH = 'proof-pr-assets';

/**
 * Save pictures on their own branch (never the PR's branch) and return a link for each.
 * Links point at the exact commit, so they never change later.
 */
export async function uploadImages(api, { owner, repo, files, branch = ASSETS_BRANCH }) {
  const r = `/repos/${owner}/${repo}`;
  let parent = null;
  let baseTree = null;
  try {
    const ref = await api('GET', `${r}/git/ref/heads/${branch}`);
    parent = ref.object.sha;
    baseTree = (await api('GET', `${r}/git/commits/${parent}`)).tree.sha;
  } catch (e) {
    if (e.status !== 404) throw e;
  }
  const tree = [];
  for (const f of files) {
    const blob = await api('POST', `${r}/git/blobs`, { content: f.data.toString('base64'), encoding: 'base64' });
    tree.push({ path: f.path, mode: '100644', type: 'blob', sha: blob.sha });
  }
  const t = await api('POST', `${r}/git/trees`, baseTree ? { base_tree: baseTree, tree } : { tree });
  const commit = await api('POST', `${r}/git/commits`, {
    message: 'proof-pr: screenshots for a pull request comment',
    tree: t.sha,
    parents: parent ? [parent] : [],
  });
  if (parent) await api('PATCH', `${r}/git/refs/heads/${branch}`, { sha: commit.sha, force: false });
  else await api('POST', `${r}/git/refs`, { ref: `refs/heads/${branch}`, sha: commit.sha });
  return Object.fromEntries(files.map((f) => [f.path, `https://github.com/${owner}/${repo}/raw/${commit.sha}/${f.path}`]));
}

