<!-- markdownlint-disable MD024 MD033 MD038 MD041 -->

# Example report: react-server-dom-webpack 19.2.0 to 19.2.1 (the React2Shell fix, without an LLM)

The comment bumplens leaves on a pull request that bumps `react`, `react-dom` and `react-server-dom-webpack` together from 19.2.0 to 19.2.1 in a pnpm 12 repository (`"type": "module"`). 19.2.1 is the version that fixed React2Shell (CVE-2025-55182, GHSA-fv66-9v8q-g76r, CRITICAL, published 2025-12-03). It ran without an LLM, so the verdicts come from the deterministic rules alone. It queried the real npm registry, OSV and GitHub.

The analysis ran on 2026-11-29, almost a year after the fix. Seven advisories that match 19.2.1 were published in between, one of them another remote code execution: GHSA-xqc2-xf4c-x3h3 (CRITICAL, published 2026-11-10, fixed in 19.2.9). npm marks 19.2.1 as deprecated as well. So the report says the bump leaves React2Shell behind, and also names the seven advisories that remain and the lowest later version with no OSV match (19.2.9).

```ts
// src/rsc.ts
import type {IncomingMessage, ServerResponse} from 'node:http'

import {createElement} from 'react'
import {decodeReply, renderToPipeableStream} from 'react-server-dom-webpack/server'

import {actions} from './actions.ts'
import {App} from './app.ts'

const manifest = {}

async function text(req: IncomingMessage): Promise<string> {
  let body = ''
  for await (const chunk of req) body += chunk
  return body
}

export async function handleAction(req: IncomingMessage, res: ServerResponse) {
  const id = String(req.headers['rsc-action'])
  const args = await decodeReply(await text(req), manifest)
  const result = await actions[id]!(...(args as unknown[]))
  renderToPipeableStream(result, manifest).pipe(res)
}

export function render(res: ServerResponse) {
  renderToPipeableStream(createElement(App), manifest).pipe(res)
}

// src/actions.ts
export const actions: Record<string, (...args: unknown[]) => Promise<unknown>> = {
  async createOrder(sku) {
    return {ok: true, sku}
  },
}

// src/app.ts
import {createElement} from 'react'

export function App() {
  return createElement('main', null, 'orders')
}

// src/client.ts
import {createFromFetch, encodeReply} from 'react-server-dom-webpack/client'

export async function callServer(id: string, args: unknown[]) {
  return createFromFetch(
    fetch('/rsc', {method: 'POST', headers: {'rsc-action': id}, body: await encodeReply(args)}),
  )
}
```

Without an LLM, "What changed" holds only the collected evidence (how many files changed), and `react` and `react-dom`, which no deterministic rule flags, get no verdict. `react-server-dom-webpack` has no type declarations, so its API is not compared. All three packages show the issue lookup as failed: the `repository` of 19.2.1 points at `facebook/react`, which has moved to `react/react`, and GitHub's issue search failed for it. The release lookup follows the move, so the release note was collected.

The rest of this page is the pull request comment bumplens posts, unchanged.

---

<!-- bumplens -->
## bumplens dependency change analysis

> [!WARNING]
> **Some changes have items a person should review.** Analyzed 3: 🟡 review 1, ⚪ unknown 2. Vulnerabilities overall: 1 resolved, 0 introduced, 7 remaining.
>
> - `react-server-dom-webpack` 19.2.0 → 19.2.1, 🟡 review: still affected by GHSA-2m3v-v2m8-q956, GHSA-479c-33wc-g2pg, GHSA-83fc-fqcc-2hmg, GHSA-925w-6v3x-g4j4, GHSA-rv78-f8rc-xrxh +2 and 1 more (deterministic rule). Security change: 1 resolved, 0 introduced, 7 remaining. Lowest later version with no OSV match: `19.2.9` (10 of 10 later stable versions looked up, compatibility not checked). Main changes: 16 code files changed.
> - `react` 19.2.0 → 19.2.1, ⚪ unknown: neither the LLM nor the deterministic rules gave a verdict. Main changes: 4 code files changed.
> - `react-dom` 19.2.0 → 19.2.1, ⚪ unknown: neither the LLM nor the deterministic rules gave a verdict. Main changes: 10 code files changed.
>
> How verdicts are made is explained in "How to read this report" at the end.

