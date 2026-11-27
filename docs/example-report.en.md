<!-- markdownlint-disable MD024 MD033 MD038 MD041 -->

# Example report: axios 1.16.0 to 1.21.1 (latest)

The comment bumplens leaves on a pull request that bumps axios from 1.16.0 to 1.21.1, the latest at the time, in a pnpm 12 repository. 1.16.0 matches 20 known vulnerabilities and 1.21.1 none. It queried the real npm registry, OSV and GitHub, with `claude -p --tools "" --strict-mcp-config` as the LLM.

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

For each package, three open parts answer whether to merge: "Verdict" gives the verdict with the condition for merging, "Before merging, check" says which line of our code or which setting to check and how, and "What changed" shows how behavior actually differs between the two versions. For each change, the behavior before and after, when it applies, and the evidence (source diff files and line ranges, changelog, release notes, API changes) are in "Changes in detail" in the folded package details. It ran from the CLI, so usage sites are plain paths; in the GitHub Action they link to the line in the analyzed commit. Two files use changed exports, so the import diagram is drawn.

The rest of this page is the pull request comment bumplens posts, unchanged.

---

<!-- bumplens -->
## bumplens dependency change analysis

> [!WARNING]
> **Some changes have items a person should review.** Analyzed 1: 🟡 review 1. 4 changes not analyzed.
>
> - `axios` 1.16.0 → 1.21.1, 🟡 review: the declaration of `AxiosError`, which we use, changed and 3 more (deterministic rule). Security change: 20 resolved, 0 introduced, 0 remaining. Main changes: header defaults need plain maps, NO\_PROXY CIDR honored, new response.duration.
>
> How verdicts are made is explained in "How to read this report" at the end.

| Package | Version | Type | Main changes | Verdict | Reason | Evidence |
|---|---|---|---|---|---|---|
| `axios` | 1.16.0 → 1.21.1 | direct, minor | header defaults need plain maps, NO\_PROXY CIDR honored, new response.duration | 🟡 review | used `AxiosError` changed and 3 more | all collected |
| `agent-base` | - → 6.0.2 | transitive, added | - | - | - | - |
| `debug` | - → 4.4.3 | transitive, added | - | - | - | - |
| `https-proxy-agent` | - → 5.0.1 | transitive, added | - | - | - | - |
| `ms` | - → 2.1.3 | transitive, added | - | - | - | - |

### `axios` 1.16.0 → 1.21.1

**Verdict**: 🟡 review. Can go in once the typecheck passes and, where production traffic uses a proxy, a request through that proxy has been confirmed.

#### Before merging, check

