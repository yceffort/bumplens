<!-- markdownlint-disable MD033 MD041 -->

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

The rest of this page is the pull request comment bumplens posts, unchanged.

---

<!-- bumplens -->
## bumplens dependency change analysis

| Package | Version | Type | Verdict | Evidence |
|---|---|---|---|---|
| `axios` | 1.11.0 → 1.12.0 | direct, minor | 🔴 risky | ok |

<details><summary><b>axios</b> 1.11.0 → 1.12.0: 🔴 risky. Upgrading axios to 1.12.0 is likely to break our error handler, because AxiosError.cause is now typed unknown and JSON.stringify on an AxiosError can throw on a circular structure. The target also introduces one advisory and leaves many HIGH advisories unfixed.</summary>

**Evidence status**: tarball ok, file diff ok, API ok, usage ok, vulnerabilities ok, registry ok, releases ok, issues ok

### Verdict floor

- the declaration of `AxiosError`, which we use, changed
- the declaration of `default`, which we use, changed
- introduces GHSA-4hqw-qxg8-jxx2
- still affected by GHSA-35jp-ww65-95wh, GHSA-3g43-6gmg-66jw, GHSA-3p68-rc4w-qgx5, GHSA-3w6x-2g7m-8v23, GHSA-42h9-826w-cgv3 +26

### Collected facts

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
- **1 usage sites**
  - `src/client.ts:1` `axios`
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
- Target version published 440 days ago
- **Later versions**: `1.12.1`, `1.12.2`, `1.13.0`, `1.13.1`, `1.13.2`, `1.13.3`, `1.13.4`, `1.13.5`, `1.13.6`, `1.14.0`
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
- diff excerpts 53,423 chars, 4 files omitted

### LLM interpretation

#### Changes

- AxiosError.cause was relaxed from Error to unknown, and a new optional event property typed BrowserProgressEvent was added (AxiosError). This changes the types reachable through the default export (default, default) and the require-condition AxiosError (AxiosError).
- The require-condition type entry no longer exports BrowserProgressEvent (BrowserProgressEvent). We do not use it.
- Fixes the HIGH data: URL DoS caused by a missing size check (GHSA-4hjh-wcwx-xvwj). Release notes also list a fetch adapter Content-Type fix for Node FormData (v1.12.0).
- package.json exports gains two new CJS subpath entries for the browser and node builds.
- Introduces a MODERATE fetch adapter header injection advisory involving inherited FormData getHeaders (GHSA-4hqw-qxg8-jxx2).
- The target is 440 days old, and 22 later versions exist through 1.21.1. 31 advisories still affect 1.12.0 (GHSA-35jp-ww65-95wh to GHSA-xx6v-rp6x-q39c), including several HIGH prototype pollution gadgets.

#### Known issues

- [#7059 Version 1.12.0 made a breaking type change by no longer guaranteeing by relaxing \`AxiosError.cause?\` from \`Error\` to \`unknown\`](https://github.com/axios/axios/issues/7059): Confirms that the cause type change from Error to unknown is a breaking type change. Our code reads error.cause?.message, which will not compile when cause is unknown.
- [#7205 AxiosError circular reference when stringifying since v1.12.0](https://github.com/axios/axios/issues/7205): Reports that AxiosError contains circular references since 1.12.0, so JSON.stringify fails with 'Converting circular structure to JSON'. Our catch block stringifies the error, so it would throw a TypeError there. The original error would be masked, and our intended rethrow would not run. v1.18.1 (1.18.1) mentions safer AxiosError serialisation. It is not confirmed that this is the fix.
- [#7016 Axios 1.12.0 - typescript build issues](https://github.com/axios/axios/issues/7016): TypeScript build errors such as missing RequestInfo when upgrading from 1.11.0 to 1.12.0. This can hit us if our tsconfig does not include the DOM lib. v1.12.1 (1.12.1) fixed env config types, which may be related but is unconfirmed.
- [#7014 Cannot find DOM symbols when using Node](https://github.com/axios/axios/issues/7014): Same class of problem as #7016. RequestInfo and BodyInit cannot be found in Node-only TypeScript setups after moving to 1.12.0.
- [#7015 Axios 1.12.0's fetch adapter breaks compatibility with MSW](https://github.com/axios/axios/issues/7015): The 1.12.0 fetch adapter stops MSW interception, and v1.12.2 (1.12.2) reports a fix. This matters only if our tests use MSW with the fetch adapter, which the usage evidence does not show.
- [GHSA-4hqw-qxg8-jxx2](https://osv.dev/vulnerability/GHSA-4hqw-qxg8-jxx2): New MODERATE advisory introduced by this version in the fetch adapter with FormData. src/client.ts:1 does not show fetch adapter or FormData usage, but the advisory is newly introduced.
- [GHSA-3g43-6gmg-66jw](https://osv.dev/vulnerability/GHSA-3g43-6gmg-66jw): HIGH advisory: credential theft and response hijacking through a prototype pollution gadget in config merge. It remains unfixed in 1.12.0 and is relevant to any axios.create based client.
- [GHSA-35jp-ww65-95wh](https://osv.dev/vulnerability/GHSA-35jp-ww65-95wh): HIGH advisory: full man-in-the-middle through a prototype pollution gadget in config.proxy. It remains unfixed in 1.12.0.
- [GHSA-43fc-jf86-j433](https://osv.dev/vulnerability/GHSA-43fc-jf86-j433): HIGH advisory: DoS through a \_\_proto\_\_ key in mergeConfig. It remains unfixed in 1.12.0. v1.13.5 (1.13.5) reports a fix for this class of issue.
- [#10604 axios@1.14.1 and axios@0.30.4 are compromised](https://github.com/axios/axios/issues/10604): axios 1.14.1 was a compromised, malicious release. It is absent from the laterVersions list, but any move to a newer version should confirm the lockfile never resolves to it.

#### Impact on our code

- `src/client.ts:1`: Line 11 uses error.cause?.message. With cause typed unknown (AxiosError, #7059), tsc will reject the property access and the build will fail. The evidence does not show that later versions restored the Error type.
- `src/client.ts:1`: Line 10 calls JSON.stringify(error) on an AxiosError. Per #7205, this can throw on the circular structure at runtime, so the catch block fails before rethrowing the intended error.
- `src/client.ts:1`: Line 3 builds the client with axios.create. No evidence shows a behavior change here, but the config merge and proxy prototype pollution advisories (GHSA-35jp-ww65-95wh, GHSA-3g43-6gmg-66jw, GHSA-43fc-jf86-j433) still apply at this version.

#### Recommendation

Do not merge 1.12.0 as is. Target the latest release (1.21.1), confirm against OSV that the remaining advisories (GHSA-35jp-ww65-95wh to GHSA-xx6v-rp6x-q39c) and GHSA-4hqw-qxg8-jxx2 are resolved there, and verify the lockfile does not resolve to the compromised 1.14.1 (#10604). In src/client.ts:1, narrow the cause before reading it, for example error.cause instanceof Error ? error.cause.message : String(error.cause). Also replace JSON.stringify(error) with logging of selected fields such as message, code and status. Then run tsc and the test suite on the cho…

</details>

<sub>bumplens, model: claude, package-lock.json, 1673fb0..70b67b0</sub>
