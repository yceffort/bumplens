# bumplens

[한국어](README.ko.md)

bumplens reviews pull requests that change npm dependency versions. For every bumped package it compares the two published tarballs, collects known issues for the version range, finds where your code uses the package, and posts one pull request comment with a verdict: safe, review, or risky.

It is built for the moment a security advisory lands and you need to decide quickly whether the patched version is safe to merge. bumplens does not pick target versions; Renovate, Dependabot or a person does that.

See the example reports for [axios 1.16.0 to 1.21.1 (latest)](docs/example-report.en.md) (what behaves differently in an upgrade that resolves 20 vulnerabilities, with an import diagram as two files use changed exports; the same as the example below) and for [fastify 5.12.4 to 5.12.8 (latest)](docs/example-report-fastify.en.md) (moving from a version with two recent advisories to the latest, and the behavior changes that come with the security fixes).

## Usage

1. **On pull requests (GitHub Action).** Add the workflow under [GitHub Action](#github-action) as `.github/workflows/bumplens.yml` and give it an LLM (see [LLM backends](#llm-backends)): an OpenAI-compatible endpoint with `llm-base-url`, `llm-model` and the key as the `llm-api-key` secret, or a command with `llm-command`. Every pull request from the same repository that changes dependencies in `pnpm-lock.yaml` or `package-lock.json` then gets one comment, updated in place on each push; once it exists, it is updated even after the changes are reverted. Pull requests from forks are skipped (they get no secrets), and ones that never change a dependency get no comment.
2. **Reading the comment.** The table gives each package's verdict and its main changes in a line, and the open "what changed" list below it names the changes (five per package at most when the comment is at its size limit), grouped as may break existing code, behavior changes, new features, fixes and internal changes. The folded details per package hold each change's behavior before and after, when it applies and its evidence, then what to check in your code. See [Reading the comment](#reading-the-comment).
3. **On your machine (CLI).** Clone this repository next to your project, as `../bumplens` in the commands below; `dist/` is committed, so nothing needs installing. In your project, compare the lockfile with a base branch, or look at one package without a lockfile:

   ```sh
   node ../bumplens/dist/cli.js analyze --base origin/main \
     --llm-command "claude -p --tools '' --strict-mcp-config" --language en
   node ../bumplens/dist/cli.js pkg axios 1.16.0 1.21.1 --language en
   ```

   All options are under [CLI](#cli). Without an LLM, bumplens still reports the deterministic verdict and the collected changes (changelog entries, release notes, changed files).

<!-- example:start -->

## Example: axios 1.16.0 to 1.21.1

The comment bumplens leaves on a pull request that bumps axios from 1.16.0 to 1.21.1 in a pnpm 12 repository, where `src/client.ts` and `src/retry.ts` use axios. It queried the real npm registry, OSV and GitHub, with `claude -p --tools "" --strict-mcp-config` as the LLM. It ran from the CLI, so usage sites are plain paths; in the GitHub Action they link to the line in the analyzed commit. Package details are folded, as in the comment.

<!-- markdownlint-disable MD024 MD033 -->

### bumplens dependency change analysis

> [!WARNING]
> **Some changes have items a person should review.** Analyzed 1: 🟡 review 1. 4 changes not analyzed.
>
> - `axios` 1.16.0 → 1.21.1, 🟡 review: the declaration of `AxiosError`, which we use, changed and 3 more (deterministic rule). Security change: 20 resolved, 0 introduced, 0 remaining. Main changes: header defaults: plain maps only, FormData depth max 100, cause non-enumerable.
>
> How verdicts are made is explained in "How to read this report" at the end.

| Package | Version | Type | Main changes | Verdict | Reason | Evidence |
|---|---|---|---|---|---|---|
| `axios` | 1.16.0 → 1.21.1 | direct, minor | header defaults: plain maps only, FormData depth max 100, cause non-enumerable | 🟡 review | used `AxiosError` changed and 3 more | all collected |

4 changes not analyzed:

- Added with the `axios` 1.16.0 → 1.21.1 upgrade: `https-proxy-agent` 5.0.1, and below them `agent-base` 6.0.2, `debug` 4.4.3, `ms` 2.1.3

#### `axios` 1.16.0 → 1.21.1

**Verdict**: 🟡 review. It can go in once the project type check passes on 1.21.1 and, where proxy variables are set, a staging request through `api` still routes and verifies TLS.

##### Before merging, check

1. **Type-check uses of the `api.get(path)` result**: In src/client.ts:7, `api.get(path)` has no type argument, so its response type now goes through the new default marker types (create, default, CHANGELOG.md 1.21.0). src/client.ts:1 and src/retry.ts:1 narrow to an `AxiosError` that has a new `P` parameter. The evidence does not show what untyped `data` resolves to, so reads that compiled on 1.16.0 may now fail. Run the project type check (for example `tsc --noEmit`) after installing 1.21.1. Evidence: `src/client.ts:7`, `src/client.ts:1`, `src/retry.ts:1`, `axios: create changed`, `axios: default changed`, CHANGELOG.md 1.21.0, `axios: AxiosError changed`
2. **Check proxy env vars where `api` runs**: src/client.ts:3 creates `api` with only `baseURL`. If it runs in Node, any `HTTP_PROXY`, `HTTPS_PROXY` or `NO_PROXY` set in the deployment applies to it. CIDR `NO_PROXY` entries and `0.0.0.0` now bypass the proxy (lib/helpers/shouldBypassProxy.js, GHSA-44g4-m2mj-wpvx), and CONNECT tunnels now apply `https.globalAgent` TLS options (CHANGELOG.md 1.21.0). If any of these are set, send a staging request through `api` and confirm it routes and passes TLS as before. Evidence: `src/client.ts:3`, `lib/helpers/shouldBypassProxy.js:1-15` (partly seen), [GHSA-44g4-m2mj-wpvx](https://osv.dev/vulnerability/GHSA-44g4-m2mj-wpvx), CHANGELOG.md 1.21.0
3. **Compare the `JSON.stringify(error)` log in `load`**: src/client.ts:1 logs `JSON.stringify(error)` for each `AxiosError`. Since 1.18.1 `cause` is non-enumerable (v1.18.1), and since 1.21.0 wrapped stacks are appended under `Caused by:` (CHANGELOG.md 1.21.0), so the logged fields or stack text may change. The next line, `error.cause?.message`, still reads the property. Trigger a failed request on 1.21.1 and check any log parser or alert that reads this output. Evidence: `src/client.ts:1`, [v1.18.1](https://github.com/axios/axios/releases/tag/v1.18.1), CHANGELOG.md 1.21.0

##### What changed

- **⚠️ May break existing code**
  - header defaults: custom class instances no longer count as defaults _(not in the usage shown)_
  - `formDataToJSON`: fields nested over 100 levels now throw _(not in the usage shown)_
  - `baseURL` joining: all trailing slashes now stripped, not just two _(not in the usage shown)_
- **behavior change**
  - `AxiosError#cause`: now non-enumerable, stacks gain `Caused by:` _(applies to our code: `src/client.ts:1`, per the release notes)_
  - `params`: circular objects now reject with `ERR_BAD_OPTION_VALUE` _(not in the usage shown)_
- **new feature**
  - types: new `P` generic, response defaults go through a marker type _(applies to our code: `src/client.ts:7`)_
  - Node `http` adapter: `zstd` responses can now be decompressed
  - `HttpStatusCode` 413: `ContentTooLarge` added, old name deprecated _(not in the usage shown)_
  - responses: new `duration` field timed around the adapter
- **bug fix**
  - `NO_PROXY`: CIDR ranges and `0.0.0.0` now bypass the proxy
  - HTTPS through a proxy: tunnels now apply `httpsAgent` TLS options _(per the release notes)_
- **internal change**
  - deps: `https-proxy-agent` added, `follow-redirects` floor raised

<details><summary><b>axios</b> 1.16.0 → 1.21.1: 🟡 review, used <code>AxiosError</code> changed and 3 more</summary>

#### Changes in detail (1.16.0 → 1.21.1)

##### ⚠️ May break existing code

- **header defaults: custom class instances no longer count as defaults**: Before, header defaults under `common` or a method key could be custom class instances; the 1.21.0 notes list this change as breaking. Now only plain objects, null-prototype maps and compatible `AxiosHeaders` instances are treated as common or method-specific defaults, and others must be converted to plain maps. Method keys now come from `methodList`, which adds `options`, `purge`, `link` and `unlink`, and a literal header such as `Link` is preserved. _(behavior change, not in the usage shown)_ Evidence: CHANGELOG.md 1.21.0, `lib/defaults/index.js:172-176` (partly seen), `lib/core/methodList.js:1-17`, `src/client.ts:3`, `src/client.ts:7`
- **`formDataToJSON`: fields nested over 100 levels now throw**: Before, `formDataToJSON` recursed with no depth limit, which GHSA-42h9-826w-cgv3 reports as a denial of service. Now a field nested deeper than 100 levels throws an `AxiosError` with `ERR_FORM_DATA_DEPTH_EXCEEDED`. This applies when axios converts `FormData` to JSON. `toFormData` defines the same default of 100, but the lines that enforce it there are not shown. _(behavior change, not in the usage shown)_ Evidence: `lib/helpers/formDataToJSON.js:2-18` (partly seen), `lib/helpers/toFormData.js:5-13` (partly seen), [GHSA-42h9-826w-cgv3](https://osv.dev/vulnerability/GHSA-42h9-826w-cgv3), `src/client.ts:3`, `src/client.ts:7`
- **`baseURL` joining: all trailing slashes now stripped, not just two**: Before, joining `baseURL` with a relative URL removed at most two trailing slashes from `baseURL` (`/\/?\/$/`). Now every trailing `/` is removed, then one `/` and the relative part are appended, and the relative part still has its leading slashes stripped. This applies only when `baseURL` ends in three or more slashes. For example, `'///'` joined with `x` now gives `/x` instead of `//x`. _(behavior change, not in the usage shown)_ Evidence: `lib/helpers/combineURLs.js:10-23`, `src/client.ts:3`

##### behavior change

- **`AxiosError#cause`: now non-enumerable, stacks gain `Caused by:`**: The 1.18.1 notes state that `AxiosError#cause` was made non-enumerable to prevent circular references during serialization (the note is cut). It stays readable as `error.cause`, but it no longer appears in `Object.keys`, in spread copies, or in serializers that walk own enumerable properties. The 1.21.0 notes add that wrapped error stacks are appended to `error.stack` under `Caused by:`. Only the release notes support this. _(applies to our code: `src/client.ts:1`, per the release notes)_ Evidence: [v1.18.1](https://github.com/axios/axios/releases/tag/v1.18.1), CHANGELOG.md 1.21.0, `src/client.ts:1`
- **`params`: circular objects now reject with `ERR_BAD_OPTION_VALUE`**: `mergeConfig` now imports `assertParamsAcyclic`, which walks plain objects and arrays, and the 1.21.0 notes state that circular parameters reject with `ERR_BAD_OPTION_VALUE`. This applies only when a `params` object references itself. The evidence does not show what such input did before, so it does not settle whether this replaces an earlier crash. _(not in the usage shown)_ Evidence: CHANGELOG.md 1.21.0, `lib/core/assertParamsAcyclic.js:1-16` (partly seen), `lib/core/mergeConfig.js:3-12` (partly seen), `src/client.ts:3`, `src/client.ts:7`

##### new feature

- **types: new `P` generic, response defaults go through a marker type**: `AxiosError`, the `isCancel` guard and `InternalAxiosRequestConfig` gain a third type parameter `P` that defaults to `any`, and `AxiosError#response` becomes `AxiosResponse<T, D, {}, P>`. `create` and the default export keep their signatures but now reach new `AxiosResponseDefault` and `AxiosResponseResult` types. 1.21.0 makes the response default marker public to fix `TS2527`. The evidence does not show what `response.data` resolves to when no type argument is given. _(an API our code uses, applies to our code: `src/client.ts:7`)_ Evidence: `axios: AxiosError changed`, `axios: isCancel changed`, `axios: create changed`, `axios: default changed`, CHANGELOG.md 1.21.0, `src/client.ts:7`, `src/retry.ts:8`
- **Node `http` adapter: `zstd` responses can now be decompressed**: The 1.17.0 notes add zstd decompression to the Node HTTP adapter. The diff adds `zstdOptions` and an `isZstdSupported` check on `zlib.createZstdDecompress`, so support depends on the Node version. It also defines a second `Accept-Encoding` value that includes `zstd`, and `transitional.advertiseZstdAcceptEncoding` defaults to `false`, but the code that chooses between the two values is not shown. This applies when a server sends `Content-Encoding: zstd`. Evidence: [v1.17.0](https://github.com/axios/axios/releases/tag/v1.17.0), `lib/adapters/http.js:48-59` (partly seen), `lib/defaults/transitional.js:6-11`
- **`HttpStatusCode` 413: `ContentTooLarge` added, old name deprecated**: `HttpStatusCode` gains `ContentTooLarge` (413), and `PayloadTooLarge` stays but is marked `@deprecated`. The 1.20.0 notes list this under Breaking Changes and Deprecations (the note is cut). 3 of the 4 hunks are not shown, so the evidence does not show any further effect of the renaming. This applies to code that reads `HttpStatusCode` names or values. _(not in the usage shown)_ Evidence: `lib/helpers/HttpStatusCode.js:36-44` (partly seen), [v1.20.0](https://github.com/axios/axios/releases/tag/v1.20.0), `src/client.ts:1`, `src/retry.ts:1`
- **responses: new `duration` field timed around the adapter**: Every response, and `error.response` when present, now carries `duration` in milliseconds. It measures adapter execution only, excluding interceptors and transforms, and streamed responses stop timing when the stream becomes available. The notes say axios replaces an existing `duration` value (the note is cut). 1.21.1 times with `performance.now()` and falls back to `Date.now()`, which fixed a Next.js prerendering failure. Evidence: CHANGELOG.md 1.21.0, `lib/core/dispatchRequest.js:26-35` (partly seen), [v1.21.1](https://github.com/axios/axios/releases/tag/v1.21.1), `src/client.ts:7`

##### bug fix

- **`NO_PROXY`: CIDR ranges and `0.0.0.0` now bypass the proxy**: Before, CIDR-form `NO_PROXY` entries were ignored (GHSA-44g4-m2mj-wpvx), and only `localhost` counted as a loopback name. Now `0.0.0.0` is also loopback, a helper trims trailing dots from hosts, and `domainToASCII` is imported for IDN hosts. The 1.19.0 notes state that NO\_PROXY matching was fixed, and the CIDR matching itself is in hunks that are not shown. When proxy environment variables are set, requests matching these entries now go direct instead of through the proxy. Evidence: `lib/helpers/shouldBypassProxy.js:1-15` (partly seen), [v1.19.0](https://github.com/axios/axios/releases/tag/v1.19.0), [GHSA-44g4-m2mj-wpvx](https://osv.dev/vulnerability/GHSA-44g4-m2mj-wpvx), `src/client.ts:3`
- **HTTPS through a proxy: tunnels now apply `httpsAgent` TLS options**: Before, HTTPS CONNECT tunnels did not carry the origin TLS options. Now they apply the options of an explicit `httpsAgent`, or of `https.globalAgent` when no agent is given, so process-wide custom CA settings reach proxied requests. This applies only to HTTPS requests sent through a proxy. Where `https.globalAgent` was configured, its settings now also govern proxied connections. _(per the release notes)_ Evidence: CHANGELOG.md 1.21.0, `src/client.ts:3`

##### internal change

- **deps: `https-proxy-agent` added, `follow-redirects` floor raised**: `follow-redirects` moves from `^1.16.0` to `^1.16.2`, which the 1.21.1 notes say fixes a published CVE. `form-data` moves from `^4.0.5` to `^4.0.6`, which the 1.19.0 notes call a security floor. `https-proxy-agent` `^5.0.1` is a new runtime dependency. Every install resolves these, and the evidence does not show where `https-proxy-agent` is used. Evidence: `package.json dependencies.follow-redirects`, `package.json dependencies.form-data`, `package.json dependencies.https-proxy-agent`, [v1.21.1](https://github.com/axios/axios/releases/tag/v1.21.1), [v1.19.0](https://github.com/axios/axios/releases/tag/v1.19.0)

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
| 📦 What changed | not used for the verdict directly (see the LLM interpretation) | 61 files changed (9 added, 4 removed), code 44, bundle 6, types 2, docs 1, other 6, API `axios` import: 44 changes, API `axios` require: 38 changes, 3 package.json changes, diff excerpts 59,961 chars collected (47 files), 40 diff excerpts given to the LLM (34 in part), 12 changes in the LLM summary |
| 🛡️ Known issues | none | 20 OSV ids (10 with details), 20 resolved, 10 upstream issue candidates (unconfirmed), 8 release notes in range, not deprecated |
| 🎯 Our code | 🟡 used `AxiosError` changed, 🟡 used `create` changed, 🟡 used `default` changed, and 1 more | 2 references (2 files), 2 use a changed declaration |

#### What the rules flag

- The declaration of `AxiosError` changed (import): `…class AxiosError<T = unknown, D = any> extends Error` → `…class AxiosError<T = unknown, D = any, P = any> extends Error`, `config` changed (`config?: InternalAxiosRequestConfig<D>;` → `config?: InternalAxiosRequestConfig<D, P>;`), `constructor` changed (`…config?: InternalAxiosRequestConfig<D>, request?: any, response?: AxiosResponse<T, D>);` → `…config?: InternalAxiosRequestConfig<D, P>, request?: any, response?: AxiosResponse<T, D, {}, P>);`), `from` changed (`static from<T = unknown, D = any>(error: Error | unknown, code?: string, config?: InternalAxiosRequ…` → `static from<T = unknown, D = any, P = any>(error: Error | unknown, code?: string, config?: Internal…`), and 1 more. Used at `src/client.ts:1`, `src/retry.ts:1`. Check type checking and the behavior of that path.
- The declaration of `isCancel` changed (import): `export function isCancel<T = any>(value: any): value is CanceledError<T>;` → `export function isCancel<T = any, D = any, P = any>(value: any): value is CanceledError<T, D, P>;`. Used at `src/retry.ts:1`. Check type checking and the behavior of that path.
- The declaration of `AxiosError` changed (require): `type AxiosError<T = unknown, D = any> = InternalAxiosError<T, D>;` → `type AxiosError<T = unknown, D = any, P = any> = InternalAxiosError<T, D, P>;`. Used at `src/client.ts:1`, `src/retry.ts:1`. Check type checking and the behavior of that path.
- The declaration of `default` changed (require): `declare namespace axios { type AxiosError<T = unknown, D = any> = InternalAxiosError<T, D>; interfa…` → `declare namespace axios { interface AxiosResponseDefault { readonly [axiosResponseDefault]: true; }…`. Used at `src/client.ts:1`. Check type checking and the behavior of that path.
- `create` is declared the same, but types it references (Axios, AxiosDefaults, AxiosHeaderParameters and 24 more) changed (import). Used at `src/client.ts:1`. Check the parts that use those types.
- `default` is declared the same, but types it references (Axios, AxiosDefaults, AxiosError and 25 more) changed (import). Used at `src/client.ts:1`. Check the parts that use those types.

#### Changed declarations and where they are imported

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

#### Verdict floor

- the declaration of `AxiosError`, which we use, changed
- the declaration of `create`, which we use, changed
- the declaration of `default`, which we use, changed
- the declaration of `isCancel`, which we use, changed

#### Collected facts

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

#### LLM interpretation

##### Impact on our code

- `src/client.ts:1`: Logs `JSON.stringify(error)` and reads `error.cause?.message`. The non-enumerable `cause` and the `Caused by:` stacks may change the logged JSON, but the property read is unaffected.
- `src/client.ts:7`: `api.get(path)` has no type argument, so it is now typed through the new default response types. A type check confirms that reads of `data` still compile.
- `src/client.ts:3`: Passes only `baseURL`, with no trailing slash, headers or params, so the header defaults, `baseURL` joining and params changes do not reach it. Proxy environment changes may.
- `src/retry.ts:1`: The `instanceof AxiosError` and `error.response.status` checks show no runtime change. `error.response` is now typed `AxiosResponse<T, D, {}, P>`.
- `src/retry.ts:8`: No runtime change to `isCancel` is shown. Its guard type only gains the defaulted `D` and `P` parameters.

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

<sub>bumplens, model: claude, pnpm-lock.yaml, af33d16..371f231, analyzed 2026-11-27 10:16 UTC</sub>

<!-- markdownlint-enable MD024 MD033 -->

<!-- example:end -->

## How it decides

bumplens collects facts with code first, then asks an LLM to interpret them.

1. **Version changes**: reads `pnpm-lock.yaml` (lockfileVersion 9, the format pnpm 9 through 12 write; the package manager document pnpm 12 puts first is skipped) or `package-lock.json` (lockfileVersion 2 and 3) at the base commit and at `HEAD`. Direct changes are matched per importer; transitive changes are matched through parent edges in the lockfile.
2. **What changed**: downloads both versions with `npm pack` and compares `package.json` (dependencies, peers, engines, exports, install scripts), the changed files and the public type surface (`.d.ts` per `import` and `require` condition, including class and interface members and internal types the exports reference). Changed files are sorted into code, bundles, types, docs and tests; diffs of code come first, spread over files and cut at hunk boundaries, and bundles are read only when no other code changed. The changelog the newer version ships is read for the versions in the range (`CHANGELOG`, `HISTORY` or `RELEASES` in Markdown, text or reStructuredText), and upstream release notes in the range are kept up to 8,000 characters each.
3. **Known issues**: OSV vulnerabilities split into resolved, still present, and introduced; `deprecated` on the target version; later versions in the same major; upstream GitHub releases in range; upstream issues that mention the target version (shown as candidates). When the target version still matches vulnerabilities, the later stable versions in the same major (up to 30) are looked up on OSV in one batch, and the lowest one with no match is suggested as a version to retarget to, with its deprecation if npm has one. It is not checked for compatibility; analyze it again after retargeting.
4. **Impact**: scans your git-tracked JS and TS files for `import`, `export from`, `require()` and `import()` of the package, including members used on namespace and default bindings.
5. **Verdict**: deterministic rules set a floor (a used export removed or a vulnerability introduced is `risky`; a used export changed, a type entry removed, a vulnerability still present, or a deprecated target is at least `review`; a failed tarball, file diff, API, usage or OSV step forbids `safe`). The final verdict is never below the floor. Without a floor the LLM verdict is used, and with neither the verdict is `unknown`.

The LLM's main job is to explain what changed between the two versions: before, after and when it applies, sorted into behavior changes, new features, fixes and internal changes, with the ones that may break existing code flagged. Diffs and release notes are the last things trimmed from its prompt. Every change must cite a diff excerpt, an API change, a `package.json` change, a changelog entry or a release note inside the range; a change without one is dropped, and so are ids the LLM made up or release notes of later versions. It also writes what to check before merging, each check citing its evidence, and whether the bump can merge as it is. bumplens builds every link and code location itself and escapes LLM text before it goes into the comment.

## Reading the comment

1. **Summary box** (a GitHub alert): the overall outcome, verdict counts, and for each package that is not safe, the strongest reason with where it came from (a deterministic rule, the LLM, or failed collection) and the security change (resolved, introduced, remaining vulnerabilities).
2. **Table**: one row per analyzed package with its main changes (a summary of about 80 characters the LLM writes, never cut), its verdict, its main reason and any evidence that could not be collected. Below it, the changes not analyzed, grouped by why they changed: under the analyzed upgrade whose dependencies they are (its own first, then those below them; a package reached through two upgrades is listed under both), new or removed direct dependencies, bumps over the analysis limit, and the rest.
3. **Per package, open**: three parts that answer whether to merge, in this order.
   - **Verdict**: the verdict and, from the LLM, whether the bump can merge as it is or what has to be true first. When the rules set a stricter verdict than the LLM, their reason is given instead of the LLM's advice, which would contradict it; without an LLM, the rules' reason.
   - **Before merging, check**: up to five numbered checks from the LLM, most important first. Each says where (a file and line in your code, or the environment or setting it depends on), what would go wrong there and how to confirm it (a command, a test, a setting to read), with the evidence it rests on; a check that cites none is dropped. New vulnerabilities, a deprecated version and failed collection follow, since they weigh on merging whatever the LLM says. Without LLM checks, the rules' checks are shown here instead.
   - **What changed**: the change titles grouped as may break existing code, behavior changes, new features, fixes and internal changes (may break: code written for the old version, as documented, could now fail or get a different result without being changed, a fix that changes a result included; this is judged for any user of the package, and whether your code is affected is said separately), with the ones that touch an API your code uses marked, and, when the usage scan shows it, whether your code meets the change's condition: where it does (the file and line of the call), or that the usage shown does not. The scan follows values that come from the package (an instance from `Fastify()` or `axios.create()`, the parameters of a callback passed to it), so it sees calls such as `reply.trailer()`; it can still miss calls made through other files, an unknown is never shown as unaffected, and nothing is shown as unaffected when the scan or the prompt had to leave some of the usage out. A title carries the change's condition when it has one (an option, a runtime, an input). A change only the changelog or release notes back says so. In the changes in detail, code names that bumplens did not find anywhere in the evidence it gave the LLM (JavaScript's own names aside) are listed as a warning to check; no warning does not mean the change was verified. Without LLM changes, the changelog entries in the range.
4. **Per package** (folded): first **changes in detail**, each change's behavior before and after, when it applies, and the evidence behind it (files with the lines it saw, marked when only part was seen; exports, flagged when your code uses them; `package.json` fields; changelog versions; release notes) and, folded below it, the collected evidence itself: changelog entries in the range, release notes, changed code files by size, other changed files by kind and `package.json` changes. Without an LLM, or when its answer fails or has no change that passes the evidence check, the collected evidence is shown instead; an empty list never means nothing changed. Then a table over the three areas (what changed, known issues, our code) that separates verdict signals from what was collected, then **what the rules flag** (shown open instead when there are no LLM checks): the before and after of each used export that changed, links to where we use it (in the Action, permalinks to the analyzed commit), new and remaining vulnerabilities with a severity breakdown, deprecation and failed sources. Two Mermaid diagrams appear when they say something a list cannot: for a transitive package, the lockfile chains from your importers to it (always also written as text), and for a direct one, which of your files import which changed exports when that reaches two files or more. The collected facts and the LLM interpretation follow.
5. **How to read this report** (folded, at the end): what each verdict means, how the floor and the LLM combine, and what "collected", "references" and "issue candidates" do and do not mean.

Diagrams use only flowchart syntax, which github.com (Mermaid 12.3.0) renders; turn them off with `diagrams: false` if your GitHub Enterprise Server shows them as code. When the comment would exceed its budget, the summary box, the table and each package's verdict, checks and change titles (three checks and five titles when it is tightest) stay; package details shrink to the changes in detail, the area table and what the rules flag before any is dropped.

## Supported package managers

The same change (axios 1.16.0 to 1.21.1), locked by each version below, must give the same result; `test/lockfile/matrix.test.ts` checks it.

| Package manager | Versions checked | Lockfile |
|---|---|---|
| npm | 7.24.2, 8.19.4, 9.9.4, 10.9.11, 11.21.3, 12.2.3 | `package-lock.json` lockfileVersion 2 and 3 |
| pnpm | 9.15.9, 10.34.9, 11.29.0, 12.23.0 | `pnpm-lock.yaml` lockfileVersion 9 (including the package manager document pnpm 12 writes first) |

npm 6 and older (lockfileVersion 1), pnpm 8 and older (lockfileVersion 6 and older), yarn and bun are not supported.

## LLM backends

Pick one:

- **OpenAI-compatible HTTP** (LiteLLM, OpenAI, vLLM, Ollama and others): `--llm-base-url`, `--llm-model`, and `BUMPLENS_LLM_API_KEY`. bumplens calls `POST <base-url>/chat/completions`.
- **Command**: `--llm-command "<command>"` receives the prompt on stdin and prints the answer. It runs in an empty temporary directory. Agent CLIs can still use their own tools and network, which bumplens cannot prevent, so turn tools off, for example `claude -p --tools "" --strict-mcp-config`.

With neither, bumplens still runs and reports the deterministic verdict.

The LLM receives the collected evidence, including snippets of your code around each usage site. Point it at an endpoint you trust with that code.

## CLI

Node 24 or later, `git`, `npm` and `tar` are required.

```sh
node dist/cli.js analyze --base origin/main \
  --llm-base-url https://litellm.example.com/v1 --llm-model gpt-5 --language en

node dist/cli.js pkg axios 1.11.0 1.12.0 --format json --out report.json
```

`analyze` compares the lockfile at `--base` with the checked-out `HEAD`. `pkg` analyzes one package without a lockfile.

| Option | Default | Description |
|---|---|---|
| `--base <ref>` | | Base commit (`analyze` only, required) |
| `--lockfile <path>` | auto | `pnpm-lock.yaml`, then `package-lock.json` |
| `--cwd <dir>` | `.` | Repository directory |
| `--format md\|json` | `md` | Output format |
| `--out <file>` | stdout | Write the report to a file |
| `--language ko\|en` | `ko` | Report language |
| `--max-packages <n>` | `20` | Analyze at most n bumps; the rest are listed |
| `--llm-base-url`, `--llm-model` | | OpenAI-compatible endpoint |
| `--llm-command <cmd>` | | Command backend |
| `--no-osv`, `--no-github` | | Skip OSV or upstream GitHub lookups |
| `--no-diagrams` | | Leave Mermaid diagrams out of the markdown report |

Environment variables: `BUMPLENS_LLM_API_KEY`, `BUMPLENS_LLM_BASE_URL`, `BUMPLENS_LLM_MODEL`, `BUMPLENS_LLM_COMMAND`, `BUMPLENS_UPSTREAM_GITHUB_TOKEN` (for api.github.com; unauthenticated issue search is limited to 10 requests per minute). Secrets are never read from command line arguments.

## GitHub Action

```yaml
name: bumplens
on:
  pull_request:

permissions:
  contents: read
  pull-requests: write

concurrency:
  group: bumplens-${{ github.event.pull_request.number }}
  cancel-in-progress: true

jobs:
  bumplens:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
        with:
          fetch-depth: 0
      - uses: actions/setup-node@v5
        with:
          node-version: 24
      - uses: yceffort/bumplens@v0
        with:
          llm-base-url: ${{ vars.LITELLM_URL }}
          llm-api-key: ${{ secrets.LITELLM_KEY }}
          llm-model: gpt-5
          language: en
```

Inputs: `github-token`, `upstream-github-token`, `llm-base-url`, `llm-api-key`, `llm-model`, `llm-command`, `language`, `max-packages`, `lockfile`, `working-directory`, `osv`, `upstream-github`, `diagrams`, `npm-registry`. Output: `report-path` (the full JSON report, useful with `actions/upload-artifact`).

- **GitHub Enterprise Server**: GitHub Connect only brings public github.com actions to GHES, and this repository is private. Mirror it into your GHES instance with its tags (an authenticated `git push --mirror`; `actions-sync` only fetches public repositories) and use `<your-org>/bumplens@v0`. In the mirror's Settings, under Actions, allow access from repositories in your organization (Access: accessible from repositories owned by the organization), or other repositories cannot use it. `dist/` is committed, so the mirror needs nothing else. The comment goes to `GITHUB_API_URL` with `github-token`; upstream lookups go to api.github.com with `upstream-github-token`, because a GHES token does not work on github.com. The runner needs version 2.327.1 or later for the `node24` runtime, and network access to your npm registry, api.osv.dev and api.github.com.
- **Dependabot**: workflows triggered by Dependabot only see Dependabot secrets. Add the LLM key under Dependabot secrets and keep `pull-requests: write` in `permissions`.
- **Forks**: pull requests from forks are skipped, because they get no secrets and no write token.
- **npm registry**: npm runs in an empty directory, so a `.npmrc` changed by the pull request is not read. Configure the registry on the runner (for example `actions/setup-node` with `registry-url`) or with the `npm-registry` input.

The comment is updated in place on every run. bumplens only edits comments written by a bot that start with `<!-- bumplens -->`, and skips posting if the pull request head moved while it was running.

## Limits

- yarn, bun, npm lockfile v1 and pnpm lockfile v8 or older are not supported. Git, file and URL dependencies are listed as skipped.
- pnpm `patchedDependencies` are not taken into account.
- Dependency paths of transitive packages are computed per `name@version` in the lockfile. When one version is installed in several places with different dependencies (nested npm installs, pnpm peer variants), a path that does not exist can appear.
- Packages from pnpm named registries (`foo@work:1.0.0`) are listed as skipped, because the npm CLI cannot be pointed at that registry safely.
- Packages without bundled types get no API diff; the LLM falls back to the file diff.
- Issue search results are candidates. A mention of the version does not prove the defect.
- The comment is capped at 60,000 characters and 100 table rows. The GitHub comment limit is 65,536 characters; the limit on a given GHES instance was not checked.

## Development

The repository uses pnpm 12 (`packageManager`) with its default policy. When resolving, pnpm picks a version published more than a day ago if the range has one. If it has none (including an exact pin of a younger version), pnpm adds the younger version to `minimumReleaseAgeExclude` in `pnpm-workspace.yaml` and accepts it, so review such changes. Installing an existing lockfile (`--frozen-lockfile`, as CI does) rejects younger versions that are not excluded. esbuild's install script is not run (`allowBuilds`).

```sh
pnpm install
pnpm check   # typecheck, oxlint, oxfmt, rust-markdownlint, vitest
pnpm build   # dist/cli.js and dist/action.js
pnpm smoke   # runs dist/cli.js without node_modules against the npm registry
BUMPLENS_E2E=1 pnpm test   # also runs the axios end-to-end test
BUMPLENS_LLM_COMMAND="claude -p --tools ''" pnpm eval --runs 3 --language en
```

`pnpm eval` measures how well the LLM explains a bump, so prompt or model changes can be compared. Each case in `eval/` holds the evidence of a real run (`evidence.json`) and what a right answer has (`expect.json`): the changes it should explain with the right `applies` for the demo code, claims that are false, and the checks it should and should not ask for. The same prompt runs several times and each answer is scored: changes explained, applies decided and wrong (unknown is never wrong), wrong breaking flags, forbidden claims, checks found, and the spread of the counts between runs. `pnpm check` verifies that every expected change appears in its case's evidence, so a case never tests the model's memory. The expectations come from the release notes and the demo code, not from earlier answers. `--out` saves the answers with the scores, and `--from` scores saved answers again without the LLM, after an expectation is corrected. The patterns are heuristics over free text: two changes can share words, and a sentence can name something only to say it does not apply. Read the saved answer before trusting a flagged item, and narrow a pattern when it misjudges a real answer.

Releases: merge a pull request that bumps `version` in `package.json`. The release workflow tags `v<version>`, creates a GitHub release with generated notes, and moves the `v<major>` and `v<major>.<minor>` tags.

## License

[MIT](LICENSE)
