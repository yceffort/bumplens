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
> - `axios` 1.11.0 → 1.12.0, 🔴 risky: introduces GHSA-4hqw-qxg8-jxx2 and 3 more (deterministic rule). Security change: 1 resolved, 1 introduced, 31 remaining. Lowest later version with no OSV match: `1.20.0` (22 of 22 later stable versions looked up, compatibility not checked). Main changes: axios 1.12.0 rewrites AxiosError.from (non-enumerable cause, low-level error code copied in), widens the AxiosError.cau….
>
> How verdicts are made is explained in "How to read this report" at the end.

| Package | Version | Type | Main changes | Verdict | Reason | Evidence |
|---|---|---|---|---|---|---|
| `axios` | 1.11.0 → 1.12.0 | direct, minor | axios 1.12.0 rewrites AxiosError.from (non-enumerable cause, low-level error code copied in), widens the AxiosError.cau… | 🔴 risky | 1 new vulnerabilities and 3 more | all collected |

<details><summary><b>axios</b> 1.11.0 → 1.12.0: 🔴 risky, 1 new vulnerabilities and 3 more</summary>

### What changed (1.11.0 → 1.12.0)

**In one line**: axios 1.12.0 rewrites AxiosError.from (non-enumerable cause, low-level error code copied in), widens the AxiosError.cause type from Error to unknown, stops decoding '\[' and '\]' in query params, changes how Content-Type is set for Node FormData, and enforces maxContentLength on data: URLs.

#### ⚠️ May break existing code

