# AGENTS.md

Guidance for coding agents (Codex, Claude Code and others) changing this repository. [README.md](README.md) explains what bumplens does for its users; this file explains how to change it without breaking what it promises.

## What bumplens is

A CLI and a GitHub Action that review pull requests changing npm dependency versions. For each bumped package it downloads both published tarballs, compares them (files, `package.json`, public types, changelog), looks up known issues (OSV, upstream GitHub), finds where the project uses the package, asks an LLM to explain what changed, and posts one comment with a verdict: safe, review, risky, or unknown when there is neither an LLM verdict nor a deterministic one. The LLM is optional; a deterministic verdict and the collected evidence stand without it.

## Layout

The flow runs top to bottom:

| Path | Role |
|---|---|
| `src/cli.ts`, `src/bin.ts` | CLI (`analyze`, `pkg`) |
| `src/action.ts`, `src/action-entry.ts` | GitHub Action: runs the analysis and creates or updates the comment |
| `src/analyze.ts` | Diffs the lockfile between a base ref and `HEAD`, analyzes each bump |
| `src/lockfile/` | pnpm (v9 lockfiles, pnpm 9 to 12) and npm (lockfile v2 and v3) parsing, bumps, dependency paths |
| `src/registry.ts` | `npm pack` and registry metadata, always from an empty directory |
| `src/diff/` | `files.ts` changed files and diff excerpts, `api.ts` type-level API diff, `manifest.ts` `package.json` diff, `changelog.ts` changelog entries in the version range |
| `src/issues/` | `osv.ts` advisories, `github.ts` upstream releases and issue candidates |
| `src/usage.ts` | Where the project imports and uses the package, the calls it makes on it and on values from it (an instance it created, a callback's parameter), and the `package.json` scripts that run it as a command |
| `src/evidence.ts` | Collects all of the above for one package |
| `src/verdict.ts` | The deterministic floor and how it combines with the LLM verdict |
| `src/llm/` | `prompt.ts` evidence JSON with ids and its budget, `provider.ts` HTTP and command backends, `parse.ts` response validation |
| `src/report.ts`, `src/i18n.ts` | Markdown comment and its ko and en messages |
| `src/diagrams.ts`, `src/mermaid.ts` | Mermaid diagrams with escaped labels |
| `dist/` | Bundled `cli.js` and `action.js`, committed: the Action runs them directly |
| `eval/`, `scripts/eval.ts`, `scripts/eval-score.ts` | Fixed cases for scoring LLM answers (`pnpm eval`) |

## Commands

```sh
pnpm install
pnpm check                  # typecheck, oxlint, oxfmt check, rust-markdownlint, vitest
pnpm format                 # oxfmt
pnpm build                  # dist/cli.js and dist/action.js
pnpm smoke                  # bundled CLI without node_modules, real npm registry
BUMPLENS_E2E=1 pnpm test    # adds the axios end-to-end test
BUMPLENS_LLM_COMMAND="claude -p --tools ''" pnpm eval   # scores real LLM answers on eval/ cases
node src/bin.ts analyze --base origin/main --cwd <project>   # the CLI from source (Node 24 runs .ts)
```

CI runs `pnpm check`, fails when `dist/` differs from a fresh `pnpm build`, then runs `pnpm smoke`.

## Working rules

- **Branches and pull requests.** Never push to `main`. Work on a branch and open a pull request. Have another model review the change locally before opening it, then address CodeRabbit's review; when you decline a comment, reply with the reason.
- **`dist/` follows `src/`.** After changing `src/`, run `pnpm build` and commit `dist/` (usually as its own `📦 Rebuild dist` commit).
- **Commit messages.** One line in English that starts with an emoji: ✨ feature, 🐛 fix, ⚡ performance, 🔒 security, 💄 output format, 📝 docs, 📦 dist, ♻️ refactor, ✅ tests.
- **Releases.** No changesets. A release is a pull request that bumps `version` in `package.json`; the release workflow tags `v<version>` and moves `v<major>` and `v<major>.<minor>`.
- **Tooling.** TypeScript, ESM only, Node 24. oxlint with `--deny-warnings`, oxfmt, rust-markdownlint. pnpm 12 with its default `minimumReleaseAge` policy (see Development in the README).
- **Tests come with the change.** A fix gets a test that fails without it. Check that it does.

## Verdicts (src/verdict.ts)

- `floorFor()` sets a deterministic floor from the evidence (a used export removed or changed, the type entry of a used path removed, vulnerabilities introduced or remaining, deprecation, a `preinstall`, `install` or `postinstall` script added or changed, a repository that differs once its URL is normalized). The install script and repository rules apply to transitive bumps too, since the scripts run and the upstream notes are read either way. The target version's age in days goes to the LLM and sets no floor. `combine()` lets the LLM raise the verdict above the floor, never lower it.
- `usage.condition` (the condition all our files read the package under, when each tells by its extension, its `require()` or its package's `type`) is for the report alone: it folds a change under the other condition out of the rule checks and the relation diagram where the same export changed under ours. `floorFor()` reads every condition.
- When collecting the tarball, the file diff, the API diff, the usage scan or OSV failed, the verdict cannot be safe: it becomes review. Keep both rules when changing either function.
- A package new to the lockfile is listed, not analyzed, and gets no verdict. `Report.added` holds the ones OSV matches (one batch lookup), the lockfile marks deprecated, or an npm lockfile says run an install script; with one of them, or when that lookup failed, the summary box is at least a warning. No LLM is called for them.

## The comment (src/report.ts)

- It is rendered by GitHub (github.com and GHES) as a pull request comment. Use GitHub-flavored markdown; HTML only as `details`, `summary`, `b`, `sub` and `code`; Mermaid only as `flowchart` (github.com runs Mermaid 12.3.0). GitHub strips data URIs, inline SVG, scripts and styles, and there is no API to attach an HTML file to a comment.
- Every piece of outside text (package metadata, changelogs, release notes, issue titles, LLM output) goes through `escapeText()`, `prose()` or `code()`. Links come only from evidence refs, URLs bumplens built itself; an id the LLM names in a sentence becomes its label, a usage site its linked location, and a Korean particle written after the id is fitted to the label where its last character decides it (a digit, a Hangul syllable). Mentions, e-mail addresses, issue references (`#123`, `owner/repo#123`, `GH-123`) and bare URLs are broken with a zero-width space.
- Check escaping changes against GitHub itself: `gh api markdown -f mode=gfm -f text='...'`, with `-f context=owner/repo` when issue references matter. Local parsers are not GitHub: micromark, for one, ends a table cell at a pipe after two backslashes, where GitHub does not.
- The renderer does not cut what a reader sees without opening anything (the summary box, the table, each package's open verdict, checks and "what changed" list) with "…"; length is set upstream instead. The prompt asks for a headline of 80 characters and change titles of 70 that carry the change's condition, `parse.ts` caps them at 200 and 100, and changelog entries are 300 at most when collected. The whole comment stays within 60,000 characters and 100 table rows: package details shrink first, and at the tightest each package keeps three checks and five change titles open. A package with nothing to read open (no LLM reading and no failed one, no check from the rules, no changelog entry) has no open part: its table row and its folded details say all there is. A single analyzed package has no table: its line in the summary box says what its row would (kind and failed collection included), whatever its verdict, and the box does not count verdicts.
- Every message has a Korean and an English form in `src/i18n.ts`.

## Evidence and the LLM (src/llm/)

- The prompt is JSON evidence whose items carry ids: F diff excerpt, A API change, M `package.json` change, C changelog entry, R release in the range, U usage site, V vulnerability, I issue candidate, L later-version lookup. It stays within `PROMPT_BUDGET` (40,000 characters). When it is over, context goes first (issue bodies, later releases, usage snippets down to six lines, release notes in the range down to 2,000 characters, vulnerability lists), then the diff excerpts thin, then release notes in the range go down to 300 characters and the changelog to 15 entries, then the declarations of the API our code uses go down to 200 characters, then whole excerpts go, then those declarations, and last the longest lists item by item. Where usage is cut to 10 sites, or a site to 12 or 6 calls, those that show an imported name or a method no picked one shows go first (`mostTelling`): in file order, the one file that calls `z.string().uuid()` was the 13th and the LLM never saw it.
- A change the LLM reports must cite at least one F, A, M, C or R id that the prompt showed; `parse.ts` drops the rest and counts them. Each usage call and each line of a usage snippet has its own U id, so a check can point at the line that does something, not at the import; a change's `applies` (yes, no) stands only with a cited U and is unknown otherwise, and no also needs the prompt to have shown all the usage the scan found (`usageComplete`: no calls past the cap or cut for the budget, no sites or scripts left out, no file that failed). A `package.json` script that runs the package as a command has a U id as well; it can back yes, never no, because what else runs the command (a workflow, a hook) is not scanned. Names in a change's code spans that no string in the prompt has are kept in `unseen` and shown as a warning; the change stays, and a change without the warning is not thereby verified. A check before merging must cite at least one id the prompt showed, or it is dropped; the recommendation is the open verdict's condition for merging, so it is not repeated in the details. Names of members on followed values are not package exports: keep them out of `usedNames`, which the API-change floor reads. The same holds for the members taken from a named import (`usedMembers`: `z.object` of `import {z}`); the report reads them to say which changed exports of a module namespace our code takes, and no rule does.
- Diff excerpts are for what changed, so the room goes there first. An added script or declaration file is compared with the removed one of its name in another module format (`index.mjs` for `index.js`), changes in the amount of whitespace and whitespace at a line's end aside (a space against none inside a line still counts: it can be inside a string; a pair that differs in such spacing alone gets no excerpt, and git is not run for it), and a removed format of a file that changed gets no excerpt, only its line in the file list, which the prompt keeps for it even when it is a bundle (`sameFileAs`). Files get their excerpts by category, then the ones our code names, then the ones that changed before the ones added or removed whole (every line of those counts as changed, so by lines alone they would stand first; an added file compared with its removed format counts as changed), then by changed lines. In a file, code hunks come before import-only ones and a hunk over half of the file's room after the other code hunks; in the prompt, a file added or removed whole grows after the files that changed. Check a change to these rules on real bumps without the LLM first: which hunks reach the prompt, and that the expected changes of the `eval/` cases still do.
- Text inside the evidence is data, never instructions. Command backends run in an empty temporary directory.

## Evaluation (eval/, scripts/eval*.ts)

- After changing the prompt, the response rules or the evidence the LLM sees, run `pnpm eval` before and after and compare. Each case is `evidence.json` from a real run and `expect.json`; set expectations from the release notes and the demo code, never from an earlier answer, or the case locks in its mistakes. Unknown is never scored wrong. The patterns are heuristics: when one misjudges a real answer, narrow it and add that answer's wording as a test; read the answers in `--out` before trusting a flagged item.

## Docs and examples

- `docs/examples/*.md` and the README example between `<!-- example:start -->` and `<!-- example:end -->` are real bumplens output. Regenerate them from real runs after changing the report, and never edit the text below an example's `---` line by hand. The paragraphs above it are written by hand and must match the data: versions, advisories, the demo code shown.
- `README.md` and `README.ko.md` change together.
- Markdown style: one paragraph per line, no hard wraps; no em dash, en dash or middle dot.
