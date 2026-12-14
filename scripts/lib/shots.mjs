import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot, resolveBase, changeSet, commonDir, short, shownBase, baseLabel } from './git.mjs';
import { openWorktrees } from './worktrees.mjs';
import { launchBrowser } from './browser.mjs';
import { serveFolder, startServer, resolveInside } from './serve.mjs';
import { runShell } from './run.mjs';
import { comparePng, cropRows, pngSize } from './png.mjs';
import { hashText, codeSpan } from './blocks.mjs';
import { saveRecord, newId } from './prove.mjs';
import { detect } from './scm.mjs';

export const SHOT_LINK = /proof-pr-shot:\/\/([0-9a-f]{12})\/([\w.-]+\.png)/g;
export const shotsDir = (root, id) => join(commonDir(root), 'proof-pr', 'shots', id);

const VIEWS = { desktop: { width: 1280, height: 900, mobile: false }, phone: { width: 390, height: 844, mobile: true } };
const MARGIN = 120;
const MAX_TALL = 1600;

const slug = (s) =>
  s
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
    .slice(0, 50) || 'home';

function describe(diff, before, after) {
  if (!before.png && !after.png) return `Could not take either picture (old: ${before.missing}; new: ${after.missing}).`;
  if (!before.png) return `New: this was not on the old page (${before.missing}).`;
  if (!after.png) return `Gone: this is no longer on the new page (${after.missing}).`;
  if (!diff) return 'Could not compare the two pictures.';
  if (diff.changed === 0) return 'No visible change.';
  const pct = diff.percent < 0.1 ? 'less than 0.1%' : `about ${diff.percent.toFixed(1)}%`;
  const areas = diff.boxes?.length ?? 0;
  let text = `${areas} area${areas === 1 ? '' : 's'} changed (${pct} of the picture), between ${diff.rows.top} px and ${diff.rows.bottom} px from the top of the page.`;
  if (diff.sizeChanged) text += ` The page size changed too (${before.size.width}×${before.size.height} → ${after.size.width}×${after.size.height}).`;
  const skipped = [];
  if (diff.moved) skipped.push(`${diff.moved} area${diff.moved === 1 ? '' : 's'} that only moved`);
  if (diff.unstable) skipped.push('parts that change on every load, like live timings');
  if (skipped.length) text += ` Not boxed: ${skipped.join(', and ')}.`;
  return text;
}

