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
> - `axios` 1.16.0 → 1.21.1, 🟡 review: the declaration of `AxiosError`, which we use, changed and 3 more (deterministic rule). Security change: 20 resolved, 0 introduced, 0 remaining. Main changes: header defaults need plain maps, circular params reject, FormData depth capped.
>
> How verdicts are made is explained in "How to read this report" at the end.

| Package | Version | Type | Main changes | Verdict | Reason | Evidence |
|---|---|---|---|---|---|---|
| `axios` | 1.16.0 → 1.21.1 | direct, minor | header defaults need plain maps, circular params reject, FormData depth capped | 🟡 review | used `AxiosError` changed and 3 more | all collected |

4 changes not analyzed:

- Added with the `axios` 1.16.0 → 1.21.1 upgrade: `https-proxy-agent` 5.0.1, and below them `agent-base` 6.0.2, `debug` 4.4.3, `ms` 2.1.3

### `axios` 1.16.0 → 1.21.1

**Verdict**: 🟡 review. Fine to merge once the project typecheck passes and the new `JSON.stringify(error)` log shape in `load` is acceptable; smoke-test through the proxy if one is configured.

#### Before merging, check

1. **Run the project typecheck against the new axios typings**: src/client.ts:1 and src/retry.ts:1 use `AxiosError` (`instanceof`, `error.response.status`) and src/retry.ts:8 calls `isCancel`; both declarations gained a defaulted `P` generic and `response` is now `AxiosResponse<T, D, {}, P>`. A mismatch would show as a compile error on those lines. Confirm with `tsc --noEmit` or the project's typecheck script after installing 1.21.1. Evidence: `axios: AxiosError changed`, `axios: isCancel changed`, `src/client.ts:1`, `src/retry.ts:1`, `src/retry.ts:8`
2. **Compare `JSON.stringify(error)` output in `load`**: src/client.ts:1 line 10 logs `JSON.stringify(error)` for the caught `AxiosError`, line 11 reads `error.cause?.message`. `cause` is now non-enumerable (v1.18.1) and wrapped stacks gain a `Caused by:` section (CHANGELOG.md 1.21.0), so logs or alerts parsing this JSON may change. Trigger a failing request (an unreachable host) on both versions and diff the logged output. Evidence: [v1.18.1](https://github.com/axios/axios/releases/tag/v1.18.1), CHANGELOG.md 1.21.0, `src/client.ts:1`
3. **Check proxy settings where `api` sends requests**: src/client.ts:3 and src/client.ts:7 send HTTPS requests to `api.example.com`. If that environment sets `HTTPS_PROXY` or `NO_PROXY`, or customizes `https.globalAgent`, bypass matching (lib/helpers/shouldBypassProxy.js) and CONNECT tunnel TLS options (CHANGELOG.md 1.21.0) changed, which can alter routing or certificate checks. Read the deployment's proxy variables; if set, send a test request through the proxy on 1.21.1. Evidence: `lib/helpers/shouldBypassProxy.js:1-15` (partly seen), CHANGELOG.md 1.21.0, `package.json dependencies.https-proxy-agent`, `src/client.ts:3`, `src/client.ts:7`

#### What changed

- **⚠️ May break existing code**
  - header defaults: custom class instances no longer treated as defaults _(not in the usage shown)_
  - params: circular objects now reject with `ERR_BAD_OPTION_VALUE` _(not in the usage shown)_
  - FormData to JSON: nesting deeper than 100 levels now throws _(not in the usage shown)_
  - `baseURL`: every trailing slash now stripped when joining a path _(not in the usage shown)_
- **behavior change**
  - request URLs: protocol checked after WHATWG-style normalization
  - proxy: CIDR `NO_PROXY` honored, tunnels take global TLS options
- **new feature**
  - types: `AxiosError` and `isCancel` gain a defaulted `P` generic _(applies to our code: `src/client.ts:1`)_
  - responses: new `duration` field in ms, also on `error.response` _(not in the usage shown)_
  - Node http: zstd decoding added, `zstd` advertised only on opt-in
- **bug fix**
  - `AxiosError#cause`: made non-enumerable _(applies to our code: `src/client.ts:1`)_
  - `error.stack`: wrapped causes now appended under `Caused by:`
  - fetch adapter: implicit `cache: 'default'` no longer breaks Workers

<details><summary><b>axios</b> 1.16.0 → 1.21.1: 🟡 review, used <code>AxiosError</code> changed and 3 more</summary>

### Changes in detail (1.16.0 → 1.21.1)

#### ⚠️ May break existing code

- **header defaults: custom class instances no longer treated as defaults**: Since 1.21.0, only plain objects, null-prototype maps and compatible `AxiosHeaders` instances count as common or method-specific header defaults. Custom class instances used as defaults must be converted to plain maps. Headers whose name matches a method, such as `Link`, are now kept as literal headers. Method buckets now come from `methodList`, which adds `options`, `purge`, `link` and `unlink` to `defaults.headers`. _(behavior change, not in the usage shown)_ Evidence: CHANGELOG.md 1.21.0, `lib/defaults/index.js:172-176` (partly seen), `lib/core/methodList.js:1-17`, `src/client.ts:3`, `src/client.ts:7`
- **params: circular objects now reject with `ERR_BAD_OPTION_VALUE`**: `mergeConfig` now imports a new `assertParamsAcyclic` helper, and the 1.21.0 notes state that a `params` object referencing itself makes the request reject with `ERR_BAD_OPTION_VALUE`. The notes also state that sparse or non-index numeric form fields now serialize as keyed fields (the note is cut there) and that multipart uploads and form serialization were aligned across adapters. _(behavior change, not in the usage shown)_ Evidence: CHANGELOG.md 1.21.0, `lib/core/assertParamsAcyclic.js:1-16` (partly seen), `lib/core/mergeConfig.js:3-12` (partly seen), `src/client.ts:7`
- **FormData to JSON: nesting deeper than 100 levels now throws**: `formDataToJSON` now throws an `AxiosError` with code `ERR_FORM_DATA_DEPTH_EXCEEDED` once a field nests deeper than 100 levels; before, there was no depth limit (the recursion issue in GHSA-42h9-826w-cgv3). `toFormData` now exports the same default of 100 for the reverse direction; the shown lines do not show it being enforced there. Only `FormData` bodies with deeply nested field names are affected. _(behavior change, not in the usage shown)_ Evidence: `lib/helpers/formDataToJSON.js:2-18` (partly seen), `lib/helpers/toFormData.js:5-13` (partly seen), [GHSA-42h9-826w-cgv3](https://osv.dev/vulnerability/GHSA-42h9-826w-cgv3), `src/client.ts:7`
- **`baseURL`: every trailing slash now stripped when joining a path**: Before, `combineURLs` removed at most two trailing slashes from `baseURL`, so a `baseURL` ending in three or more slashes produced `//` before the path. Now all trailing slashes are removed before one `/` and the relative URL (leading slashes still stripped) are appended. Only `baseURL` values ending in more than two slashes get a different URL. _(behavior change, not in the usage shown)_ Evidence: `lib/helpers/combineURLs.js:10-23`, `src/client.ts:3`

#### behavior change

- **request URLs: protocol checked after WHATWG-style normalization**: `buildFullPath` now normalizes the URL like the WHATWG parser (leading control characters and spaces, tabs and newlines) before checking its protocol, and adds a pattern for `http:` or `https:` URLs missing `//`, redacting secrets before the URL goes into an error message. The shown lines do not show which inputs now throw. The 1.21.0 notes add that uppercase schemes and `;base64` markers are accepted and percent-encoded Base64 data URLs decode correctly. Evidence: `lib/core/buildFullPath.js:1-10` (partly seen), `lib/helpers/normalizeURLForProtocolCheck.js:1-22` (partly seen), `lib/helpers/fromDataURI.js:5-10` (partly seen), CHANGELOG.md 1.21.0, `src/client.ts:7`
- **proxy: CIDR `NO_PROXY` honored, tunnels take global TLS options**: `shouldBypassProxy` now adds `0.0.0.0` to its loopback hosts, converts hostnames with `domainToASCII` and trims trailing dots before matching; GHSA-44g4-m2mj-wpvx and the notes say CIDR-form `NO_PROXY` entries are now honored, so such hosts now skip the proxy. Since 1.21.0, HTTPS CONNECT tunnels apply TLS options from an explicit `httpsAgent`, else `https.globalAgent`. `https-proxy-agent` `^5.0.1` is a new dependency. Only applies when a proxy is configured. Evidence: `lib/helpers/shouldBypassProxy.js:1-15` (partly seen), CHANGELOG.md 1.21.0, `package.json dependencies.https-proxy-agent`, [GHSA-44g4-m2mj-wpvx](https://osv.dev/vulnerability/GHSA-44g4-m2mj-wpvx)

#### new feature

- **types: `AxiosError` and `isCancel` gain a defaulted `P` generic**: `AxiosError<T, D>` becomes `AxiosError<T, D, P = any>`, with `config` typed `InternalAxiosRequestConfig<D, P>` and `response` typed `AxiosResponse<T, D, {}, P>`; `isCancel` now narrows to `CanceledError<T, D, P>`. Every new parameter has a default, so existing annotations should keep compiling; the shown declarations do not cover every derived type. The CommonJS typings add a public `AxiosResponseDefault` marker type, fixing `TS2527`. _(an API our code uses, applies to our code: `src/client.ts:1`)_ Evidence: `axios: AxiosError changed`, `axios: isCancel changed`, `axios: default changed`, CHANGELOG.md 1.21.0, `src/client.ts:1`, `src/retry.ts:1`, `src/retry.ts:8`
- **responses: new `duration` field in ms, also on `error.response`**: Since 1.21.0, every response, and `error.response` when present, carries `duration`: milliseconds spent in the adapter, excluding interceptors and transforms; for streams, timing stops when the stream becomes available. Axios overwrites a `duration` value set by an adapter. In 1.21.1 the timer uses `performance.now()` when available, fixing a Next.js prerendering failure. _(not in the usage shown)_ Evidence: CHANGELOG.md 1.21.0, `lib/core/dispatchRequest.js:26-35` (partly seen), [v1.21.1](https://github.com/axios/axios/releases/tag/v1.21.1), `src/client.ts:1`, `src/client.ts:7`, `src/retry.ts:1`
- **Node http: zstd decoding added, `zstd` advertised only on opt-in**: The Node http adapter adds zstd options and an `ACCEPT_ENCODING_WITH_ZSTD` value when `zlib.createZstdDecompress` exists, next to a new `transitional.advertiseZstdAcceptEncoding` flag defaulting to `false`; the 1.17.0 notes state zstd decompression was added. Other new transitional flags: `validateStatusUndefinedResolves` (default `true`) and `encodeBasicAuthUsername` (default `false`, Unicode Basic auth usernames for XHR and Fetch). Evidence: `lib/defaults/transitional.js:6-11`, `lib/adapters/http.js:48-59` (partly seen), [v1.17.0](https://github.com/axios/axios/releases/tag/v1.17.0), CHANGELOG.md 1.21.0

#### bug fix

- **`AxiosError#cause`: made non-enumerable**: The 1.18.1 notes state that `AxiosError#cause` was made non-enumerable to prevent circular problems in serialisation (the note is cut there). `error.cause` stays readable, but code that walks own enumerable properties of an `AxiosError` (spread, `Object.keys`, generic serializers) no longer sees it. The shown `AxiosError.js` hunk only exports the `REDACTED` marker, so the exact serialized shape is not visible in the evidence. _(applies to our code: `src/client.ts:1`)_ Evidence: [v1.18.1](https://github.com/axios/axios/releases/tag/v1.18.1), `lib/core/AxiosError.js:4-8` (partly seen), `src/client.ts:1`
- **`error.stack`: wrapped causes now appended under `Caused by:`**: Since 1.21.0, when axios wraps another error, the original stack is appended to `error.stack` under a `Caused by:` line, and short reconstructed request stacks are kept instead of replaced. Tools that parse or match `error.stack` text get longer, different content. `Axios.js` now imports `getCauseStackIndex` for this. Evidence: CHANGELOG.md 1.21.0, `lib/core/Axios.js:7-16` (partly seen), `src/client.ts:1`
- **fetch adapter: implicit `cache: 'default'` no longer breaks Workers**: The 1.21.0 notes state that requests work again in runtimes such as Cloudflare Workers that reject the implicit `cache: 'default'`, while explicit caller settings are kept; the adapter now holds a `DEFAULT_REQUEST_OPTIONS` table. Response-size failures keep their original `ERR_BAD_RESPONSE` and request context when runtime wrappers replace the error. Only applies when the fetch adapter is used. Evidence: CHANGELOG.md 1.21.0, `lib/adapters/fetch.js:15-27` (partly seen)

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
| 🛡️ Known issues | none | 20 OSV ids (10 with details), 20 resolved, 10 upstream issue candidates (unconfirmed), 8 release notes in range, not deprecated |
| 🎯 Our code | 🟡 used `AxiosError` changed, 🟡 used `create` changed, 🟡 used `default` changed, and 1 more | 2 references (2 files), 2 use a changed declaration |

### What the rules flag

- The declaration of `AxiosError` changed (import): `…class AxiosError<T = unknown, D = any> extends Error` → `…class AxiosError<T = unknown, D = any, P = any> extends Error`, `config` changed (`config?: InternalAxiosRequestConfig<D>;` → `config?: InternalAxiosRequestConfig<D, P>;`), `constructor` changed (`…config?: InternalAxiosRequestConfig<D>, request?: any, response?: AxiosResponse<T, D>);` → `…config?: InternalAxiosRequestConfig<D, P>, request?: any, response?: AxiosResponse<T, D, {}, P>);`), `from` changed (`static from<T = unknown, D = any>(error: Error | unknown, code?: string, config?: InternalAxiosRequ…` → `static from<T = unknown, D = any, P = any>(error: Error | unknown, code?: string, config?: Internal…`), and 1 more. Used at `src/client.ts:1`, `src/retry.ts:1`. Check type checking and the behavior of that path.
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

- [#​11493 Fetch adapter sends credentials: 'omit' for withCredentials: false, dropping same-origin cookies](https://github.com/axios/axios/issues/11493): Unconfirmed open report: with the fetch adapter, the default `withCredentials: false` sends `credentials: 'omit'` and drops same-origin cookies. Relevant only if our requests end up on the fetch adapter; src/client.ts:3 does not select one explicitly.
- [#​11505 Fetch adapter times out after 1 ms when timeout exceeds 2^31-1 ms](https://github.com/axios/axios/issues/11505): Unconfirmed open report: fetch adapter timeouts above 2^31-1 ms fire after 1 ms. Our code sets no `timeout` (src/client.ts:3), so it matters only if one is added.

#### Impact on our code

- `src/client.ts:1`: Line 10 logs `JSON.stringify(error)`; with `cause` non-enumerable and `Caused by:` stacks the logged JSON may differ. Line 11 still reads `error.cause?.message`, which non-enumerability does not hide.
- `src/client.ts:3`: `axios.create` gets only `baseURL: 'https://api.example.com'`: no trailing slashes, no header defaults, no `params` or transitional options, so the `combineURLs`, header-default and opt-in changes do not reach it.
- `src/client.ts:7`: `api.get(path)` sends no `params` or body, so the circular-params and FormData depth changes do not apply; `path` comes from callers, so the new URL protocol checks depend on what they pass.
- `src/retry.ts:1`: Line 9 narrows with `error instanceof AxiosError` and reads `error.response.status`; the defaulted `P` generic should keep this compiling, but only a typecheck confirms it.
- `src/retry.ts:8`: `isCancel(error)` now narrows to `CanceledError<T, D, P>`; the evidence shows only a typing change for it.

</details>

<details><summary>How to read this report</summary>

- **Verdict**: ✅ safe means no risk signal was found in the collected evidence; it is not a guarantee. 🟡 review means there are items a person should check, 🔴 risky means there is evidence the upgrade will cause problems as is, and ⚪ unknown means there was nothing to base a verdict on.
- **Rules**: deterministic rules (a used export removed or redeclared, the type entry of a used path gone, new or remaining vulnerabilities, deprecation, an install script added or changed, a repository change) set a floor. The final verdict is never below that floor. Without a floor the LLM verdict is used, and with neither the verdict is unknown. If the tarball, file diff, API, usage or vulnerability lookup fails, the verdict cannot be safe.
- **Evidence collection**: collected means the lookup succeeded, not that nothing is wrong. Partial means some results are missing.
- **References**: the number of `import`, `export from`, `require()` and `import()` statements that point at this package in git-tracked JS and TS files. They do not mean the code runs or that a vulnerability is reachable.
- **Vulnerabilities**: counted by OSV id. Resolved ones affect only the old version, remaining ones affect both, and introduced ones affect only the target version.
- **Issue candidates**: upstream issues that mention the target version. They are not confirmed defects of that version, and closed does not mean fixed.
- **LLM interpretation**: the LLM reading of the collected evidence, which includes guesses. Links and code locations are built by bumplens from evidence ids.

</details>

<sub>bumplens, model: claude, pnpm-lock.yaml, af33d16..371f231, analyzed 2026-11-27 15:24 UTC</sub>
