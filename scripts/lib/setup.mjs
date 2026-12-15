import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync, cpSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { repoRoot, listFiles, gitOk } from './git.mjs';
import { CONFIG_FILE } from './config.mjs';
import { detectRunner, hasWebPages } from './suggest.mjs';
import { detect } from './scm.mjs';
import { aiAuto } from './plan.mjs';

export const MADE_BY = '# Made by proof-pr setup-ci.';
export const SKILL_DIR = '.claude/skills/proof-pr';
const TOOL = `${SKILL_DIR}/scripts/proof-pr.mjs`;
const FILES = {
  github: ['.github/workflows/proof-pr.yml'],
  gitlab: ['.gitlab/proof-pr.gitlab-ci.yml'],
  azure: ['.azure-pipelines/proof-pr.yml', '.azure-pipelines/proof-pr-note.yml'],
};

export function githubWorkflow({ node, shots }) {
  return `${MADE_BY}
# On every push to a pull request: runs the tests on the old and the new code (and screenshots,
# if set up) and keeps one comment up to date. Free, no AI.
# If the PROOF_PR_AI_KEY secret is set, your AI model also writes a note by itself, once per pull request,
# when it is ready for review (never on drafts). Change this in .proof-pr.json: "ai": { "auto": "once" },
# "every-push" or "off". A team member (write access) can comment on a pull request:
#   /proof-pr          checks, plus a new note written by your AI model
#   /proof-pr refresh  checks only
# The AI model is chosen in .proof-pr.json ("ai"). To update the tool, run setup-ci again.
name: proof-pr

on:
  pull_request:
    types: [opened, synchronize, reopened, ready_for_review]
  issue_comment:
    types: [created]

permissions:
  contents: ${shots ? 'write   # only to save screenshots on the proof-pr-assets branch' : 'read'}
  pull-requests: write
  issues: write

concurrency:
  group: proof-pr-\${{ github.event.pull_request.number || github.event.issue.number }}
  cancel-in-progress: \${{ github.event_name == 'pull_request' }}

jobs:
  gate:
    if: github.event_name == 'pull_request' || (github.event.issue.pull_request && startsWith(github.event.comment.body, '/proof-pr'))
    runs-on: ubuntu-latest
    outputs:
      run: \${{ steps.gate.outputs.run }}
      note: \${{ steps.gate.outputs.note }}
      pr: \${{ steps.gate.outputs.pr }}
      sha: \${{ steps.gate.outputs.sha }}
      base: \${{ steps.gate.outputs.base }}
    steps:
      - uses: actions/checkout@v5
        with:
          persist-credentials: false
      - uses: actions/setup-node@v5
        with:
          node-version: 22
      - id: gate
        run: node ${TOOL} gate
        env:
          GH_TOKEN: \${{ secrets.GITHUB_TOKEN }}
          HAS_AI_KEY: \${{ secrets.PROOF_PR_AI_KEY != '' }}

  proof:
    needs: gate
    if: needs.gate.outputs.run == 'true'
    runs-on: ubuntu-latest
    timeout-minutes: 40
    env:
      PR: \${{ needs.gate.outputs.pr }}
      BASE: origin/\${{ needs.gate.outputs.base }}
      NOTE: \${{ needs.gate.outputs.note }}
    steps:
      - uses: actions/checkout@v5
        with:
          ref: \${{ needs.gate.outputs.sha }}
          fetch-depth: 0
          persist-credentials: false
      - uses: actions/setup-node@v5
        with:
          node-version: 22
${node ? '      - name: Install packages\n        run: npm ci\n' : ''}      - name: Refresh the checks comment (and decide whether this run writes the AI note)
        run: node ${TOOL} refresh --pr "$PR" --base "$BASE" --note "$NOTE"
        env:
          GH_TOKEN: \${{ secrets.GITHUB_TOKEN }}
          PROOF_PR_AI_KEY_SET: \${{ secrets.PROOF_PR_AI_KEY != '' }}
      - name: Write the note with your AI model (no GitHub login, runs none of the pull request's code)
        if: needs.gate.outputs.note != 'skip'
        run: node ${TOOL} note --reuse-only --base "$BASE" \${{ needs.gate.outputs.note == 'auto' && '--auto' || '' }}
        env:
          PROOF_PR_AI_KEY: \${{ secrets.PROOF_PR_AI_KEY }}
      - name: Post the note (into the one proof-pr comment; if the AI failed, the comment says so)
        if: \${{ !cancelled() && needs.gate.outputs.note != 'skip' }}
        run: node ${TOOL} post --yes --if-note --into-checks --pr "$PR" --base "$BASE"
        env:
          GH_TOKEN: \${{ secrets.GITHUB_TOKEN }}
`;
}