export async function shots(cwd, opts = {}) {
  const pages = [].concat(opts.page ?? []).filter(Boolean);
  if (!pages.length) throw new Error('Say which page to photograph: --page <file or path>, for example --page index.html');
  const root = repoRoot(cwd);
  const baseRef = resolveBase(root, opts.base);
  const ch = changeSet(root, baseRef);
  if (ch.baseSha === ch.headSha) throw new Error(`Nothing to compare: this branch has nothing that ${shownBase(baseRef)} does not have.`);

  // Azure DevOps shows comments in a narrow column, where two pictures side by side become small.
  // There they go one under the other, each as wide as the comment. "layout": "side" or "stacked" chooses.
  let stacked = opts.layout === 'stacked';
  if (!opts.layout) {
    try {
      stacked = detect(root, opts.env ?? process.env)?.kind === 'azure';
    } catch {}
  }

  const views = [['desktop', { ...VIEWS.desktop, width: Number(opts.width ?? 1280) }]];
  if (opts.phone) views.push(['phone', VIEWS.phone]);
  const siteRoot = opts.root ?? '.';
  const timeoutMs = Math.max(1, Number(opts.timeout ?? 600)) * 1000;
  const id = newId();
  const outDir = shotsDir(root, id);
  mkdirSync(outDir, { recursive: true });

  const wt = openWorktrees(root, ch, { bring: opts.bring ?? [], link: opts.link ?? [] });
  const raw = {}; // key -> { before, after }
  let browser;
  let cleaned = false;
  try {
    browser = await launchBrowser();
    for (const side of ['before', 'after']) {
      const s = wt.sides[side];
      if (opts.setup) {
        const r = runShell(opts.setup, { cwd: s.dir, timeoutMs });
        if (r.code !== 0) throw new Error(`The setup command failed on the ${side === 'before' ? 'old' : 'new'} code:\n${wt.clean(r.output).slice(-1500)}`);
      }
      const server = opts.serve
        ? await startServer(opts.serve, { cwd: s.dir, port: Number(opts.port ?? 3000) })
        : await serveFolder(join(s.dir, siteRoot));
      try {
        for (const page of pages) {
          for (const [viewName, view] of views) {
            const key = `${page}|${viewName}`;
            raw[key] ??= {};
            if (!opts.serve && !resolveInside(join(s.dir, siteRoot), page)) {
              raw[key][side] = { png: null, missing: 'the file is not in this version of the code' };
              continue;
            }
            const url = `http://127.0.0.1:${server.port}/${page.replace(/^\/+/, '')}`;
            const shotOptions = { ...view, full: !opts.selector, selector: opts.selector, waitMs: Number(opts.wait ?? 400) };
            raw[key][side] = await browser.shoot(url, shotOptions);
            // The new page is photographed twice: what differs between the two changes on every load.
            if (side === 'after' && raw[key].after.png) raw[key].afterAgain = (await browser.shoot(url, shotOptions)).png;
          }
        }
      } finally {
        await server.close();
      }
    }
  } finally {
    if (browser) await browser.close();
    cleaned = wt.close({ keep: opts.keep }).cleaned;
  }

  // Compare, crop to the part that changed, and save the pictures.
  const sections = [];
  const files = [];
  const save = (name, buf) => {
    writeFileSync(join(outDir, name), buf);
    files.push(name);
    return `proof-pr-shot://${id}/${name}`;
  };
  for (const page of pages) {
    for (const [viewName, view] of views) {
      const { before, after } = raw[`${page}|${viewName}`];
      for (const r of [before, after]) if (r.png) r.size = pngSize(r.png);
      let diff = null;
      if (before.png && after.png) {
        try {
          diff = comparePng(before.png, after.png, { afterAgain: raw[`${page}|${viewName}`].afterAgain });
        } catch {}
      }
      // Long pages are cut to the changed part (or the top, if nothing changed), so the pictures stay readable.
      const fullHeight = Math.max(before.size?.height ?? 0, after.size?.height ?? 0);
      let top = 0;
      let bottom = fullHeight - 1;
      if (!opts.selector && !opts.noCrop && bottom + 1 > MAX_TALL) {
        if (diff?.rows) {
          top = Math.max(0, diff.rows.top - MARGIN);
          bottom = Math.min(bottom, diff.rows.bottom + MARGIN, top + MAX_TALL - 1);
        } else {
          bottom = view.height - 1;
        }
      }
      const cut = (buf) => (top === 0 && bottom + 1 >= pngSize(buf).height ? buf : cropRows(buf, top, bottom));
      const base = `${slug(page)}${opts.selector ? '-part' : ''}-${viewName}`;
      const cell = (r, side) => (r.png ? `![${side}](${save(`${base}-${side}.png`, cut(r.png))})` : `Not on this version (${r.missing})`);
      const beforeCell = cell(before, 'before');
      const afterCell = cell(after, 'after');
      const wasCut = top > 0 || bottom + 1 < fullHeight;
      const beforeLabel = `Before: ${baseLabel(baseRef, ch.baseSha, codeSpan)}`;
      const afterLabel = `After: this PR at ${codeSpan(short(ch.headSha))}`;
      const pictures = stacked
        ? [beforeLabel, '', beforeCell, '', afterLabel, '', afterCell]
        : [`| ${beforeLabel} | ${afterLabel} |`, '|---|---|', `| ${beforeCell} | ${afterCell} |`];
      const lines = [
        `**Page ${codeSpan(page)}, ${view.width} px wide${viewName === 'phone' ? ' (phone)' : ''}**` +
          `${opts.selector ? `, only ${codeSpan(opts.selector)}` : ''}${wasCut ? `, cut to ${top}-${bottom} px from the top` : ''}`,
        '',
        ...pictures,
        '',
        `**What changed:** ${describe(diff, before, after)}`,
      ];
      if (diff && diff.changed > 0) {
        lines.push(
          '',
          '<details><summary>Show where it changed (red boxes)</summary>',
          '',
          `![Difference](${save(`${base}-diff.png`, cut(diff.png))})`,
          '',
          '</details>',
        );
      }
      sections.push(lines.join('\n'));
    }
  }

  const facts = [];
  if (opts.serve) facts.push(`- Served with ${codeSpan(opts.serve)} on port ${Number(opts.port ?? 3000)}`);
  else if (siteRoot !== '.') facts.push(`- Pages served from ${codeSpan(siteRoot)}`);
  if (opts.setup) facts.push(`- Setup command (run on both): ${codeSpan(opts.setup)}`);
  if (wt.linked.length) facts.push(`- Linked from the project folder (the same for both): ${wt.linked.map(codeSpan).join(', ')}`);
  facts.push('- Animations were turned off so both pictures are taken the same way, and the new page was photographed twice to spot parts that change on every load.');

  const inner = [...facts, '', sections.join('\n\n')].join('\n');
  const block = `<!-- proof-pr:shots id=${id} -->\n\n${inner}\n\n<!-- /proof-pr:shots -->`;
  const record = {
    id,
    kind: 'shots',
    baseRef,
    baseSha: ch.baseSha,
    headSha: ch.headSha,
    pages,
    files,
    summary: sections.map((s) => /\*\*What changed:\*\* (.+)/.exec(s)?.[1]).filter(Boolean),
    block,
    blockHash: hashText(inner),
    createdAt: new Date().toISOString(),
  };
  saveRecord(root, record);
  return {
    id,
    block,
    files: files.map((f) => join(outDir, f)),
    changed: sections.length,
    notes: wt.notes,
    cleaned,
    record,
  };
}

/** Local files behind every picture link in a note, and the ones that are missing. */
export function shotFiles(root, md) {
  const found = [];
  const missing = [];
  const seen = new Set();
  for (const m of md.matchAll(SHOT_LINK)) {
    if (seen.has(m[0])) continue;
    seen.add(m[0]);
    const file = join(shotsDir(root, m[1]), m[2]);
    (existsSync(file) ? found : missing).push({ link: m[0], id: m[1], name: m[2], file });
  }
  return { found, missing };
}
