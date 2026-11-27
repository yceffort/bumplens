<!-- markdownlint-disable MD024 MD033 MD038 MD041 -->

# Example report: fastify 5.12.4 to 5.12.8 (from a recently vulnerable version to the latest)

The comment bumplens leaves on a pull request that bumps fastify from 5.12.4 to 5.12.8, the latest at the time, in an npm repository. 5.12.4 is affected by two recently published advisories: GHSA-4mh8-r7rc-xpvc (denial of service through an unhandled exception on HTTP/2 trailer responses, MODERATE, published 2026-09-30, fixed in 5.12.5) and GHSA-389g-gv7q-r4x8 (header validation bypass through case-sensitive propertyNames, LOW, published 2026-10-22, fixed in 5.12.6). The app below calls `reply.trailer` on an HTTP/2 server, which is the condition for the first. It validates headers with a schema too, but without `propertyNames`, so the second does not apply to it. It queried the real npm registry, OSV and GitHub, with `claude -p --tools "" --strict-mcp-config` as the LLM.

```ts
// src/server.ts
import Fastify from 'fastify'

import {auth} from './plugins/auth.ts'

const app = Fastify({logger: true, http2: true})

await app.register(auth)

app.get(
  '/items/:id',
  {
    schema: {
      params: {type: 'object', properties: {id: {type: 'string'}}, required: ['id']},
      headers: {
        type: 'object',
        properties: {'x-api-key': {type: 'string'}},
        required: ['x-api-key'],
      },
    },
  },
  async (request, reply) => {
    reply.trailer('server-timing', async () => 'db;dur=12')
    return {id: (request.params as {id: string}).id}
  },
)

await app.listen({port: 3000})

// src/plugins/auth.ts
import type {FastifyPluginAsync} from 'fastify'
import fp from 'fastify-plugin'

// fastify-plugin keeps the hook in the parent context, so it runs for routes registered on the app.
const plugin: FastifyPluginAsync = async (app) => {
  app.decorateRequest('user', null)
  app.addHook('onRequest', async (request, reply) => {
    if (!request.headers['x-api-key']) return reply.code(401).send({error: 'missing key'})
  })
}

export const auth = fp(plugin, {name: 'auth', fastify: '5.x'})
```

The open "Verdict" and "Before merging, check" say what to check in this app and how before merging, and "What changed" shows how behavior differs between 5.12.4 and 5.12.8, the security fixes included. The evidence for each change is in "Changes in detail" in the folded package details.

The rest of this page is the pull request comment bumplens posts, unchanged.

---

<!-- bumplens -->
## bumplens dependency change analysis

> [!WARNING]
> **Some changes have items a person should review.** Analyzed 1: 🟡 review 1.
>
> - `fastify` 5.12.4 → 5.12.8, 🟡 review: the declaration of `FastifyPluginAsync`, which we use, changed and 1 more (deterministic rule). Security change: 2 resolved, 0 introduced, 0 remaining. Main changes: propertyNames enum lowercased, HTTP/2 trailer crash fixed, error status clamped.
>
> How verdicts are made is explained in "How to read this report" at the end.

| Package | Version | Type | Main changes | Verdict | Reason | Evidence |
|---|---|---|---|---|---|---|
| `fastify` | 5.12.4 → 5.12.8 | direct, patch | propertyNames enum lowercased, HTTP/2 trailer crash fixed, error status clamped | 🟡 review | used `FastifyPluginAsync` changed and 1 more | releases partial |

### `fastify` 5.12.4 → 5.12.8

**Verdict**: 🟡 review. Can go in once the HTTP/2 `server-timing` trailer is confirmed working on the new version and `tsc --noEmit` passes. The header validation retest is a quick extra.

#### Before merging, check