1. **Run `tsc --noEmit` against the new axios types**: src/client.ts:1 and src/retry.ts:1 (src/retry.ts:8) narrow errors with `instanceof AxiosError` and `isCancel`, and src/client.ts:3 exports an `axios.create` instance; these types gained a `P` generic and `response` is now `AxiosResponse<T, D, {}, P>`. Defaults are `any`, so a break is unlikely, but changed narrowing would show as compile errors on line 8 or 9. Confirm with the project's typecheck (for example `tsc --noEmit`). Evidence: `src/client.ts:1`, `src/client.ts:3`, `src/retry.ts:1`, `src/retry.ts:8`, `axios: AxiosError changed`, `axios: isCancel changed`, `axios: create changed`
2. **Check proxy and `NO_PROXY` settings in deployment**: src/client.ts:3 and src/client.ts:7 send HTTPS requests to our `baseURL`. If that runtime uses a proxy, bypass matching changed (CIDR `NO_PROXY`, `0.0.0.0`, hostname normalization), CONNECT tunnels take TLS options from `https.globalAgent`, and `https-proxy-agent` is new; requests could route differently or fail TLS. Confirm with one staging request behind the same proxy settings. Evidence: `src/client.ts:3`, `src/client.ts:7`, `lib/helpers/shouldBypassProxy.js:1-15` (partly seen), CHANGELOG.md 1.21.0, `package.json dependencies.https-proxy-agent`, [GHSA-44g4-m2mj-wpvx](https://osv.dev/vulnerability/GHSA-44g4-m2mj-wpvx)

#### What changed

- **⚠️ May break existing code**
  - header defaults: custom class instances no longer act as defaults _(not in the usage shown)_
- **behavior change**
  - with a proxy: `NO_PROXY` CIDR entries and `0.0.0.0` now bypass it
  - errors: `error.stack` now appends wrapped stacks under `Caused by:`
  - `baseURL` with 3+ trailing slashes: all are now stripped _(not in the usage shown)_
- **new feature**
  - types: `AxiosError` and `isCancel` add a defaulted `P` generic _(applies to our code: `src/client.ts:1`)_
  - Node adapter: `zstd` responses decoded when `zlib` supports it
  - responses: new `response.duration` in ms, also on `error.response` _(not in the usage shown)_
- **bug fix**
  - fetch: works again in runtimes rejecting implicit `cache: 'default'`
  - HTTP/2: sessions no longer reused after `GOAWAY`
  - params: circular objects now reject with `ERR_BAD_OPTION_VALUE` _(not in the usage shown)_
  - `formDataToJSON`: over 100 nesting levels now throws _(not in the usage shown)_
- **internal change**
  - deps: `https-proxy-agent` added, two dependency floors raised

<details><summary><b>axios</b> 1.16.0 → 1.21.1: 🟡 review, used <code>AxiosError</code> changed and 3 more</summary>

### Changes in detail (1.16.0 → 1.21.1)

#### ⚠️ May break existing code

- **header defaults: custom class instances no longer act as defaults**: Before, objects under `common` or method keys of header defaults were taken as defaults more broadly (custom class instances included), and a literal header such as `Link` could be lost. Now only plain objects, null-prototype maps and compatible `AxiosHeaders` instances count, and the method list behind `defaults.headers` adds `options`, `purge`, `link` and `unlink`. This applies to code that sets header defaults with custom class instances or sends headers named after methods. _(behavior change, not in the usage shown)_ Evidence: CHANGELOG.md 1.21.0, `lib/defaults/index.js:172-176` (partly seen), `lib/core/methodList.js:1-17`, [v1.21.0](https://github.com/axios/axios/releases/tag/v1.21.0), `src/client.ts:3`, `src/client.ts:7`

#### behavior change

- **with a proxy: `NO_PROXY` CIDR entries and `0.0.0.0` now bypass it**: Before, CIDR-form `NO_PROXY` entries were ignored (GHSA-44g4-m2mj-wpvx) and only `localhost` was a fixed loopback name. Now `0.0.0.0` also counts as loopback, `domainToASCII` and trailing-dot trimming are added to bypass matching (diff cut, so their exact use is not shown), HTTPS CONNECT tunnels apply TLS options from an explicit `httpsAgent` or `https.globalAgent`, and `https-proxy-agent` is a new dependency. This applies when requests go through a proxy set by config or environment. Evidence: `lib/helpers/shouldBypassProxy.js:1-15` (partly seen), CHANGELOG.md 1.21.0, [v1.19.0](https://github.com/axios/axios/releases/tag/v1.19.0), `package.json dependencies.https-proxy-agent`, [GHSA-44g4-m2mj-wpvx](https://osv.dev/vulnerability/GHSA-44g4-m2mj-wpvx), `src/client.ts:3`
- **errors: `error.stack` now appends wrapped stacks under `Caused by:`**: Before, an `AxiosError` wrapping another failure did not carry the wrapped stack in `error.stack`, and short reconstructed request stacks were not kept. Now both are kept, with the wrapped stack appended under `Caused by:`; the 1.18.1 notes also state `AxiosError#cause` became non-enumerable. This applies to every failed request and matters to logging or tooling that parses `error.stack` or enumerates error properties. Evidence: CHANGELOG.md 1.21.0, `lib/core/Axios.js:7-16` (partly seen), [v1.18.1](https://github.com/axios/axios/releases/tag/v1.18.1), `src/retry.ts:1`
- **`baseURL` with 3+ trailing slashes: all are now stripped**: Before, `combineURLs` removed only one or two trailing slashes from `baseURL` before appending `/` and the relative URL. Now it strips every trailing slash, and leading slashes on the relative URL are still removed. This applies only when a `baseURL` ends in three or more slashes. _(not in the usage shown)_ Evidence: `lib/helpers/combineURLs.js:10-23`, `src/client.ts:3`, `src/client.ts:7`

#### new feature

- **types: `AxiosError` and `isCancel` add a defaulted `P` generic**: Before, `AxiosError<T, D>` typed `config` as `InternalAxiosRequestConfig<D>` and `isCancel<T>` narrowed to `CanceledError<T>`. Now `AxiosError<T, D, P>` uses `InternalAxiosRequestConfig<D, P>` and `AxiosResponse<T, D, {}, P>`, and `isCancel<T, D, P>` narrows to `CanceledError<T, D, P>`, every new parameter defaulting to `any`; the notes also expose the response-default marker type to fix `TS2527` in declaration emit. This applies at compile time in TypeScript code using these types. _(an API our code uses, applies to our code: `src/client.ts:1`)_ Evidence: `axios: AxiosError changed`, `axios: isCancel changed`, `axios: create changed`, `axios: default changed`, CHANGELOG.md 1.21.0, `src/client.ts:1`, `src/retry.ts:1`, `src/retry.ts:8`
- **Node adapter: `zstd` responses decoded when `zlib` supports it**: Before, the Node HTTP adapter decompressed gzip, compress, deflate and br only. Now it decompresses `zstd` responses when `zlib.createZstdDecompress` exists, and advertises `zstd` in `Accept-Encoding` only with `transitional.advertiseZstdAcceptEncoding: true` (default `false`). This applies in Node runtimes with zstd support when a server sends zstd-encoded bodies. Evidence: [v1.17.0](https://github.com/axios/axios/releases/tag/v1.17.0), `lib/adapters/http.js:48-58` (partly seen), `lib/defaults/transitional.js:6-11`
- **responses: new `response.duration` in ms, also on `error.response`**: Before, responses carried no timing field. Now `response.duration` holds adapter execution time in milliseconds (excluding interceptors and transforms, stopping when a stream becomes available), also on `error.response`, and the notes state Axios replaces an existing `duration` value (the entry is cut there); 1.21.1 times with `performance.now()`, falling back to `Date.now()`, after a Next.js prerendering failure. This applies to every request. _(not in the usage shown)_ Evidence: CHANGELOG.md 1.21.0, `lib/core/dispatchRequest.js:26-35` (partly seen), [v1.21.1](https://github.com/axios/axios/releases/tag/v1.21.1), `src/client.ts:7`, `src/retry.ts:1`

#### bug fix

- **fetch: works again in runtimes rejecting implicit `cache: 'default'`**: Before, the fetch adapter's implicit `cache: 'default'` could make requests fail in runtimes such as Cloudflare Workers that reject it (the notes call the fix a restoration). Now requests work there and explicit caller settings are kept, and response-size failures keep `ERR_BAD_RESPONSE` and request context when a runtime wrapper replaces the error. This applies only to requests sent through the fetch adapter. Evidence: CHANGELOG.md 1.21.0, `lib/adapters/fetch.js:15-27` (partly seen)
- **HTTP/2: sessions no longer reused after `GOAWAY`**: Before, the Node adapter could reuse an HTTP/2 session immediately after `GOAWAY`, and draining sessions could schedule idle timers that delayed process exit. Now a new `Http2Sessions` helper manages sessions and the notes state both are fixed; the resolved advisories GHSA-3pq3-5fj3-cg6v and GHSA-542g-h47m-68v8 also concern this adapter. This applies only to requests made over HTTP/2 in Node. Evidence: CHANGELOG.md 1.21.0, `lib/helpers/Http2Sessions.js:1-12` (partly seen), [GHSA-3pq3-5fj3-cg6v](https://osv.dev/vulnerability/GHSA-3pq3-5fj3-cg6v), [GHSA-542g-h47m-68v8](https://osv.dev/vulnerability/GHSA-542g-h47m-68v8)
- **params: circular objects now reject with `ERR_BAD_OPTION_VALUE`**: Before, the shown code had no cycle check on `params`. Now `mergeConfig` imports a new `assertParamsAcyclic`, and the notes state circular `params` reject with `ERR_BAD_OPTION_VALUE` and that sparse or non-index numeric form fields change serialization (the entry is cut). This applies only to requests that pass `params` or form data. _(not in the usage shown)_ Evidence: CHANGELOG.md 1.21.0, `lib/core/mergeConfig.js:3-12` (partly seen), `lib/core/assertParamsAcyclic.js:1-16` (partly seen), `src/client.ts:3`, `src/client.ts:7`
- **`formDataToJSON`: over 100 nesting levels now throws**: Before, `formDataToJSON` recursed without a depth limit (GHSA-42h9-826w-cgv3). Now nesting deeper than 100 levels (`DEFAULT_FORM_DATA_MAX_DEPTH`, which `toFormData` shares per its comment) throws an `AxiosError` with code `ERR_FORM_DATA_DEPTH_EXCEEDED`. This applies only when FormData is converted to JSON or objects to FormData. _(not in the usage shown)_ Evidence: `lib/helpers/formDataToJSON.js:2-18` (partly seen), `lib/helpers/toFormData.js:5-13` (partly seen), [GHSA-42h9-826w-cgv3](https://osv.dev/vulnerability/GHSA-42h9-826w-cgv3), `src/client.ts:3`, `src/client.ts:7`

#### internal change

- **deps: `https-proxy-agent` added, two dependency floors raised**: `follow-redirects` moves from `^1.16.0` to `^1.16.2` (the 1.21.1 notes tie this to a published CVE), `form-data` from `^4.0.5` to `^4.0.6`, and `https-proxy-agent` `^5.0.1` is a new runtime dependency. This applies to every install and changes the lockfile. Evidence: `package.json dependencies.follow-redirects`, `package.json dependencies.form-data`, `package.json dependencies.https-proxy-agent`, [v1.21.1](https://github.com/axios/axios/releases/tag/v1.21.1)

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
| 📦 What changed | not used for the verdict directly (see the LLM interpretation) | 61 files changed (9 added, 4 removed), code 44, bundle 6, types 2, docs 1, other 6, API `axios` import: 44 changes, API `axios` require: 38 changes, 3 package.json changes, diff excerpts 59,961 chars collected (47 files), 40 diff excerpts given to the LLM (33 in part), 12 changes in the LLM summary |
| 🛡️ Known issues | none | 20 OSV ids (10 with details), 20 resolved, 10 upstream issue candidates (unconfirmed), 8 release notes in range, not deprecated |
| 🎯 Our code | 🟡 used `AxiosError` changed, 🟡 used `create` changed, 🟡 used `default` changed, and 1 more | 2 references (2 files), 2 use a changed declaration |

### What the rules flag

- The declaration of `AxiosError` changed (import): `…class AxiosError<T = unknown, D = any> extends Error` → `…class AxiosError<T = unknown, D = any, P = any> extends Error`, `config` changed (`config?: InternalAxiosRequestConfig<D>;` → `config?: InternalAxiosRequestConfig<D, P>;`), `constructor` changed (`…config?: InternalAxiosRequestConfig<D>, request?: any, response?: AxiosResponse<T, D>);` → `…config?: InternalAxiosRequestConfig<D, P>, request?: any, response?: AxiosResponse<T, D, {}, P>);`), `from` changed (`static from<T = unknown, D = any>(error: Error \| unknown, code?: string, config?: InternalAxiosRequ…` → `static from<T = unknown, D = any, P = any>(error: Error \| unknown, code?: string, config?: Internal…`), and 1 more. Used at `src/client.ts:1`, `src/retry.ts:1`. Check type checking and the behavior of that path.
- The declaration of `isCancel` changed (import): `export function isCancel<T = any>(value: any): value is CanceledError<T>;` → `export function isCancel<T = any, D = any, P = any>(value: any): value is CanceledError<T, D, P>;`. Used at `src/retry.ts:1`. Check type checking and the behavior of that path.
- The declaration of `AxiosError` changed (require): `type AxiosError<T = unknown, D = any> = InternalAxiosError<T, D>;` → `type AxiosError<T = unknown, D = any, P = any> = InternalAxiosError<T, D, P>;`. Used at `src/client.ts:1`, `src/retry.ts:1`. Check type checking and the behavior of that path.
- The declaration of `default` changed (require): `declare namespace axios { type AxiosError<T = unknown, D = any> = InternalAxiosError<T, D>; interfa…` → `declare namespace axios { interface AxiosResponseDefault { readonly [axiosResponseDefault]: true; }…`. Used at `src/client.ts:1`. Check type checking and the behavior of that path.
- `create` is declared the same, but types it references (Axios, AxiosDefaults, AxiosHeaderParameters and 24 more) changed (import). Used at `src/client.ts:1`. Check the parts that use those types.
- `default` is declared the same, but types it references (Axios, AxiosDefaults, AxiosError and 25 more) changed (import). Used at `src/client.ts:1`. Check the parts that use those types.

### Changed declarations and where they are imported

```mermaid
flowchart LR
  subgraph ours["our code"]
    n1["src/client.ts"]
    n2["src/retry.ts"]
  end
  subgraph pkg["axios 1.16.0 → 1.21.1"]
    n3["AxiosError [import] (changed)"]:::changed
    n4["AxiosError [require] (changed)"]:::changed
    n5["default [require] (changed)"]:::changed
    n6["isCancel (changed)"]:::changed
    n7["create (types it uses changed)"]:::via
    n8["default [import] (types it uses changed)"]:::via
  end
  n1 --> n3
  n1 --> n4
  n1 --> n5
  n1 --> n7
  n1 --> n8
  n2 --> n3
  n2 --> n6
  n2 --> n4
  classDef importer fill:#f6f8fa,stroke:#57606a,color:#24292f
  classDef target fill:#fff8c5,stroke:#9a6700,color:#4d2d00
  classDef removed fill:#ffebe9,stroke:#cf222e,color:#82071e
  classDef changed fill:#fff8c5,stroke:#9a6700,color:#4d2d00
  classDef via fill:#ddf4ff,stroke:#0969da,color:#0a3069
```

- `src/client.ts`: `AxiosError [import]` changed, `AxiosError [require]` changed, `default [require]` changed, `create` types it uses changed, `default [import]` types it uses changed
- `src/retry.ts`: `AxiosError [import]` changed, `AxiosError [require]` changed, `isCancel` changed

### Verdict floor

- the declaration of `AxiosError`, which we use, changed
- the declaration of `create`, which we use, changed
- the declaration of `default`, which we use, changed
- the declaration of `isCancel`, which we use, changed

### Collected facts

**Evidence collection**: tarball collected, file diff collected, API collected, usage collected, vulnerabilities collected, registry collected, releases collected, issues collected

- **Public API changes** (`axios`, import, bundled)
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
- **Public API changes** (`axios`, require, bundled)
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
  | resolved | 0 | 3 | 7 | 0 | 10 |

  Counted by OSV id. Details were fetched for 10 of 20, so the rest have unknown severity.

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
- Target version published 17 days ago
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

#### Known issues

- [#​11493 Fetch adapter sends credentials: 'omit' for withCredentials: false, dropping same-origin cookies](https://github.com/axios/axios/issues/11493): Open candidate, unconfirmed: the fetch adapter may drop same-origin cookies with `withCredentials: false`. Relevant only if our requests use the fetch adapter and rely on same-origin cookies.

#### Impact on our code

- `src/client.ts:1`: Line 9 `instanceof AxiosError` depends on class identity, which nothing in the evidence changes; the class only gained a `P` generic, and `error.stack` now includes `Caused by:` sections.
- `src/client.ts:3`: `axios.create` passes only `baseURL` (no trailing slashes, no headers), so the header-defaults and `baseURL` slash changes do not reach it; proxy routing in the runtime still applies to its requests.
- `src/client.ts:7`: `api.get(path)` passes no config, so the `params` and FormData changes do not apply; its responses gain `response.duration`.
- `src/retry.ts:8`: `isCancel(error)` gained `D` and `P` generics; the evidence shows no runtime change to cancellation detection, so the typecheck covers this call.

</details>

<details><summary>How to read this report</summary>

- **Verdict**: ✅ safe means no risk signal was found in the collected evidence; it is not a guarantee. 🟡 review means there are items a person should check, 🔴 risky means there is evidence the upgrade will cause problems as is, and ⚪ unknown means there was nothing to base a verdict on.
- **Rules**: deterministic rules (a used export removed or redeclared, the type entry of a used path gone, new or remaining vulnerabilities, deprecation) set a floor. The final verdict is never below that floor. Without a floor the LLM verdict is used, and with neither the verdict is unknown. If the tarball, file diff, API, usage or vulnerability lookup fails, the verdict cannot be safe.
- **Evidence collection**: collected means the lookup succeeded, not that nothing is wrong. Partial means some results are missing.
- **References**: the number of `import`, `export from`, `require()` and `import()` statements that point at this package in git-tracked JS and TS files. They do not mean the code runs or that a vulnerability is reachable.
- **Vulnerabilities**: counted by OSV id. Resolved ones affect only the old version, remaining ones affect both, and introduced ones affect only the target version.
- **Issue candidates**: upstream issues that mention the target version. They are not confirmed defects of that version, and closed does not mean fixed.
- **LLM interpretation**: the LLM reading of the collected evidence, which includes guesses. Links and code locations are built by bumplens from evidence ids.

</details>

<sub>bumplens, model: claude, pnpm-lock.yaml, af33d16..371f231, analyzed 2026-11-27 07:41 UTC</sub>
