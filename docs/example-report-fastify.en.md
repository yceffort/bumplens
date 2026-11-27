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
> - `fastify` 5.12.4 → 5.12.8, 🟡 review: the declaration of `FastifyPluginAsync`, which we use, changed and 1 more (deterministic rule). Security change: 2 resolved, 0 introduced, 0 remaining. Main changes: header propertyNames lowercased, HTTP/2 trailer crash fixed, error codes clamped.
>
> How verdicts are made is explained in "How to read this report" at the end.

| Package | Version | Type | Main changes | Verdict | Reason | Evidence |
|---|---|---|---|---|---|---|
| `fastify` | 5.12.4 → 5.12.8 | direct, patch | header propertyNames lowercased, HTTP/2 trailer crash fixed, error codes clamped | 🟡 review | used `FastifyPluginAsync` changed and 1 more | releases partial |

### `fastify` 5.12.4 → 5.12.8

**Verdict**: 🟡 review. Can go in once the `server-timing` trailer still arrives over HTTP/2 and `tsc --noEmit` reports no new errors.

#### Before merging, check

1. **Test the `server-timing` trailer over HTTP/2**: src/server.ts:5 starts the server with `http2: true` and src/server.ts:22 sets a `server-timing` trailer. 5.12.5 changed how HTTP/2 trailer responses are sent (the new test asserts no `transfer-encoding`), and 5.12.8 sends stream trailers only after the stream ends. Request the src/server.ts:22 route with an HTTP/2 client (`http2.connect`, as in the upstream test), sending `x-api-key` for the src/plugins/auth.ts:7 hook, and confirm the trailer arrives. Evidence: `src/server.ts:5`, `src/server.ts:22`, `src/plugins/auth.ts:7`, [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), `test/http2/plain.test.js:69-82` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
2. **Run `tsc --noEmit` on the plugin and server files**: src/plugins/auth.ts:1 types the plugin as `FastifyPluginAsync` and src/server.ts:1 uses the default export. Both are reported changed through referenced types (`FastifyInstance`, `HTTPMethods`), and this range also changes the `addresses()`, route shorthand hook and route lookup typings. Run `npx tsc --noEmit` and confirm no new errors appear. Evidence: `src/plugins/auth.ts:1`, `src/server.ts:1`, `fastify: FastifyPluginAsync changed`, `fastify: default changed`, `types/instance.d.ts:131-135` (partly seen), `types/route.d.ts:47-73`, [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6)

#### What changed

- **⚠️ May break existing code**
  - headers schema: `propertyNames` `enum`/`const` names now lowercased _(not in the usage shown)_
  - error status: codes outside 400-599 now fall back to 500
  - types: `addresses()` now returns `Array<AddressInfo | string>` _(not in the usage shown)_
  - `reply.mediaType`: now reads `content-type` set via `reply.raw` _(not in the usage shown)_
- **new feature**
  - router: new opt-in `routerOptions.compile` for find-my-way compiler _(not in the usage shown)_
- **bug fix**
  - with `http2`: trailer responses no longer use `transfer-encoding` _(applies to our code: `src/server.ts:5`)_
  - after headers are sent: errors abort the response instead of crashing
  - stream payloads: trailers now sent after the stream finishes
  - shorthand types: hooks keep `this`, `logSerializers` accepted _(not in the usage shown)_
  - custom content type parsers: synchronous throws now contained _(not in the usage shown, per the release notes)_
  - HTTP `QUERY`: empty body no longer raises an error _(not in the usage shown)_
- **internal change**
  - deps and perf: find-my-way to `^9.10.0`, parser paths reworked

<details><summary><b>fastify</b> 5.12.4 → 5.12.8: 🟡 review, used <code>FastifyPluginAsync</code> changed and 1 more</summary>

### Changes in detail (5.12.4 → 5.12.8)

#### ⚠️ May break existing code

