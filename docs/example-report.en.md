<!-- markdownlint-disable MD024 MD033 MD038 MD041 -->

# Example report: axios 1.16.0 to 1.21.1 (latest)

The comment bumplens leaves on a pull request that bumps axios from 1.16.0 to 1.21.1, the latest at the time, in a pnpm 12 repository (`"type": "module"`). 1.16.0 matches 20 known vulnerabilities and 1.21.1 none. It queried the real npm registry, OSV and GitHub, with `claude -p --tools "" --strict-mcp-config` as the LLM.

```ts
// src/client.ts
import axios, {AxiosError} from 'axios'

export const api = axios.create({baseURL: 'https://api.example.com'})

export async function load(path: string) {
  try {
    return (await api.get(path)).data
  } catch (error) {
    if (error instanceof AxiosError) {
      console.error(JSON.stringify(error))
      throw new Error(`request failed: ${error.cause?.message}`)
    }
    throw error
  }
}

// src/retry.ts
import {AxiosError, isCancel} from 'axios'

export async function withRetry<T>(run: () => Promise<T>, times = 3): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await run()
    } catch (error) {
      if (isCancel(error) || attempt >= times) throw error
      if (error instanceof AxiosError && error.response && error.response.status < 500) throw error
    }
  }
}
```

For each package, three open parts answer whether to merge: "Verdict" gives the verdict with the condition for merging, "Before merging, check" says which line of our code or which setting to check and how, and "What changed" shows how behavior actually differs between the two versions. For each change, the behavior before and after, when it applies, and the evidence (source diff files and line ranges, changelog, release notes, API changes) are in "Changes in detail" in the folded package details. It ran from the CLI, so usage sites are plain paths; in the GitHub Action they link to the line in the analyzed commit. Two files use changed exports, so the import diagram is drawn. One package was analyzed, so there is no table: its line in the summary box says what its row would. The repository is `"type": "module"`, so both files read the types of the import condition, and the rule checks leave out the changes of the same exports under require.

The rest of this page is the pull request comment bumplens posts, unchanged.

---

<!-- bumplens -->
## bumplens dependency change analysis

> [!WARNING]
> **Some changes have items a person should review.** Analyzed 1. 4 changes not analyzed.
>
> - `axios` 1.16.0 → 1.21.1 (direct, minor), 🟡 review: the declaration of `AxiosError`, which we use, changed and 3 more (deterministic rule). Security change: 20 resolved, 0 introduced, 0 remaining. Main changes: header defaults must be plain objects, AxiosError cause non-enumerable.
>
> How verdicts are made is explained in "How to read this report" at the end.

4 changes not analyzed:

- Added with the `axios` 1.16.0 → 1.21.1 upgrade: `https-proxy-agent` 5.0.1, and below them `agent-base` 6.0.2, `debug` 4.4.3, `ms` 2.1.3

### `axios` 1.16.0 → 1.21.1

**Verdict**: 🟡 review. Merge after the type check passes and the failed-request log from the `load` catch block still carries what you rely on; verify proxy settings only if the deployment uses one.

#### Before merging, check