| Package | Version | Type | Main changes | Verdict | Reason | Evidence |
|---|---|---|---|---|---|---|
| `react-server-dom-webpack` | 19.2.0 → 19.2.1 | direct, patch | 16 code files changed | 🟡 review | 7 remaining vulnerabilities and 1 more | issues failed |
| `react` | 19.2.0 → 19.2.1 | direct, patch | 4 code files changed | ⚪ unknown | neither the LLM nor the deterministic rules gave a verdict | issues failed |
| `react-dom` | 19.2.0 → 19.2.1 | direct, patch | 10 code files changed | ⚪ unknown | neither the LLM nor the deterministic rules gave a verdict | issues failed |

### `react-server-dom-webpack` 19.2.0 → 19.2.1

**Verdict**: 🟡 review, still affected by GHSA-2m3v-v2m8-q956, GHSA-479c-33wc-g2pg, GHSA-83fc-fqcc-2hmg, GHSA-925w-6v3x-g4j4, GHSA-rv78-f8rc-xrxh +2 and 1 more (deterministic rule).

#### Before merging, check

- 7 vulnerabilities (CRITICAL 1, HIGH 5, MODERATE 1) remain in this version; this change does not resolve them.
- Of the 10 later stable versions looked up, the lowest with no OSV match is `19.2.9`. Compatibility was not checked; retarget to it and analyze again.
- The target version is deprecated: High Security Vulnerability in React Server Components. Consider another version.

#### What changed

No LLM is configured, so the collected change evidence is shown as is.

- 16 code files changed

<details><summary><b>react-server-dom-webpack</b> 19.2.0 → 19.2.1: 🟡 review, 7 remaining vulnerabilities and 1 more</summary>

### Changes in detail (19.2.0 → 19.2.1)