export function gitlabPipeline({ node, shots }) {
  const before = [
    '    - git fetch --no-tags origin "+refs/heads/${CI_MERGE_REQUEST_TARGET_BRANCH_NAME}:refs/remotes/origin/${CI_MERGE_REQUEST_TARGET_BRANCH_NAME}"',
  ];
  if (shots) before.push('    - apt-get update -qq && apt-get install -y -qq --no-install-recommends chromium > /dev/null');
  if (node) before.push('    - npm ci');
  return `${MADE_BY}
# Include it from .gitlab-ci.yml:
#   include:
#     - local: .gitlab/proof-pr.gitlab-ci.yml
# On every merge request push: runs the tests on the old and the new code (and screenshots, if set up)
# and keeps one comment up to date. Free, no AI.
# If the masked CI/CD variable PROOF_PR_AI_KEY is set, your AI model also writes a note by itself, once per
# merge request, when it is not a draft. Change this in .proof-pr.json: "ai": { "auto": "once" },
# "every-push" or "off". For a new note, a team member clicks Run on the "proof-pr-note" job.
# The AI model is chosen in .proof-pr.json ("ai").
# Posting needs a masked CI/CD variable PROOF_PR_GITLAB_TOKEN: a project access token with the "api" scope.
# If your pipeline has no "test" stage, change "stage" below.

.proof-pr:
  image: node:22-bookworm
  stage: test
  interruptible: true
  resource_group: proof-pr-$CI_MERGE_REQUEST_IID
  variables:
    GIT_DEPTH: "0"
    PROOF_PR_TOOL: ${TOOL}
  before_script:
${before.join('\n')}

proof-pr:
  extends: .proof-pr
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"
  script:
    - export PROOF_PR_AI_KEY_SET=$([ -n "$PROOF_PR_AI_KEY" ] && echo true || echo false)
    # The checks run the merge request's code, so they never see the AI key.
    - PROOF_PR_AI_KEY= node "$PROOF_PR_TOOL" refresh
    # The AI step has no GitLab login and runs none of the merge request's code. It writes only if the checks decided so.
    - if [ "$PROOF_PR_AI_KEY_SET" = true ]; then PROOF_PR_GITLAB_TOKEN= CI_JOB_TOKEN= node "$PROOF_PR_TOOL" note --reuse-only --auto; fi
    - PROOF_PR_AI_KEY= node "$PROOF_PR_TOOL" post --yes --if-note --into-checks
  allow_failure: true

proof-pr-note:
  extends: .proof-pr
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"
      when: manual
      allow_failure: true
  script:
    - if [ -z "$PROOF_PR_AI_KEY" ]; then echo "The AI note is off in this project. Add a masked CI/CD variable PROOF_PR_AI_KEY to turn it on."; exit 0; fi
    - export PROOF_PR_AI_KEY_SET=true
    - PROOF_PR_AI_KEY= node "$PROOF_PR_TOOL" refresh --note request
    # If the AI fails, the next line still runs and the comment says so; then the job shows the failure.
    - PROOF_PR_GITLAB_TOKEN= CI_JOB_TOKEN= node "$PROOF_PR_TOOL" note --reuse-only || NOTE_FAILED=1
    - PROOF_PR_AI_KEY= node "$PROOF_PR_TOOL" post --yes --if-note --into-checks
    - exit \${NOTE_FAILED:-0}
`;
}

/**
 * Azure Pipelines steps. note: "auto" (the automatic checks: the AI note by the "ai": { "auto" } setting)
 * or "request" (a team member clicked Queue: always a new note).
 */
