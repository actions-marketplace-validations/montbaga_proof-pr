<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/images/hero-light.svg">
  <img src="docs/images/hero-dark.svg" alt="proof-pr: every pull request, proven" width="100%">
</picture>

<br><br>

[**See It in Action**](#see-it-in-action) &nbsp;·&nbsp;
[**Quick Start**](#quick-start-github) &nbsp;·&nbsp;
[**Install**](#install--uninstall) &nbsp;·&nbsp;
[**Under the Hood**](#under-the-hood) &nbsp;·&nbsp;
[**With AI or Without**](#with-ai-or-without) &nbsp;·&nbsp;
[**For Your Team**](#for-your-team) &nbsp;·&nbsp;
[**Contact Monty**](#lets-talk)

<br>

<a href="https://github.com/montbaga/proof-pr/tags"><img alt="Version" src="https://img.shields.io/github/v/tag/montbaga/proof-pr?label=version&color=ff7b3b&labelColor=0f181c"></a>
<a href="https://github.com/montbaga/proof-pr/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/montbaga/proof-pr/ci.yml?branch=main&label=CI&labelColor=0f181c"></a>
<a href="LICENSE.md"><img alt="License: Apache 2.0" src="https://img.shields.io/badge/license-Apache%202.0-3dd98f?labelColor=0f181c"></a>
<img alt="Zero dependencies" src="https://img.shields.io/badge/dependencies-0-3dd98f?labelColor=0f181c">
<a href="https://github.com/montbaga/proof-pr/commits/main"><img alt="Last commit" src="https://img.shields.io/github/last-commit/montbaga/proof-pr.svg?color=ece6da&labelColor=0f181c"></a>
<a href="#lets-talk"><img alt="Say hello to Monty Bagati" src="https://img.shields.io/badge/say_hello-Monty_Bagati-ffc857?labelColor=17272e"></a>
<a href="https://github.com/sponsors/montbaga"><img alt="Sponsor" src="https://img.shields.io/badge/sponsor-%E2%9D%A4-ff7b3b?labelColor=0f181c"></a>

</div>

<br>

> **The problem in one minute:** a pull request says "fixed and tested", but the reviewer never sees the test run, never sees how the page looks now, and cannot tell what would be hard to undo. AI-written descriptions sound sure, yet nothing checked them.
>
> **proof-pr shows it instead.** It runs the pull request's own tests on the old and the new code, takes before and after screenshots, flags hard-to-undo changes by rules, and puts it all in **one comment**. An AI explanation is optional, and every name it writes is checked against the real code.

<br>

## See it in action

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/showcase-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/images/showcase-light.png">
  <img src="docs/images/showcase-dark.png" alt="A real proof-pr comment: the AI note, the proof table, before and after screenshots, and the change boxed in red" width="100%">
</picture>

<br>

<table width="100%">
<tr>
<td width="33.3%" valign="top">
  <strong>1 · Real proof</strong><br><br>
  The pull request's tests run on the old and the new code. Fails before, passes after: proven, not claimed.
</td>
<td width="33.3%" valign="top">
  <strong>2 · Pictures, not promises</strong><br><br>
  Before and after screenshots of the pages that changed, on desktop and phone, with every change boxed in red.
</td>
<td width="33.3%" valign="top">
  <strong>3 · One comment, kept fresh</strong><br><br>
  The checks update on every push. The AI note is written once, and the comment says when the code has moved on.
</td>
</tr>
</table>

---

## Quick start: GitHub

Every push to a pull request gets checked, with an AI note. About 5 minutes. The commands are the same in PowerShell, Terminal and Git Bash.

**1 · Add `/proof-pr` to Claude Code** (optional)
```sh
npx github:montbaga/proof-pr install
```
Close and reopen Claude Code.

**2 · Open your project, on `main`**
```sh
cd path/to/your/project
git checkout main
git pull
```

**3 · Set up proof-pr**
```sh
npx github:montbaga/proof-pr setup-ci
```
Screenshots are automatic. On each pull request, proof-pr finds every page the change can make look different (pages it edits, and pages that load a changed CSS or JavaScript file) and photographs them before and after: 1 page or 100. No page affected, no screenshots.

**4 · Commit and push**
```sh
git add .github/workflows/proof-pr.yml .proof-pr.json
git add -f .claude/skills/proof-pr
git commit -m "Add proof-pr"
git push
```

**5 · Add your AI key** (skip it for no AI)

On GitHub: **Settings → Secrets and variables → Actions → New repository secret**. Name: `PROOF_PR_AI_KEY`. Secret: your key from any AI service. Click **Add secret**.

**6 · Open a pull request**

Push a branch and open a pull request into `main`. In 2 to 5 minutes one comment appears: the AI note on top, the checks below. Every new push updates it. Comment `/proof-pr` for a new AI note.

> Pull requests opened before step 4 do not have proof-pr on their branch yet: click **Update branch** on them first.

GitLab or Azure DevOps? See [For your team](#for-your-team).

---

## Why this exists

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/pillars-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/images/pillars-light.svg">
  <img src="docs/images/pillars-dark.svg" alt="Five pillars: real proof, before and after, risk by rules, any AI or none, one comment" width="100%">
</picture>

<br>

| A usual pull request note | How proof-pr fixes it |
| :--- | :--- |
| "Tested locally" | Runs the tests on the old and the new code, and shows both results |
| "Looks fine" | Before and after screenshots, with the change boxed in red |
| Names that may not exist | Every file and code name in the note is checked against the real code |
| "Low risk", as an opinion | Rules find what is hard to undo: migrations, version bumps, deleted files |
| A secret can slip in | Keys and tokens stop the post, and test output is cleaned |

---

## Install & uninstall

You need **Node 18+** and **git**. Screenshots also need **Node 22+** and **Chrome or Edge**. Nothing else: proof-pr has no dependencies.

<table width="100%">
<tr>
<td width="33.3%" valign="top">
  <strong>1 · Claude Code skill</strong><br><br>
  <code>npx github:montbaga/proof-pr install</code><br><br>
  Then start a new Claude Code session, open your project, and type <code>/proof-pr</code>.
</td>
<td width="33.3%" valign="top">
  <strong>2 · Command line</strong><br><br>
  <code>npm install -g github:montbaga/proof-pr</code><br><br>
  Then run <code>proof-pr</code> in any project. No coding agent needed.
</td>
<td width="33.3%" valign="top">
  <strong>3 · Your team's pipeline</strong><br><br>
  <code>proof-pr setup-ci</code><br><br>
  Run it once in your project. See <a href="#for-your-team">For your team</a>.
</td>
</tr>
</table>

> **Why `github:`?** proof-pr is installed straight from this GitHub repository. It is not published on npm, so `npx` and `npm` fetch it from here.

<details>
<summary><b>All install and uninstall commands, and what goes where</b></summary>

#### Claude Code skill
```sh
npx github:montbaga/proof-pr install      # copies the skill to ~/.claude/skills/proof-pr
npx github:montbaga/proof-pr uninstall    # removes it again
```
Run `install` again at any time to update.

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
~/.claude/skills/proof-pr/                       the Claude Code skill (install)
<project>/.claude/skills/proof-pr/               a copy for your team and pipeline (setup-ci)
<project>/.proof-pr.json                         settings (setup-ci)
<project>/.github/workflows/proof-pr.yml         GitHub (setup-ci)
<project>/.gitlab/proof-pr.gitlab-ci.yml         GitLab (setup-ci)
<project>/.azure-pipelines/proof-pr*.yml         Azure DevOps (setup-ci)
```
`setup-ci` only writes files. It never commits or pushes.

</details>

---

## Under the hood

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/flow-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/images/flow-light.svg">
  <img src="docs/images/flow-dark.svg" alt="From push to one comment: pull request, two copies of the code, proof-pr checks, then proof, screenshots and an optional AI note" width="100%">
</picture>

<br>

- **Two copies of your code:** the old code and the pull request side by side in a temporary folder. The pull request's own test files are copied into the old code, so the new test runs against the old code. That is what makes it proof.
- **Only the tests that matter:** `"test": "auto"` runs just the tests linked to the change, so even a 52-file pull request is checked in about a minute.
- **Every affected page, found by itself:** pages the change edits, and every page that loads a changed CSS or JavaScript file. With many pages, the comment lists all of them in a table and shows pictures of the 10 biggest changes.
- **Fair pictures:** animations are turned off, the new page is photographed twice to ignore parts that change on every load (like live timings), and content that only moved down is not boxed.
- **Rules beat opinions:** when the rules find something hard to undo, the note says so, whatever the AI wrote.

<details>
<summary><b>Safety: logins, keys, forks and secrets</b></summary>

- **Your tests never see a login or an AI key.** Both are removed before any of your code runs.
- **The AI never runs the pull request's code** and never gets the GitHub, GitLab or Azure DevOps login. It only reads results the checks already made.
- **A key only goes to its own service.** proof-pr never tries it anywhere else.
- **Forks get nothing.** Pull requests from forks never get an AI note, and on GitHub a `/proof-pr` comment on a fork's pull request is refused.
- **Nothing private is posted.** Secrets stop the post, test output is cleaned of keys and local folder paths, and on your computer you see every picture before it goes public.
- **Merges are never blocked.** The checks are set up as optional. If the AI fails, the comment says why.

</details>

---

## With AI or without

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/ai-modes-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/images/ai-modes-light.svg">
  <img src="docs/images/ai-modes-dark.svg" alt="Three ways to write the note: no AI, Claude Code, or your own AI key" width="100%">
</picture>

<br>

- **No AI:** add no key. Every pull request still gets the comment with Proof, Screenshots and Risk. On your computer: `proof-pr prove`, `proof-pr shots`, then `proof-pr post --yes`.
- **Claude Code:** type `/proof-pr`. Claude writes the note from the facts, and you see it before anything is posted.
- **Your own AI key:** put any key in `PROOF_PR_AI_KEY` and run `proof-pr note`. In the pipeline, the note is written by itself once per pull request.

<details>
<summary><b>Which keys work, and which model is used</b></summary>

proof-pr knows most services from the key's first letters, so nothing else is needed:

| Service | Keys start with | Model used if you set none |
| :--- | :--- | :--- |
| Claude (Anthropic) | `sk-ant-` | `claude-opus-5-5` |
| OpenAI | `sk-proj-`, `sk-svcacct-` | `gpt-5.5` |
| Google Gemini | `AQ.` or `AIza` | `models/gemini-3.8-flash` |
| OpenRouter | `sk-or-` | `openrouter/auto` |
| Groq | `gsk_` | `openai/gpt-oss-120b` |
| Otari (US / EU) | `otk_` / `otk_v1_eu_` | `alibaba/qwen3.8-flash` |
| xAI, Perplexity, Cerebras, NVIDIA, Fireworks, Hugging Face, Together | `xai-`, `pplx-`, `csk-`, `nvapi-`, `fw_`, `hf_`, `tgp_` | picked from the service's own list |

Nobody needs to know model names:

| You want | In `.proof-pr.json` | What proof-pr does |
| :--- | :--- | :--- |
| Fast and low-cost (default) | nothing | Uses the model in the table above |
| The best quality | `"ai": { "quality": "best" }` | Picks the strongest model your key can use |
| Your own model | `"ai": { "model": "<name>" }` | Uses exactly that model, and never replaces it |

`proof-pr models` lists the models your key can use, with the fast and the best pick marked.

</details>

<details>
<summary><b>When the pipeline writes the note</b></summary>

| `"ai": { "auto": ... }` | What happens |
| :--- | :--- |
| `"once"` (default) | One note per pull request, by itself, when it is ready for review. Never on drafts. |
| `"every-push"` | A new note on every push that changes the code. |
| `"off"` | Only when a team member asks. |

To ask for a new note: comment `/proof-pr` on GitHub, click **Run** on the `proof-pr-note` job on GitLab, or click **Queue** on the `proof-pr-note` check on Azure DevOps.

</details>

<details>
<summary><b>Other services: Mistral, DeepSeek, Cohere, Azure OpenAI, a company gateway, a local model</b></summary>

Keys with no stamp: save them under the service's usual name (`MISTRAL_API_KEY`, `DEEPSEEK_API_KEY`, `COHERE_API_KEY`), or name the service in `.proof-pr.json`: `"ai": { "service": "mistral" }`.

| AI | `.proof-pr.json` |
| :--- | :--- |
| Any OpenAI-style service or company gateway | `"ai": { "url": "<its address>", "model": "<model>" }` |
| Azure OpenAI | `"ai": { "url": "https://<resource>.openai.azure.com/openai/deployments/<deployment>?api-version=2024-10-21", "model": "<deployment>", "keyHeader": "api-key" }` |
| Ollama or LM Studio on your computer | `"ai": { "service": "ollama" }` or `"ai": { "service": "lmstudio" }` (no key needed) |

</details>

---

## For your team

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/platforms-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/images/platforms-light.svg">
  <img src="docs/images/platforms-dark.svg" alt="One setup command for GitHub, GitLab and Azure DevOps" width="100%">
</picture>

<br>

1. In your project, run **`proof-pr setup-ci`**. It finds out whether the project is on GitHub, GitLab or Azure DevOps and writes the files.
2. Look at the files, commit them, and push.
3. Do the one-time step for your platform below. Add an AI key only if you want the AI note.

From then on, every pull request gets one comment by itself, updated on every push.

<details>
<summary><b>Step by step: GitHub</b></summary>

Follow the [Quick start](#quick-start-github). Good to know:

- The `/proof-pr` comment works once the workflow file is on your main branch.
- If no comment appears, open the **Actions** tab for the `proof-pr` run, and check **Settings → Actions → General → Workflow permissions**.

</details>

<details>
<summary><b>Step by step: GitLab</b></summary>

1. Run `proof-pr setup-ci`. It writes `.gitlab/proof-pr.gitlab-ci.yml` and includes it from a new `.gitlab-ci.yml`. If you already have one, it tells you what to add.
2. Under **Settings → CI/CD → Variables**, add `PROOF_PR_GITLAB_TOKEN`: a project or personal access token with the `api` scope. Masked, not protected.
3. Optional: add `PROOF_PR_AI_KEY` the same way.
4. If your pipeline has no `test` stage, change `stage:` in `.gitlab/proof-pr.gitlab-ci.yml`.

</details>

<details>
<summary><b>Step by step: Azure DevOps</b></summary>

1. Run `proof-pr setup-ci`. It writes `.azure-pipelines/proof-pr.yml` (checks) and `.azure-pipelines/proof-pr-note.yml` (a new note on request).
2. **Pipelines → New pipeline:** create one pipeline from each file.
3. **Project settings → Repositories → your repository → Policies → your main branch → Build validation:** add `proof-pr` with an **Automatic** trigger and `proof-pr-note` with a **Manual** trigger. Set both to **Optional**.
4. **Project settings → Repositories → Security:** give "*project* Build Service" the permission **Contribute to pull requests**.
5. Optional: add the secret variable `PROOF_PR_AI_KEY` to both pipelines. Using a variable group? Run `proof-pr setup-ci --variable-group <name>` and allow both pipelines to use it.

</details>

<details>
<summary><b>What the comment looks like</b></summary>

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

</details>

---

## Reference & troubleshooting

<details>
<summary><b>All commands</b></summary>

| Command | What it does |
| :--- | :--- |
| `proof-pr install` / `uninstall` | Adds or removes `/proof-pr` in Claude Code |
| `proof-pr info` | The facts: changed files, suggested tests, pages that changed, risk, warnings |
| `proof-pr prove --test auto` | Runs the linked tests on the old and the new code, and prints the Proof block |
| `proof-pr shots --page <page>` | Before and after screenshots, with the change boxed in red |
| `proof-pr note` | Writes the whole note with your AI model |
| `proof-pr models` | Lists the models your key can use |
| `proof-pr check [note.md]` | Checks a note: real names, no secrets, blocks not edited |
| `proof-pr post` | Preview only. `--open` shows it in your browser, `--yes` posts it |
| `proof-pr setup-ci` | Sets up the project for your team. Writes files only |
| `proof-pr refresh`, `proof-pr gate` | Used by the pipeline |

Useful options: `--base <branch>`, `--link node_modules`, `--setup "npm ci"`, `prove --bring <file>`, `shots --selector "#card"`, `shots --serve "npm run dev" --port 5173`, `shots --phone`. Run `proof-pr --help` for the full list.

</details>

<details>
<summary><b>Settings (<code>.proof-pr.json</code>)</b></summary>

Everything is optional. `setup-ci` writes a good start.

```json
{
  "test": "auto",
  "link": ["node_modules"],
  "shots": "auto",
  "ai": { "quality": "best", "auto": "once" }
}
```

| Key | Example | Meaning |
| :--- | :--- | :--- |
| `test` | `"auto"`, `"npm test"` | The proof. `"auto"` runs only the tests linked to the change. |
| `setup` | `"npm ci"` | Runs in both copies of the code before the tests. |
| `link` | `["node_modules"]` | Folders reused in both copies, instead of installing twice. |
| `shots` | `"auto"` | `"auto"` (set by `setup-ci` when the project has web pages): each pull request photographs the pages it can make look different, up to 100, phone size too for up to 10. `false`: no screenshots. Or a list of pages, like `[{ "page": "index.html", "root": "site", "phone": true }]`, with `serve` and `port` for apps with their own server. |
| `ai` | `{ "quality": "best" }` | `service`, `model`, `url`, `quality` (`fast` or `best`), `auto` (`once`, `every-push`, `off`). |
| `oneWay` | `[{ "path": "billing/**", "why": "moves real money" }]` | Your own hard-to-undo rules, on top of the built-in ones. |
| `wide` | `[{ "path": "shared/**", "why": "used by every app" }]` | Files whose changes reach many places. |
| `ignore` | `["docs/**"]` | Files the risk rules skip. |
| `timeout` | `600` | Seconds before a test or setup command is stopped. |

The built-in rules cover database migrations, SQL, CI workflow files, cloud setup files, version bumps, deleted files, package and lock files, and code that deletes data, force-pushes, publishes or sends email.

</details>

<details>
<summary><b>Logins on your computer, and where pictures are stored</b></summary>

- **GitHub:** `GH_TOKEN`, `GITHUB_TOKEN`, the `gh` tool, then the login git saved when you last pushed. Pictures go on a separate `proof-pr-assets` branch, never your pull request's branch.
- **GitLab:** `PROOF_PR_GITLAB_TOKEN`, `GITLAB_TOKEN`, then git's saved login (`PROOF_PR_GITLAB_URL` for your own server). Pictures are uploaded to the project.
- **Azure DevOps:** `PROOF_PR_AZURE_TOKEN` (a personal access token with Code: Read & write), then git's saved login. Pictures are attached to the pull request.

The token stays in memory and goes only to that platform. If the project is public, the pictures are public too.

</details>

<details>
<summary><b>Troubleshooting</b></summary>

- **"The AI could not write a note this time".** The reason is in the same sentence. "No quota or credit left" means the AI key ran out: add credit, wait for the quota to reset, or use another key.
- **`/proof-pr` on GitHub does nothing.** The workflow file must be on your main branch first.
- **GitLab cannot post the comment.** Check that `PROOF_PR_GITLAB_TOKEN` exists, has the `api` scope, and is not protected.
- **Azure DevOps runs, but no comment appears.** Give the project's Build Service the permission **Contribute to pull requests**.
- **No test is linked to the change.** Set `"test"` in `.proof-pr.json` to your test command, for example `"npm test"`.
- **No screenshots.** The comment's Screenshots part says why: no page changed, or the app runs on its own server (then set `serve` and `port`, as it shows). No Screenshots part at all? Set `"shots": "auto"` in `.proof-pr.json` and run `proof-pr setup-ci` again.
- **Run proof-pr's own tests:** `npm test`. Screenshot tests are skipped without Chrome or Edge.

</details>

---

## Let's talk

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/contact-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/images/contact-light.svg">
  <img src="docs/images/contact-dark.svg" alt="Direct line to Monty Bagati: setup help, custom risk rules, feedback" width="100%">
</picture>

<br><br>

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
