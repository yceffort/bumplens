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
> **Some changes are risky and need a look before merging.** Analyzed 1: 🔴 risky 1. Vulnerabilities overall: 1 resolved, 1 introduced, 31 remaining.
>
> - `axios` 1.11.0 → 1.12.0, 🔴 risky: introduces GHSA-4hqw-qxg8-jxx2 and 3 more (deterministic rule). Security change: 1 resolved, 1 introduced, 31 remaining. Lowest later version with no OSV match: `1.20.0` (22 of 22 later stable versions looked up, compatibility not checked).
>
> How verdicts are made is explained in "How to read this report" at the end.

| Package | Version | Type | Verdict | Reason | Evidence |
|---|---|---|---|---|---|
| `axios` | 1.11.0 → 1.12.0 | direct, minor | 🔴 risky | 1 new vulnerabilities and 3 more | all collected |

<details><summary><b>axios</b> 1.11.0 → 1.12.0: 🔴 risky, 1 new vulnerabilities and 3 more</summary>

| Area | Verdict signals | What was collected |
|---|---|---|
| 📦 What changed | not used for the verdict directly (see the LLM interpretation) | 29 files changed (1 added, 0 removed), API `axios` import: 25 changes, API `axios` require: 23 changes, 2 package.json changes, diff excerpts 53,423 chars (16 files, 0 given to the LLM) |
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

- **package.json changes**
  - `exports["./dist/browser/axios.cjs"]`: - → `"./dist/browser/axios.cjs"`
  - `exports["./dist/node/axios.cjs"]`: - → `"./dist/node/axios.cjs"`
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
- diff excerpts 53,423 chars collected, 4 files omitted, 0 files given to the LLM (prompt budget)

### LLM interpretation

**In one line**: Upgrading axios to 1.12.0 likely breaks our TypeScript build because AxiosError.cause widened from Error to unknown, and the target keeps 31 known advisories and introduces one new one.

#### Changes

- AxiosError.cause type changed from Error to unknown, and a new optional event property (BrowserProgressEvent) was added (AxiosError); the default export changed through these types (default, default).
- BrowserProgressEvent was removed from the require-condition type namespace (BrowserProgressEvent); we do not use it.
- Package exports gained explicit browser and node CJS entry points.
- Release notes list fetch adapter fixes (correct Content-Type for Node FormData), a Node-side enforcement fix and build artifact changes (v1.12.0).
- Fixes the HIGH severity data URL decoding DoS through a new decoded size estimate (GHSA-4hjh-wcwx-xvwj).

#### Known issues

- [#7059 Version 1.12.0 made a breaking type change by no longer guaranteeing by relaxing \`AxiosError.cause?\` from \`Error\` to \`unknown\`](https://github.com/axios/axios/issues/7059): Reports the AxiosError.cause relaxation from Error to unknown as a breaking type change; our code reads error.cause?.message directly.
- [#7205 AxiosError circular reference when stringifying since v1.12.0](https://github.com/axios/axios/issues/7205): Candidate report that AxiosError objects contain circular references since 1.12.0 and JSON.stringify throws; our error handler calls JSON.stringify(error). v1.18.1 later mentions safer AxiosError serialisation, which suggests a later fix but does not confirm one.
- [#7016 Axios 1.12.0 - typescript build issues](https://github.com/axios/axios/issues/7016): Candidate report of TypeScript build errors (RequestInfo not found) after 1.11.0 to 1.12.0; this would hit us if our tsconfig does not include DOM lib types. v1.12.1 mentions a types fix in 1.12.1.
- [#7014 Cannot find DOM symbols when using Node](https://github.com/axios/axios/issues/7014): Same class of problem as #7016: RequestInfo and BodyInit missing when compiling for Node.
- [GHSA-4hqw-qxg8-jxx2](https://osv.dev/vulnerability/GHSA-4hqw-qxg8-jxx2): Introduced by this version: moderate fetch adapter header injection via inherited FormData getHeaders.
- [GHSA-35jp-ww65-95wh](https://osv.dev/vulnerability/GHSA-35jp-ww65-95wh): One of 31 advisories still present at 1.12.0 (GHSA-35jp-ww65-95wh to GHSA-xx6v-rp6x-q39c), including HIGH prototype pollution gadgets (GHSA-35jp-ww65-95wh, GHSA-3g43-6gmg-66jw) and a HIGH mergeConfig DoS (GHSA-43fc-jf86-j433).

#### Impact on our code

- `src/client.ts:1`: Line 11 accesses error.cause?.message; with cause typed as unknown (AxiosError), TypeScript will reject this access, so the build is likely to fail until cause is narrowed (for example with an instanceof Error check).
- `src/client.ts:1`: Line 10 calls JSON.stringify(error) on an AxiosError; if the circular reference candidate in #7205 applies, this logging line would throw inside the catch path and mask the original error.
- `src/client.ts:1`: axios.create on line 3 is not shown to be affected by any evidence beyond the general default export type change (default).

#### Recommendation

Do not merge 1.12.0 as is. Retarget to 1.20.0 or later, which is the lowest later version with zero OSV matches (a candidate only, not verified safe or compatible), and in the same change narrow error.cause before reading message and confirm JSON.stringify(error) does not throw (#7205) by running the type check and a test that exercises the error path.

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

<sub>bumplens, model: claude, package-lock.json, 1673fb0..70b67b0, analyzed 2026-11-26 23:27 UTC</sub>
