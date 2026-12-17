import { basename } from 'node:path';
import { makeRest, inBatches } from './rest.mjs';
import { ASSETS_BRANCH } from './github.mjs';

export const BITBUCKET_API = 'https://api.bitbucket.org/2.0';

/** Workspace and repository from any Bitbucket Cloud remote address. */
export function parseBitbucketRemote(url) {
  const m = /bitbucket\.org[:/]+([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?\s*$/i.exec(String(url).trim());
  return m ? { workspace: m[1], repo: m[2] } : null;
}

/**
 * The Bitbucket login: PROOF_PR_BITBUCKET_TOKEN, an access token (repository, project or workspace) or an API token.
 * With PROOF_PR_BITBUCKET_EMAIL, the token is sent with that Atlassian account email, the other way API tokens work.
 */
export function getBitbucketAuth(env = process.env) {
  const token = env.PROOF_PR_BITBUCKET_TOKEN?.trim();
  if (!token) return null;
  const email = env.PROOF_PR_BITBUCKET_EMAIL?.trim();
  if (email) return { header: `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`, from: 'PROOF_PR_BITBUCKET_TOKEN with PROOF_PR_BITBUCKET_EMAIL' };
  return { header: `Bearer ${token}`, from: 'PROOF_PR_BITBUCKET_TOKEN' };
}

export function makeBitbucketApi(header, fetchImpl = globalThis.fetch, { retryWaitMs } = {}) {
  return makeRest({
    name: 'Bitbucket',
    base: BITBUCKET_API,
    auth: header,
    fetchImpl,
    retryWaitMs,
    onceFor: /\/comments$/,
    message: (j) => j?.error?.message ?? j?.message,
  });
}

// Bitbucket shows HTML in comments as plain text, HTML comments too. proof-pr's hidden markers (<!-- proof-pr... -->)
// are sent as Markdown link definitions, which are never shown, and turned back when read, so the rest of proof-pr
// reads the same text as on the other sites. Each marker gets an empty line before and after, so it always stands
// alone. <details> and <sub> become plain Markdown.
const MARKER_LINE = /^<!-- (\/?proof-pr[^\n]*?) -->$/gm;
const HIDDEN_LINE = /(^|\n)\[\/\/\]: # \((\/?proof-pr[^\n]*?)\)(?:\n|$)/g;

export function toBitbucket(text) {
  return String(text)
    .replace(/\r\n/g, '\n')
    .replace(/^<details><summary>(.*?)<\/summary>$/gm, '**$1**')
    .replace(/^<\/?details>$/gm, '')
    .replace(/^<sub>(.*)<\/sub>$/gm, '$1')
    .replace(MARKER_LINE, '\n[//]: # ($1)\n')
    .replace(/^\n(?=\[\/\/\]: # \(\/?proof-pr)/, '');
}

export function fromBitbucket(text) {
  return String(text ?? '')
    .replace(/\r\n/g, '\n')
    .replace(HIDDEN_LINE, (_, before, marker) => `<!-- ${marker} -->`);
}

/** Pull requests and their comments on Bitbucket Cloud, in the shape the rest of proof-pr uses. */
export function bitbucketClient(api, { workspace, repo }) {
  const r = `/repositories/${encodeURIComponent(workspace)}/${encodeURIComponent(repo)}`;
  const web = `https://bitbucket.org/${workspace}/${repo}`;
  const full = `${workspace}/${repo}`.toLowerCase();
  // Bitbucket gives a pull request's commit as a short hash. post.mjs compares it as a prefix.
  const shape = (pr) =>
    pr ? { number: pr.id, headSha: pr.source?.commit?.hash, url: pr.links?.html?.href ?? `${web}/pull-requests/${pr.id}`, draft: Boolean(pr.draft) } : null;
  const commentUrl = (number, id) => `${web}/pull-requests/${number}#comment-${id}`;
  const post = (number, body) => api('POST', `${r}/pullrequests/${number}/comments`, { content: { raw: toBitbucket(body) } });
  return {
    kind: 'bitbucket',
    label: 'pull request',
    sign: '#',
    /** Who is posting. Access tokens may not be allowed to ask; then the newest marked comment is used. */
    async me() {
      try {
        return (await api('GET', '/user')).uuid ?? null;
      } catch (e) {
        if ([401, 403, 404].includes(e.status)) return null;
        throw e;
      }
    },
    async findChange({ number, branch }) {
      if (number) return shape(await api('GET', `${r}/pullrequests/${Number(number)}`));
      const q = encodeURIComponent(`source.branch.name = "${String(branch).replace(/["\\]/g, '\\$&')}"`);
      let url = `${r}/pullrequests?state=OPEN&pagelen=50&q=${q}`;
      for (let page = 0; url && page < 40; page++) {
        const list = await api('GET', url);
        const pr = (list.values ?? []).find(
          (p) => p.source?.branch?.name === branch && String(p.source?.repository?.full_name ?? full).toLowerCase() === full,
        );
        if (pr) return shape(pr);
        url = list.next ?? null;
      }
      return null;
    },
    async comments(number) {
      const all = [];
      let url = `${r}/pullrequests/${number}/comments?pagelen=100`;
      for (let page = 0; url && page < 100; page++) {
        const list = await api('GET', url);
        for (const c of list.values ?? []) {
          if (c.deleted || c.inline || c.parent) continue;
          all.push({ id: c.id, author: c.user?.uuid, body: fromBitbucket(c.content?.raw) });
        }
        url = list.next ?? null;
      }
      return all;
    },
    async createComment(number, body) {
      const c = await post(number, body);
      return { url: c.links?.html?.href ?? commentUrl(number, c.id) };
    },
    async updateComment(number, id, body) {
      const c = await api('PUT', `${r}/pullrequests/${number}/comments/${id}`, { content: { raw: toBitbucket(body) } });
      return { url: c?.links?.html?.href ?? commentUrl(number, id) };
    },
    /** Pictures are committed to their own branch (never the pull request's), and links point at that commit. */
    async uploadPictures(files) {
      const out = {};
      for (const batch of inBatches(files)) {
        const form = new FormData();
        form.append('branch', ASSETS_BRANCH);
        form.append('message', 'proof-pr: screenshots for a pull request comment');
        for (const f of batch) form.append(f.path, new Blob([f.data], { type: 'image/png' }), basename(f.path));
        const res = await api('POST', `${r}/src`, form);
        let sha = /\/commit\/([0-9a-f]{40})\b/.exec(res?.location ?? '')?.[1];
        sha ??= (await api('GET', `${r}/refs/branches/${ASSETS_BRANCH}`)).target?.hash;
        if (!sha) throw new Error('Bitbucket did not say which commit holds the pictures.');
        for (const f of batch) out[f.path] = `${web}/raw/${sha}/${f.path.split('/').map(encodeURIComponent).join('/')}`;
      }
      return out;
    },
    async reply(number, body) {
      await post(number, body);
    },
  };
}
