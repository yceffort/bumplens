<!-- markdownlint-disable MD024 MD033 MD041 -->

# Example report: axios 1.11.0 to 1.12.0

A temporary repository bumped axios from 1.11.0 to 1.12.0 in `package-lock.json`, with the code below. bumplens queried the real npm registry, OSV and GitHub, and used `claude -p --tools "" --strict-mcp-config` as the LLM.

```ts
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
```

It ran from the CLI, so usage sites are plain paths; in the GitHub Action they link to the line in the analyzed commit. The package is used from one file only, so no import diagram is drawn; see [the express example](example-report-express.en.md) for a dependency path diagram.

The rest of this page is the pull request comment bumplens posts, unchanged.

---

<!-- bumplens -->
## bumplens dependency change analysis

> [!CAUTION]
> **Some changes are risky and need a look before merging.** Analyzed 1: 🔴 risky 1.
>
> - `axios` 1.11.0 → 1.12.0, 🔴 risky: introduces GHSA-4hqw-qxg8-jxx2 and 3 more (deterministic rule). Security change: 1 resolved, 1 introduced, 31 remaining. Lowest later version with no OSV match: `1.20.0` (22 of 22 later stable versions looked up, compatibility not checked). Main changes: axios 1.12.0 reworks AxiosError (cause now typed unknown and attached non-enumerably, low-level error codes copied into….
>
> How verdicts are made is explained in "How to read this report" at the end.

| Package | Version | Type | Main changes | Verdict | Reason | Evidence |
|---|---|---|---|---|---|---|
| `axios` | 1.11.0 → 1.12.0 | direct, minor | axios 1.12.0 reworks AxiosError (cause now typed unknown and attached non-enumerably, low-level error codes copied into… | 🔴 risky | 1 new vulnerabilities and 3 more | all collected |

<details><summary><b>axios</b> 1.11.0 → 1.12.0: 🔴 risky, 1 new vulnerabilities and 3 more</summary>

### What changed (1.11.0 → 1.12.0)

**In one line**: axios 1.12.0 reworks AxiosError (cause now typed unknown and attached non-enumerably, low-level error codes copied into code), percent-encodes \[ and \] in params, changes non-browser FormData Content-Type handling, and enforces maxContentLength on Node data: URLs.

#### ⚠️ May break existing code

- Before, AxiosError.from assigned \`cause\` as an ordinary enumerable property, passed \`code\` through as given (even undefined) and copied \`error.name\` as is. Now \`cause\` is non-enumerable and is set only if not already present. \`code\` falls back to the wrapped error's own code (e.g. ECONNREFUSED) when none is passed, and message and name default to 'Error'. This applies at runtime wherever axios wraps a low-level error. Serializing or spreading the error no longer includes \`cause\`, and \`error.code\` can now be set where it was undefined. _(behavior change)_ Evidence: `lib/core/AxiosError.js:89-106`, CHANGELOG.md 1.12.0
- In both the ESM and CJS type declarations, \`AxiosError.cause\` was typed \`Error\`. It is now \`unknown\`, and a new optional \`event?: BrowserProgressEvent\` member is declared. TypeScript code that reads \`error.cause.message\` or passes \`error.cause\` where an Error is expected stops compiling until it narrows the value (e.g. \`instanceof Error\`). This is type-level only and applies to both the import and require entry points. _(behavior change, an API our code uses)_ Evidence: `index.d.ts:355-554`, `index.d.cts:16-474`, `axios: AxiosError changed`, CHANGELOG.md 1.12.0
- The default params encoder used to turn \`%5B\` and \`%5D\` back into literal \`\[\` and \`\]\`. Those two replacements are removed, so brackets in serialized params are now sent percent-encoded. This applies whenever \`params\` produce keys or values containing brackets with the default serializer (e.g. array or nested params). Servers, proxies or signature checks that compare the raw query string will see a different URL. _(behavior change)_ Evidence: `lib/helpers/buildURL.js:16-22`, CHANGELOG.md 1.12.0
- Outside standard browser environments, FormData requests previously had Content-Type normalized to \`multipart/form-data\` (keeping extra tokens, a React Native fix) unless it was explicitly false. Now the config step only acts when \`data.getHeaders\` is a function (e.g. the form-data package), copying just \`content-type\` and \`content-length\` from it. FormData without getHeaders gets no normalization. This applies to non-browser requests through the shared config resolution, which the fetch adapter uses. GHSA-4hqw-qxg8-jxx2 targets this getHeaders path. _(behavior change)_ Evidence: `lib/helpers/resolveConfig.js:10-43`, `lib/adapters/fetch.js:8-25` (partly seen), CHANGELOG.md 1.12.0, [GHSA-4hqw-qxg8-jxx2](https://osv.dev/vulnerability/GHSA-4hqw-qxg8-jxx2)
- The Node http adapter used to decode \`data:\` URLs without any size check. Now, when \`maxContentLength\` is a non-negative number, it estimates the decoded size up front and rejects with AxiosError ERR\_BAD\_RESPONSE ('maxContentLength size of N exceeded') when the limit is exceeded. This only affects Node requests to data: URLs with such a cap. When the option is -1 or unset, the old path runs. This is the fix for GHSA-4hjh-wcwx-xvwj. _(bug fix)_ Evidence: `lib/adapters/http.js:25-256`, `lib/helpers/estimateDataURLDecodedBytes.js:1-73`, CHANGELOG.md 1.12.0, [GHSA-4hjh-wcwx-xvwj](https://osv.dev/vulnerability/GHSA-4hjh-wcwx-xvwj)

#### behavior change

- The browser XHR adapter's onerror always rejected with the message 'Network Error'. It now uses \`event.message\` when the error event carries one, falls back to 'Network Error' otherwise, and attaches the event as \`err.event\` (null if absent). The ERR\_NETWORK code is unchanged. Only code that matches the exact message text could see a difference, and only when the event has a message. _(an API our code uses)_ Evidence: `lib/adapters/xhr.js:104-121`, `axios: AxiosError changed`, CHANGELOG.md 1.12.0

#### new feature

- The fetch adapter used to bind to the global fetch, Request and Response, checked once at module load. It now reads them from the global object and accepts per-request overrides via \`env.fetch\`, \`env.Request\` and \`env.Response\`. Adapter lookup now receives the request config, so the fetch adapter is resolved through \`getFetch(config)\`. This applies when the fetch adapter is selected. The fetch adapter diff is truncated (1 of 2 hunks shown), so the resolution details are not fully visible. Evidence: `lib/adapters/fetch.js:8-25` (partly seen), `lib/adapters/adapters.js:1-57`, `lib/core/dispatchRequest.js:46-52`, `index.d.ts:355-554`, CHANGELOG.md 1.12.0
- Default JSON response parsing called \`JSON.parse(data)\`. It now calls \`JSON.parse(data, this.parseReviver)\`, driven by a new \`parseReviver\` config option. When the option is not set, the reviver is undefined and parsing is unchanged. GHSA-3w6x-2g7m-8v23 is a remaining advisory against this option. Evidence: `lib/defaults/index.js:111-117`, `index.d.ts:355-554`, CHANGELOG.md 1.12.0, [GHSA-3w6x-2g7m-8v23](https://osv.dev/vulnerability/GHSA-3w6x-2g7m-8v23)
- \`AxiosResponse\` gains a third type parameter \`H = {}\`, and \`headers\` becomes \`H &amp; RawAxiosResponseHeaders \| AxiosResponseHeaders\`, which lets callers declare custom response header types. This is type-level only. With the default \`H\`, the headers type is equivalent to the previous one. Evidence: `index.d.ts:355-554`, `index.d.cts:16-474`, CHANGELOG.md 1.12.0
- package.json \`exports\` gains two subpaths, \`./dist/browser/axios.cjs\` and \`./dist/node/axios.cjs\`, exposing the CommonJS bundles for direct import. The change is additive: no existing export entry is reported as changed or removed. Evidence: `package.json exports["./dist/browser/axios.cjs"]`, `package.json exports["./dist/node/axios.cjs"]`, CHANGELOG.md 1.12.0

#### bug fix

- \`isCancel\` used to narrow its argument to \`Cancel\`. It is now generic and narrows to \`CanceledError&lt;T&gt;\`, and \`CanceledError\` declares \`readonly name: "CanceledError"\`. This is type-level only: code inside an \`isCancel\` branch now sees AxiosError members instead of only those of \`Cancel\`. Evidence: `index.d.ts:355-554`, CHANGELOG.md 1.12.0

#### internal change

- utils.merge now reads a \`skipUndefined\` flag from its call context. When the flag is set, undefined values are not copied into the result. Without it, merging behaves as before. The diff does not show which caller passes the flag. The rest of the hunk is whitespace. Evidence: `lib/utils.js:148-642`

<details><summary>Change evidence (changelog, release notes, changed files, package.json)</summary>

- **`CHANGELOG.md` entries for 1.12.0**
  - 1.12.0 Bug Fixes: adding build artifacts
  - 1.12.0 Bug Fixes: dont add dist on release
  - 1.12.0 Bug Fixes: fetch-adapter: set correct Content-Type for Node FormData (#6998)
  - 1.12.0 Bug Fixes: node: enforce maxContentLength for data: URLs (#7011)
  - 1.12.0 Bug Fixes: package exports (#5627)
  - 1.12.0 Bug Fixes: params: removing '\[' and '\]' from URL encode exclude characters (#3316) (#5715)
  - 1.12.0 Bug Fixes: release pr run
  - 1.12.0 Bug Fixes: types: change the type guard on isCancel (#5595)
  - 1.12.0 Features: adapter: surface low‑level network error details; attach original error via cause (#6982)
  - 1.12.0 Features: fetch: add fetch, Request, Response env config variables for the adapter; (#7003)
  - 1.12.0 Features: support reviver on JSON.parse (#5926) , closes #5924
  - 1.12.0 Features: types: extend AxiosResponse interface to include custom headers type (#6782)
- **Release notes in range**: [v1.12.0](https://github.com/axios/axios/releases/tag/v1.12.0)
- **Changed code files**
  - `lib/adapters/fetch.js` (modified, 335 lines)
  - `lib/helpers/estimateDataURLDecodedBytes.js` (added, 74 lines)
  - `lib/helpers/resolveConfig.js` (modified, 22 lines)
  - `lib/adapters/xhr.js` (modified, 19 lines)
  - `lib/adapters/http.js` (modified, 18 lines)
  - `lib/core/AxiosError.js` (modified, 13 lines)
  - `lib/adapters/adapters.js` (modified, 10 lines)
  - `lib/utils.js` (modified, 10 lines)
  - `lib/helpers/buildURL.js` (modified, 4 lines)
  - `lib/core/dispatchRequest.js` (modified, 2 lines)
  - … +2
- Other changed files: types 2, bundle 6, docs 1, other 6
- **package.json changes**
  - `exports["./dist/browser/axios.cjs"]`: - → `"./dist/browser/axios.cjs"`
  - `exports["./dist/node/axios.cjs"]`: - → `"./dist/node/axios.cjs"`

</details>

| Area | Verdict signals | What was collected |
|---|---|---|
| 📦 What changed | not used for the verdict directly (see the LLM interpretation) | 29 files changed (1 added, 0 removed), code 12, bundle 6, types 2, docs 1, other 6, API `axios` import: 25 changes, API `axios` require: 23 changes, 2 package.json changes, diff excerpts 25,142 chars collected (15 files), 15 diff excerpts given to the LLM (2 in part), 12 changes in the LLM summary |
| 🛡️ Known issues | 🔴 1 new vulnerabilities, 🟡 31 remaining vulnerabilities | 33 OSV ids (10 with details), 1 resolved, 22 of 22 later versions looked up, lowest without a match `1.20.0`, 10 upstream issue candidates (unconfirmed), 1 release note in range, not deprecated |
| 🎯 Our code | 🟡 used `AxiosError` changed, 🟡 used `default` changed | 1 reference (1 file), 1 use a changed declaration |

### What to check

- The declaration of `AxiosError` changed (import): `cause` changed (`cause?: Error;` → `cause?: unknown;`), `event` added (`event?: BrowserProgressEvent;`). Used at `src/client.ts:1`. Check type checking and the behavior of that path.
- The declaration of `default` changed (require): `…number; type MaxDownloadRate = number; type BrowserProgressEvent = any; interface AxiosProgressEven…` → `…number; type MaxDownloadRate = number; interface AxiosProgressEvent { loaded: number; total?: numbe…`. Used at `src/client.ts:1`. Check type checking and the behavior of that path.
- `default` is declared the same, but types it references (AxiosError, AxiosRequestConfig, AxiosResponse and 3 more) changed (import). Used at `src/client.ts:1`. Check the parts that use those types.
- `AxiosError` is declared the same, but types it references (AxiosError, BrowserProgressEvent, axios.AxiosResponse) changed (require). Used at `src/client.ts:1`. Check the parts that use those types.
- New vulnerability [GHSA-4hqw-qxg8-jxx2](https://osv.dev/vulnerability/GHSA-4hqw-qxg8-jxx2) (MODERATE): Axios: Fetch Adapter Header Injection via Inherited FormData getHeaders. Check whether our usage meets its conditions.
- 31 vulnerabilities (HIGH 3, MODERATE 5, unknown 23) remain in this version; this change does not resolve them.
- Of the 22 later stable versions looked up, the lowest with no OSV match is `1.20.0`. Compatibility was not checked; retarget to it and analyze again.

### Verdict floor

- the declaration of `AxiosError`, which we use, changed
- the declaration of `default`, which we use, changed
- introduces GHSA-4hqw-qxg8-jxx2
- still affected by GHSA-35jp-ww65-95wh, GHSA-3g43-6gmg-66jw, GHSA-3p68-rc4w-qgx5, GHSA-3w6x-2g7m-8v23, GHSA-42h9-826w-cgv3 +26

### Collected facts

**Evidence collection**: tarball collected, file diff collected, API collected, usage collected, vulnerabilities collected, registry collected, releases collected, issues collected

- **Public API changes** (`axios`, import, bundled)
  - ⚠️ `AxiosError` changed \[cause changed, event added\]
  - ⚠️ `default` changed (via AxiosError, AxiosRequestConfig, AxiosResponse, BrowserProgressEvent, CanceledError, isCancel)
  - `Axios` changed (via AxiosRequestConfig, AxiosResponse, AxiosResponse.H, Key)
  - `AxiosAdapter` changed (via AxiosRequestConfig, AxiosResponse, AxiosResponse.H)
  - `AxiosDefaults` changed (via AxiosRequestConfig)
  - `AxiosInstance` changed (via AxiosRequestConfig, AxiosResponse, AxiosResponse.H, RawAxiosHeaders)
  - `AxiosInterceptorManager` changed (via AxiosRequestConfig, AxiosResponse, AxiosResponse.H)
  - `AxiosInterceptorOptions` changed (via AxiosRequestConfig)
  - `AxiosPromise` changed (via AxiosRequestConfig, AxiosResponse, AxiosResponse.H)
  - `AxiosRequestConfig` changed \[env changed, parseReviver added\]
  - … +15
- **Public API changes** (`axios`, require, bundled)
  - ⚠️ `AxiosError` changed (via AxiosError, BrowserProgressEvent, axios.AxiosResponse)
  - ⚠️ `default` changed
  - `AxiosAdapter` changed (via axios.AxiosRequestConfig, axios.AxiosResponse, axios.AxiosResponse.H)
  - `AxiosAdapterConfig` changed (via axios.AxiosRequestConfig, axios.AxiosResponse)
  - `AxiosDefaults` changed (via BrowserProgressEvent, axios.AxiosRequestConfig, axios.BrowserProgressEvent)
  - `AxiosInstance` changed (via RawAxiosHeaders, axios.AxiosRequestConfig, axios.AxiosResponse, axios.AxiosResponse.H)
  - `AxiosInterceptorManager` changed (via axios.AxiosRequestConfig, axios.AxiosResponse, axios.AxiosResponse.H)
  - `AxiosInterceptorOptions` changed (via axios.AxiosRequestConfig)
  - `AxiosProgressEvent` changed (via BrowserProgressEvent, axios.BrowserProgressEvent)
  - `AxiosPromise` changed (via axios.AxiosRequestConfig, axios.AxiosResponse, axios.AxiosResponse.H)
  - … +13
- **1 reference**
  - `src/client.ts:1` `axios`
- **Vulnerability severity**

  | Group | CRITICAL | HIGH | MODERATE | LOW | Unknown |
  |---|---|---|---|---|---|
  | introduced | 0 | 0 | 1 | 0 | 0 |
  | remaining | 0 | 3 | 5 | 0 | 23 |
  | resolved | 0 | 1 | 0 | 0 | 0 |

  Counted by OSV id. Details were fetched for 10 of 33, so the rest have unknown severity.

- **Vulnerabilities introduced by this change**
  - [GHSA-4hqw-qxg8-jxx2](https://osv.dev/vulnerability/GHSA-4hqw-qxg8-jxx2) (MODERATE): Axios: Fetch Adapter Header Injection via Inherited FormData getHeaders
- **Vulnerabilities still present**
  - [GHSA-35jp-ww65-95wh](https://osv.dev/vulnerability/GHSA-35jp-ww65-95wh) (HIGH): axios Vulnerable to Full Man-in-the-Middle via Prototype Pollution Gadget in \`config.proxy\`
  - [GHSA-3g43-6gmg-66jw](https://osv.dev/vulnerability/GHSA-3g43-6gmg-66jw) (HIGH): axios Vulnerable to Credential Theft and Response Hijacking via Prototype Pollution Gadget in Config Merge
  - [GHSA-3p68-rc4w-qgx5](https://osv.dev/vulnerability/GHSA-3p68-rc4w-qgx5) (MODERATE): Axios has a NO\_PROXY Hostname Normalization Bypass that Leads to SSRF
  - [GHSA-3w6x-2g7m-8v23](https://osv.dev/vulnerability/GHSA-3w6x-2g7m-8v23) (MODERATE): Axios: Invisible JSON Response Tampering via Prototype Pollution Gadget in \`parseReviver\`
  - [GHSA-42h9-826w-cgv3](https://osv.dev/vulnerability/GHSA-42h9-826w-cgv3) (MODERATE): Axios: Excessive recursion in formDataToJSON can cause denial of service
  - [GHSA-43fc-jf86-j433](https://osv.dev/vulnerability/GHSA-43fc-jf86-j433) (HIGH): Axios is Vulnerable to Denial of Service via \_\_proto\_\_ Key in mergeConfig
  - [GHSA-445q-vr5w-6q77](https://osv.dev/vulnerability/GHSA-445q-vr5w-6q77) (MODERATE): Axios: CRLF Injection in multipart/form-data body via unsanitized blob.type in formDataToStream
  - [GHSA-5c9x-8gcm-mpgx](https://osv.dev/vulnerability/GHSA-5c9x-8gcm-mpgx) (MODERATE): Axios' HTTP adapter-streamed uploads bypass maxBodyLength when maxRedirects: 0
  - [GHSA-62hf-57xw-28j9](https://osv.dev/vulnerability/GHSA-62hf-57xw-28j9)
  - [GHSA-6chq-wfr3-2hj9](https://osv.dev/vulnerability/GHSA-6chq-wfr3-2hj9)
  - … +21
- **Vulnerabilities this change moves out of**
  - [GHSA-4hjh-wcwx-xvwj](https://osv.dev/vulnerability/GHSA-4hjh-wcwx-xvwj) (HIGH): Axios is vulnerable to DoS attack through lack of data size check
- Target version published 441 days ago
- **Later versions (first 10 of 22)**: `1.12.1`, `1.12.2`, `1.13.0`, `1.13.1`, `1.13.2`, `1.13.3`, `1.13.4`, `1.13.5`, `1.13.6`, `1.14.0`
- **OSV matches per later version**: `1.12.1` 32, `1.12.2` 32, `1.13.0` 36, `1.13.1` 36, `1.13.2` 35, `1.13.3` 35, `1.13.4` 35, `1.13.5` 34, `1.13.6` 34, `1.14.0` 34, `1.15.0` 36, `1.15.1` 27, `1.15.2` 28, `1.16.0` 20, `1.16.1` 21, `1.17.0` 22, `1.18.0` 12, `1.18.1` 12, `1.19.0` 12, `1.20.0` 0, `1.21.0` 0, `1.21.1` 0
- **Release notes in range**: [v1.12.0](https://github.com/axios/axios/releases/tag/v1.12.0)
- **Related issue candidates**
  - [#7205 AxiosError circular reference when stringifying since v1.12.0](https://github.com/axios/axios/issues/7205) (closed)
  - [#7054 Axios fetch adapter: Missing boundary when Content-Type is set manually with FormData](https://github.com/axios/axios/issues/7054) (closed)
  - [#7059 Version 1.12.0 made a breaking type change by no longer guaranteeing by relaxing \`AxiosError.cause?\` from \`Error\` to \`unknown\`](https://github.com/axios/axios/issues/7059) (closed)
  - [#7016 Axios 1.12.0 - typescript build issues](https://github.com/axios/axios/issues/7016) (closed)
  - [#7018 Custom headers in interceptors.use for 1.12.0 version](https://github.com/axios/axios/issues/7018) (closed)
  - [#7015 Axios 1.12.0's fetch adapter breaks compatibility with MSW](https://github.com/axios/axios/issues/7015) (closed)
  - [#7014 Cannot find DOM symbols when using Node](https://github.com/axios/axios/issues/7014) (closed)
  - [#7023 Does CVE-2025-58754(Axios DoS via data: URL) affect the 0.x.x versions?](https://github.com/axios/axios/issues/7023) (closed)
  - [#7012 Snyk: Allocation of Resources Without Limits or Throttling](https://github.com/axios/axios/issues/7012) (closed)
  - [#10604 axios@1.14.1 and axios@0.30.4 are compromised](https://github.com/axios/axios/issues/10604) (closed)
- diff excerpts 25,142 chars collected, 0 files omitted, 15 files given to the LLM (prompt budget)

### LLM interpretation

#### Known issues

- [#7059 Version 1.12.0 made a breaking type change by no longer guaranteeing by relaxing \`AxiosError.cause?\` from \`Error\` to \`unknown\`](https://github.com/axios/axios/issues/7059): Directly about the \`cause\` type relaxation from Error to unknown (AxiosError). Any TypeScript access to \`error.cause\` as an Error needs narrowing after the bump. Closed, so likely treated as intended.
- [#7205 AxiosError circular reference when stringifying since v1.12.0](https://github.com/axios/axios/issues/7205): Reports a circular reference when stringifying AxiosError since 1.12.0, which lines up with the AxiosError.from rework in lib/core/AxiosError.js. Relevant if errors are logged or serialized. The body is empty in the evidence, so the trigger is unconfirmed.
- [#7016 Axios 1.12.0 - typescript build issues](https://github.com/axios/axios/issues/7016): Reports TypeScript build failures on 1.12.0 with no details in the evidence. Possibly related to the type changes in index.d.ts and index.d.cts, but that link is a guess.
- [#7054 Axios fetch adapter: Missing boundary when Content-Type is set manually with FormData](https://github.com/axios/axios/issues/7054): Fetch adapter FormData losing the multipart boundary when Content-Type is set manually. Relevant only if FormData is sent through the fetch adapter. Candidate tied to the FormData rework in lib/helpers/resolveConfig.js.
- [#7018 Custom headers in interceptors.use for 1.12.0 version](https://github.com/axios/axios/issues/7018): Custom headers in interceptors on 1.12.0. The body is empty, so any connection to the AxiosResponse header typing in index.d.ts is unverified.

#### Impact on our code

- `src/client.ts:1`: src/client.ts:1 builds an instance with axios.create and checks \`error instanceof AxiosError\`, a class whose types changed (AxiosError). The shown lines stop at the instanceof check, so it is unverified whether the catch body uses \`error.cause\` as an Error (now a compile error, #7059), compares \`error.code\` (which may now hold low-level codes like ECONNREFUSED, lib/core/AxiosError.js) or serializes the error (\`cause\` is no longer enumerable, #7205). If load() passes params containing brackets, the query string changes (lib/helpers/buildURL.js).

#### Recommendation

Do not treat 1.12.0 as the end state. It fixes GHSA-4hjh-wcwx-xvwj but introduces GHSA-4hqw-qxg8-jxx2 and leaves 31 advisories open, including the HIGH GHSA-35jp-ww65-95wh and GHSA-3g43-6gmg-66jw (OSV: 1.20.0 still shows 32 matches at 1.12.1). OSV: 1.20.0 lists 1.20.0 as the lowest later version with zero OSV matches. Treat it as a retarget candidate only: later release notes in the evidence are empty, so neither its changes nor its compatibility are verified. Whatever version lands, run tsc to catch \`cause\` typing at src/client.ts:1. Then review the src/client.ts:1 catch body for assumptions about \`cod…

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

<sub>bumplens, model: claude, package-lock.json, 1673fb0..70b67b0, analyzed 2026-11-27 02:20 UTC</sub>