- AxiosError.from: before, it passed the given code and error.message through unchanged and set cause as a normal enumerable property. Now, when no code is passed, it copies the original error's code (for example ECONNREFUSED). It sets cause with a non-enumerable defineProperty, and only when cause is not already set. It falls back to 'Error' when the message or name is missing. This applies to every error wrapped through AxiosError.from. error.code can now be filled where it used to be empty, an… _(behavior change)_ Evidence: `lib/core/AxiosError.js:89-106`, CHANGELOG.md 1.12.0
- AxiosError typings: cause was typed 'cause?: Error' and is now 'cause?: unknown' in both the ESM and CJS typings. A new 'event?: BrowserProgressEvent' member is added. TypeScript code that reads properties of error.cause, or assigns it to an Error-typed value without narrowing it first, will fail to compile. _(behavior change, an API our code uses)_ Evidence: `axios: AxiosError changed`, `index.d.ts:355-554`, `index.d.cts:16-474`
- Query param encoding: before, the buildURL encode helper turned %5B and %5D back into literal '\[' and '\]'. Now they stay percent-encoded. This applies to any request whose params keys or values contain brackets, so the generated request URL string changes. Exact URL matching, request signing, cache keys or HTTP mocks that expect literal brackets may no longer match. _(behavior change)_ Evidence: `lib/helpers/buildURL.js:16-22`, CHANGELOG.md 1.12.0
- FormData Content-Type outside standard browser environments (the resolveConfig helper, which the fetch adapter imports): before, any FormData got its existing Content-Type normalized, defaulting to multipart/form-data and removing duplicated semicolons for React Native. That branch is removed. Now only a FormData object with a getHeaders function (form-data package style) has its content-type and content-length copied from getHeaders(). Other FormData objects get no Content-Type adjustment. The… _(behavior change)_ Evidence: `lib/helpers/resolveConfig.js:10-43`, `lib/adapters/fetch.js:8-25` (partly seen), CHANGELOG.md 1.12.0, [GHSA-4hqw-qxg8-jxx2](https://osv.dev/vulnerability/GHSA-4hqw-qxg8-jxx2)
- Node http adapter, data: URLs: before, data: URLs were decoded with no size check. Now, when maxContentLength is set to a non-negative value, the decoded size is estimated without allocating the buffer. If it exceeds the cap, the request is rejected with ERR\_BAD\_RESPONSE ('maxContentLength size of N exceeded'). This only applies to data: URLs in Node with maxContentLength configured. It is the fix for GHSA-4hjh-wcwx-xvwj. _(bug fix)_ Evidence: `lib/adapters/http.js:25-256`, `lib/helpers/estimateDataURLDecodedBytes.js:1-73`, CHANGELOG.md 1.12.0, [GHSA-4hjh-wcwx-xvwj](https://osv.dev/vulnerability/GHSA-4hjh-wcwx-xvwj)
- XHR adapter network errors: before, onerror always rejected with the message 'Network Error'. Now it uses event.message when the event carries one, otherwise still 'Network Error', and attaches the event as error.event. This applies to browser requests that use the xhr adapter. Code that matches on the exact message string could see a different value. _(behavior change)_ Evidence: `lib/adapters/xhr.js:104-121`, CHANGELOG.md 1.12.0
- CJS typings: BrowserProgressEvent was declared inside the axios namespace and is now declared at module scope. The index.d.cts diff is shown in full (5 of 5 hunks), and it removes the type from the namespace without adding it back. CommonJS TypeScript code that names axios.BrowserProgressEvent would no longer resolve that type. _(behavior change, an API our code uses)_ Evidence: `index.d.cts:16-474`, `axios: AxiosError changed`

#### behavior change

- isCancel typing: the guard was 'value is Cancel' and is now the generic 'value is CanceledError&lt;T&gt;'. CanceledError also declares 'readonly name: "CanceledError"'. As a result, after isCancel the value is narrowed to an AxiosError subclass, which can change inferred types in cancel handling branches. The diff shows this only in the ESM typings; the CJS typings diff does not include it. Evidence: `index.d.ts:355-554`, CHANGELOG.md 1.12.0

#### new feature

- AxiosResponse typing: a third generic H (default {}) is added, and headers is now typed 'H &amp; RawAxiosResponseHeaders \| AxiosResponseHeaders' in both typings. Existing uses with one or two type arguments keep the default. Code with custom header typing is where differences could appear. Evidence: `index.d.ts:355-554`, `index.d.cts:16-474`, CHANGELOG.md 1.12.0
- Fetch adapter resolution: before, support for fetch, Request and Response was detected once from globals at module load. Now the fetch adapter is resolved per request through getFetch(config), getAdapter receives config, and the new config.env.fetch, env.Request and env.Response options let callers supply their own implementations. This only applies when the fetch adapter is selected. The fetch adapter diff is truncated (1 of 2 hunks shown), so the rest of its request path change is not visible. Evidence: `lib/adapters/fetch.js:8-25` (partly seen), `lib/adapters/adapters.js:1-57`, `lib/core/dispatchRequest.js:46-52`, `index.d.ts:355-554`, CHANGELOG.md 1.12.0
- Response JSON parsing: before, responses were parsed with JSON.parse(data). Now they are parsed with JSON.parse(data, this.parseReviver), and a new parseReviver config option is added. When the option is unset the reviver is undefined, so parsing is unchanged. The remaining advisory GHSA-3w6x-2g7m-8v23 concerns this option. Evidence: `lib/defaults/index.js:111-117`, `index.d.ts:355-554`, CHANGELOG.md 1.12.0, [GHSA-3w6x-2g7m-8v23](https://osv.dev/vulnerability/GHSA-3w6x-2g7m-8v23)
- Package exports: two subpath exports are added for the prebuilt browser and node CommonJS bundles. Existing import paths are not changed in the shown manifest diff. Evidence: `package.json exports["./dist/browser/axios.cjs"]`, `package.json exports["./dist/node/axios.cjs"]`, CHANGELOG.md 1.12.0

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

- [#7059 Version 1.12.0 made a breaking type change by no longer guaranteeing by relaxing \`AxiosError.cause?\` from \`Error\` to \`unknown\`](https://github.com/axios/axios/issues/7059): Reports the AxiosError.cause change from Error to unknown as a breaking type change. This directly affects code that narrows with instanceof AxiosError and then reads cause.
- [#7205 AxiosError circular reference when stringifying since v1.12.0](https://github.com/axios/axios/issues/7205): Reports a circular reference when stringifying AxiosError since 1.12.0. This matches the AxiosError.from rewrite and matters if errors are logged or serialized. It is a closed candidate, not a confirmed defect in this exact version.
- [#7016 Axios 1.12.0 - typescript build issues](https://github.com/axios/axios/issues/7016): Reports general TypeScript build issues on 1.12.0. It is a candidate. Running the type check is the way to confirm whether it affects us.
- [#7018 Custom headers in interceptors.use for 1.12.0 version](https://github.com/axios/axios/issues/7018): Concerns custom header typing in interceptors on 1.12.0, likely related to the new AxiosResponse header generic. Our shown usage has no interceptors.
- [#7054 Axios fetch adapter: Missing boundary when Content-Type is set manually with FormData](https://github.com/axios/axios/issues/7054): Concerns a missing multipart boundary when Content-Type is set manually with FormData on the fetch adapter. It is relevant only to FormData uploads, which our shown usage does not include.

#### Impact on our code

- `src/client.ts:1`: Line 9 narrows with 'error instanceof AxiosError'. If the catch body reads error.cause as an Error, it no longer type checks because cause is now unknown. At runtime, error.code may now carry low-level codes such as ECONNREFUSED, and cause no longer appears when the error is spread, logged as JSON or serialized. axios.create with only baseURL is not affected by the shown changes. If load(path) passes params containing '\[' or '\]', the request URL changes. The snippet does not show the request ca…

#### Recommendation

Do not merge 1.12.0 without review. It still carries 31 known advisories (GHSA-35jp-ww65-95wh to GHSA-42h9-826w-cgv3 among them) and introduces GHSA-4hqw-qxg8-jxx2. Consider retargeting to 1.20.0, the lowest later version with zero OSV matches (OSV: 1.20.0). Its compatibility is unverified, because the later release notes in the evidence are empty. Whichever version you target, first run the TypeScript build to catch any use of AxiosError.cause. Then review the catch block at src/client.ts:1 for reliance on error.code, the exact error message or a serialized cause.…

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

<sub>bumplens, model: claude, package-lock.json, 1673fb0..70b67b0, analyzed 2026-11-27 02:02 UTC</sub>
