# bumplens

[한국어](README.ko.md)

bumplens reviews pull requests that change npm dependency versions. For every bumped package it compares the two published tarballs, collects known issues for the version range, finds where your code uses the package, and posts one pull request comment with a verdict: safe, review, or risky.

It is built for the moment a security advisory lands and you need to decide quickly whether the patched version is safe to merge. bumplens does not pick target versions; Renovate, Dependabot or a person does that.

See the example reports for [axios 1.11.0 to 1.12.0](docs/example-report.en.md) (a direct dependency with a type change, a new vulnerability and a suggested later version) and for [express 4.21.1 to 4.21.2](docs/example-report-express.en.md) (a transitive path-to-regexp update with its dependency path drawn).

## How it decides

bumplens collects facts with code first, then asks an LLM to interpret them.

1. **Version changes**: reads `pnpm-lock.yaml` (lockfileVersion 9, the format pnpm 9 through 12 write; the package manager document pnpm 12 puts first is skipped) or `package-lock.json` (lockfileVersion 2 and 3) at the base commit and at `HEAD`. Direct changes are matched per importer; transitive changes are matched through parent edges in the lockfile.
2. **Diff**: downloads both versions with `npm pack`, compares `package.json` (dependencies, peers, engines, exports, install scripts), changed files, and the public type surface (`.d.ts` per `import` and `require` condition, including class and interface members and internal types the exports reference).
3. **Known issues**: OSV vulnerabilities split into resolved, still present, and introduced; `deprecated` on the target version; later versions in the same major; upstream GitHub releases in range; upstream issues that mention the target version (shown as candidates). When the target version still matches vulnerabilities, the later stable versions in the same major (up to 30) are looked up on OSV in one batch, and the lowest one with no match is suggested as a version to retarget to, with its deprecation if npm has one. It is not checked for compatibility; analyze it again after retargeting.
4. **Impact**: scans your git-tracked JS and TS files for `import`, `export from`, `require()` and `import()` of the package, including members used on namespace and default bindings.
5. **Verdict**: deterministic rules set a floor (a used export removed or a vulnerability introduced is `risky`; a used export changed, a type entry removed, a vulnerability still present, or a deprecated target is at least `review`; a failed tarball, file diff, API, usage or OSV step forbids `safe`). The final verdict is never below the floor. Without a floor the LLM verdict is used, and with neither the verdict is `unknown`.

The LLM cites evidence by id only. bumplens builds every link and code location itself, drops ids it does not know, and escapes LLM text before it goes into the comment.

## Reading the comment

1. **Summary box** (a GitHub alert): the overall outcome, verdict counts, and for each package that is not safe, the strongest reason with where it came from (a deterministic rule, the LLM, or failed collection) and the security change (resolved, introduced, remaining vulnerabilities).
2. **Table**: one row per package with its verdict, its main reason and any evidence that could not be collected.
3. **Per package** (folded): a table over the three areas (what changed, known issues, our code) that separates verdict signals from what was collected, then **what to check**: the before and after of each used export that changed, links to where we use it (in the Action, permalinks to the analyzed commit), new and remaining vulnerabilities with a severity breakdown, deprecation and failed sources. Two Mermaid diagrams appear when they say something a list cannot: for a transitive package, the lockfile chains from your importers to it (always also written as text), and for a direct one, which of your files import which changed exports when that reaches two files or more. The collected facts and the LLM interpretation follow.
4. **How to read this report** (folded, at the end): what each verdict means, how the floor and the LLM combine, and what "collected", "references" and "issue candidates" do and do not mean.

Diagrams use only flowchart syntax, which github.com (Mermaid 12.3.0) renders; turn them off with `diagrams: false` if your GitHub Enterprise Server shows them as code. When the comment would exceed its budget, the summary box and the table stay; package details shrink to the area table and what to check before any is dropped.

## Supported package managers

The same change (axios 1.16.0 to 1.21.1), locked by each version below, must give the same result; `test/lockfile/matrix.test.ts` checks it.

| Package manager | Versions checked | Lockfile |
|---|---|---|
| npm | 7.24.2, 8.19.4, 9.9.4, 10.9.11, 11.21.3, 12.2.3 | `package-lock.json` lockfileVersion 2 and 3 |
| pnpm | 9.15.9, 10.34.9, 11.29.0, 12.23.0 | `pnpm-lock.yaml` lockfileVersion 9 (including the package manager document pnpm 12 writes first) |

npm 6 and older (lockfileVersion 1), pnpm 8 and older (lockfileVersion 6 and older), yarn and bun are not supported.

## LLM backends

Pick one:

- **OpenAI-compatible HTTP** (LiteLLM, OpenAI, vLLM, Ollama and others): `--llm-base-url`, `--llm-model`, and `BUMPLENS_LLM_API_KEY`. bumplens calls `POST <base-url>/chat/completions`.
- **Command**: `--llm-command "<command>"` receives the prompt on stdin and prints the answer. It runs in an empty temporary directory. Agent CLIs can still use their own tools and network, which bumplens cannot prevent, so turn tools off, for example `claude -p --tools "" --strict-mcp-config`.

With neither, bumplens still runs and reports the deterministic verdict.

The LLM receives the collected evidence, including snippets of your code around each usage site. Point it at an endpoint you trust with that code.

## CLI

Node 24 or later, `git`, `npm` and `tar` are required.