- The package ships no changelog.
- **Release notes in range**: [v19.2.1](https://github.com/react/react/releases/tag/v19.2.1)
- **Changed code files**
  - `cjs/react-server-dom-webpack-server.node.production.js` (modified, 676 lines)
  - `cjs/react-server-dom-webpack-server.node.development.js` (modified, 675 lines)
  - `cjs/react-server-dom-webpack-server.node.unbundled.production.js` (modified, 673 lines)
  - `cjs/react-server-dom-webpack-server.node.unbundled.development.js` (modified, 672 lines)
  - `cjs/react-server-dom-webpack-server.edge.development.js` (modified, 620 lines)
  - `cjs/react-server-dom-webpack-server.edge.production.js` (modified, 615 lines)
  - `cjs/react-server-dom-webpack-server.browser.production.js` (modified, 612 lines)
  - `cjs/react-server-dom-webpack-server.browser.development.js` (modified, 607 lines)
  - `cjs/react-server-dom-webpack-client.browser.development.js` (modified, 16 lines)
  - `cjs/react-server-dom-webpack-client.browser.production.js` (modified, 15 lines)
  - … +6
- **package.json changes**
  - `peerDependencies.react`: `"^19.2.0"` → `"^19.2.1"`
  - `peerDependencies.react-dom`: `"^19.2.0"` → `"^19.2.1"`

| Area | Verdict signals | What was collected |
|---|---|---|
| 📦 What changed | no install script added or changed (see the LLM interpretation for the rest) | 17 files changed (0 added, 0 removed), code 16, no type declarations, so the API was not compared, 2 package.json changes, diff excerpts 58,221 chars collected (16 files) |
| 🛡️ Known issues | 🟡 7 remaining vulnerabilities, 🟡 target version deprecated | 8 OSV ids (8 with details), 1 resolved, 10 of 10 later versions looked up, lowest without a match `19.2.9`, issues failed, 1 release note in range |
| 🎯 Our code | none | 2 references (2 files), 0 use a changed declaration |

### Verdict floor

- still affected by GHSA-2m3v-v2m8-q956, GHSA-479c-33wc-g2pg, GHSA-83fc-fqcc-2hmg, GHSA-925w-6v3x-g4j4, GHSA-rv78-f8rc-xrxh +2
- target version is deprecated: High Security Vulnerability in React Server Components

### Collected facts

**Evidence collection**: tarball collected, file diff collected, API collected, usage collected, vulnerabilities collected, registry collected, releases collected, issues failed

- **2 references**
  - `src/client.ts:1` `react-server-dom-webpack/client`
  - `src/rsc.ts:4` `react-server-dom-webpack/server`
- **Vulnerability severity**

  | Group | CRITICAL | HIGH | MODERATE | LOW | Unknown |
  |---|---|---|---|---|---|
  | remaining | 1 | 5 | 1 | 0 | 0 |
  | resolved | 1 | 0 | 0 | 0 | 0 |

- **Vulnerabilities still present**
  - [GHSA-2m3v-v2m8-q956](https://osv.dev/vulnerability/GHSA-2m3v-v2m8-q956) (HIGH): Denial of Service Vulnerability in React Server Components
  - [GHSA-479c-33wc-g2pg](https://osv.dev/vulnerability/GHSA-479c-33wc-g2pg) (HIGH): React Server Components have a Denial of Service Vulnerability
  - [GHSA-83fc-fqcc-2hmg](https://osv.dev/vulnerability/GHSA-83fc-fqcc-2hmg) (HIGH): React Server Components have multiple Denial of Service Vulnerabilities
  - [GHSA-925w-6v3x-g4j4](https://osv.dev/vulnerability/GHSA-925w-6v3x-g4j4) (MODERATE): Source Code Exposure Vulnerability in React Server Components
  - [GHSA-rv78-f8rc-xrxh](https://osv.dev/vulnerability/GHSA-rv78-f8rc-xrxh) (HIGH): Facebook React has a Denial of Service Vulnerability in React Server Components
  - [GHSA-wx67-qw84-cm4g](https://osv.dev/vulnerability/GHSA-wx67-qw84-cm4g) (HIGH): react-server-dom: Denial of Service in Server Functions
  - [GHSA-xqc2-xf4c-x3h3](https://osv.dev/vulnerability/GHSA-xqc2-xf4c-x3h3) (CRITICAL): React: Unauthenticated Remote Code Execution in React Server Components
- **Vulnerabilities this change moves out of**
  - [GHSA-fv66-9v8q-g76r](https://osv.dev/vulnerability/GHSA-fv66-9v8q-g76r) (CRITICAL): React Server Components are Vulnerable to RCE
- **Target version deprecated**: High Security Vulnerability in React Server Components
- Target version published 360 days ago
- **Later versions**: `19.2.2`, `19.2.3`, `19.2.4`, `19.2.5`, `19.2.6`, `19.2.7`, `19.2.8`, `19.2.9`, `19.3.0`, `19.3.1`
- **OSV matches per later version**: `19.2.2` 6, `19.2.3` 5, `19.2.4` 4, `19.2.5` 3, `19.2.6` 2, `19.2.7` 2, `19.2.8` 1, `19.2.9` 0, `19.3.0` 1, `19.3.1` 0
- **Release notes in range**: [v19.2.1](https://github.com/react/react/releases/tag/v19.2.1)
- diff excerpts 58,221 chars collected, 0 files omitted

### LLM interpretation

No LLM configured; the verdict uses deterministic evidence only.

</details>

<details><summary><b>react</b> 19.2.0 → 19.2.1: ⚪ unknown, neither the LLM nor the deterministic rules gave a verdict</summary>

### Changes in detail (19.2.0 → 19.2.1)

- The package ships no changelog.
- **Release notes in range**: [v19.2.1](https://github.com/react/react/releases/tag/v19.2.1)
- **Changed code files**
  - `cjs/react.development.js` (modified, 2 lines)
  - `cjs/react.production.js` (modified, 2 lines)
  - `cjs/react.react-server.development.js` (modified, 2 lines)
  - `cjs/react.react-server.production.js` (modified, 2 lines)

| Area | Verdict signals | What was collected |
|---|---|---|
| 📦 What changed | no install script added or changed (see the LLM interpretation for the rest) | 5 files changed (0 added, 0 removed), code 4, no type declarations, so the API was not compared, diff excerpts 1,039 chars collected (4 files) |
| 🛡️ Known issues | none | 0 OSV ids (0 with details), 0 resolved, issues failed, 1 release note in range, not deprecated |
| 🎯 Our code | none | 2 references (2 files), 0 use a changed declaration |

### What the rules flag

The deterministic rules found nothing to check.

### Collected facts

**Evidence collection**: tarball collected, file diff collected, API collected, usage collected, vulnerabilities collected, registry collected, releases collected, issues failed

- **2 references**
  - `src/app.ts:1` `react`
  - `src/rsc.ts:3` `react`
- Target version published 360 days ago
- **Later versions**: `19.2.2`, `19.2.3`, `19.2.4`, `19.2.5`, `19.2.6`, `19.2.7`, `19.2.8`, `19.2.9`, `19.3.0`, `19.3.1`
- **Release notes in range**: [v19.2.1](https://github.com/react/react/releases/tag/v19.2.1)
- diff excerpts 1,039 chars collected, 0 files omitted

### LLM interpretation

No LLM configured; the verdict uses deterministic evidence only.

</details>

<details><summary><b>react-dom</b> 19.2.0 → 19.2.1: ⚪ unknown, neither the LLM nor the deterministic rules gave a verdict</summary>

### Changes in detail (19.2.0 → 19.2.1)

- The package ships no changelog.
- **Release notes in range**: [v19.2.1](https://github.com/react/react/releases/tag/v19.2.1)
- **Changed code files**
  - `cjs/react-dom-server.browser.production.js` (modified, 6 lines)
  - `cjs/react-dom-server.bun.production.js` (modified, 6 lines)
  - `cjs/react-dom-server.edge.production.js` (modified, 6 lines)
  - `cjs/react-dom-server.node.production.js` (modified, 6 lines)
  - `cjs/react-dom-server-legacy.browser.production.js` (modified, 2 lines)
  - `cjs/react-dom-server-legacy.node.production.js` (modified, 2 lines)
  - `cjs/react-dom.development.js` (modified, 2 lines)
  - `cjs/react-dom.production.js` (modified, 2 lines)
  - `cjs/react-dom.react-server.development.js` (modified, 2 lines)
  - `cjs/react-dom.react-server.production.js` (modified, 2 lines)
- Other changed files: bundle 10
- **package.json changes**
  - `peerDependencies.react`: `"^19.2.0"` → `"^19.2.1"`

| Area | Verdict signals | What was collected |
|---|---|---|
| 📦 What changed | no install script added or changed (see the LLM interpretation for the rest) | 21 files changed (0 added, 0 removed), code 10, bundle 10, no type declarations, so the API was not compared, 1 package.json change, diff excerpts 5,094 chars collected (10 files) |
| 🛡️ Known issues | none | 0 OSV ids (0 with details), 0 resolved, issues failed, 1 release note in range, not deprecated |
| 🎯 Our code | none | 0 references (0 files), 0 use a changed declaration |

### What the rules flag

The deterministic rules found nothing to check.

### Collected facts

**Evidence collection**: tarball collected, file diff collected, API collected, usage collected, vulnerabilities collected, registry collected, releases collected, issues failed

- No reference to this package was found in our code.
- Target version published 360 days ago
- **Later versions**: `19.2.2`, `19.2.3`, `19.2.4`, `19.2.5`, `19.2.6`, `19.2.7`, `19.2.8`, `19.2.9`, `19.3.0`, `19.3.1`
- **Release notes in range**: [v19.2.1](https://github.com/react/react/releases/tag/v19.2.1)
- diff excerpts 5,094 chars collected, 0 files omitted

### LLM interpretation

No LLM configured; the verdict uses deterministic evidence only.

</details>

<details><summary>How to read this report</summary>

- **Verdict**: ✅ safe means no risk signal was found in the collected evidence; it is not a guarantee. 🟡 review means there are items a person should check, 🔴 risky means there is evidence the upgrade will cause problems as is, and ⚪ unknown means there was nothing to base a verdict on.
- **Rules**: deterministic rules (a used export removed or redeclared, the type entry of a used path gone, new or remaining vulnerabilities, deprecation, an install script added or changed, a repository change) set a floor. The final verdict is never below that floor. Without a floor the LLM verdict is used, and with neither the verdict is unknown. If the tarball, file diff, API, usage or vulnerability lookup fails, the verdict cannot be safe.
- **Type**: direct is a dependency written in `package.json`, transitive is a package those bring in. (dev) marks a package installed only through devDependencies, which no runtime dependency (dependencies, optionalDependencies) reaches. It does not change the verdict.
- **Evidence collection**: collected means the lookup succeeded, not that nothing is wrong. Partial means some results are missing.
- **References**: the number of `import`, `export from`, `require()` and `import()` statements that point at this package in git-tracked JS and TS files. They do not mean the code runs or that a vulnerability is reachable.
- **Vulnerabilities**: counted by OSV id. Resolved ones affect only the old version, remaining ones affect both, and introduced ones affect only the target version.
- **New packages**: a package new to the lockfile has no older version to compare with and is not analyzed. Only its known vulnerabilities (OSV), its deprecation and a script it runs on install (which only npm lockfiles record) are checked and listed; they do not enter a verdict.
- **Issue candidates**: upstream issues opened since the target version was published that mention it, without those marked as a feature request, documentation or a question. They are not confirmed defects of that version, and closed does not mean fixed.
- **LLM interpretation**: the LLM reading of the collected evidence, which includes guesses. Links and code locations are built by bumplens from evidence ids.

</details>

<sub>bumplens, pnpm-lock.yaml, ef5ede3..48fc108, analyzed 2026-11-29 05:45 UTC</sub>