function azureSteps({ node, note, group }) {
  const where = `this pipeline${group ? ` or to the variable group ${group.replace(/["$`\\]/g, '')}` : ''}`;
  return `pool:
  vmImage: ubuntu-latest

steps:
  - checkout: self
    fetchDepth: 0
    persistCredentials: false
  - task: UseNode@1
    inputs:
      version: '22.x'
  - script: |
      case "$PROOF_PR_AI_KEY" in ""|'$('*) SET=false;; *) SET=true;; esac
      echo "##vso[task.setvariable variable=PROOF_PR_AI_KEY_SET]$SET"
      echo "AI key: $SET"
    displayName: Is there an AI key? (says only yes or no)
    env:
      PROOF_PR_AI_KEY: $(PROOF_PR_AI_KEY)
  - script: |
      set -e
      TARGET="\${SYSTEM_PULLREQUEST_TARGETBRANCH#refs/heads/}"
      # The checkout keeps no login (persistCredentials: false), so the code under test cannot read it.
      # The target branch is usually fetched already; if not, fetch it with the pipeline's token for this step only.
      if ! git rev-parse -q --verify "refs/remotes/origin/\${TARGET}" > /dev/null; then
        git -c http.extraheader="AUTHORIZATION: bearer \${SYSTEM_ACCESSTOKEN}" fetch --no-tags origin "+refs/heads/\${TARGET}:refs/remotes/origin/\${TARGET}"
      fi
      git checkout --detach "$SYSTEM_PULLREQUEST_SOURCECOMMITID"
    displayName: Get the pull request's own code
    env:
      SYSTEM_ACCESSTOKEN: $(System.AccessToken)
${node ? '  - script: npm ci\n    displayName: Install packages\n' : ''}  - script: node ${TOOL} refresh${note === 'request' ? ' --note request' : ''}
    displayName: Refresh the proof-pr comment (and decide whether this run writes the AI note)
    env:
      SYSTEM_ACCESSTOKEN: $(System.AccessToken)
      PROOF_PR_AI_KEY_SET: $(PROOF_PR_AI_KEY_SET)
  - script: |
      if [ "$PROOF_PR_AI_KEY_SET" != true ]; then echo "The AI note is off: add a secret variable PROOF_PR_AI_KEY to ${where}."; exit 0; fi
      node ${TOOL} note --reuse-only${note === 'auto' ? ' --auto' : ''}
    displayName: Write the note with your AI model (no Azure DevOps login, runs none of the pull request's code)
    env:
      PROOF_PR_AI_KEY: $(PROOF_PR_AI_KEY)
  - script: node ${TOOL} post --yes --if-note --into-checks
    displayName: Post the note (into the one proof-pr comment; if the AI failed, the comment says so)
    condition: succeededOrFailed()
    env:
      SYSTEM_ACCESSTOKEN: $(System.AccessToken)
`;
}

/** A variable group that holds PROOF_PR_AI_KEY. Secrets reach only the steps that name them in "env:". */
function azureGroup(group) {
  if (!group) return '';
  return `
# The secret PROOF_PR_AI_KEY comes from the variable group "${group}" (Pipelines, Library).
# Secrets reach only the steps that name them in "env:" below (the key check and the AI step),
# never the pull request's code.
variables:
  - group: '${group.replace(/'/g, "''")}'
`;
}

export function azurePipelines({ node, group }) {
  const checks = `${MADE_BY}
# On every pull request push: runs the tests on the old and the new code (and screenshots, if set up)
# and keeps one comment up to date. Free, no AI.
# If this pipeline has the secret PROOF_PR_AI_KEY, your AI model also writes a note by itself, once per
# pull request, when it is not a draft. Change this in .proof-pr.json: "ai": { "auto": "once" },
# "every-push" or "off". The AI model is chosen there too ("ai").
# Azure Repos starts pull request pipelines through branch policies, not "pr:" below. See the README.
trigger: none
pr: none
${azureGroup(group)}
${azureSteps({ node, note: 'auto', group })}`;
  const note = `${MADE_BY}
# A new note written by your AI model, on request: add this pipeline as a build validation policy with a
# Manual trigger, and team members click "Queue" on it in the pull request. It only works if the pipeline
# has the secret PROOF_PR_AI_KEY. The AI model is chosen in .proof-pr.json ("ai").
trigger: none
pr: none
${azureGroup(group)}
${azureSteps({ node, note: 'request', group })}`;
  return [checks, note];
}

function guard(file, force) {
  if (!force && existsSync(file) && !readFileSync(file, 'utf8').startsWith(MADE_BY)) {
    throw new Error(`${file} already exists and was not made by proof-pr. Nothing was changed. Use --force to replace it.`);
  }
}

/**
 * Puts proof-pr into a project for the whole team: the skill (so /proof-pr works in the coding agent for everyone),
 * settings, and the GitHub workflow, GitLab pipeline or Azure Pipelines files. Writes files only. Never commits or pushes.
 */
export function setupCi(
  cwd,
  { test, force = false, platform, aiQuality, aiService, aiProvider, aiModel, aiUrl, variableGroup, pages = [], phone = false, noShots = false, env = process.env } = {},
) {
  const root = repoRoot(cwd);
  const kind = platform ?? detect(root, env)?.kind;
  if (!FILES[kind]) {
    throw new Error('Could not tell whether this project is on GitHub, GitLab or Azure DevOps. Say which: --platform github, gitlab or azure');
  }
  const written = [];
  const warnings = [];
  const next = [];

  const skillDir = join(root, SKILL_DIR);
  const skillFile = join(skillDir, 'SKILL.md');
  if (!force && existsSync(skillDir) && !/^name:\s*proof-pr\s*$/m.test(existsSync(skillFile) ? readFileSync(skillFile, 'utf8') : '')) {
    throw new Error(`${SKILL_DIR} already exists and is not proof-pr. Nothing was changed. Use --force to replace it.`);
  }
  for (const f of FILES[kind]) guard(join(root, f), force);

  // 1. The skill and the tool, inside the project.
  const source = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
  if (resolve(source) !== resolve(skillDir)) {
    rmSync(skillDir, { recursive: true, force: true });
    mkdirSync(join(skillDir, 'scripts'), { recursive: true });
    for (const item of ['SKILL.md', 'README.md', 'templates']) {
      if (existsSync(join(source, item))) cpSync(join(source, item), join(skillDir, item), { recursive: true });
    }
    cpSync(join(source, 'scripts', 'proof-pr.mjs'), join(skillDir, 'scripts', 'proof-pr.mjs'));
    cpSync(join(source, 'scripts', 'lib'), join(skillDir, 'scripts', 'lib'), { recursive: true });
  }
  written.push(`${SKILL_DIR}/`);

  // 2. Settings.
  const cfgFile = join(root, CONFIG_FILE);
  let cfg = {};
  if (existsSync(cfgFile)) {
    try {
      cfg = JSON.parse(readFileSync(cfgFile, 'utf8'));
    } catch (e) {
      throw new Error(`${CONFIG_FILE} is not valid JSON: ${e.message}`);
    }
  }
  let node = false;
  try {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    node = Boolean(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).length);
  } catch {}
  if (test) cfg.test = test;
  // Screenshots: a project with web pages gets "auto" (each pull request photographs the pages it can make look
  // different). --page picks pages by hand (--phone: also at phone width), --no-shots turns them off.
  if (noShots) cfg.shots = false;
  else if (pages.length) cfg.shots = pages.map((page) => ({ page, ...(phone ? { phone: true } : {}) }));
  else if (cfg.shots === undefined && hasWebPages(root)) cfg.shots = 'auto';
  if (!cfg.test) {
    const runner = detectRunner(root, listFiles(root, 'HEAD'));
    // "auto": each pull request runs only the tests linked to its change, not the whole suite twice.
    if (runner?.whole) cfg.test = 'auto';
    else warnings.push(`No test command found. Add "test" to ${CONFIG_FILE}, or the pipeline can only report risk.`);
  }
  if (node && !cfg.link) cfg.link = ['node_modules'];
  if (aiQuality || aiService || aiProvider || aiModel || aiUrl) {
    cfg.ai = {
      ...cfg.ai,
      ...(aiQuality && { quality: aiQuality === 'best' ? 'best' : 'fast' }),
      ...(aiService && { service: aiService }),
      ...(aiProvider && { provider: aiProvider }),
      ...(aiModel && { model: aiModel }),
      ...(aiUrl && { url: aiUrl }),
    };
  }
  if (variableGroup !== undefined) {
    const name = String(variableGroup).trim();
    if (kind !== 'azure') throw new Error('--variable-group is for Azure DevOps only.');
    if (!name || /[\r\n]/.test(name)) throw new Error('--variable-group needs the name of a variable group, on one line.');
    cfg.azure = { ...cfg.azure, variableGroup: name };
  }
  cfg.ignore = cfg.ignore?.filter((g) => g !== `${SKILL_DIR}/**`);
  if (cfg.ignore && !cfg.ignore.length) delete cfg.ignore;
  writeFileSync(cfgFile, `${JSON.stringify(cfg, null, 2)}\n`);
  written.push(CONFIG_FILE);

  // 3. The pipeline.
  const shots = cfg.shots === 'auto' || (Boolean(cfg.shots) && Boolean([].concat(cfg.shots).length));
  const contents =
    kind === 'github'
      ? [githubWorkflow({ node, shots })]
      : kind === 'gitlab'
        ? [gitlabPipeline({ node, shots })]
        : azurePipelines({ node, group: cfg.azure?.variableGroup });
  FILES[kind].forEach((f, i) => {
    mkdirSync(dirname(join(root, f)), { recursive: true });
    writeFileSync(join(root, f), contents[i]);
    written.push(f);
  });

  const ai = cfg.ai?.model
    ? `${cfg.ai.model} (chosen by you)`
    : cfg.ai?.quality === 'best'
      ? 'the strongest model the key can use'
      : 'a fast, low-cost model the key can use (set "ai": { "quality": "best" } for the strongest)';
  if (kind === 'github') {
    next.push(`Optional, for AI notes: add the secret PROOF_PR_AI_KEY in Settings, Secrets and variables, Actions. Model: ${ai}.`);
    next.push('The "/proof-pr" comment only works once the workflow is on the main branch.');
  } else if (kind === 'gitlab') {
    const main = join(root, '.gitlab-ci.yml');
    if (!existsSync(main)) {
      writeFileSync(main, `include:\n  - local: ${FILES.gitlab[0]}\n`);
      written.push('.gitlab-ci.yml');
    } else if (!readFileSync(main, 'utf8').includes(FILES.gitlab[0])) {
      next.push(`Add this to your .gitlab-ci.yml:\n    include:\n      - local: ${FILES.gitlab[0]}`);
    }
    next.push('Add a masked CI/CD variable PROOF_PR_GITLAB_TOKEN: a project access token with the "api" scope (Settings, Access tokens).');
    next.push(`Optional, for AI notes: add a masked CI/CD variable PROOF_PR_AI_KEY. Model: ${ai}.`);
  } else {
    next.push('In Azure DevOps, Pipelines, New pipeline: create one pipeline from .azure-pipelines/proof-pr.yml and one from .azure-pipelines/proof-pr-note.yml.');
    next.push('Project settings, Repositories, your repository, Policies, your main branch, Build validation: add proof-pr with an Automatic trigger, and proof-pr-note with a Manual trigger. Set both to Optional so they never block merging.');
    next.push('Project settings, Repositories, Security: give "<project> Build Service" the permission "Contribute to pull requests" (so it can comment).');
    const group = cfg.azure?.variableGroup;
    next.push(
      group
        ? `For AI notes: in Pipelines, Library, the variable group "${group}" must hold the secret PROOF_PR_AI_KEY, and under its Pipeline permissions allow proof-pr and proof-pr-note (or click Permit on their first run). Model: ${ai}.`
        : `Optional, for AI notes: add a secret variable PROOF_PR_AI_KEY to both pipelines, proof-pr and proof-pr-note (or keep it in a variable group: run setup-ci again with --variable-group NAME). Model: ${ai}.`,
    );
  }
  const when = {
    once: 'once per pull request, by itself, when it is ready for review (never on drafts)',
    'every-push': 'by itself on every push that changes the code (never on drafts)',
    off: 'only when a team member asks',
  }[aiAuto(cfg)];
  next.push(`With an AI key, the note is written ${when}. Change it in ${CONFIG_FILE}: "ai": { "auto": "once" }, "every-push" or "off".`);

  // Many projects ignore .claude/ in .gitignore; then git would quietly leave proof-pr out of the commit.
  const hidden = written.filter((w) => gitOk(root, ['check-ignore', '-q', w.endsWith('/') ? `${w}SKILL.md` : w]));
  const plain = written.filter((w) => !hidden.includes(w));
  for (const h of hidden) {
    warnings.push(`Your .gitignore hides ${h}, so a normal "git add" would leave it out and the pipeline would fail.`);
  }
  const addCmd = plain.length
    ? `"git add ${plain.join(' ')}" and "git add -f ${hidden.join(' ')}"`
    : `"git add -f ${hidden.join(' ')}"`;
  next.unshift(
    hidden.length
      ? `Look at the files, then add them with ${addCmd} (the -f is needed because of your .gitignore), commit and push.`
      : 'Look at the files, commit them, and push.',
  );
  return { kind, written, config: cfg, warnings, next, hidden };
}
