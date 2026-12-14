<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/images/hero-light.svg">
  <img src="docs/images/hero-dark.svg" alt="proof-pr: pull request notes with real proof" width="100%">
</picture>

<br><br>

[**See It in Action**](#see-it-in-action) &nbsp;·&nbsp;
[**Install**](#install--uninstall) &nbsp;·&nbsp;
[**Use It**](#use-it) &nbsp;·&nbsp;
[**With AI or Without**](#with-ai-or-without) &nbsp;·&nbsp;
[**For Your Team**](#for-your-team) &nbsp;·&nbsp;
[**Settings**](#settings) &nbsp;·&nbsp;
[**Contact Monty**](#lets-talk)

<br>

<a href="https://github.com/montbaga/proof-pr/tags"><img alt="Version" src="https://img.shields.io/github/v/tag/montbaga/proof-pr?label=version&color=ff7b3b&labelColor=0f181c"></a>
<a href="https://github.com/montbaga/proof-pr/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/montbaga/proof-pr/ci.yml?branch=main&label=CI&labelColor=0f181c"></a>
<a href="LICENSE.md"><img alt="License: Apache 2.0" src="https://img.shields.io/badge/license-Apache%202.0-3dd98f?labelColor=0f181c"></a>
<img alt="Dependencies: 0" src="https://img.shields.io/badge/dependencies-0-3dd98f?labelColor=0f181c">
<img alt="Node 18 or newer" src="https://img.shields.io/badge/node-%3E%3D18-ece6da?labelColor=0f181c">
<a href="https://github.com/montbaga/proof-pr/commits/main"><img alt="Last commit" src="https://img.shields.io/github/last-commit/montbaga/proof-pr.svg?color=ece6da&labelColor=0f181c"></a>
<a href="#lets-talk"><img alt="Say hello to Monty Bagati" src="https://img.shields.io/badge/say_hello-Monty_Bagati-ffc857?labelColor=17272e"></a>
<a href="https://github.com/sponsors/montbaga"><img alt="Sponsor" src="https://img.shields.io/badge/sponsor-%E2%9D%A4-ff7b3b?labelColor=0f181c"></a>

</div>

<br>

> **The problem in one minute:** a pull request says "fixed and tested". The reviewer cannot see the test run, cannot see how the page looks now, and cannot tell what would be hard to undo. AI-written descriptions make it worse: they sound sure, but nothing checked them.
>
> **proof-pr shows it instead of saying it.** It runs the pull request's own tests on the old code and on the new code, takes before and after screenshots, flags hard-to-undo changes by fixed rules, and puts it all in **one comment**. An AI explanation is optional, and every name it writes is checked against the real code. Works on **GitHub, GitLab and Azure DevOps**, with **any AI model, or none**.

<br>

## See it in action

<table width="100%">
<tr>
<td width="33.3%" valign="top">
  <strong>1 · Real proof</strong><br><br>
  The pull request's tests run on the old code and on the new code. Fails before, passes after: the fix is proven, not claimed.
</td>
<td width="33.3%" valign="top">
  <strong>2 · Pictures, not promises</strong><br><br>
  Before and after screenshots of the pages that changed, on desktop and phone, with every changed spot boxed in red.
</td>
<td width="33.3%" valign="top">
  <strong>3 · One comment, kept fresh</strong><br><br>
  The checks update on every push. The AI note is written once and the comment says when the code has moved on.
</td>
</tr>
</table>

<br>

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/images/comment-ai-note.png" alt="The AI note part of a proof-pr comment"><br><sub><b>1 · AI note (optional):</b> what changed, the real changed lines, merge danger, and where to start reading.</sub></td>
    <td width="50%" valign="top"><img src="docs/images/comment-proof.png" alt="The proof part of a proof-pr comment"><br><sub><b>2 · Proof:</b> the pull request's own test fails on the old code and passes on the new code.</sub></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/images/comment-screenshots.png" alt="Before and after screenshots in a proof-pr comment"><br><sub><b>3 · Screenshots:</b> the same page before and after, taken the same way, cut to the part that changed.</sub></td>
    <td width="50%" valign="top"><img src="docs/images/comment-red-boxes.png" alt="The changed area boxed in red, and the risk rules"><br><sub><b>4 · Red boxes and risk:</b> exactly what changed on the page, and what the rules say is hard to undo.</sub></td>
  </tr>
</table>

---

## Why this exists

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/flow-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/images/flow-light.svg">
  <img src="docs/images/flow-dark.svg" alt="How proof-pr works: pull request, tests, screenshots, risk rules, optional AI note, one comment" width="100%">
</picture>

<br>

| A usual pull request note | proof-pr |
| :--- | :--- |
| "Tested locally" | Runs the tests on the old and the new code, and shows both results |
| "Looks fine" | Before and after screenshots, with the change boxed in red |
| Names that may not exist | Every file and code name in the note is checked against the real code |
| "Low risk", as an opinion | Rules find what is hard to undo: migrations, version bumps, deleted files, workflow changes |
| A secret can slip in | Keys and tokens stop the post, and test output is cleaned |
| Posted without asking | On your computer it shows a preview and posts only after you say yes |

---

## Install & uninstall

You need **Node 18 or newer** and **git**. Screenshots need **Node 22 or newer** and **Chrome or Edge**. proof-pr has no dependencies.

<table width="100%">
<tr>
<td width="33.3%" valign="top">
  <strong>1 · Claude Code skill</strong><br><br>
  <code>npx github:montbaga/proof-pr install</code><br><br>
  Start a new Claude Code session, open your project, and type <code>/proof-pr</code>.
</td>
<td width="33.3%" valign="top">
  <strong>2 · Command line</strong><br><br>
  <code>npm install -g github:montbaga/proof-pr</code><br><br>
  Then run <code>proof-pr</code> in any project. No coding agent needed.
</td>
<td width="33.3%" valign="top">
  <strong>3 · Your team's pipeline</strong><br><br>
  <code>proof-pr setup-ci</code><br><br>
  Run it once in your project (or say yes when <code>/proof-pr</code> offers it). See <a href="#for-your-team">For your team</a>.
</td>
</tr>
</table>

<details>
<summary><b>All install and uninstall commands, and what gets installed</b></summary>

#### Claude Code skill
```sh
npx github:montbaga/proof-pr install      # copies the skill to ~/.claude/skills/proof-pr
npx github:montbaga/proof-pr uninstall    # removes it again
```
Running `install` again updates to the newest version.

#### Command line
```sh
npm install -g github:montbaga/proof-pr   # adds the proof-pr command
npm uninstall -g proof-pr
```
No global install? Put `npx github:montbaga/proof-pr` in front of any command, for example `npx github:montbaga/proof-pr info`.

#### From a copy of this repo
```sh
git clone https://github.com/montbaga/proof-pr.git
node proof-pr/scripts/proof-pr.mjs install
```

#### What goes where
```text
~/.claude/skills/proof-pr/        the skill for Claude Code (install)
<your project>/.claude/skills/    a copy for your team and pipeline (setup-ci)
<your project>/.proof-pr.json     settings (setup-ci)
<your project>/.github/workflows/proof-pr.yml        GitHub (setup-ci)
<your project>/.gitlab/proof-pr.gitlab-ci.yml         GitLab (setup-ci)
<your project>/.azure-pipelines/proof-pr*.yml         Azure DevOps (setup-ci)
```
`setup-ci` only writes files. It never commits or pushes.

</details>

---

## Use it

### On your computer, in Claude Code

1. Open your project on the branch of your pull request.
2. Type `/proof-pr`.
3. proof-pr finds the tests that prove the change and runs them on the old and the new code, takes screenshots if pages changed, writes the note, and checks it.
4. You see the whole note first. **Nothing is posted until you say yes.**

### On your computer, from the command line

```sh
proof-pr info                    # what changed, which tests prove it, what is risky
proof-pr prove --test auto       # runs the linked tests on the old and the new code
proof-pr shots --page index.html --root site --phone   # before and after screenshots
proof-pr note                    # with an AI key: writes the whole note
proof-pr post --open             # preview in your browser, posts nothing
proof-pr post --yes              # posts one comment on the pull request
```

### In your team's pipeline

After [`setup-ci`](#for-your-team), every pull request gets one comment by itself. Nobody has to run anything.

---

## With AI or without

The facts never come from an AI: tests, screenshots and risk rules are run by the tool. An AI is only used to **explain** the change, and only if you want it.

| | **No AI** | **Claude Code** | **Your own AI key** |
| :--- | :--- | :--- | :--- |
| Who writes the explanation | Nobody: you get the facts | Claude, in your session | Any AI service you choose |
| What you need | Nothing | Claude Code | A key in `PROOF_PR_AI_KEY` |
| On your computer | `proof-pr prove`, `shots`, `check`, `post` | `/proof-pr` | `proof-pr note`, then `post` |
| In the pipeline | The checks on every push | | The AI note, once per pull request |
| Cost | Free | Your Claude plan | About one AI request per pull request |

### Without AI

- **In the pipeline:** do not add a key. Every pull request still gets the comment with Proof, Screenshots and Risk, updated on every push.
- **On your computer:** run `proof-pr prove` and `proof-pr shots`, paste the blocks they print into your note, then `proof-pr check` and `proof-pr post --yes`. `check` makes sure the blocks were not edited.

### With AI

**1 · Any key works.** Put it in `PROOF_PR_AI_KEY`: a pipeline secret, or an environment variable on your computer. proof-pr knows most services from the key's first letters, so nothing else is needed:

| Service | Keys start with | Model used if you set none |
| :--- | :--- | :--- |
| Claude (Anthropic) | `sk-ant-` | `claude-opus-5-5` |
| OpenAI | `sk-proj-`, `sk-svcacct-` | `gpt-5.5` |
| Google Gemini | `AQ.` or `AIza` | `models/gemini-3.8-flash` |
| OpenRouter | `sk-or-` | `openrouter/auto` |
| Groq | `gsk_` | `openai/gpt-oss-120b` |
| Otari (US / EU) | `otk_` / `otk_v1_eu_` | `alibaba/qwen3.8-flash` |
| xAI, Perplexity, Cerebras, NVIDIA, Fireworks, Hugging Face, Together | `xai-`, `pplx-`, `csk-`, `nvapi-`, `fw_`, `hf_`, `tgp_` | picked from the service's own list |

**2 · Pick a model, or don't.** Nobody needs to know model names:

| You want | In `.proof-pr.json` | What proof-pr does |
| :--- | :--- | :--- |
| Fast and low-cost (default) | nothing | Uses the model in the table above |
| The best quality | `"ai": { "quality": "best" }` | Asks the service which models your key can use and picks the strongest |
| Your own model | `"ai": { "model": "<name>" }` | Uses exactly that model, and never replaces it |

`proof-pr models` lists the models your key can use, with the fast and the best pick marked.

**3 · When the pipeline writes the note:**

| `"ai": { "auto": ... }` | What happens |
| :--- | :--- |
| `"once"` (default) | One note per pull request, by itself, when it is ready for review. Never on drafts. |
| `"every-push"` | A new note on every push that changes the code. |
| `"off"` | Only when a team member asks. |

A team member can always ask for a new note: comment `/proof-pr` on GitHub, click **Run** on the `proof-pr-note` job on GitLab, or click **Queue** on the `proof-pr-note` check on Azure DevOps.

**4 · What the AI can and cannot do.** It writes what changed, the most important changed lines, how the parts fit together, special things to note, merge danger and where to start reading. It cannot change the facts: every file and code name must exist, every drawn line must really have changed, and when the rules find something hard to undo, the note says so whatever the AI wrote. If the AI service fails, the comment says why in one sentence and nothing breaks.

<details>
<summary><b>Other services: Mistral, DeepSeek, Cohere, Azure OpenAI, a company gateway, a model on your computer</b></summary>

Keys with no stamp: save them under the service's usual name (`MISTRAL_API_KEY`, `DEEPSEEK_API_KEY`, `COHERE_API_KEY`), or name the service in `.proof-pr.json`: `"ai": { "service": "mistral" }`.

| AI | `.proof-pr.json` |
| :--- | :--- |
| Any OpenAI-style service or company gateway | `"ai": { "url": "<its address>", "model": "<model>" }` |
| Azure OpenAI | `"ai": { "url": "https://<resource>.openai.azure.com/openai/deployments/<deployment>?api-version=2024-10-21", "model": "<deployment>", "keyHeader": "api-key" }` |
| Ollama or LM Studio on your computer | `"ai": { "service": "ollama" }` or `"ai": { "service": "lmstudio" }` (no key needed) |

A key only goes to the service it belongs to. proof-pr never tries a key on other services.

</details>

---

## For your team

1. In your project, run `proof-pr setup-ci`. It finds out whether the project is on GitHub, GitLab or Azure DevOps and writes the files.
2. Look at the files, commit them, and push.
3. Do the one-time steps for your platform below. Add an AI key only if you want the AI note.

| | GitHub | GitLab | Azure DevOps |
| :--- | :--- | :--- | :--- |
| One-time setup | Nothing | A masked CI/CD variable `PROOF_PR_GITLAB_TOKEN` (access token, `api` scope) | Two pipelines, two branch policies, one permission (below) |
| AI key (optional) | Secret `PROOF_PR_AI_KEY` | Masked variable `PROOF_PR_AI_KEY` | Secret variable `PROOF_PR_AI_KEY`, or a variable group |
| Every push | The checks update one comment | Same | Same |
| First AI note | By itself, when the pull request is ready | By itself, on the first push that is not a draft | By itself, on the first run that is not a draft |
| A new AI note | Comment `/proof-pr` | Click **Run** on `proof-pr-note` | Click **Queue** on `proof-pr-note` |
| Who may ask | People with write access | People who may run pipelines | People who may queue builds |

<details>
<summary><b>Step by step: GitHub, GitLab and Azure DevOps</b></summary>

### GitHub
1. Run `proof-pr setup-ci`, then commit and push `.github/workflows/proof-pr.yml`, `.proof-pr.json` and `.claude/skills/proof-pr/`.
2. Optional: add the secret `PROOF_PR_AI_KEY` under **Settings → Secrets and variables → Actions**.
3. The `/proof-pr` comment works once the workflow file is on your main branch.

### GitLab
1. Run `proof-pr setup-ci`. It writes `.gitlab/proof-pr.gitlab-ci.yml` and includes it from a new `.gitlab-ci.yml`. If you already have one, it tells you what to add.
2. Under **Settings → CI/CD → Variables**, add `PROOF_PR_GITLAB_TOKEN`: a project or personal access token with the `api` scope. Masked, not protected.
3. Optional: add `PROOF_PR_AI_KEY` the same way.
4. If your pipeline has no `test` stage, change `stage:` in `.gitlab/proof-pr.gitlab-ci.yml`.

### Azure DevOps
1. Run `proof-pr setup-ci`. It writes `.azure-pipelines/proof-pr.yml` (checks) and `.azure-pipelines/proof-pr-note.yml` (a new note on request).
2. **Pipelines → New pipeline:** create one pipeline from each file.
3. **Project settings → Repositories → your repository → Policies → your main branch → Build validation:** add `proof-pr` with an **Automatic** trigger and `proof-pr-note` with a **Manual** trigger. Set both to **Optional**, so they never block merging.
4. **Project settings → Repositories → Security:** give "*project* Build Service" the permission **Contribute to pull requests**.
5. Optional: add the secret variable `PROOF_PR_AI_KEY` to both pipelines. Keeping secrets in a variable group? Run `proof-pr setup-ci --variable-group <name>` and allow both pipelines to use the group.

</details>

### What the comment looks like

```text
## AI note                        written once by your AI model, kept as it is
   Is it still right?             one line, updated on every push
   What changed, the changed lines, how the parts fit together,
   special things to note, merge danger, where to start reading
---
## Checks for the latest push     new on every push, free, no AI
   Proof, Screenshots, Risk
```

Without a key, the comment has the checks part and says the AI note is off. A note someone posts from their own computer stays its own comment, under their name. proof-pr never edits or deletes other comments.

---

## Settings

Everything goes in `.proof-pr.json` at the top of your project. Everything is optional. `setup-ci` writes a good start.

```json
{
  "test": "auto",
  "link": ["node_modules"],
  "shots": [{ "page": "index.html", "root": "site", "phone": true }],
  "ai": { "quality": "best", "auto": "once" }
}
```

| Key | Example | Meaning |
| :--- | :--- | :--- |
| `test` | `"auto"`, `"npm test"` | The proof. `"auto"` runs only the tests linked to the change. |
| `setup` | `"npm ci"` | Runs in both copies of the code before the tests. |
| `link` | `["node_modules"]` | Folders from your project reused in both copies, instead of installing twice. |
| `shots` | `[{ "page": "index.html", "root": "site", "phone": true }]` | Pages to photograph. Also `serve` and `port` for apps with their own server, `selector` for one part of a page, `width`. |
| `ai` | `{ "quality": "best" }` | `service`, `model`, `url`, `quality` (`fast` or `best`), `auto` (`once`, `every-push`, `off`). |
| `oneWay` | `[{ "path": "billing/**", "why": "moves real money" }]` | Your own hard-to-undo rules, on top of the built-in ones. |
| `wide` | `[{ "path": "shared/**", "why": "used by every app" }]` | Files whose changes reach many places. |
| `ignore` | `["docs/**"]` | Files the risk rules skip. |
| `timeout` | `600` | Seconds before a test or setup command is stopped. |

The built-in rules already cover database migrations, SQL, CI workflow files, cloud setup files, version bumps, deleted files, package and lock files, and code that deletes data, force-pushes, publishes or sends email.

---

## Safety

- **Your tests never see a login or an AI key.** They are removed before any of your code runs.
- **The AI never runs the pull request's code** and never gets the GitHub, GitLab or Azure DevOps login. It only reads the results the checks already made.
- **A key only goes to its own service.** proof-pr never tries it anywhere else.
- **Forks get nothing.** Pull requests from forks never get an AI note, and on GitHub a `/proof-pr` comment on a fork's pull request is refused.
- **Strangers cannot start it.** Only team members can ask for a note.
- **Nothing private is posted.** Secrets stop the post, test output is cleaned of keys and local folder paths, and on your computer you see every picture before it goes public.
- **The pipeline never blocks a merge.** The checks are set up as optional. If the AI fails, the comment says why, and the automatic run stays green.

---

## Reference & troubleshooting

<details>
<summary><b>All commands</b></summary>

| Command | What it does |
| :--- | :--- |
| `proof-pr install` / `uninstall` | Adds or removes `/proof-pr` in Claude Code |
| `proof-pr info` | The facts: changed files, suggested tests, pages that changed, risk, warnings |
| `proof-pr prove --test "<command>"` | Runs the test on the old and the new code and prints the Proof block |
| `proof-pr shots --page <page>` | Before and after screenshots, with the change boxed in red |
| `proof-pr note` | Writes the whole note with your AI model |
| `proof-pr models` | Lists the models your key can use |
| `proof-pr check [note.md]` | Checks a note: real names, no secrets, blocks not edited |
| `proof-pr post` | Preview only. `--open` shows it in your browser, `--yes` posts it |
| `proof-pr setup-ci` | Sets up the project for the team. Writes files only |
| `proof-pr refresh`, `proof-pr gate` | Used by the pipeline |

Useful options: `--base <branch>` (the branch the pull request goes into, found by itself if left out), `--link node_modules`, `--setup "npm ci"`, `prove --bring <file>`, `shots --selector "#card"`, `shots --serve "npm run dev" --port 5173`, `shots --phone`, `shots --no-crop`. Run `proof-pr --help` for the full list.

</details>

<details>
<summary><b>Logins on your computer</b></summary>

- **GitHub:** `GH_TOKEN`, `GITHUB_TOKEN`, the `gh` tool, then the login git saved when you last pushed.
- **GitLab:** `PROOF_PR_GITLAB_TOKEN`, `GITLAB_TOKEN`, then git's saved login. For your own GitLab server, set `PROOF_PR_GITLAB_URL`.
- **Azure DevOps:** `PROOF_PR_AZURE_TOKEN` (a personal access token with Code: Read & write), then git's saved login.

The token stays in memory and goes only to that platform. Before posting, proof-pr checks that the pull request is at the same commit as your code, so the proof matches what reviewers see.

</details>

<details>
<summary><b>Where the pictures are stored</b></summary>

- **GitHub:** on a separate branch, `proof-pr-assets`, linked at the exact commit. Your pull request's branch is never touched.
- **GitLab:** uploaded to the project, like a normal comment attachment.
- **Azure DevOps:** attached to the pull request.

If the project is public, the pictures are public too.

</details>

<details>
<summary><b>Troubleshooting</b></summary>

- **The comment says "The AI could not write a note this time".** The reason is in the same sentence. "No quota or credit left" means the AI key ran out: add credit, wait for the quota to reset, or use another key. Then ask for a new note.
- **`/proof-pr` on GitHub does nothing.** The workflow file must be on your main branch first.
- **GitLab says the comment could not be posted.** Check that `PROOF_PR_GITLAB_TOKEN` exists, has the `api` scope, and is not marked protected.
- **Azure DevOps runs, but no comment appears.** Give the project's Build Service the permission **Contribute to pull requests**.
- **No test is linked to the change.** Set `"test"` in `.proof-pr.json` to your test command, for example `"npm test"`.
- **No screenshots.** Add a `shots` list to `.proof-pr.json`, run `proof-pr setup-ci` again, and make sure Chrome or Edge is installed. On GitLab, the pipeline then installs Chromium itself.

</details>

<details>
<summary><b>Run proof-pr's own tests</b></summary>

```sh
npm test
```

The screenshot tests are skipped on computers without Chrome or Edge.

</details>

---

## Let's talk

<div align="center">

Questions, ideas, or help setting proof-pr up for your team: reach out.

<br>

<a href="mailto:bagati.monty@gmail.com?subject=proof-pr%3A%20Hello%20Monty"><img alt="Email Monty Bagati" src="https://img.shields.io/badge/Email-bagati.monty%40gmail.com-ff7b3b?style=for-the-badge&logo=gmail&logoColor=ff7b3b&labelColor=0f181c"></a>
&nbsp;
<a href="https://www.linkedin.com/in/monty-bagati-90454626/"><img alt="Connect on LinkedIn" src="https://img.shields.io/badge/LinkedIn-Monty_Bagati-ece6da?style=for-the-badge&logo=linkedin&logoColor=ece6da&labelColor=0f181c"></a>
&nbsp;
<a href="https://github.com/montbaga"><img alt="GitHub Profile" src="https://img.shields.io/badge/GitHub-%40montbaga-3dd98f?style=for-the-badge&logo=github&logoColor=3dd98f&labelColor=0f181c"></a>
&nbsp;
<a href="https://github.com/montbaga/proof-pr/issues/new"><img alt="Open an Issue or Request" src="https://img.shields.io/badge/Feedback-Report_or_Suggest-ffc857?style=for-the-badge&logo=github&logoColor=ffc857&labelColor=0f181c"></a>

<br><br>

**proof-pr `v1.0.0`** · Built by [**Monty Bagati**](https://www.linkedin.com/in/monty-bagati-90454626/)  
<sub>Apache License 2.0 · Copyright 2026 Monty Bagati</sub>

</div>
