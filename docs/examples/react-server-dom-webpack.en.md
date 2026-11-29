<!-- markdownlint-disable MD024 MD033 MD038 MD041 -->

# Example report: react-server-dom-webpack 19.2.0 to 19.3.1 (from the React2Shell version to the latest, without an LLM)

The comment bumplens leaves on a pull request that bumps `react`, `react-dom` and `react-server-dom-webpack` together from 19.2.0 to 19.3.1, the latest at the time, in a pnpm 12 repository (`"type": "module"`). `react-server-dom-webpack` 19.2.0 is affected by eight advisories (two CRITICAL), React2Shell among them (CVE-2025-55182, GHSA-fv66-9v8q-g76r, CRITICAL, published 2025-12-03); 19.3.1 is affected by none. It ran without an LLM, so the verdicts come from the deterministic rules alone. It queried the real npm registry, OSV and GitHub on 2026-11-29.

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

All four packages are rated review, not for a vulnerability but by the repository rule: between the two versions the `repository` in `package.json` changed from `facebook/react` to `react/react`, and bumplens asks to check whether the package changed hands. `scheduler` comes along as a transitive dependency of `react-dom`. That eight vulnerabilities are resolved shows in the security change of the summary box and in the folded "Collected facts".

Without an LLM, "What changed" holds only the collected evidence (how many files changed). None of the four packages has type declarations, so no API is compared.

The rest of this page is the pull request comment bumplens posts, unchanged.

---

<!-- bumplens -->
## bumplens dependency change analysis

> [!WARNING]
> **Some changes have items a person should review.** Analyzed 4: 🟡 review 4. Vulnerabilities overall: 8 resolved, 0 introduced, 0 remaining.
>
> - `react` 19.2.0 → 19.3.1, 🟡 review: the repository changed from `git+https://github.com/facebook/react.git` to `git+https://github.com/react/react.git` (deterministic rule). Main changes: 8 code files changed.
> - `react-dom` 19.2.0 → 19.3.1, 🟡 review: the repository changed from `git+https://github.com/facebook/react.git` to `git+https://github.com/react/react.git` (deterministic rule). Main changes: 11 code files changed.
> - `react-server-dom-webpack` 19.2.0 → 19.3.1, 🟡 review: the repository changed from `git+https://github.com/facebook/react.git` to `git+https://github.com/react/react.git` (deterministic rule). Security change: 8 resolved, 0 introduced, 0 remaining. Main changes: 20 code files changed.
> - `scheduler` 0.27.0 → 0.28.0, 🟡 review: the repository changed from `git+https://github.com/facebook/react.git` to `git+https://github.com/react/react.git` (deterministic rule).
>
> How verdicts are made is explained in "How to read this report" at the end.

| Package | Version | Type | Main changes | Verdict | Reason | Evidence |
|---|---|---|---|---|---|---|
| `react` | 19.2.0 → 19.3.1 | direct, minor | 8 code files changed | 🟡 review | repository changed | all collected |
| `react-dom` | 19.2.0 → 19.3.1 | direct, minor | 11 code files changed | 🟡 review | repository changed | all collected |
| `react-server-dom-webpack` | 19.2.0 → 19.3.1 | direct, minor | 20 code files changed | 🟡 review | repository changed | all collected |
| `scheduler` | 0.27.0 → 0.28.0 | transitive, minor | - | 🟡 review | repository changed | releases partial |

### `react` 19.2.0 → 19.3.1

**Verdict**: 🟡 review, the repository changed from `git+https://github.com/facebook/react.git` to `git+https://github.com/react/react.git` (deterministic rule).

#### Before merging, check

- The repository changed from `git+https://github.com/facebook/react.git` to `git+https://github.com/react/react.git`. Check whether the package changed hands.

#### What changed

No LLM is configured, so the collected change evidence is shown as is.

- 8 code files changed

<details><summary><b>react</b> 19.2.0 → 19.3.1: 🟡 review, repository changed</summary>

### Changes in detail (19.2.0 → 19.3.1)