1. **Diff what `JSON.stringify(error)` logs for a failed request**: `src/client.ts:10` serializes the caught `AxiosError` and `src/client.ts:11` builds the rethrown message from `error.cause?.message`. With `cause` now non-enumerable and `error.stack` extended with `Caused by:`, the logged JSON can change shape or size, which matters if anything parses those logs. Run `load` against an unreachable host on both versions and compare the log line and the thrown message. Evidence: `src/client.ts:10`, `src/client.ts:11`, [v1.18.1](https://github.com/axios/axios/releases/tag/v1.18.1), CHANGELOG.md 1.21.0
2. **Run the type check on the `AxiosError` and `isCancel` sites**: `src/client.ts:9`, `src/retry.ts:8` and `src/retry.ts:9` narrow a caught error with `instanceof AxiosError` and `isCancel`, then read `error.response.status`. Both declarations gained type parameters and `response` is now `AxiosResponse<T, D, {}, P>`. Defaults are `any`, so no error is expected, but only the type checker can confirm it. Run the project's type check (`tsc --noEmit`) on 1.21.1. Evidence: `src/client.ts:9`, `src/retry.ts:8`, `src/retry.ts:9`, `axios: AxiosError changed`, `axios: isCancel changed`
3. **Search other modules for calls on the exported `api`**: `src/client.ts:3` exports the instance; the scan shows only `api.get(path)` at `src/client.ts:7`. If another module passes nested `params` or form data, or sets header defaults on `api`, these apply: circular `params` reject, sparse numeric form fields serialize differently, class instances stop counting as header defaults. Search for imports of `api` and read the config each call passes. Evidence: `src/client.ts:3`, `src/client.ts:7`, CHANGELOG.md 1.21.0, `lib/helpers/formDataToJSON.js:2-18` (partly seen)
4. **Check whether the runtime sends requests through a proxy**: Depends on the deployment, not on `src/client.ts:7` itself. If the Node process uses a proxy or `NO_PROXY`, HTTPS tunnels now take TLS options from `https.globalAgent`, `https-proxy-agent` is a new dependency and bypass matching changed, so a call that connected before could route or fail differently. Read the deployment's proxy environment variables; if any are set, run one `load` call there. Evidence: `src/client.ts:7`, CHANGELOG.md 1.21.0, `package.json dependencies.https-proxy-agent`, `lib/helpers/shouldBypassProxy.js:1-15` (partly seen), [v1.19.0](https://github.com/axios/axios/releases/tag/v1.19.0)

#### What changed

- **⚠️ May break existing code**
  - header defaults: custom class instances no longer recognized
  - AxiosError: `cause` now non-enumerable, `stack` adds `Caused by:` _(applies to our code: `src/client.ts:10`)_
  - params: circular values now reject with `ERR_BAD_OPTION_VALUE`
  - `formDataToJSON`: fields nested over 100 levels now throw
  - `baseURL` joining: all trailing slashes stripped, not just two _(not in the usage shown)_
- **behavior change**
  - behind a proxy: HTTPS tunnels now apply agent TLS options
  - URL building: malformed `http:`/`https:` URLs now detected
- **new feature**
  - `HttpStatusCode`: `ContentTooLarge` added, old 413 name deprecated _(not in the usage shown)_
  - types: `AxiosError` and `isCancel` gain type parameter `P` _(applies to our code: `src/retry.ts:8`)_
  - responses: new `duration` field with adapter time in ms _(not in the usage shown)_
  - `transitional`: three new flags, zstd decoding in the Node adapter _(not in the usage shown)_
- **bug fix**
  - `data:` URLs: scheme and `;base64` marker matched case-insensitively

<details><summary><b>axios</b> 1.16.0 → 1.21.1: 🟡 review, used <code>AxiosError</code> changed and 3 more</summary>

### Changes in detail (1.16.0 → 1.21.1)

#### ⚠️ May break existing code

- **header defaults: custom class instances no longer recognized**: Before, custom class instances were accepted as common or method-specific header defaults (implied by the migration note). The 1.21.0 notes state that only plain objects, null-prototype maps and compatible `AxiosHeaders` instances are treated that way now, and that literal headers such as `Link` are preserved. The diff also creates a default header bucket for every name in the new method list, adding `options`, `purge`, `link` and `unlink`. The visible `axios.create` call sets only `baseURL`, but the instance is exported. _(behavior change)_ Evidence: CHANGELOG.md 1.21.0, `lib/defaults/index.js:172-176` (partly seen), `lib/core/methodList.js:1-17`, `src/client.ts:3`
- **AxiosError: `cause` now non-enumerable, `stack` adds `Caused by:`**: The 1.18.1 notes state `AxiosError#cause` became non-enumerable, so code that enumerates, spreads or generically serializes the error's own properties no longer sees `cause`; a direct `error.cause` read does not depend on enumerability. The 1.21.0 notes add that wrapped error stacks are now appended to `error.stack` under `Caused by:`. Both apply to an `AxiosError` that wraps another error. The shown diff hunk does not include these lines, so this rests on the notes. _(behavior change, applies to our code: `src/client.ts:10`)_ Evidence: [v1.18.1](https://github.com/axios/axios/releases/tag/v1.18.1), CHANGELOG.md 1.21.0, `lib/core/AxiosError.js:4-8` (partly seen), `lib/core/Axios.js:7-16` (partly seen), `src/client.ts:10`, `src/client.ts:11`
- **params: circular values now reject with `ERR_BAD_OPTION_VALUE`**: The 1.21.0 notes state that circular `params` now reject with `ERR_BAD_OPTION_VALUE`; the diff adds an acyclicity check that config merging imports, and what happened before is not shown. The same entry says sparse or non-index numeric form fields now serialize as keyed entries (the text is cut there) and that parameter merging and form serialization were aligned across adapters. Applies when a request passes nested `params` or form data; the visible `api.get(path)` call passes neither, but the instance is exported. _(behavior change)_ Evidence: CHANGELOG.md 1.21.0, `lib/core/assertParamsAcyclic.js:1-16` (partly seen), `lib/core/mergeConfig.js:3-12` (partly seen), `src/client.ts:7`
- **`formDataToJSON`: fields nested over 100 levels now throw**: Per the resolved advisory, deeply nested FormData field names could drive excessive recursion when converted to JSON. The diff adds a check that throws an `AxiosError` with `AxiosError.ERR_FORM_DATA_DEPTH_EXCEEDED` once a field is nested more than 100 levels, using the limit constant that `toFormData` now exports. Applies when FormData is converted to a JSON body; the shown hunk has the check's definition, not its call sites. The visible calls send no FormData. _(bug fix)_ Evidence: `lib/helpers/formDataToJSON.js:2-18` (partly seen), `lib/helpers/toFormData.js:5-13` (partly seen), [GHSA-42h9-826w-cgv3](https://osv.dev/vulnerability/GHSA-42h9-826w-cgv3), `src/client.ts:7`
- **`baseURL` joining: all trailing slashes stripped, not just two**: When joining `baseURL` with a relative URL, the old regex removed at most two trailing slashes from `baseURL`; the new loop removes all of them. The combined URL differs only when `baseURL` ends in three or more slashes; with zero, one or two the output is identical. The `baseURL` passed at the visible `axios.create` call has no trailing slash. _(behavior change, not in the usage shown)_ Evidence: `lib/helpers/combineURLs.js:10-23`, `src/client.ts:3`

#### behavior change

- **behind a proxy: HTTPS tunnels now apply agent TLS options**: On Node with a proxy configured. The 1.21.0 notes state HTTPS CONNECT tunnels now apply the origin's TLS options from an explicit `httpsAgent`, or from `https.globalAgent` when none is supplied, which keeps process-wide custom CA settings working through the tunnel. `https-proxy-agent` is a new dependency, `0.0.0.0` joined the loopback hostnames in the proxy-bypass helper, and the 1.19.0 notes say `NO_PROXY` matching was fixed (the resolved advisory: CIDR entries were ignored). Most of the adapter diff is not shown. Evidence: CHANGELOG.md 1.21.0, `package.json dependencies.https-proxy-agent`, `lib/helpers/shouldBypassProxy.js:1-15` (partly seen), [v1.19.0](https://github.com/axios/axios/releases/tag/v1.19.0), [GHSA-44g4-m2mj-wpvx](https://osv.dev/vulnerability/GHSA-44g4-m2mj-wpvx)
- **URL building: malformed `http:`/`https:` URLs now detected**: The full-path builder previously imported only the absolute-URL test and the URL joiner. It now also imports `AxiosError`, the redaction marker and a URL normalizer, and defines a pattern for `http:` or `https:` not followed by `//`, with a comment about redacting secret-bearing URL parts. The hunk is cut before the check itself, so whether such URLs are rejected, and with which code, is not shown; the 1.18.0 notes only say URL handling was hardened. Would concern a request URL that starts with `https:` but lacks `//`. Evidence: `lib/core/buildFullPath.js:1-10` (partly seen), `lib/helpers/normalizeURLForProtocolCheck.js:1-22` (partly seen), [v1.18.0](https://github.com/axios/axios/releases/tag/v1.18.0), `src/client.ts:7`

#### new feature

- **`HttpStatusCode`: `ContentTooLarge` added, old 413 name deprecated**: `HttpStatusCode` had only `PayloadTooLarge` for 413. The diff adds `ContentTooLarge: 413` and marks `PayloadTooLarge` as deprecated while keeping it; the 1.20.0 notes list this under breaking changes and deprecations as RFC 9110 status-code aliases (text cut). One of four hunks is shown, so other changes to the enum cannot be read from the evidence. Neither import site uses `HttpStatusCode`. _(not in the usage shown)_ Evidence: `lib/helpers/HttpStatusCode.js:36-44` (partly seen), [v1.20.0](https://github.com/axios/axios/releases/tag/v1.20.0), `src/client.ts:1`, `src/retry.ts:1`
- **types: `AxiosError` and `isCancel` gain type parameter `P`**: `AxiosError<T, D>` becomes `AxiosError<T, D, P = any>`, with `config` typed `InternalAxiosRequestConfig<D, P>` and `response` typed `AxiosResponse<T, D, {}, P>`; `isCancel` narrows to `CanceledError<T, D, P>` instead of `CanceledError<T>`. The new parameters default to `any`, so existing annotations should keep compiling as far as the shown declarations go. `create` and the default export keep their signatures and change only through the types they reference. Type-level only, in both the ESM and CommonJS declarations. _(an API our code uses, applies to our code: `src/retry.ts:8`)_ Evidence: `axios: AxiosError changed`, `axios: isCancel changed`, `axios: create changed`, `axios: default changed`, CHANGELOG.md 1.21.0, `src/retry.ts:8`, `src/retry.ts:9`
- **responses: new `duration` field with adapter time in ms**: Responses had no timing field. The 1.21.0 notes state every response, and `error.response` when present, now carries `duration` in milliseconds, measuring adapter execution only (interceptors and transforms excluded), and that axios replaces an existing `duration` value (the entry is cut at who supplies it, so a custom adapter's own value may be overwritten). 1.21.1 fixed a Next.js prerendering failure caused by the timer; the diff comment shows the clock preferring `performance.now()` with a `Date.now()` fallback. _(not in the usage shown)_ Evidence: CHANGELOG.md 1.21.0, [v1.21.1](https://github.com/axios/axios/releases/tag/v1.21.1), `lib/core/dispatchRequest.js:26-35` (partly seen), `src/client.ts:3`, `src/retry.ts:9`
- **`transitional`: three new flags, zstd decoding in the Node adapter**: The `transitional` defaults gain `advertiseZstdAcceptEncoding: false`, `validateStatusUndefinedResolves: true` and `encodeBasicAuthUsername: false`. The 1.17.0 notes add zstd decompression to the Node HTTP adapter, and the diff builds a separate accept-encoding value with `zstd` when the runtime's `zlib` supports it. The 1.21.0 notes describe `encodeBasicAuthUsername` as opt-in UTF-8 Basic auth for XHR and Fetch that leaves existing behavior alone by default. The 1.18.0 notes mention changed `validateStatus` semantics; the detail is cut. _(not in the usage shown)_ Evidence: `lib/defaults/transitional.js:6-11`, `lib/adapters/http.js:48-58` (partly seen), CHANGELOG.md 1.21.0, [v1.17.0](https://github.com/axios/axios/releases/tag/v1.17.0), [v1.18.0](https://github.com/axios/axios/releases/tag/v1.18.0), `src/client.ts:3`, `src/client.ts:7`

#### bug fix

- **`data:` URLs: scheme and `;base64` marker matched case-insensitively**: The data URL pattern accepted only a lowercase `;base64` marker; the diff adds the `i` flag, and the 1.21.0 notes state that supported URL schemes and Base64 markers are now matched case-insensitively and that decoding of percent-encoded Base64 data URLs was corrected. Node size estimates were reworked so configured size limits apply before allocation. Applies only when the request URL is a `data:` URL; whether the old percent-encoded result was an error or wrong bytes is not shown. Evidence: CHANGELOG.md 1.21.0, `lib/helpers/fromDataURI.js:5-10` (partly seen), `lib/helpers/estimateDataURLDecodedBytes.js:1-2` (partly seen), `src/client.ts:7`

<details><summary>Change evidence (changelog, release notes, changed files, package.json)</summary>

- **`CHANGELOG.md` entries for 1.21.0, 1.19.0, 1.18.0, 1.17.0, 1.16.1**
  - 1.21.0 ⚠️ Breaking Changes &amp; Deprecations: Header Defaults: Only plain objects, null-prototype maps, and compatible \`AxiosHeaders\` instances are treated as common or method-specific defaults; literal headers such as \`Link\` are now preserved. Applications using custom class instances as defaults must convert them to plain maps, for example \`…
  - 1.21.0 🚀 New Features: Response Timing: Added \`response.duration\`, in milliseconds, including on \`error.response\` when present. Timing measures adapter execution and excludes interceptors and transforms; streamed responses stop timing when the stream becomes available. Axios replaces any existing \`duration\` value supplie…
  - 1.21.0 🚀 New Features: UTF-8 Basic Authentication: Added \`transitional.encodeBasicAuthUsername: true\` to support Unicode usernames in XHR and Fetch requests. The option defaults to \`false\`, preserving existing authentication behavior; applications opting in should supply the original Unicode username and remove manual pr…
  - 1.21.0 🐛 Bug Fixes: Fetch Compatibility: Restored requests in runtimes such as Cloudflare Workers that reject the implicit \`cache: 'default'\`, while preserving explicit caller settings. Response-size failures now retain their original \`ERR\_BAD\_RESPONSE\` and request context when runtime wrappers replace the underlying …
  - 1.21.0 🐛 Bug Fixes: Runtime Consistency: Aligned encoded-byte size accounting, multipart uploads, proxy routing, same-origin resolution, parameter merging, and form serialization across adapters. Circular parameters now reject with \`ERR\_BAD\_OPTION\_VALUE\`, and sparse or non-index numeric form fields serialize as keyed …
  - 1.21.0 🐛 Bug Fixes: Header Handling: Preserved headers named \`\_\_proto\_\_\` using safe casing without changing the \`AxiosHeaders\` instance prototype. Function matchers in \`has()\`, \`delete()\`, and \`clear()\` now receive the headers instance as \`this\`, matching their declared contract. (#​11134, #​11216)
  - 1.21.0 🐛 Bug Fixes: URL and Data URL Parsing: Accepted case-insensitive supported URL schemes and Base64 markers, and corrected decoding of percent-encoded Base64 data URLs. Node data URL allocation estimates remain aligned with decoding so configured size limits apply before allocation. (#​11138, #​11163, #​11294)
  - 1.21.0 🐛 Bug Fixes: Error Diagnostics: Preserved short reconstructed request stacks and appended wrapped error stacks under \`Caused by:\` so tooling that reads only \`error.stack\` retains the original failure context. (#​11132, #​11142)
  - 1.21.0 🐛 Bug Fixes: Interceptor Removal: Restored removal through canonical numeric-string interceptor IDs, including after registry compaction. (#​11139)
  - 1.21.0 🐛 Bug Fixes: Proxy TLS: HTTPS CONNECT tunnels now apply current origin TLS options from an explicit \`httpsAgent\`, or from \`https.globalAgent\` when no explicit agent is supplied. This preserves process-wide custom CA settings through proxy tunnels. (#​11178)
  - 1.21.0 🐛 Bug Fixes: XHR Lifecycle: Used asynchronous Cookie Store reads for XSRF tokens where supported, preserving cookie fallback, timeout accounting, and cancellation. Upload and download progress listeners are now removed on completion, failure, timeout, and cancellation. (#​11166, #​11225)
  - 1.21.0 🐛 Bug Fixes: HTTP/2 Sessions: Stopped reusing sessions immediately after GOAWAY and prevented draining sessions from scheduling idle timers that could delay process exit. (#​11210)
  - 1.21.0 🐛 Bug Fixes: TypeScript Declarations: Exposed the response-default marker as a public type to resolve \`TS2527\` when consumers emit declarations involving unresolved response generics, covering both ESM and CommonJS. (#​11125)
  - 1.21.0 🔧 Maintenance &amp; Chores: Configuration Performance: Reduced request configuration merge overhead, particularly for requests with many headers, while preserving merge semantics and prototype-pollution guards. (#​11208)
  - 1.21.0 🔧 Maintenance &amp; Chores: Same-Origin Checks: Removed obsolete Internet Explorer detection without changing origin decisions in supported environments. (#​11174)
  - … 63 more
- **Release notes in range**: [v1.16.1](https://github.com/axios/axios/releases/tag/v1.16.1), [v1.17.0](https://github.com/axios/axios/releases/tag/v1.17.0), [v1.18.0](https://github.com/axios/axios/releases/tag/v1.18.0), [v1.18.1](https://github.com/axios/axios/releases/tag/v1.18.1), [v1.19.0](https://github.com/axios/axios/releases/tag/v1.19.0), [v1.20.0](https://github.com/axios/axios/releases/tag/v1.20.0), [v1.21.0](https://github.com/axios/axios/releases/tag/v1.21.0) (body cut), [v1.21.1](https://github.com/axios/axios/releases/tag/v1.21.1)
- **Changed code files**
  - `lib/adapters/http.js` (modified, 787 lines)
  - `lib/adapters/fetch.js` (modified, 406 lines)
  - `lib/helpers/shouldBypassProxy.js` (modified, 348 lines)
  - `lib/utils.js` (modified, 310 lines)
  - `lib/core/mergeConfig.js` (modified, 265 lines)
  - `lib/helpers/estimateDataURLDecodedBytes.js` (modified, 191 lines)
  - `lib/adapters/xhr.js` (modified, 186 lines)
  - `lib/core/AxiosHeaders.js` (modified, 151 lines)
  - `lib/core/Axios.js` (modified, 142 lines)
  - `lib/core/InterceptorManager.js` (modified, 126 lines)
  - … +34
- Other changed files: types 2, bundle 6, docs 1, other 6
- **package.json changes**
  - `dependencies.follow-redirects`: `"^1.16.0"` → `"^1.16.2"`
  - `dependencies.form-data`: `"^4.0.5"` → `"^4.0.6"`
  - `dependencies.https-proxy-agent`: - → `"^5.0.1"`

</details>

| Area | Verdict signals | What was collected |
|---|---|---|
| 📦 What changed | no install script added or changed (see the LLM interpretation for the rest) | 61 files changed (9 added, 4 removed), code 44, bundle 6, types 2, docs 1, other 6, API `axios` import: 44 changes, API `axios` require: 38 changes, 3 package.json changes, diff excerpts 59,961 chars collected (47 files), 40 diff excerpts given to the LLM (34 in part), 12 changes in the LLM summary |
| 🛡️ Known issues | none | 20 OSV ids (20 with details), 20 resolved, 10 upstream issue candidates (unconfirmed), 8 release notes in range, not deprecated |
| 🎯 Our code | 🟡 used `AxiosError` changed, 🟡 used `create` changed, 🟡 used `default` changed, and 1 more | 2 references (2 files), 2 use a changed declaration |

### What the rules flag

- The type declarations of 4 exports our code uses changed. Run the type check, and check the behavior of the code that uses what changed.
  - The declaration of `AxiosError` changed (import): `…class AxiosError<T = unknown, D = any> extends Error` → `…class AxiosError<T = unknown, D = any, P = any> extends Error`, `config` changed (`config?: InternalAxiosRequestConfig<D>;` → `config?: InternalAxiosRequestConfig<D, P>;`), `constructor` changed (`…config?: InternalAxiosRequestConfig<D>, request?: any, response?: AxiosResponse<T, D>);` → `…config?: InternalAxiosRequestConfig<D, P>, request?: any, response?: AxiosResponse<T, D, {}, P>);`), `from` changed (`static from<T = unknown, D = any>(error: Error | unknown, code?: string, config?: InternalAxiosRequ…` → `static from<T = unknown, D = any, P = any>(error: Error | unknown, code?: string, config?: Internal…`), and 1 more. Used at `src/client.ts:1`, `src/retry.ts:1`.
  - The declaration of `isCancel` changed (import): `export function isCancel<T = any>(value: any): value is CanceledError<T>;` → `export function isCancel<T = any, D = any, P = any>(value: any): value is CanceledError<T, D, P>;`. Used at `src/retry.ts:1`.
  - `create` is declared the same, but types it references (Axios, AxiosDefaults, AxiosHeaderParameters and 24 more) changed (import): `Axios` (`…request<T = any, R = AxiosResponse<T>, D = any>(config: AxiosRequestConfig<D>): Promise<R>; get<T =…` → `…request<T = any, R = AxiosResponseDefault, D = any, P = any>(config: AxiosRequestConfig<D, P>): Pro…`), `AxiosDefaults` (`export interface AxiosDefaults<D = any> extends Omit<AxiosRequestConfig<D>, 'headers'> { headers: H…` → `export interface AxiosDefaults<D = any, P = any> extends Omit<AxiosRequestConfig<D, P>, 'headers'> …`), `AxiosHeaders` (`…rewrite?: boolean): AxiosHeaders; get(headerName: string, parser: RegExp): RegExpExecArray | null; …` → `…rewrite?: boolean): AxiosHeaders; set(headers?: Iterable<[ string, AxiosHeaderValue ]>, rewrite?: b…`). Used at `src/client.ts:1`.
  - `default` is declared the same, but types it references (Axios, AxiosDefaults, AxiosError and 25 more) changed (import): `Axios` (`…request<T = any, R = AxiosResponse<T>, D = any>(config: AxiosRequestConfig<D>): Promise<R>; get<T =…` → `…request<T = any, R = AxiosResponseDefault, D = any, P = any>(config: AxiosRequestConfig<D, P>): Pro…`), `AxiosDefaults` (`export interface AxiosDefaults<D = any> extends Omit<AxiosRequestConfig<D>, 'headers'> { headers: H…` → `export interface AxiosDefaults<D = any, P = any> extends Omit<AxiosRequestConfig<D, P>, 'headers'> …`), `AxiosError` (`…class AxiosError<T = unknown, D = any> extends Error { constructor(message?: string, code?: string,…` → `…class AxiosError<T = unknown, D = any, P = any> extends Error { constructor(message?: string, code?…`). Used at `src/client.ts:1`.
- By their extensions and the `type` in `package.json`, all our files read this package under the import condition. The 2 changes of the same exports under require are listed only in the collected facts.

### Changed declarations and where they are imported

```mermaid
flowchart LR
  subgraph ours["our code"]
    n1["src/client.ts"]
    n2["src/retry.ts"]
  end
  subgraph pkg["axios 1.16.0 → 1.21.1"]
    n3["AxiosError (changed)"]:::changed
    n4["isCancel (changed)"]:::changed
    n5["create (types it uses changed)"]:::via
    n6["default (types it uses changed)"]:::via
  end
  n1 --> n3
  n1 --> n5
  n1 --> n6
  n2 --> n3
  n2 --> n4
  classDef importer fill:#f6f8fa,stroke:#57606a,color:#24292f
  classDef target fill:#fff8c5,stroke:#9a6700,color:#4d2d00
  classDef removed fill:#ffebe9,stroke:#cf222e,color:#82071e
  classDef changed fill:#fff8c5,stroke:#9a6700,color:#4d2d00
  classDef via fill:#ddf4ff,stroke:#0969da,color:#0a3069
```

- `src/client.ts`: `AxiosError` changed, `create` types it uses changed, `default` types it uses changed
- `src/retry.ts`: `AxiosError` changed, `isCancel` changed

### Verdict floor

- the declaration of `AxiosError`, which we use, changed
- the declaration of `create`, which we use, changed
- the declaration of `default`, which we use, changed
- the declaration of `isCancel`, which we use, changed

### Collected facts

**Evidence collection**: tarball collected, file diff collected, API collected, usage collected, vulnerabilities collected, registry collected, releases collected, issues collected

- **Public API changes** (`axios`, import)
  - ⚠️ `AxiosError` changed \[config changed, constructor changed, from changed, response changed\]
  - ⚠️ `create` changed (via Axios, AxiosDefaults, AxiosHeaderParameters, AxiosHeaderParser, AxiosHeaders, AxiosHeaders.parseParameters, AxiosInstance, AxiosInterceptorManager, AxiosRequestConfig, AxiosRequestConfig.P, AxiosResponse, AxiosResponse.H, AxiosResponse.T, AxiosResponseDefault, AxiosResponseHeaders, AxiosResponseResult, CancelToken, CreateAxiosDefaults, CreateAxiosDefaults.P, CustomParamsSerializer, HttpStatusCode, InternalAxiosRequestConfig, P, ParamsSerializerOptions, R, RawAxiosResponseHeaders, TransitionalOptions)
  - ⚠️ `default` changed (via Axios, AxiosDefaults, AxiosError, AxiosError.P, AxiosHeaderParameters, AxiosHeaders, AxiosHeaders.parseParameters, AxiosInstance, AxiosRequestConfig, AxiosResponse, AxiosResponseDefault, AxiosResponseResult, AxiosStatic, Cancel, CancelStatic, CancelToken, CanceledError, CanceledError.D, CanceledError.P, ContentType, CreateAxiosDefaults, HttpStatusCode, InternalAxiosRequestConfig, P, getAdapter, isAxiosError, isCancel, mergeConfig)
  - ⚠️ `isCancel` changed
  - `Axios` changed \[delete changed, get changed, head changed, options changed, patch changed, patchForm changed, post changed, postForm changed, put changed, putForm changed, query changed, request changed\]
  - `AxiosAdapter` changed (via AxiosHeaders, AxiosPromise, AxiosRequestConfig, AxiosRequestConfig.P, AxiosResponse, AxiosResponse.P, CancelToken, CustomParamsSerializer, D, HttpStatusCode, InternalAxiosRequestConfig, InternalAxiosRequestConfig.P, P, ParamsSerializerOptions, TransitionalOptions)
  - `AxiosDefaults` changed
  - `AxiosHeaderParameters` added
  - `AxiosHeaderValue` changed (via AxiosHeaderParameters, AxiosHeaders, AxiosHeaders.parseParameters)
  - `AxiosHeaders` changed \[get changed, parseParameters added, set changed, toJSON changed, toString added\]
  - … +34
- **Public API changes** (`axios`, require)
  - ⚠️ `AxiosError` changed
  - ⚠️ `default` changed
  - `AxiosAdapter` changed (via AxiosHeaders, D, HttpStatusCode, P, axios.AxiosPromise, axios.AxiosRequestConfig, axios.AxiosRequestConfig.P, axios.AxiosResponse, axios.AxiosResponse.P, axios.CancelToken, axios.CustomParamsSerializer, axios.InternalAxiosRequestConfig, axios.InternalAxiosRequestConfig.P, axios.ParamsSerializerOptions, axios.TransitionalOptions)
  - `AxiosAdapterConfig` changed (via D, P, axios.AxiosPromise, axios.AxiosRequestConfig, axios.AxiosResponse, axios.InternalAxiosRequestConfig, axios.InternalAxiosRequestConfig.P)
  - `AxiosDefaults` changed
  - `AxiosHeaderParameters` added
  - `AxiosHeaderValue` changed (via AxiosHeaders, AxiosHeaders.parseParameters, axios.AxiosHeaderParameters)
  - `AxiosInstance` changed \[() changed\]
  - `AxiosInterceptorHandler` changed (via AxiosHeaders, HttpStatusCode, axios.AxiosRequestConfig, axios.AxiosRequestConfig.P, axios.CancelToken, axios.CustomParamsSerializer, axios.InternalAxiosRequestConfig, axios.InternalAxiosRequestConfig.P, axios.ParamsSerializerOptions, axios.TransitionalOptions)
  - `AxiosInterceptorManager` changed (via AxiosHeaders, axios.AxiosRequestConfig, axios.AxiosResponse, axios.AxiosResponse.P, axios.InternalAxiosRequestConfig, axios.InternalAxiosRequestConfig.P)
  - … +28
- **2 references**
  - `src/client.ts:1` `axios`
  - `src/retry.ts:1` `axios`
- **Vulnerability severity**

  | Group | CRITICAL | HIGH | MODERATE | LOW | Unknown |
  |---|---|---|---|---|---|
  | resolved | 0 | 6 | 14 | 0 | 0 |

- **Vulnerabilities this change moves out of**
  - [GHSA-3pq3-5fj3-cg6v](https://osv.dev/vulnerability/GHSA-3pq3-5fj3-cg6v) (HIGH): Axios: HTTP/2 adapter bypasses configured DNS lookup and proxy controls
  - [GHSA-42h9-826w-cgv3](https://osv.dev/vulnerability/GHSA-42h9-826w-cgv3) (MODERATE): Axios: Excessive recursion in formDataToJSON can cause denial of service
  - [GHSA-44g4-m2mj-wpvx](https://osv.dev/vulnerability/GHSA-44g4-m2mj-wpvx) (MODERATE): Axios: CIDR-form NO\_PROXY entries are ignored, causing proxy exclusion bypass for internal IP ranges
  - [GHSA-4hqw-qxg8-jxx2](https://osv.dev/vulnerability/GHSA-4hqw-qxg8-jxx2) (MODERATE): Axios: Fetch Adapter Header Injection via Inherited FormData getHeaders
  - [GHSA-542g-h47m-68v8](https://osv.dev/vulnerability/GHSA-542g-h47m-68v8) (HIGH): Axios: Denial of Service via Unhandled 'error' Event in HTTP/2 ClientHttp2Session Initialization
  - [GHSA-7q8q-rj6j-mhjq](https://osv.dev/vulnerability/GHSA-7q8q-rj6j-mhjq) (MODERATE): Axios: Nested axios option objects can consume polluted prototype values
  - [GHSA-9fr6-4gfg-395g](https://osv.dev/vulnerability/GHSA-9fr6-4gfg-395g) (MODERATE): Axios: Prototype-Pollution Gadget in the Default Instance Allows Inherited Object.prototype.method to Override HTTP Method
  - [GHSA-f4gw-2p7v-4548](https://osv.dev/vulnerability/GHSA-f4gw-2p7v-4548) (MODERATE): Axios: NO\_PROXY bypass for 0.0.0.0 local addresses in axios
  - [GHSA-gcfj-64vw-6mp9](https://osv.dev/vulnerability/GHSA-gcfj-64vw-6mp9) (HIGH): Axios Node HTTP adapter can use an inherited proxy after interceptor config cloning
  - [GHSA-hcpx-6fm6-wx23](https://osv.dev/vulnerability/GHSA-hcpx-6fm6-wx23) (MODERATE): Axios form serializer maxDepth bypass via {} metatoken
  - … +10
- Target version published 19 days ago
- **Release notes in range**: [v1.16.1](https://github.com/axios/axios/releases/tag/v1.16.1), [v1.17.0](https://github.com/axios/axios/releases/tag/v1.17.0), [v1.18.0](https://github.com/axios/axios/releases/tag/v1.18.0), [v1.18.1](https://github.com/axios/axios/releases/tag/v1.18.1), [v1.19.0](https://github.com/axios/axios/releases/tag/v1.19.0), [v1.20.0](https://github.com/axios/axios/releases/tag/v1.20.0), [v1.21.0](https://github.com/axios/axios/releases/tag/v1.21.0), [v1.21.1](https://github.com/axios/axios/releases/tag/v1.21.1)
- **Related issue candidates**
  - [#​11495 AxiosHeaders#toString() joins multi-value headers on one line, merging Set-Cookie values](https://github.com/axios/axios/issues/11495) (open)
  - [#​11493 Fetch adapter sends credentials: 'omit' for withCredentials: false, dropping same-origin cookies](https://github.com/axios/axios/issues/11493) (open)
  - [#​11505 Fetch adapter times out after 1 ms when timeout exceeds 2^31-1 ms](https://github.com/axios/axios/issues/11505) (open)
  - [#​11450 maxRate transfers stall when the system clock moves backwards](https://github.com/axios/axios/issues/11450) (open)
  - [#​11460 Node HTTP multipart serializer does not normalize line endings in field names](https://github.com/axios/axios/issues/11460) (open)
  - [#​11494 Default transformRequest matches Content-Type media types case-sensitively](https://github.com/axios/axios/issues/11494) (open)
  - [#​11446 fetch adapter: stream responses without a body leave the abort listener and timeout timer behind](https://github.com/axios/axios/issues/11446) (open)
  - [#​11448 http adapter: a form-data request canceled while its length is computed is still sent](https://github.com/axios/axios/issues/11448) (open)
  - [#​11463 In-flight HTTP upload cancellation leaves an adapter-created Blob reader open](https://github.com/axios/axios/issues/11463) (open)
  - [#​11440 http adapter: req.setTimeout(0) via follow-redirects leaves a socket destroy listener that breaks other clients sharing http.globalAgent (socket hang up)](https://github.com/axios/axios/issues/11440) (open)
- diff excerpts 59,961 chars collected, 0 files omitted, 40 files given to the LLM (prompt budget)

### LLM interpretation

#### Impact on our code

- `src/client.ts:10`: Serializes the caught `AxiosError`; the logged JSON may change now that `cause` is non-enumerable and `stack` gains a `Caused by:` section. The evidence does not show what the serialized output contained before.
- `src/client.ts:11`: Reads `error.cause?.message` directly; a direct read does not depend on enumerability, so the message should stay the same, but confirm it with a failing request.
- `src/retry.ts:8`: `isCancel` now narrows to `CanceledError<T, D, P>`; type-level only, no runtime change to this call appears in the evidence.
- `src/retry.ts:9`: `error.response` is now typed `AxiosResponse<T, D, {}, P>`; the `.status` read should still compile. Responses also carry a new `duration` field that this line does not read.
- `src/client.ts:3`: The instance is created with only `baseURL` and no trailing slash, so the trailing-slash and header-default changes do not reach this call. The instance is exported, so callers in other modules are not visible here.
- `src/client.ts:7`: `api.get(path)` passes no config; the URL hardening and `data:` URL changes matter only if `path` can be a `data:` URL or start with `http:` or `https:` without `//`.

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

<sub>bumplens, model: claude, pnpm-lock.yaml, a870855..61dfe27, analyzed 2026-11-29 04:23 UTC</sub>
