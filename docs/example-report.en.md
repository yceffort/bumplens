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

Taking the vulnerabilities as known, the main changes in the table and the open "what changed" list below it show how behavior actually differs between the two versions. For each change, the behavior before and after, when it applies, and the evidence (source diff files and line ranges, changelog, release notes, API changes) are in "Changes in detail" in the folded package details. It ran from the CLI, so usage sites are plain paths; in the GitHub Action they link to the line in the analyzed commit. Two files use changed exports, so the import diagram is drawn.

The rest of this page is the pull request comment bumplens posts, unchanged.

---

<!-- bumplens -->
## bumplens dependency change analysis

> [!WARNING]
> **Some changes have items a person should review.** Analyzed 1: 🟡 review 1. 4 changes not analyzed.
>
> - `axios` 1.16.0 → 1.21.1, 🟡 review: the declaration of `AxiosError`, which we use, changed and 3 more (deterministic rule). Security change: 20 resolved, 0 introduced, 0 remaining. Main changes: Header defaults plain maps only, adds response.duration, circular params reject.
>
> How verdicts are made is explained in "How to read this report" at the end.

| Package | Version | Type | Main changes | Verdict | Reason | Evidence |
|---|---|---|---|---|---|---|
| `axios` | 1.16.0 → 1.21.1 | direct, minor | Header defaults plain maps only, adds response.duration, circular params reject | 🟡 review | used `AxiosError` changed and 3 more | all collected |
| `agent-base` | - → 6.0.2 | transitive, added | - | - | - | - |
| `debug` | - → 4.4.3 | transitive, added | - | - | - | - |
| `https-proxy-agent` | - → 5.0.1 | transitive, added | - | - | - | - |
| `ms` | - → 2.1.3 | transitive, added | - | - | - | - |

### `axios` 1.16.0 → 1.21.1: what changed

- **⚠️ May break existing code**
  - Header defaults: only plain maps count as defaults
  - NO\_PROXY: CIDR entries and `0.0.0.0` now bypass the proxy
  - Proxy tunnels: HTTPS CONNECT applies origin TLS options
  - params: circular objects reject with `ERR_BAD_OPTION_VALUE`
  - AxiosError: `Caused by:` in stack, `cause` non-enumerable _(an API our code uses)_
  - formDataToJSON: nesting past max depth now throws
- **behavior change**
  - Fetch multipart: new serializer for FormData bodies
- **new feature**
  - Response: new `response.duration` in milliseconds
  - transitional: new zstd, validateStatus, Basic auth flags
- **bug fix**
  - Fetch adapter: no implicit `cache: 'default'`
  - HTTP/2: sessions not reused after GOAWAY
- **internal change**
  - Dependencies: follow-redirects and form-data floors raised

<details><summary><b>axios</b> 1.16.0 → 1.21.1: 🟡 review, used <code>AxiosError</code> changed and 3 more</summary>

### Changes in detail (1.16.0 → 1.21.1)

#### ⚠️ May break existing code