- The package ships no changelog.
- **Release notes in range (newest 10 of 11)**: [v19.2.2](https://github.com/react/react/releases/tag/v19.2.2), [v19.2.3](https://github.com/react/react/releases/tag/v19.2.3), [v19.2.4](https://github.com/react/react/releases/tag/v19.2.4), [v19.2.5](https://github.com/react/react/releases/tag/v19.2.5), [v19.2.6](https://github.com/react/react/releases/tag/v19.2.6), [v19.2.7](https://github.com/react/react/releases/tag/v19.2.7), [v19.2.8](https://github.com/react/react/releases/tag/v19.2.8), [v19.2.9](https://github.com/react/react/releases/tag/v19.2.9), [v19.3.0](https://github.com/react/react/releases/tag/v19.3.0) (body cut), [v19.3.1](https://github.com/react/react/releases/tag/v19.3.1)
- **Changed code files**
  - `cjs/react.production.js` (modified, 159 lines)
  - `cjs/react.development.js` (modified, 66 lines)
  - `cjs/react.react-server.development.js` (modified, 48 lines)
  - `cjs/react-jsx-dev-runtime.react-server.development.js` (modified, 33 lines)
  - `cjs/react-jsx-runtime.react-server.development.js` (modified, 33 lines)
  - `cjs/react.react-server.production.js` (modified, 29 lines)
  - `cjs/react-jsx-runtime.development.js` (modified, 23 lines)
  - `cjs/react-jsx-dev-runtime.development.js` (modified, 13 lines)

| Area | Verdict signals | What was collected |
|---|---|---|
| 📦 What changed | no install script added or changed (see the LLM interpretation for the rest) | 9 files changed (0 added, 0 removed), code 8, no type declarations, so the API was not compared, diff excerpts 31,075 chars collected (8 files) |
| 🛡️ Known issues | 🟡 repository changed | 0 OSV ids (0 with details), 0 resolved, 10 upstream issue candidates (unconfirmed), 11 release notes in range, not deprecated |
| 🎯 Our code | none | 2 references (2 files), 0 use a changed declaration |

### Verdict floor

- the repository changed from `git+https://github.com/facebook/react.git` to `git+https://github.com/react/react.git`

### Collected facts

**Evidence collection**: tarball collected, file diff collected, API collected, usage collected, vulnerabilities collected, registry collected, releases collected, issues collected

- **2 references**
  - `src/app.ts:1` `react`
  - `src/rsc.ts:3` `react`
- Target version published 45 days ago
- **Release notes in range (newest 10 of 11)**: [v19.2.2](https://github.com/react/react/releases/tag/v19.2.2), [v19.2.3](https://github.com/react/react/releases/tag/v19.2.3), [v19.2.4](https://github.com/react/react/releases/tag/v19.2.4), [v19.2.5](https://github.com/react/react/releases/tag/v19.2.5), [v19.2.6](https://github.com/react/react/releases/tag/v19.2.6), [v19.2.7](https://github.com/react/react/releases/tag/v19.2.7), [v19.2.8](https://github.com/react/react/releases/tag/v19.2.8), [v19.2.9](https://github.com/react/react/releases/tag/v19.2.9), [v19.3.0](https://github.com/react/react/releases/tag/v19.3.0), [v19.3.1](https://github.com/react/react/releases/tag/v19.3.1)
- **Related issue candidates**
  - [#​38161 Bug: \DEV\ "ReferenceError: window is not defined" from Scheduler tasks after DOM environment teardown — still present in 19.3.1](https://github.com/react/react/issues/38161) (open)
  - [#​38119 Bug: encodeReply silently drops null-prototype objects when temporaryReferences is set](https://github.com/react/react/issues/38119) (open)
  - [#​38408 Bug: A queued no-op useState update can roll back a guarded render-phase update.](https://github.com/react/react/issues/38408) (open)
  - [#​38330 Bug: credentialless="" is dropped](https://github.com/react/react/issues/38330) (open)
  - [#​38000 Bug: Fizz leaves a Suspense boundary unresolved when a nested boundary's fallback suspends after the shell](https://github.com/react/react/issues/38000) (open)
  - [#​37967 Bug: State update made during render is lost when an earlier same-value setState is still queued at a different priority](https://github.com/react/react/issues/37967) (open)
  - [#​38183 Bug: Replacing a submit button during onSubmit aborts the form action](https://github.com/react/react/issues/38183) (open)
  - [#​38389 Bug: a portal that mounts in a transition with a not-yet-settled node as its own child throws when it is replayed (\`stateNode\` was reset to null), and the unwind then pops the fiber stack twice: a context's default value becomes \`null\` for the rest of the page's life](https://github.com/react/react/issues/38389) (open)
  - [#​38177 Bug: destroying an unread Node prerender prelude leaves its abort listener attached](https://github.com/react/react/issues/38177) (open)
  - [#​38042 Bug: shapeImageThreshold and mathDepth have 'px' erroneously appended](https://github.com/react/react/issues/38042) (open)
- diff excerpts 31,075 chars collected, 0 files omitted

### LLM interpretation

No LLM configured; the verdict uses deterministic evidence only.

</details>

### `react-dom` 19.2.0 → 19.3.1

**Verdict**: 🟡 review, the repository changed from `git+https://github.com/facebook/react.git` to `git+https://github.com/react/react.git` (deterministic rule).

#### Before merging, check

- The repository changed from `git+https://github.com/facebook/react.git` to `git+https://github.com/react/react.git`. Check whether the package changed hands.

#### What changed

No LLM is configured, so the collected change evidence is shown as is.

- 11 code files changed

<details><summary><b>react-dom</b> 19.2.0 → 19.3.1: 🟡 review, repository changed</summary>

### Changes in detail (19.2.0 → 19.3.1)

- The package ships no changelog.
- **Release notes in range (newest 10 of 11)**: [v19.2.2](https://github.com/react/react/releases/tag/v19.2.2), [v19.2.3](https://github.com/react/react/releases/tag/v19.2.3), [v19.2.4](https://github.com/react/react/releases/tag/v19.2.4), [v19.2.5](https://github.com/react/react/releases/tag/v19.2.5), [v19.2.6](https://github.com/react/react/releases/tag/v19.2.6), [v19.2.7](https://github.com/react/react/releases/tag/v19.2.7), [v19.2.8](https://github.com/react/react/releases/tag/v19.2.8), [v19.2.9](https://github.com/react/react/releases/tag/v19.2.9), [v19.3.0](https://github.com/react/react/releases/tag/v19.3.0) (body cut), [v19.3.1](https://github.com/react/react/releases/tag/v19.3.1)
- **Changed code files**
  - `cjs/react-dom-server.bun.production.js` (modified, 2644 lines)
  - `cjs/react-dom-server.node.production.js` (modified, 2179 lines)
  - `cjs/react-dom-server.edge.production.js` (modified, 2135 lines)
  - `cjs/react-dom-server.browser.production.js` (modified, 2120 lines)
  - `cjs/react-dom-server-legacy.node.production.js` (modified, 1894 lines)
  - `cjs/react-dom-server-legacy.browser.production.js` (modified, 1887 lines)
  - `cjs/react-dom.development.js` (modified, 55 lines)
  - `cjs/react-dom.production.js` (modified, 29 lines)
  - `cjs/react-dom.react-server.production.js` (modified, 15 lines)
  - `cjs/react-dom.react-server.development.js` (modified, 13 lines)
  - … +1
- Other changed files: bundle 10
- **package.json changes**
  - `dependencies.scheduler`: `"^0.27.0"` → `"^0.28.0"`
  - `peerDependencies.react`: `"^19.2.0"` → `"^19.3.1"`
  - `exports["./server"]`: `{"react-server":"./server.react-server.js","workerd":"./server.edge.js","bun":"./server.bun.js","deno":"./server.browser.js","worker":"./server.browser.js","node":"./server.node.js","edge-light":"./s…` → `{"react-server":"./server.react-server.js","workerd":"./server.edge.js","bun":"./server.bun.js","deno":"./server.node.js","worker":"./server.browser.js","node":"./server.node.js","edge-light":"./serv…`

| Area | Verdict signals | What was collected |
|---|---|---|
| 📦 What changed | no install script added or changed (see the LLM interpretation for the rest) | 22 files changed (0 added, 0 removed), code 11, bundle 10, no type declarations, so the API was not compared, 3 package.json changes, diff excerpts 54,482 chars collected (11 files) |
| 🛡️ Known issues | 🟡 repository changed | 0 OSV ids (0 with details), 0 resolved, 10 upstream issue candidates (unconfirmed), 11 release notes in range, not deprecated |
| 🎯 Our code | none | 0 references (0 files), 0 use a changed declaration |

### Verdict floor

- the repository changed from `git+https://github.com/facebook/react.git` to `git+https://github.com/react/react.git`

### Collected facts

**Evidence collection**: tarball collected, file diff collected, API collected, usage collected, vulnerabilities collected, registry collected, releases collected, issues collected

- No reference to this package was found in our code.
- Target version published 45 days ago
- **Release notes in range (newest 10 of 11)**: [v19.2.2](https://github.com/react/react/releases/tag/v19.2.2), [v19.2.3](https://github.com/react/react/releases/tag/v19.2.3), [v19.2.4](https://github.com/react/react/releases/tag/v19.2.4), [v19.2.5](https://github.com/react/react/releases/tag/v19.2.5), [v19.2.6](https://github.com/react/react/releases/tag/v19.2.6), [v19.2.7](https://github.com/react/react/releases/tag/v19.2.7), [v19.2.8](https://github.com/react/react/releases/tag/v19.2.8), [v19.2.9](https://github.com/react/react/releases/tag/v19.2.9), [v19.3.0](https://github.com/react/react/releases/tag/v19.3.0), [v19.3.1](https://github.com/react/react/releases/tag/v19.3.1)
- **Related issue candidates**
  - [#​38161 Bug: \DEV\ "ReferenceError: window is not defined" from Scheduler tasks after DOM environment teardown — still present in 19.3.1](https://github.com/react/react/issues/38161) (open)
  - [#​38119 Bug: encodeReply silently drops null-prototype objects when temporaryReferences is set](https://github.com/react/react/issues/38119) (open)
  - [#​38408 Bug: A queued no-op useState update can roll back a guarded render-phase update.](https://github.com/react/react/issues/38408) (open)
  - [#​38330 Bug: credentialless="" is dropped](https://github.com/react/react/issues/38330) (open)
  - [#​38000 Bug: Fizz leaves a Suspense boundary unresolved when a nested boundary's fallback suspends after the shell](https://github.com/react/react/issues/38000) (open)
  - [#​37967 Bug: State update made during render is lost when an earlier same-value setState is still queued at a different priority](https://github.com/react/react/issues/37967) (open)
  - [#​38183 Bug: Replacing a submit button during onSubmit aborts the form action](https://github.com/react/react/issues/38183) (open)
  - [#​38389 Bug: a portal that mounts in a transition with a not-yet-settled node as its own child throws when it is replayed (\`stateNode\` was reset to null), and the unwind then pops the fiber stack twice: a context's default value becomes \`null\` for the rest of the page's life](https://github.com/react/react/issues/38389) (open)
  - [#​38177 Bug: destroying an unread Node prerender prelude leaves its abort listener attached](https://github.com/react/react/issues/38177) (open)
  - [#​38042 Bug: shapeImageThreshold and mathDepth have 'px' erroneously appended](https://github.com/react/react/issues/38042) (open)
- diff excerpts 54,482 chars collected, 0 files omitted

### LLM interpretation

No LLM configured; the verdict uses deterministic evidence only.

</details>

### `react-server-dom-webpack` 19.2.0 → 19.3.1

**Verdict**: 🟡 review, the repository changed from `git+https://github.com/facebook/react.git` to `git+https://github.com/react/react.git` (deterministic rule).

#### Before merging, check

- The repository changed from `git+https://github.com/facebook/react.git` to `git+https://github.com/react/react.git`. Check whether the package changed hands.

#### What changed

No LLM is configured, so the collected change evidence is shown as is.

- 20 code files changed

<details><summary><b>react-server-dom-webpack</b> 19.2.0 → 19.3.1: 🟡 review, repository changed</summary>

### Changes in detail (19.2.0 → 19.3.1)

- The package ships no changelog.
- **Release notes in range (newest 10 of 11)**: [v19.2.2](https://github.com/react/react/releases/tag/v19.2.2), [v19.2.3](https://github.com/react/react/releases/tag/v19.2.3), [v19.2.4](https://github.com/react/react/releases/tag/v19.2.4), [v19.2.5](https://github.com/react/react/releases/tag/v19.2.5), [v19.2.6](https://github.com/react/react/releases/tag/v19.2.6), [v19.2.7](https://github.com/react/react/releases/tag/v19.2.7), [v19.2.8](https://github.com/react/react/releases/tag/v19.2.8), [v19.2.9](https://github.com/react/react/releases/tag/v19.2.9), [v19.3.0](https://github.com/react/react/releases/tag/v19.3.0) (body cut), [v19.3.1](https://github.com/react/react/releases/tag/v19.3.1)
- **Changed code files**
  - `cjs/react-server-dom-webpack-server.node.unbundled.development.js` (removed, 6135 lines)
  - `cjs/react-server-dom-webpack-client.node.unbundled.development.js` (removed, 5058 lines)
  - `cjs/react-server-dom-webpack-server.node.unbundled.production.js` (removed, 3256 lines)
  - `cjs/react-server-dom-webpack-server.node.development.js` (modified, 2949 lines)
  - `cjs/react-server-dom-webpack-server.edge.development.js` (modified, 2383 lines)
  - `cjs/react-server-dom-webpack-server.browser.development.js` (modified, 2328 lines)
  - `cjs/react-server-dom-webpack-client.node.unbundled.production.js` (removed, 2180 lines)
  - `cjs/react-server-dom-webpack-server.node.production.js` (modified, 2090 lines)
  - `cjs/react-server-dom-webpack-server.browser.production.js` (modified, 2050 lines)
  - `cjs/react-server-dom-webpack-server.edge.production.js` (modified, 1969 lines)
  - … +10
- **package.json changes**
  - `peerDependencies.react`: `"^19.2.0"` → `"^19.3.1"`
  - `peerDependencies.react-dom`: `"^19.2.0"` → `"^19.3.1"`
  - `exports["./client"]`: `{"workerd":"./client.edge.js","deno":"./client.edge.js","worker":"./client.edge.js","node":{"webpack":"./client.node.js","default":"./client.node.unbundled.js"},"edge-light":"./client.edge.js","brows…` → `{"workerd":"./client.edge.js","deno":"./client.edge.js","worker":"./client.edge.js","node":"./client.node.js","edge-light":"./client.edge.js","browser":"./client.browser.js","default":"./client.brows…`
  - `exports["./client.node.unbundled"]`: `"./client.node.unbundled.js"` → -
  - `exports["./server"]`: `{"react-server":{"workerd":"./server.edge.js","deno":"./server.browser.js","node":{"webpack":"./server.node.js","default":"./server.node.unbundled.js"},"edge-light":"./server.edge.js","browser":"./se…` → `{"react-server":{"workerd":"./server.edge.js","deno":"./server.browser.js","node":"./server.node.js","edge-light":"./server.edge.js","browser":"./server.browser.js"},"default":"./server.js"}`
  - `exports["./server.node.unbundled"]`: `"./server.node.unbundled.js"` → -
  - `exports["./static"]`: `{"react-server":{"workerd":"./static.edge.js","deno":"./static.browser.js","node":{"webpack":"./static.node.js","default":"./static.node.unbundled.js"},"edge-light":"./static.edge.js","browser":"./st…` → `{"react-server":{"workerd":"./static.edge.js","deno":"./static.browser.js","node":"./static.node.js","edge-light":"./static.edge.js","browser":"./static.browser.js"},"default":"./static.js"}`
  - `exports["./static.node.unbundled"]`: `"./static.node.unbundled.js"` → -

| Area | Verdict signals | What was collected |
|---|---|---|
| 📦 What changed | no install script added or changed (see the LLM interpretation for the rest) | 21 files changed (0 added, 7 removed), code 20, no type declarations, so the API was not compared, 8 package.json changes, diff excerpts 59,952 chars collected (20 files) |
| 🛡️ Known issues | 🟡 repository changed | 8 OSV ids (8 with details), 8 resolved, 10 upstream issue candidates (unconfirmed), 11 release notes in range, not deprecated |
| 🎯 Our code | none | 2 references (2 files), 0 use a changed declaration |

### Verdict floor

- the repository changed from `git+https://github.com/facebook/react.git` to `git+https://github.com/react/react.git`

### Collected facts

**Evidence collection**: tarball collected, file diff collected, API collected, usage collected, vulnerabilities collected, registry collected, releases collected, issues collected

- **2 references**
  - `src/client.ts:1` `react-server-dom-webpack/client`
  - `src/rsc.ts:4` `react-server-dom-webpack/server`
- **Vulnerability severity**

  | Group | CRITICAL | HIGH | MODERATE | LOW | Unknown |
  |---|---|---|---|---|---|
  | resolved | 2 | 5 | 1 | 0 | 0 |

- **Vulnerabilities this change moves out of**
  - [GHSA-2m3v-v2m8-q956](https://osv.dev/vulnerability/GHSA-2m3v-v2m8-q956) (HIGH): Denial of Service Vulnerability in React Server Components
  - [GHSA-479c-33wc-g2pg](https://osv.dev/vulnerability/GHSA-479c-33wc-g2pg) (HIGH): React Server Components have a Denial of Service Vulnerability
  - [GHSA-83fc-fqcc-2hmg](https://osv.dev/vulnerability/GHSA-83fc-fqcc-2hmg) (HIGH): React Server Components have multiple Denial of Service Vulnerabilities
  - [GHSA-925w-6v3x-g4j4](https://osv.dev/vulnerability/GHSA-925w-6v3x-g4j4) (MODERATE): Source Code Exposure Vulnerability in React Server Components
  - [GHSA-fv66-9v8q-g76r](https://osv.dev/vulnerability/GHSA-fv66-9v8q-g76r) (CRITICAL): React Server Components are Vulnerable to RCE
  - [GHSA-rv78-f8rc-xrxh](https://osv.dev/vulnerability/GHSA-rv78-f8rc-xrxh) (HIGH): Facebook React has a Denial of Service Vulnerability in React Server Components
  - [GHSA-wx67-qw84-cm4g](https://osv.dev/vulnerability/GHSA-wx67-qw84-cm4g) (HIGH): react-server-dom: Denial of Service in Server Functions
  - [GHSA-xqc2-xf4c-x3h3](https://osv.dev/vulnerability/GHSA-xqc2-xf4c-x3h3) (CRITICAL): React: Unauthenticated Remote Code Execution in React Server Components
- Target version published 45 days ago
- **Release notes in range (newest 10 of 11)**: [v19.2.2](https://github.com/react/react/releases/tag/v19.2.2), [v19.2.3](https://github.com/react/react/releases/tag/v19.2.3), [v19.2.4](https://github.com/react/react/releases/tag/v19.2.4), [v19.2.5](https://github.com/react/react/releases/tag/v19.2.5), [v19.2.6](https://github.com/react/react/releases/tag/v19.2.6), [v19.2.7](https://github.com/react/react/releases/tag/v19.2.7), [v19.2.8](https://github.com/react/react/releases/tag/v19.2.8), [v19.2.9](https://github.com/react/react/releases/tag/v19.2.9), [v19.3.0](https://github.com/react/react/releases/tag/v19.3.0), [v19.3.1](https://github.com/react/react/releases/tag/v19.3.1)
- **Related issue candidates**
  - [#​38161 Bug: \DEV\ "ReferenceError: window is not defined" from Scheduler tasks after DOM environment teardown — still present in 19.3.1](https://github.com/react/react/issues/38161) (open)
  - [#​38119 Bug: encodeReply silently drops null-prototype objects when temporaryReferences is set](https://github.com/react/react/issues/38119) (open)
  - [#​38408 Bug: A queued no-op useState update can roll back a guarded render-phase update.](https://github.com/react/react/issues/38408) (open)
  - [#​38330 Bug: credentialless="" is dropped](https://github.com/react/react/issues/38330) (open)
  - [#​38000 Bug: Fizz leaves a Suspense boundary unresolved when a nested boundary's fallback suspends after the shell](https://github.com/react/react/issues/38000) (open)
  - [#​37967 Bug: State update made during render is lost when an earlier same-value setState is still queued at a different priority](https://github.com/react/react/issues/37967) (open)
  - [#​38183 Bug: Replacing a submit button during onSubmit aborts the form action](https://github.com/react/react/issues/38183) (open)
  - [#​38389 Bug: a portal that mounts in a transition with a not-yet-settled node as its own child throws when it is replayed (\`stateNode\` was reset to null), and the unwind then pops the fiber stack twice: a context's default value becomes \`null\` for the rest of the page's life](https://github.com/react/react/issues/38389) (open)
  - [#​38177 Bug: destroying an unread Node prerender prelude leaves its abort listener attached](https://github.com/react/react/issues/38177) (open)
  - [#​38042 Bug: shapeImageThreshold and mathDepth have 'px' erroneously appended](https://github.com/react/react/issues/38042) (open)
- diff excerpts 59,952 chars collected, 0 files omitted

### LLM interpretation

No LLM configured; the verdict uses deterministic evidence only.

</details>

### `scheduler` 0.27.0 → 0.28.0

**Verdict**: 🟡 review, the repository changed from `git+https://github.com/facebook/react.git` to `git+https://github.com/react/react.git` (deterministic rule).

#### Before merging, check

- The repository changed from `git+https://github.com/facebook/react.git` to `git+https://github.com/react/react.git`. Check whether the package changed hands.

#### What changed

No LLM is configured, so the collected change evidence is shown as is.

<details><summary><b>scheduler</b> 0.27.0 → 0.28.0: 🟡 review, repository changed</summary>

### Changes in detail (0.27.0 → 0.28.0)

- The package ships no changelog.

| Area | Verdict signals | What was collected |
|---|---|---|
| 📦 What changed | no install script added or changed (see the LLM interpretation for the rest) | 1 file changed (0 added, 0 removed), no type declarations, so the API was not compared |
| 🛡️ Known issues | 🟡 repository changed | 0 OSV ids (0 with details), 0 resolved, 0 upstream issue candidates (unconfirmed), releases partial, not deprecated |
| 🎯 Our code | transitive, so usage is not scanned | shortest dependency path: root (.) → `react-dom@19.3.1` → `scheduler@0.28.0` |

### Dependency paths (from the lockfile)

```mermaid
flowchart LR
  n1["root (.)"]:::importer
  n2["react-dom@19.3.1"]
  n3["scheduler 0.27.0 → 0.28.0"]:::target
  n4["react-server-dom-webpack@19.3.1"]
  n1 --> n2
  n2 --> n3
  n1 --> n4
  n4 --> n2
  classDef importer fill:#f6f8fa,stroke:#57606a,color:#24292f
  classDef target fill:#fff8c5,stroke:#9a6700,color:#4d2d00
  classDef removed fill:#ffebe9,stroke:#cf222e,color:#82071e
  classDef changed fill:#fff8c5,stroke:#9a6700,color:#4d2d00
  classDef via fill:#ddf4ff,stroke:#0969da,color:#0a3069
```

- root (.) → `react-dom@19.3.1` → `scheduler@0.28.0`
- root (.) → `react-server-dom-webpack@19.3.1` → `react-dom@19.3.1` → `scheduler@0.28.0`

### Verdict floor

- the repository changed from `git+https://github.com/facebook/react.git` to `git+https://github.com/react/react.git`

### Collected facts

**Evidence collection**: tarball collected, file diff collected, API collected, usage off, vulnerabilities collected, registry collected, releases partial, issues collected

- **Depended on by**: `react-dom@19.3.1`
- Target version published 80 days ago
- diff excerpts 0 chars collected, 0 files omitted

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

<sub>bumplens, pnpm-lock.yaml, e786bb3..15910a8, analyzed 2026-11-29 06:02 UTC</sub>