1. **Test the `server-timing` trailer over HTTP/2**: src/server.ts:22 sets a trailer on the `http2: true` server from src/server.ts:5, which is the path changed by the HTTP/2 trailer fix (v5.12.5) and the stream trailer change (v5.12.8). Request that route with a `node:http2` client as in test/http2/plain.test.js. Confirm the `server-timing` trailer arrives, no `transfer-encoding` header is sent, and the process stays up. If its payload is a stream, the trailer now follows the stream end. Evidence: `src/server.ts:22`, `src/server.ts:5`, `test/http2/plain.test.js:69-82` (partly seen), [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), [GHSA-4mh8-r7rc-xpvc](https://osv.dev/vulnerability/GHSA-4mh8-r7rc-xpvc)
2. **Run `tsc --noEmit` against the new fastify types**: src/plugins/auth.ts:1 types the plugin with `FastifyPluginAsync` and src/server.ts:1 uses the default export. Both changed only through referenced types such as `FastifyInstance` and `HTTPMethods` (FastifyPluginAsync, default). Our calls do not use `addresses()` (types/instance.d.ts), so a clean compile is expected. Run `tsc --noEmit` and treat any new error in the plugin or server file as caused by this bump. Evidence: `src/plugins/auth.ts:1`, `src/server.ts:1`, `fastify: FastifyPluginAsync changed`, `fastify: default changed`, `types/instance.d.ts:131-135` (partly seen)
3. **Recheck header validation on `/items/:id`**: src/server.ts:9 validates `headers` with `type`, `properties` and `required`. The shown lib/validation.js hunk only adds lowercasing inside `propertyNames`, which src/server.ts:9 lacks. However, 11 of 12 hunks are not shown and validation reads were reworked (v5.12.5), so a header could be judged differently. Send requests with and without the required header and compare the responses with 5.12.4. Evidence: `src/server.ts:9`, `lib/validation.js:71-82` (partly seen), `test/internals/validation.test.js:11-20` (partly seen), [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5)

#### What changed

- **⚠️ May break existing code**
  - headers schema: `propertyNames` `enum`/`const` names now lowercased _(not in the usage shown)_
  - error status: codes outside 400 to 599 now fall back to 500
  - types: `addresses()` now returns `Array<AddressInfo | string>` _(not in the usage shown)_
  - `reply.mediaType`: now reflects `content-type` set on `reply.raw` _(not in the usage shown)_
- **behavior change**
  - stream payloads: trailers now sent after the stream finishes
- **new feature**
  - new opt-in `routerOptions.compile` enables router compiler mode _(not in the usage shown)_
- **bug fix**
  - with `http2`: trailer responses no longer send `transfer-encoding` _(applies to our code: `src/server.ts:5`)_
  - errors after headers are sent: response now aborted, no crash
  - custom content type parsers: synchronous throws now contained _(not in the usage shown, per the release notes)_
  - `QUERY` requests: an empty body no longer raises an error _(not in the usage shown)_
  - `reply.header('set-cookie', array)`: the array is now copied _(not in the usage shown, per the release notes)_
- **internal change**
  - `find-my-way` dependency range raised to `^9.10.0`

<details><summary><b>fastify</b> 5.12.4 → 5.12.8: 🟡 review, used <code>FastifyPluginAsync</code> changed and 1 more</summary>

### Changes in detail (5.12.4 → 5.12.8)

#### ⚠️ May break existing code

- **headers schema: `propertyNames` `enum`/`const` names now lowercased**: Before, `enum` and `const` values inside a `headers` schema's `propertyNames` were compared as written. A deny-list entry such as `X-Foo` therefore never matched Node's lowercase header names, and the request passed validation. Now those values are lowercased before compilation, so such requests fail validation. A `$ref` inside `propertyNames`, which normalization does not reach, emits the new `FSTSEC003` warning. Applies only to header schemas that use `propertyNames`. _(bug fix, not in the usage shown, names not in the evidence: `Foo`)_ Evidence: `lib/validation.js:71-82` (partly seen), `docs/Reference/Validation-and-Serialization.md:168-177` (partly seen), `test/schema-validation.test.js:1922-1933` (partly seen), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [GHSA-389g-gv7q-r4x8](https://osv.dev/vulnerability/GHSA-389g-gv7q-r4x8), `src/server.ts:9`
- **error status: codes outside 400 to 599 now fall back to 500**: Before, an error's status was `err.statusCode || err.status`, used whenever it was at least 400. So `600` was sent as is, and an out-of-range `statusCode` hid a valid `status`. Now `statusCode`, then `status`, is used only when it is between 400 and 599, and otherwise the status is 500. Applies when an error reaches Fastify's error handling and the reply has no explicit status other than 200. _(behavior change)_ Evidence: `lib/error-status.js:7-14`, `test/reply-error.test.js:246-262` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **types: `addresses()` now returns `Array<AddressInfo | string>`**: `FastifyInstance.addresses()` was typed `AddressInfo[]` and is now `Array<AddressInfo | string>`, so socket path strings are allowed. TypeScript code that reads `.port` or `.address` on an element without narrowing no longer compiles. The shown lines change only the type. _(behavior change, not in the usage shown)_ Evidence: `types/instance.d.ts:131-135` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/plugins/auth.ts:6`, `src/plugins/auth.ts:7`, `src/server.ts:7`, `src/server.ts:9`, `src/server.ts:22`, `src/server.ts:27`
- **`reply.mediaType`: now reflects `content-type` set on `reply.raw`**: Before, `reply.mediaType` read only the headers Fastify itself tracked, so a `content-type` set with `reply.raw.setHeader()` was not seen. Now it reads `this.getHeader('content-type')`, and the new test shows it returning the raw header's media type. Applies when code sets `content-type` on the raw response and then reads `reply.mediaType`. _(bug fix, not in the usage shown)_ Evidence: `lib/reply.js:96-100` (partly seen), `test/reply-media-type.test.js:130-140` (partly seen), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), `src/plugins/auth.ts:7`, `src/plugins/auth.ts:8`, `src/server.ts:22`

#### behavior change

- **stream payloads: trailers now sent after the stream finishes**: The release notes state that trailers on a stream payload are now sent after the stream actually finishes, which implies they could go out earlier before. The upstream trailer test was extended, but the reply hunk is not shown, so the exact timing change is not visible. Applies to `reply.trailer()` combined with a stream payload. The evidence does not show whether a trailer value can differ. Evidence: [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `test/reply-trailers.test.js:5-14` (partly seen), `src/server.ts:22`

#### new feature

- **new opt-in `routerOptions.compile` enables router compiler mode**: A new `compile` boolean under `routerOptions` switches `find-my-way` to its compiler mode, which replaces `router.lookup`. To support that, Fastify now calls the router through a closure instead of a bound `lookup`. The shown lines do not show any change in behavior without the option. _(not in the usage shown)_ Evidence: `fastify.d.ts:98-102`, `lib/route.js:113-120` (partly seen), `docs/Reference/Server.md:44-48` (partly seen), `test/router-compile.test.js:1-14` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/server.ts:5`

#### bug fix

- **with `http2`: trailer responses no longer send `transfer-encoding`**: Before, on a server created with `http2: true`, a reply that set trailers through `reply.trailer()` could raise an unhandled exception and stop the process. Now, per the new upstream test, HTTP/2 trailer responses are sent without a `transfer-encoding` header, and the release notes list this as the advisory fix. The reply hunk carrying the change is not among the shown lines. _(applies to our code: `src/server.ts:5`)_ Evidence: `test/http2/plain.test.js:69-82` (partly seen), [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [GHSA-4mh8-r7rc-xpvc](https://osv.dev/vulnerability/GHSA-4mh8-r7rc-xpvc), `src/server.ts:5`, `src/server.ts:22`
- **errors after headers are sent: response now aborted, no crash**: Before, when an error reached the fallback error handler after the response headers were already sent (for example a streaming reply hitting `handlerTimeout`), Fastify tried to write an error response and raised an uncaught `ERR_HTTP_HEADERS_SENT`. Now it aborts the in-flight response and the server stays up. The hunk is cut, so only the `headersSent`/`destroyed` guard is visible. Evidence: `lib/error-handler.js:34-39` (partly seen), `test/handler-timeout.test.js:203-209` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **custom content type parsers: synchronous throws now contained**: The release notes state that a synchronous throw from a custom content type parser is now contained by Fastify instead of escaping its normal error handling. The shown parser hunks do not include this change, so the before and after paths are not visible. Applies only to parsers registered with `addContentTypeParser`. _(not in the usage shown, per the release notes)_ Evidence: [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/plugins/auth.ts:6`, `src/plugins/auth.ts:7`, `src/server.ts:5`, `src/server.ts:7`, `src/server.ts:9`, `src/server.ts:22`, `src/server.ts:27`
- **`QUERY` requests: an empty body no longer raises an error**: Before, an HTTP `QUERY` request with an empty body raised `FST_ERR_ROUTE_MISSING_CONTENT`. Now that error is no longer thrown, and the code stays exported only until v6. Applies to routes that accept the `QUERY` method. _(not in the usage shown)_ Evidence: `lib/handle-request.js:7-11` (partly seen), `lib/errors.js:461-465`, [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), `src/server.ts:9`
- **`reply.header('set-cookie', array)`: the array is now copied**: The release notes state that an array passed as the `set-cookie` value to `reply.header()` is now copied instead of stored by reference. Code that changed that array after the call would no longer see those changes sent. The evidence does not show whether that was documented behavior, and no diff for this is shown. _(not in the usage shown, per the release notes)_ Evidence: [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), `src/plugins/auth.ts:8`, `src/server.ts:22`

#### internal change

- **`find-my-way` dependency range raised to `^9.10.0`**: The `find-my-way` range moves from `^9.6.0` to `^9.10.0`, so every install resolves a newer router. The evidence does not show what changed inside `find-my-way` between those versions. Evidence: `package.json dependencies.find-my-way`

<details><summary>Change evidence (changelog, release notes, changed files, package.json)</summary>

- The package ships no changelog.
- **Release notes in range**: [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [v5.12.7](https://github.com/fastify/fastify/releases/tag/v5.12.7), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **Changed code files**
  - `lib/config-validator.js` (modified, 115 lines)
  - `lib/validation.js` (modified, 85 lines)
  - `lib/content-type-parser.js` (modified, 49 lines)
  - `lib/route.js` (modified, 48 lines)
  - `fastify.js` (modified, 36 lines)
  - `lib/reply.js` (modified, 34 lines)
  - `lib/handle-request.js` (modified, 25 lines)
  - `lib/error-handler.js` (modified, 23 lines)
  - `lib/warnings.js` (modified, 9 lines)
  - `lib/content-type.js` (modified, 8 lines)
  - … +4
- Other changed files: types 3, bundle 1, docs 11, tests 24
- **package.json changes**
  - `dependencies.find-my-way`: `"^9.6.0"` → `"^9.10.0"`

</details>

| Area | Verdict signals | What was collected |
|---|---|---|
| 📦 What changed | no install script added or changed (see the LLM interpretation for the rest) | 54 files changed (3 added, 0 removed), code 14, bundle 1, types 3, docs 11, tests 24, API `fastify` both: 58 changes, 1 package.json change, diff excerpts 59,973 chars collected (44 files), 43 diff excerpts given to the LLM (38 in part), 12 changes in the LLM summary |
| 🛡️ Known issues | none | 2 OSV ids (2 with details), 2 resolved, 4 upstream issue candidates (unconfirmed), 4 release notes in range, releases partial, not deprecated |
| 🎯 Our code | 🟡 used `FastifyPluginAsync` changed, 🟡 used `default` changed | 2 references (2 files), 2 use a changed declaration |

### What the rules flag

- `FastifyPluginAsync` is declared the same, but types it references (FastifyInstance, HTTPMethods, preSerializationAsyncHookHandler) changed (both). Used at `src/plugins/auth.ts:1`. Check the parts that use those types.
- `default` is declared the same, but types it references (FastifyInstance, fastify, fastify.FastifyRouterOptions) changed (both). Used at `src/server.ts:1`. Check the parts that use those types.

### Changed declarations and where they are imported

```mermaid
flowchart LR
  subgraph ours["our code"]
    n1["src/plugins/auth.ts"]
    n2["src/server.ts"]
  end
  subgraph pkg["fastify 5.12.4 → 5.12.8"]
    n3["default (types it uses changed)"]:::via
    n4["FastifyPluginAsync (types it uses changed)"]:::via
  end
  n1 --> n4
  n2 --> n3
  classDef importer fill:#f6f8fa,stroke:#57606a,color:#24292f
  classDef target fill:#fff8c5,stroke:#9a6700,color:#4d2d00
  classDef removed fill:#ffebe9,stroke:#cf222e,color:#82071e
  classDef changed fill:#fff8c5,stroke:#9a6700,color:#4d2d00
  classDef via fill:#ddf4ff,stroke:#0969da,color:#0a3069
```

- `src/plugins/auth.ts`: `FastifyPluginAsync` types it uses changed
- `src/server.ts`: `default` types it uses changed

### Verdict floor

- the declaration of `FastifyPluginAsync`, which we use, changed
- the declaration of `default`, which we use, changed

### Collected facts

**Evidence collection**: tarball collected, file diff collected, API collected, usage collected, vulnerabilities collected, registry collected, releases partial, issues collected

- **Public API changes** (`fastify`, both, bundled)
  - ⚠️ `FastifyPluginAsync` changed (via FastifyInstance, HTTPMethods, preSerializationAsyncHookHandler)
  - ⚠️ `default` changed (via FastifyInstance, fastify, fastify.FastifyRouterOptions)
  - `AddContentTypeParser` changed (via FastifyInstance)
  - `FastifyBodyParser` changed (via FastifyInstance)
  - `FastifyContentTypeParser` changed (via FastifyInstance)
  - `FastifyHttp2Options` changed (via FastifyInstance, fastify.FastifyRouterOptions)
  - `FastifyHttp2SecureOptions` changed (via FastifyInstance, fastify.FastifyRouterOptions)
  - `FastifyHttpOptions` changed (via FastifyInstance, fastify.FastifyRouterOptions)
  - `FastifyHttpsOptions` changed (via FastifyInstance, fastify.FastifyRouterOptions)
  - `FastifyInstance` changed \[addHook changed, addresses changed, findRoute changed, hasRoute changed\]
  - … +48
- **2 references**
  - `src/plugins/auth.ts:1` `fastify`
  - `src/server.ts:1` `fastify`
- **Vulnerability severity**

  | Group | CRITICAL | HIGH | MODERATE | LOW | Unknown |
  |---|---|---|---|---|---|
  | resolved | 0 | 0 | 1 | 1 | 0 |

- **Vulnerabilities this change moves out of**
  - [GHSA-389g-gv7q-r4x8](https://osv.dev/vulnerability/GHSA-389g-gv7q-r4x8) (LOW): fastify is vulnerable to header validation bypass via case-sensitive propertyNames
  - [GHSA-4mh8-r7rc-xpvc](https://osv.dev/vulnerability/GHSA-4mh8-r7rc-xpvc) (MODERATE): fastify vulnerable to Denial of Service via unhandled exception on HTTP/2 trailer responses
- Target version published 25 days ago
- **Release notes in range**: [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [v5.12.7](https://github.com/fastify/fastify/releases/tag/v5.12.7), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **Related issue candidates**
  - [#​7268 os.networkInterfaces() can throw and crash the process when listening on 0.0.0.0](https://github.com/fastify/fastify/issues/7268) (open)
  - [#​7231 Router-level errors (FST\_ERR\_MAX\_PARAM\_LENGTH, FST\_ERR\_BAD\_URL) bypass hooks, setErrorHandler and request logging](https://github.com/fastify/fastify/issues/7231) (open)
  - [#​7258 Using $ref in response work really strange/not at all](https://github.com/fastify/fastify/issues/7258) (open)
  - [#​7208 Explicit HEAD routes on \`/\` under a prefix ignore \`prefixTrailingSlash\`](https://github.com/fastify/fastify/issues/7208) (closed)
- diff excerpts 59,973 chars collected, 8 files omitted, 43 files given to the LLM (prompt budget)

### LLM interpretation

#### Known issues

- [#​7268 os.networkInterfaces() can throw and crash the process when listening on 0.0.0.0](https://github.com/fastify/fastify/issues/7268): Open report that `os.networkInterfaces()` is called unguarded when binding to `0.0.0.0`, which can crash the process on some platforms. src/server.ts:27 passes only `port`, so this matters only if the deployment binds to `0.0.0.0`.
- [#​7231 Router-level errors (FST\_ERR\_MAX\_PARAM\_LENGTH, FST\_ERR\_BAD\_URL) bypass hooks, setErrorHandler and request logging](https://github.com/fastify/fastify/issues/7231): Open report that router errors such as `FST_ERR_MAX_PARAM_LENGTH` skip hooks, `setErrorHandler` and request logging. The reporter sees it in 5.12.8 and earlier 5.x versions, so it is not introduced by this bump. An over-long `:id` on src/server.ts:9 would skip the `onRequest` check in src/plugins/auth.ts:7 but still ends in a router error.

#### Impact on our code

- `src/server.ts:22`: `reply.trailer()` on the HTTP/2 server is exactly the path of the trailer crash fix. If the payload is a stream, the trailer is now sent after the stream ends.
- `src/server.ts:5`: `http2: true` routes every trailer response through the changed HTTP/2 path. No `handlerTimeout` or `routerOptions` is passed, so the timeout abort scenario and `compile` do not apply.
- `src/server.ts:9`: The headers schema has no `propertyNames`, so the lowercasing fix and `FSTSEC003` do not apply. The rest of the header normalization diff is not shown.
- `src/plugins/auth.ts:1`: Typed with `FastifyPluginAsync`, which changed only through referenced types. Expected to compile as is.
- `src/plugins/auth.ts:8`: Sends 401 through `reply.code()` directly, which the new 400 to 599 error status clamping does not affect.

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

<sub>bumplens, model: claude, package-lock.json, 5359fa8..88024ae, analyzed 2026-11-27 15:23 UTC</sub>