- **Header defaults: only plain maps count as defaults**: Before, other object types in header defaults could be treated as common or method-specific default buckets. Now only plain objects, null-prototype maps and compatible `AxiosHeaders` instances are, and literal headers such as `Link` are preserved. This applies to `axios.create()` or `defaults.headers` configs that hold custom class instances, which must be converted to plain maps. Only the notes state this. The shown diff lines just add a `methodList` import to the defaults and core modules. _(behavior change)_ Evidence: CHANGELOG.md 1.21.0, [v1.21.0](https://github.com/axios/axios/releases/tag/v1.21.0), `lib/defaults/index.js:7-13` (partly seen), `lib/core/Axios.js:6-11` (partly seen)
- **NO\_PROXY: CIDR entries and `0.0.0.0` now bypass the proxy**: Before, the proxy bypass helper treated only `localhost` as a loopback hostname. Now `0.0.0.0` is also loopback, trailing dots are trimmed from hostnames, and `domainToASCII` is imported (the rest of the hunk is cut). GHSA-44g4-m2mj-wpvx says CIDR-form `NO_PROXY` entries were ignored before, and the 1.19.0 notes state NO\_PROXY matching was fixed. This applies when a proxy comes from the environment or `proxy`. Hosts that used to go through the proxy may now connect directly. _(behavior change)_ Evidence: `lib/helpers/shouldBypassProxy.js:1-14` (partly seen), [v1.19.0](https://github.com/axios/axios/releases/tag/v1.19.0), [GHSA-44g4-m2mj-wpvx](https://osv.dev/vulnerability/GHSA-44g4-m2mj-wpvx)
- **Proxy tunnels: HTTPS CONNECT applies origin TLS options**: Before, HTTPS CONNECT tunnels did not carry origin TLS options. Now they apply them from an explicit `httpsAgent`, or from `https.globalAgent` when none is given, so process-wide custom CA settings reach the origin through the proxy. The Node HTTP adapter also imports `https-proxy-agent`, a new `^5.0.1` dependency. How it is used is in cut hunks (1 of 27 shown). This applies only to Node requests sent through a proxy to HTTPS targets. _(behavior change)_ Evidence: CHANGELOG.md 1.21.0, `package.json dependencies.https-proxy-agent`, `lib/adapters/http.js:3-9` (partly seen)
- **params: circular objects reject with `ERR_BAD_OPTION_VALUE`**: The notes do not say how circular `params` behaved before. Now config merging imports a new `assertParamsAcyclic` check, and circular params reject with `ERR_BAD_OPTION_VALUE`. Sparse or non-index numeric form fields now serialize as keyed fields. The notes also state that byte-size accounting, proxy routing, same-origin resolution and parameter merging were aligned across adapters. This applies to self-referencing `params` objects and sparse arrays in form data. _(behavior change)_ Evidence: CHANGELOG.md 1.21.0, `lib/core/mergeConfig.js:2-10` (partly seen)
- **AxiosError: `Caused by:` in stack, `cause` non-enumerable**: Before, `error.stack` showed only the axios error, and `cause` was enumerable. Now wrapped error stacks are appended to `error.stack` under `Caused by:`, and the 1.18.1 notes make `AxiosError#cause` non-enumerable to avoid circular serialization. The type declarations for `config`, `constructor`, `from` and `response` changed, but the evidence does not show how. This applies to code that parses `error.stack`, enumerates or spreads errors, or type-checks those members. _(behavior change, an API our code uses)_ Evidence: CHANGELOG.md 1.21.0, [v1.18.1](https://github.com/axios/axios/releases/tag/v1.18.1), `axios: AxiosError changed`
- **formDataToJSON: nesting past max depth now throws**: Before, nesting depth in `formDataToJSON` was unbounded (GHSA-42h9-826w-cgv3 reports excessive recursion). Now it throws an `AxiosError` when an index exceeds a limit taken from `DEFAULT_FORM_DATA_MAX_DEPTH`. The value of that limit is not in the shown lines. The 1.16.1 notes also add a prototype-pollution fix here. This applies when a `FormData` body is converted to JSON by the request defaults, which import this helper. _(behavior change)_ Evidence: `lib/helpers/formDataToJSON.js:1-11` (partly seen), `lib/defaults/index.js:7-13` (partly seen), [v1.16.1](https://github.com/axios/axios/releases/tag/v1.16.1), [GHSA-42h9-826w-cgv3](https://osv.dev/vulnerability/GHSA-42h9-826w-cgv3)

#### behavior change

- **Fetch multipart: new serializer for FormData bodies**: The fetch adapter now imports a new `createMultipartBody` helper that turns `FormData` into a `Blob` through `formDataToBlob`. That helper defines CRLF line normalization and escapes CR, LF and double quotes in field names as `%0D`, `%0A` and `%22`. The 1.21.0 notes state that multipart uploads were aligned across adapters. GHSA-4hqw-qxg8-jxx2 concerns header injection through an inherited `getHeaders`. Where the helper is called is in cut hunks. Evidence: `lib/adapters/fetch.js:3-9` (partly seen), `lib/core/createMultipartBody.js:1-7` (partly seen), `lib/helpers/formDataToBlob.js:1-10` (partly seen), CHANGELOG.md 1.21.0, [GHSA-4hqw-qxg8-jxx2](https://osv.dev/vulnerability/GHSA-4hqw-qxg8-jxx2)

#### new feature

- **Response: new `response.duration` in milliseconds**: Before, responses had no timing field. Now `response.duration` holds milliseconds, and `error.response` has it too when present. It measures adapter execution, excludes interceptors and transforms, and for streamed responses stops when the stream becomes available. The notes say axios replaces any existing `duration` value (the text is truncated). 1.21.1 fixes a Next.js prerendering failure caused by the duration timer. _(per the release notes)_ Evidence: CHANGELOG.md 1.21.0, [v1.21.1](https://github.com/axios/axios/releases/tag/v1.21.1)
- **transitional: new zstd, validateStatus, Basic auth flags**: There are three new transitional defaults: `advertiseZstdAcceptEncoding: false`, `validateStatusUndefinedResolves: true` and `encodeBasicAuthUsername: false`. The 1.17.0 notes add zstd decompression to the Node HTTP adapter, and by its name the first flag keeps zstd out of the advertised encodings unless enabled. `encodeBasicAuthUsername` opts in to Unicode Basic auth usernames for XHR and Fetch. The 1.18.0 notes on `validateStatus` semantics are truncated. Evidence: `lib/defaults/transitional.js:5-11`, [v1.17.0](https://github.com/axios/axios/releases/tag/v1.17.0), [v1.18.0](https://github.com/axios/axios/releases/tag/v1.18.0), CHANGELOG.md 1.21.0

#### bug fix

- **Fetch adapter: no implicit `cache: 'default'`**: Before, an implicit `cache: 'default'` broke fetch requests in runtimes that reject it, such as Cloudflare Workers. Now it is no longer sent implicitly, and explicit caller settings are kept. Response-size failures now keep `ERR_BAD_RESPONSE` and the request context when runtime wrappers replace the underlying error. This applies only when the fetch adapter is used. _(per the release notes)_ Evidence: CHANGELOG.md 1.21.0
- **HTTP/2: sessions not reused after GOAWAY**: Before, HTTP/2 sessions in Node could be reused after GOAWAY, and draining sessions could schedule idle timers that delayed process exit. Now a new session helper stops reuse after GOAWAY and skips those timers. GHSA-3pq3-5fj3-cg6v covers DNS lookup and proxy bypass in this adapter, and GHSA-542g-h47m-68v8 covers an unhandled `error` event. This applies only when HTTP/2 is enabled. Evidence: CHANGELOG.md 1.21.0, `lib/helpers/Http2Sessions.js:1-8` (partly seen), [GHSA-3pq3-5fj3-cg6v](https://osv.dev/vulnerability/GHSA-3pq3-5fj3-cg6v), [GHSA-542g-h47m-68v8](https://osv.dev/vulnerability/GHSA-542g-h47m-68v8)

#### internal change

- **Dependencies: follow-redirects and form-data floors raised**: `follow-redirects` moves from `^1.16.0` to `^1.16.2`, which the 1.21.1 notes say fixes a published CVE. `form-data` moves from `^4.0.5` to `^4.0.6`, which the 1.19.0 notes call a raised security floor. The 1.18.0 notes also add redirect header safety to the Node HTTP adapter, but the text is truncated before the details. Installs will resolve at least these transitive versions. Evidence: `package.json dependencies.follow-redirects`, `package.json dependencies.form-data`, [v1.21.1](https://github.com/axios/axios/releases/tag/v1.21.1), [v1.19.0](https://github.com/axios/axios/releases/tag/v1.19.0), [v1.18.0](https://github.com/axios/axios/releases/tag/v1.18.0)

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
| 📦 What changed | not used for the verdict directly (see the LLM interpretation) | 61 files changed (9 added, 4 removed), code 44, bundle 6, types 2, docs 1, other 6, API `axios` import: 44 changes, API `axios` require: 38 changes, 3 package.json changes, diff excerpts 59,963 chars collected (47 files), 19 diff excerpts given to the LLM (18 in part), 12 changes in the LLM summary |
| 🛡️ Known issues | none | 20 OSV ids (10 with details), 20 resolved, 10 upstream issue candidates (unconfirmed), 8 release notes in range, not deprecated |
| 🎯 Our code | 🟡 used `AxiosError` changed, 🟡 used `create` changed, 🟡 used `default` changed, and 1 more | 2 references (2 files), 2 use a changed declaration |

### What to check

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
- diff excerpts 59,963 chars collected, 0 files omitted, 19 files given to the LLM (prompt budget)

### LLM interpretation

#### Known issues

- [#​11493 Fetch adapter sends credentials: 'omit' for withCredentials: false, dropping same-origin cookies](https://github.com/axios/axios/issues/11493): Open, unconfirmed report: with the fetch adapter, `withCredentials: false` sends `credentials: 'omit'` and drops same-origin cookies. It matters only where the fetch adapter is selected.
- [#​11505 Fetch adapter times out after 1 ms when timeout exceeds 2^31-1 ms](https://github.com/axios/axios/issues/11505): Open, unconfirmed report: the fetch adapter times out after 1 ms when `timeout` exceeds 2^31-1 ms. The abort and timeout composition was rewritten in this range (lib/helpers/composeSignals.js).
- [#​11495 AxiosHeaders#toString() joins multi-value headers on one line, merging Set-Cookie values](https://github.com/axios/axios/issues/11495): Open, unconfirmed report: `AxiosHeaders#toString()` merges multiple `Set-Cookie` values onto one line. It matters only for code that stringifies response headers.

#### Impact on our code

- `src/client.ts:1`: `axios.create` gets only `baseURL` and no `headers` defaults, so the header-default change (CHANGELOG.md 1.21.0) does not apply to the shown config. If this runs in Node with `HTTPS_PROXY` or `NO_PROXY` set, requests to the base URL fall under the new bypass and tunnel TLS rules (lib/helpers/shouldBypassProxy.js, CHANGELOG.md 1.21.0). The declarations for `create` and `AxiosError` changed (create, AxiosError), and the details are not in the evidence.
- `src/retry.ts:1`: `isCancel` and `error.response.status` rely on declarations that changed (isCancel, AxiosError). The evidence shows no runtime change to `isCancel`, and `error.response` only gains `duration`. New option errors such as circular `params` (`ERR_BAD_OPTION_VALUE`) carry no `response`, so this loop would retry them until `times` is reached.

#### Recommendation

Run the TypeScript type check against 1.21.1, because the declarations for `AxiosError`, `create`, `isCancel` and the default export changed (AxiosError, create, isCancel) and the evidence does not show how. If the service runs in Node behind a proxy, confirm that requests to the API host still route as expected under the new `NO_PROXY` and tunnel TLS handling. The shown code needs no change for the header-default change. v1.20.0 lists an HTTP status naming change under breaking changes, but its text is truncated, …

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

<sub>bumplens, model: claude, pnpm-lock.yaml, af33d16..371f231, analyzed 2026-11-27 03:19 UTC</sub>