- **headers schema: `propertyNames` `enum`/`const` names now lowercased**: Before, `enum` and `const` values inside a `headers` schema's `propertyNames` were left as written. A deny-list such as `['X-Admin']` never matched the lowercase header names Node.js exposes, so those requests passed validation. Now those values are lowercased before compilation, so such requests fail validation. A `$ref` inside `propertyNames` is not normalized and now emits warning `FSTSEC003`. This applies only to `headers` schemas that use `propertyNames`. _(behavior change, not in the usage shown, names not in the evidence: `Admin`)_ Evidence: `lib/validation.js:71-82` (partly seen), `docs/Reference/Validation-and-Serialization.md:168-177` (partly seen), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), `test/schema-validation.test.js:1922-1933` (partly seen), `lib/warnings.js:8-12` (partly seen), [GHSA-389g-gv7q-r4x8](https://osv.dev/vulnerability/GHSA-389g-gv7q-r4x8), `src/server.ts:9`
- **error status: codes outside 400-599 now fall back to 500**: Before, the error's `statusCode || status` was applied when it was at least 400, and 500 was used otherwise. So a `statusCode` above 599 was passed to `reply.code` unchanged, and a `statusCode` below 400 masked a valid `status`. Now `statusCode` is used only between 400 and 599, then `status` in that range, and 500 otherwise. This applies to errors handled while the reply has no explicit status or has 200. _(behavior change)_ Evidence: `lib/error-status.js:7-14`, `test/reply-error.test.js:246-262` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **types: `addresses()` now returns `Array<AddressInfo | string>`**: Before, `FastifyInstance.addresses()` was typed `AddressInfo[]`. Now each entry can also be a `string` (a socket path, per the notes). TypeScript code that reads `.port` or `.address` on the entries without narrowing no longer compiles. Runtime behavior is not shown in the diff. _(behavior change, not in the usage shown)_ Evidence: `types/instance.d.ts:131-135` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/plugins/auth.ts:1`, `src/server.ts:1`
- **`reply.mediaType`: now reads `content-type` set via `reply.raw`**: Before, the getter read only headers stored in Fastify's own header map, so a `content-type` set with `reply.raw.setHeader` was not reflected. Now it uses `reply.getHeader('content-type')`, and the added test expects `application/json` in that case. Code that reads `reply.mediaType` after setting the header on the raw response gets a different value. _(behavior change, not in the usage shown)_ Evidence: `lib/reply.js:96-100` (partly seen), `test/reply-media-type.test.js:130-140` (partly seen), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), `src/plugins/auth.ts:8`, `src/server.ts:22`

#### new feature

- **router: new opt-in `routerOptions.compile` for find-my-way compiler**: A new `compile?: boolean` in `FastifyRouterOptions` enables find-my-way's compiler mode (per the notes). To support it, the routing function now calls `router.lookup` through an arrow function instead of binding it once, because `router.compile()` replaces `router.lookup`. It stays off unless set. _(not in the usage shown)_ Evidence: `fastify.d.ts:98-102`, `lib/route.js:113-120` (partly seen), `docs/Reference/Server.md:44-48` (partly seen), `test/router-compile.test.js:1-14` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/server.ts:5`

#### bug fix

