import { readFileSync, appendFileSync } from 'node:fs';
import { getToken, makeApi } from './github.mjs';
import { inGiteaActions, getGiteaToken, makeGiteaApi } from './gitea.mjs';

const WRITE = new Set(['owner', 'admin', 'maintain', 'write']);
const TEAM = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);

/** The login for the site the run is on. Gitea and Forgejo answer the same calls as GitHub here. */
function siteApi(env) {
  if (inGiteaActions(env)) {
    const login = getGiteaToken(process.cwd(), env.GITHUB_SERVER_URL, env);
    if (!login) throw new Error('No Gitea or Forgejo login. The workflow must pass PROOF_PR_GITEA_TOKEN.');
    return makeGiteaApi(login.token, env.GITHUB_API_URL);
  }
  const login = getToken(process.cwd());
  if (!login) throw new Error('No GitHub login. The workflow must pass GH_TOKEN.');
  return makeApi(login.token);
}

/**
 * GitHub, Gitea and Forgejo: should this run go ahead, and what about the AI note ("note")?
 * - A push, or a PR marked ready for review: checks; the checks step decides about the note ("auto").
 * - "/proof-pr" from someone with write access: checks and a new note ("request").
 * - "/proof-pr refresh": checks only ("skip").
 * - Anyone else, or a PR from a fork: nothing runs from a comment.
 * Writes run, ai, note, pr, sha and base for the next job.
 */
export async function gate({ env = process.env, api } = {}) {
  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
  const output = (o) => {
    if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `${Object.entries(o).map(([k, v]) => `${k}=${v}`).join('\n')}\n`);
    return o;
  };
  const hasAi = env.HAS_AI_KEY === 'true';
  if (event.pull_request) {
    return output({
      run: 'true',
      ai: 'false', // "a team member asked for a note"; older workflows only look at this
      note: hasAi ? 'auto' : 'skip',
      pr: event.pull_request.number,
      sha: event.pull_request.head.sha,
      base: event.pull_request.base.ref,
      why: event.action === 'ready_for_review' ? 'the pull request was marked ready for review' : 'a push to the pull request',
    });
  }

  const words = String(event.comment?.body ?? '').trim().split(/\s+/);
  if (!event.issue?.pull_request || words[0] !== '/proof-pr') return output({ run: 'false', why: 'not a /proof-pr comment on a pull request' });

  const [owner, repo] = String(env.GITHUB_REPOSITORY ?? event.repository?.full_name ?? '').split('/');
  api ??= siteApi(env);
  const r = `/repos/${owner}/${repo}`;
  const who = event.comment.user?.login;

  // Gitea and Forgejo let only admins ask what someone else may do, so the run's own login cannot. Their event
  // says it instead: the site puts the commenter's own permissions in "repository.permissions".
  const fromEvent = inGiteaActions(env) ? event.repository?.permissions : undefined;
  let allowed;
  if (fromEvent) {
    allowed = Boolean(fromEvent.push || fromEvent.admin);
  } else {
    try {
      const p = await api('GET', `${r}/collaborators/${encodeURIComponent(who)}/permission`);
      allowed = WRITE.has(p.permission) || WRITE.has(p.role_name);
    } catch {
      allowed = TEAM.has(event.comment.author_association);
    }
  }
  if (!allowed) return output({ run: 'false', why: `${who} does not have write access` });

  const number = event.issue.number;
  try {
    await api('POST', `${r}/issues/comments/${event.comment.id}/reactions`, { content: 'eyes' });
  } catch {}
  const reply = (body) => api('POST', `${r}/issues/${number}/comments`, { body }).catch(() => {});

  const pr = await api('GET', `${r}/pulls/${number}`);
  if (pr.head?.repo?.full_name !== `${owner}/${repo}`) {
    await reply(
      'proof-pr does not run on pull requests from forks when started by a comment: the fork\'s code would run with this repo\'s secrets. The automatic checks still run on each push.',
    );
    return output({ run: 'false', why: 'the pull request comes from a fork' });
  }

  const wantsAi = words[1] !== 'refresh';
  if (wantsAi && !hasAi) {
    const where = inGiteaActions(env) ? 'Settings, Actions, Secrets' : 'Settings, Secrets and variables, Actions';
    await reply(
      `The AI note is turned off in this repo (there is no \`PROOF_PR_AI_KEY\` secret), so only the checks are refreshed. To turn it on, add that secret in ${where}, and choose your AI model in \`.proof-pr.json\`.`,
    );
  }
  return output({
    run: 'true',
    ai: String(wantsAi && hasAi),
    note: wantsAi && hasAi ? 'request' : 'skip',
    pr: number,
    sha: pr.head.sha,
    base: pr.base.ref,
    why: `a /proof-pr comment by ${who}`,
  });
}