```sh
node dist/cli.js analyze --base origin/main \
  --llm-base-url https://litellm.example.com/v1 --llm-model gpt-5 --language en

node dist/cli.js pkg axios 1.11.0 1.12.0 --format json --out report.json
```

`analyze` compares the lockfile at `--base` with the checked-out `HEAD`. `pkg` analyzes one package without a lockfile.

| Option | Default | Description |
|---|---|---|
| `--base <ref>` | | Base commit (`analyze` only, required) |
| `--lockfile <path>` | auto | `pnpm-lock.yaml`, then `package-lock.json` |
| `--cwd <dir>` | `.` | Repository directory |
| `--format md\|json` | `md` | Output format |
| `--out <file>` | stdout | Write the report to a file |
| `--language ko\|en` | `ko` | Report language |
| `--max-packages <n>` | `20` | Analyze at most n bumps; the rest are listed |
| `--llm-base-url`, `--llm-model` | | OpenAI-compatible endpoint |
| `--llm-command <cmd>` | | Command backend |
| `--no-osv`, `--no-github` | | Skip OSV or upstream GitHub lookups |
| `--no-diagrams` | | Leave Mermaid diagrams out of the markdown report |

Environment variables: `BUMPLENS_LLM_API_KEY`, `BUMPLENS_LLM_BASE_URL`, `BUMPLENS_LLM_MODEL`, `BUMPLENS_LLM_COMMAND`, `BUMPLENS_UPSTREAM_GITHUB_TOKEN` (for api.github.com; unauthenticated issue search is limited to 10 requests per minute). Secrets are never read from command line arguments.

## GitHub Action

```yaml
name: bumplens
on:
  pull_request:

permissions:
  contents: read
  pull-requests: write

concurrency:
  group: bumplens-${{ github.event.pull_request.number }}
  cancel-in-progress: true

jobs:
  bumplens:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
        with:
          fetch-depth: 0
      - uses: actions/setup-node@v5
        with:
          node-version: 24
      - uses: yceffort/bumplens@v0
        with:
          llm-base-url: ${{ vars.LITELLM_URL }}
          llm-api-key: ${{ secrets.LITELLM_KEY }}
          llm-model: gpt-5
          language: en
```

Inputs: `github-token`, `upstream-github-token`, `llm-base-url`, `llm-api-key`, `llm-model`, `llm-command`, `language`, `max-packages`, `lockfile`, `working-directory`, `osv`, `upstream-github`, `diagrams`, `npm-registry`. Output: `report-path` (the full JSON report, useful with `actions/upload-artifact`).

- **GitHub Enterprise Server**: GitHub Connect only brings public github.com actions to GHES, and this repository is private. Mirror it into your GHES instance with its tags (an authenticated `git push --mirror`; `actions-sync` only fetches public repositories) and use `<your-org>/bumplens@v0`. In the mirror's Settings, under Actions, allow access from repositories in your organization (Access: accessible from repositories owned by the organization), or other repositories cannot use it. `dist/` is committed, so the mirror needs nothing else. The comment goes to `GITHUB_API_URL` with `github-token`; upstream lookups go to api.github.com with `upstream-github-token`, because a GHES token does not work on github.com. The runner needs version 2.327.1 or later for the `node24` runtime, and network access to your npm registry, api.osv.dev and api.github.com.
- **Dependabot**: workflows triggered by Dependabot only see Dependabot secrets. Add the LLM key under Dependabot secrets and keep `pull-requests: write` in `permissions`.
- **Forks**: pull requests from forks are skipped, because they get no secrets and no write token.
- **npm registry**: npm runs in an empty directory, so a `.npmrc` changed by the pull request is not read. Configure the registry on the runner (for example `actions/setup-node` with `registry-url`) or with the `npm-registry` input.

The comment is updated in place on every run. bumplens only edits comments written by a bot that start with `<!-- bumplens -->`, and skips posting if the pull request head moved while it was running.

## Limits

- yarn, bun, npm lockfile v1 and pnpm lockfile v8 or older are not supported. Git, file and URL dependencies are listed as skipped.
- pnpm `patchedDependencies` are not taken into account.
- Dependency paths of transitive packages are computed per `name@version` in the lockfile. When one version is installed in several places with different dependencies (nested npm installs, pnpm peer variants), a path that does not exist can appear.
- Packages from pnpm named registries (`foo@work:1.0.0`) are listed as skipped, because the npm CLI cannot be pointed at that registry safely.
- Packages without bundled types get no API diff; the LLM falls back to the file diff.
- Issue search results are candidates. A mention of the version does not prove the defect.
- The comment is capped at 60,000 characters and 100 table rows. The GitHub comment limit is 65,536 characters; the limit on a given GHES instance was not checked.

## Development

The repository uses pnpm 12 (`packageManager`). Following pnpm 12's default policy, versions published less than a day ago are kept out of the lockfile, and esbuild's install script is not run (`allowBuilds` in `pnpm-workspace.yaml`).

```sh
pnpm install
pnpm check   # typecheck, oxlint, oxfmt, rust-markdownlint, vitest
pnpm build   # dist/cli.js and dist/action.js
pnpm smoke   # runs dist/cli.js without node_modules against the npm registry
BUMPLENS_E2E=1 pnpm test   # also runs the axios end-to-end test
```

Releases: merge a pull request that bumps `version` in `package.json`. The release workflow tags `v<version>`, creates a GitHub release with generated notes, and moves the `v<major>` and `v<major>.<minor>` tags.

## License

[MIT](LICENSE)