- **with `http2`: trailer responses no longer use `transfer-encoding`**: Before, a response with trailers on an `http2: true` server could raise an unhandled exception (a denial of service), per the advisory fixed in 5.12.5. The shown diff lines do not include the fix itself. The added test asserts that a `reply.trailer` response over HTTP/2 now carries no `transfer-encoding` header. This applies to HTTP/2 servers that set trailers. _(applies to our code: `src/server.ts:5`)_ Evidence: [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), `test/http2/plain.test.js:69-82` (partly seen), [GHSA-4mh8-r7rc-xpvc](https://osv.dev/vulnerability/GHSA-4mh8-r7rc-xpvc), `src/server.ts:5`, `src/server.ts:22`
- **after headers are sent: errors abort the response instead of crashing**: Before, when an error reached the fallback error handler after response headers were already sent (for example a streaming reply hit by `handlerTimeout`), Fastify tried to write a new error response. The added regression test describes the result as an uncaught `ERR_HTTP_HEADERS_SENT` that crashed the server. Now it checks `reply.raw.headersSent` and `reply.raw.destroyed` and aborts the in-flight response. The rest of the hunk is cut. Evidence: `lib/error-handler.js:34-39` (partly seen), `test/handler-timeout.test.js:203-209` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **stream payloads: trailers now sent after the stream finishes**: The 5.12.8 notes state that trailers on stream payloads are now sent after the stream actually finishes. The trailer tests were reworked to read trailers over a real HTTP connection. The shown diff lines do not include the change, so the earlier timing is not visible. This applies only to `reply.trailer` used with a stream payload. Evidence: [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `test/reply-trailers.test.js:5-14` (partly seen), `src/server.ts:22`
- **shorthand types: hooks keep `this`, `logSerializers` accepted**: Before, `RouteShorthandHook` dropped the hook's `this` type, and `RouteShorthandOptions` had no `logSerializers` key. Now hooks declared in route options keep `this` (a `FastifyInstance`, per the type test), and `logSerializers?: Record<string, (value: any) => any>` is accepted. This is type-only and relaxes what compiles. _(not in the usage shown)_ Evidence: `types/route.d.ts:47-73`, `test/types/route.tst.ts:59-71` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/server.ts:9`
- **custom content type parsers: synchronous throws now contained**: The 5.12.8 notes state that a custom content type parser that throws synchronously is now contained. The shown diff lines do not include this change, so the exact handling is not visible. This applies only to parsers registered with `addContentTypeParser`. _(not in the usage shown, per the release notes)_ Evidence: [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/plugins/auth.ts:1`, `src/server.ts:1`
- **HTTP `QUERY`: empty body no longer raises an error**: Before, an HTTP `QUERY` request with an empty body was rejected with `FST_ERR_ROUTE_MISSING_CONTENT` (per the notes). Now request handling no longer imports or throws it. The error code stays exported and is marked as no longer thrown until v6. _(not in the usage shown)_ Evidence: `lib/handle-request.js:7-11` (partly seen), `lib/errors.js:461-465`, [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), `src/server.ts:9`

#### internal change

- **deps and perf: find-my-way to `^9.10.0`, parser paths reworked**: The `find-my-way` dependency range moves from `^9.6.0` to `^9.10.0`. Several internal performance changes also land. The content-type cache is now FIFO instead of LRU and also caches custom parser lookups. Parser callbacks use `runInAsyncScope` instead of `AsyncResource.bind`. String bodies are decoded once, and validation reads each request part once. No API change is shown for these. Evidence: `package.json dependencies.find-my-way`, `lib/content-type.js:62-68` (partly seen), `lib/content-type-parser.js:141-214` (partly seen), `test/content-parser.test.js:769-779` (partly seen), `test/internals/validation.test.js:11-20` (partly seen), [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6)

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
| 📦 What changed | not used for the verdict directly (see the LLM interpretation) | 54 files changed (3 added, 0 removed), code 14, bundle 1, types 3, docs 11, tests 24, API `fastify` both: 58 changes, 1 package.json change, diff excerpts 59,973 chars collected (44 files), 43 diff excerpts given to the LLM (38 in part), 12 changes in the LLM summary |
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
- Target version published 24 days ago
- **Release notes in range**: [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [v5.12.7](https://github.com/fastify/fastify/releases/tag/v5.12.7), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **Related issue candidates**
  - [#​7268 os.networkInterfaces() can throw and crash the process when listening on 0.0.0.0](https://github.com/fastify/fastify/issues/7268) (open)
  - [#​7231 Router-level errors (FST\_ERR\_MAX\_PARAM\_LENGTH, FST\_ERR\_BAD\_URL) bypass hooks, setErrorHandler and request logging](https://github.com/fastify/fastify/issues/7231) (open)
  - [#​7258 Using $ref in response work really strange/not at all](https://github.com/fastify/fastify/issues/7258) (open)
  - [#​7208 Explicit HEAD routes on \`/\` under a prefix ignore \`prefixTrailingSlash\`](https://github.com/fastify/fastify/issues/7208) (closed)
- diff excerpts 59,973 chars collected, 8 files omitted, 43 files given to the LLM (prompt budget)

### LLM interpretation

#### Known issues

- [#​7268 os.networkInterfaces() can throw and crash the process when listening on 0.0.0.0](https://github.com/fastify/fastify/issues/7268): Open report that `os.networkInterfaces()` can throw and crash the process when listening on `0.0.0.0`. It matters only if the server binds the wildcard address. The listen call passes only `port`, so the host comes from defaults or deployment config.
- [#​7231 Router-level errors (FST\_ERR\_MAX\_PARAM\_LENGTH, FST\_ERR\_BAD\_URL) bypass hooks, setErrorHandler and request logging](https://github.com/fastify/fastify/issues/7231): Open report that router-level errors such as `FST_ERR_MAX_PARAM_LENGTH` skip hooks, `setErrorHandler` and request logging. It lists 5.12.8 and earlier versions, so this bump does not introduce it. For our `:id` route and `onRequest` hook it matters only for malformed or over-long URLs.

#### Impact on our code

- `src/server.ts:22`: This runs on the `http2: true` server, so the HTTP/2 trailer fix applies. With a stream payload, the trailer is now sent after the stream ends. Confirm `server-timing` still arrives.
- `src/plugins/auth.ts:1`: `FastifyPluginAsync` is reported changed through referenced types such as `FastifyInstance` and `HTTPMethods`. A problem here would show up as a `tsc` error, not at runtime.
- `src/server.ts:1`: The default export is reported changed through `FastifyInstance` and `FastifyRouterOptions`, which gained the optional `compile` key. Cover it in the same `tsc` run.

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

<sub>bumplens, model: claude, package-lock.json, 5359fa8..88024ae, analyzed 2026-11-27 10:15 UTC</sub>
