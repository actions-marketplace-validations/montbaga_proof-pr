import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { repoRoot, git, currentBranch, short, commonDir } from './git.mjs';
import { checkNote } from './check.mjs';
import { ASSETS_BRANCH } from './github.mjs';
import { detect, connect, upsert, pictureComment, ciDefaults, defaultNotePath, nowhere } from './scm.mjs';
import { shotFiles } from './shots.mjs';
import { previewPage } from './preview.mjs';

/**
 * Upload the pictures a note links to, and swap each local link for its real link. marker and me say which comment
 * the text goes into, for sites that attach pictures to that comment.
 */
export async function publishPictures(client, { root, text, number, marker, me }) {
  const { found } = shotFiles(root, text);
  if (!found.length) return text;
  const comment = client.picturesOnComment ? await pictureComment(client, number, { marker, me }) : undefined;
  const urls = await client.uploadPictures(
    found.map((p) => ({ path: `shots/${p.id}/${p.name}`, data: readFileSync(p.file) })),
    { number, comment },
  );
  let out = text;
  for (const p of found) out = out.split(p.link).join(urls[`shots/${p.id}/${p.name}`]);
  return out;
}

/**
 * Without yes: only a preview, nothing leaves the computer.
 * With yes: uploads any pictures, then posts (or updates) one comment. Never touches the PR description.
 */
export async function postNote({ cwd, file, pr, yes = false, base, api, env = process.env }) {
  const root = repoRoot(cwd);
  const ci = ciDefaults(env);
  pr = pr ?? ci.pr;
  base = base ?? ci.base;
  const notePath = file ?? defaultNotePath(root);
  if (!existsSync(notePath)) return { status: 'blocked', check: { errors: [], warnings: [], notes: [] }, reason: `There is no note at ${notePath}.` };
  const text = readFileSync(notePath, 'utf8');
  const check = checkNote(root, text, { base });
  const blocked = (reason) => ({ status: 'blocked', check, reason });
  if (check.errors.length) return blocked('The note has errors. Fix them first.');

  const where = detect(root, env);
  if (!where) return blocked(nowhere);
  const branch = currentBranch(root);
  if (!pr && !branch) return blocked(`No branch is checked out. Say which ${where.label} with --pr <number>.`);

  const pictures = shotFiles(root, text).found;
  const target = pr ? `${where.label} ${where.sign}${pr}` : `the open ${where.label} for branch "${branch}"`;
  if (!yes) {
    const page = join(commonDir(root), 'proof-pr', 'preview.html');
    mkdirSync(dirname(page), { recursive: true });
    writeFileSync(page, previewPage(root, text, { target, repo: where.display }));
    return {
      status: 'preview',
      check,
      text,
      target,
      repo: where.display,
      kind: where.kind,
      pictures: pictures.map((p) => p.file),
      assetsBranch: ['github', 'bitbucket'].includes(where.kind) ? ASSETS_BRANCH : null,
      page,
    };
  }

  const { client, reason } = connect(root, { env, api });
  if (!client) return blocked(reason);
  const found = await client.findChange({ number: pr, branch });
  if (!found) return blocked(`No open ${where.label} for branch "${branch}". Open it first, or pass --pr <number>.`);

  // The proof was made on this computer. It must be for the same code the PR shows. Bitbucket gives a short hash.
  const headSha = git(root, ['rev-parse', 'HEAD']).trim();
  const same = !found.headSha || (found.headSha.length < 40 ? headSha.startsWith(found.headSha) : found.headSha === headSha);
  if (!same) {
    return blocked(
      `${where.label} ${where.sign}${found.number} is at ${short(found.headSha)}, but your code is at ${short(headSha)}. ` +
        'Push (or pull) first, then run prove and check again, so the proof matches.',
    );
  }

  const body = await publishPictures(client, { root, text, number: found.number });
  const result = await upsert(client, found.number, body, { commit: headSha });
  return { status: 'posted', check, pr: found.number, label: where.label, sign: where.sign, pictures: pictures.length, ...result };
}
