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
> - `fastify` 5.12.4 → 5.12.8, 🟡 review: the declaration of `FastifyPluginAsync`, which we use, changed and 1 more (deterministic rule). Security change: 2 resolved, 0 introduced, 0 remaining. Main changes: HTTP/2 trailer crash fixed, errors clamped to 400-599, header enums lowercased.
>
> How verdicts are made is explained in "How to read this report" at the end.

| Package | Version | Type | Main changes | Verdict | Reason | Evidence |
|---|---|---|---|---|---|---|
| `fastify` | 5.12.4 → 5.12.8 | direct, patch | HTTP/2 trailer crash fixed, errors clamped to 400-599, header enums lowercased | 🟡 review | used `FastifyPluginAsync` changed and 1 more | releases partial |

### `fastify` 5.12.4 → 5.12.8

**Verdict**: 🟡 review. Can merge once the HTTP/2 `server-timing` trailer is confirmed working and the typecheck passes. The bump also fixes the HTTP/2 trailer crash our server is exposed to.

#### Before merging, check

1. **Test the `server-timing` trailer over HTTP/2**: src/server.ts:5 starts the server with `http2: true` and src/server.ts:22 sets an async `server-timing` trailer, the exact path the trailer fixes change. Start the app and run `curl --http2-prior-knowledge -v -H 'x-api-key: test' http://localhost:3000/items/1`, then confirm the trailer is received and the process stays up. If the route returns a stream, also confirm the trailer arrives after the body. Evidence: `src/server.ts:5`, `src/server.ts:22`, [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `test/http2/plain.test.js:69-82` (partly seen), `test/reply-trailers.test.js:5-14` (partly seen)
2. **Run `tsc --noEmit` against the new type definitions**: src/plugins/auth.ts:1 types the plugin as `FastifyPluginAsync` and src/server.ts:1 uses the default export. Both are flagged as changed through referenced types (`FastifyInstance.addresses()` widened, shorthand hook `this` restored). Run the project's typecheck and confirm there are no new errors in those files. Evidence: `src/plugins/auth.ts:1`, `src/server.ts:1`, `fastify: FastifyPluginAsync changed`, `fastify: default changed`, `types/instance.d.ts:131-135` (partly seen), `types/route.d.ts:47-73`
3. **Check thrown errors use a `statusCode` in 400-599**: Errors thrown from the src/server.ts:9 handler or the src/plugins/auth.ts:7 hook now become 500 unless `statusCode` or `status` is 400 to 599, and a `statusCode` below 400 no longer masks `status`. Search our route code for errors given a custom `statusCode` or `status`, then run the route tests to confirm the response codes are unchanged. Evidence: `src/server.ts:9`, `src/plugins/auth.ts:7`, `lib/error-status.js:7-14`, `test/reply-error.test.js:246-262` (partly seen)

#### What changed

- **⚠️ May break existing code**
  - error status: `statusCode`/`status` outside 400-599 now yields 500
  - headers schema: `propertyNames` `enum`/`const` names now lowercased _(not in the usage shown)_
  - types: `addresses()` now returns `AddressInfo | string` entries _(not in the usage shown)_
  - `QUERY` requests with an empty body: no longer rejected _(not in the usage shown)_
- **new feature**
  - `routerOptions.compile`: new option for find-my-way compiler mode _(not in the usage shown)_
  - `onClose` hook: now accepts disposable objects _(not in the usage shown)_
- **bug fix**
  - with `http2`: `reply.trailer` responses no longer crash _(applies to our code: `src/server.ts:5`)_
  - errors after headers sent: response aborted instead of crashing
  - stream payloads: trailers now sent after the stream finishes
  - `reply.mediaType`: now reads a `content-type` set via `reply.raw` _(not in the usage shown)_
- **internal change**
  - body parsing: FIFO content-type cache, one-time string decode
  - `find-my-way` dependency raised from `^9.6.0` to `^9.10.0`

<details><summary><b>fastify</b> 5.12.4 → 5.12.8: 🟡 review, used <code>FastifyPluginAsync</code> changed and 1 more</summary>

### Changes in detail (5.12.4 → 5.12.8)

#### ⚠️ May break existing code

- **error status: `statusCode`/`status` outside 400-599 now yields 500**: Before, `err.statusCode || err.status` was used when it was 400 or more, otherwise 500. A truthy `statusCode` below 400 therefore hid a valid `status`, and values above 599 were passed on. Now `statusCode` is used only within 400 to 599, then `status` in that range, otherwise 500. This applies to errors from handlers and hooks when the reply has no status set or is still 200. _(behavior change)_ Evidence: `lib/error-status.js:7-14`, `test/reply-error.test.js:246-262` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **headers schema: `propertyNames` `enum`/`const` names now lowercased**: Fastify already lowercased header names in a `headers` schema before compiling it, but string values in `enum` and `const` inside `propertyNames` stayed as written, so a mixed-case deny-list never matched the lowercase names Node.js exposes. Those values are now lowercased too, so requests that slipped past such a list are rejected. A `$ref` inside `propertyNames`, which normalization does not reach, now emits warning `FSTSEC003`. _(bug fix, not in the usage shown)_ Evidence: `lib/validation.js:71-82` (partly seen), `docs/Reference/Validation-and-Serialization.md:168-177` (partly seen), `test/schema-validation.test.js:1922-1933` (partly seen), `lib/warnings.js:8-12` (partly seen), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [GHSA-389g-gv7q-r4x8](https://osv.dev/vulnerability/GHSA-389g-gv7q-r4x8), `src/server.ts:9`
- **types: `addresses()` now returns `AddressInfo | string` entries**: `FastifyInstance.addresses()` was typed `AddressInfo[]` and is now `Array<AddressInfo | string>` to cover socket paths, so TypeScript code reading `.port` off an entry without narrowing stops compiling. Route shorthand hooks now keep their `this` type and `RouteShorthandOptions` gains `logSerializers` (both additive). The 5.12.6 notes also state that route lookup methods are typed more strictly. _(behavior change, not in the usage shown)_ Evidence: `types/instance.d.ts:131-135` (partly seen), `types/route.d.ts:47-73`, [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/plugins/auth.ts:6`, `src/plugins/auth.ts:7`, `src/server.ts:7`, `src/server.ts:9`, `src/server.ts:27`
- **`QUERY` requests with an empty body: no longer rejected**: Before, a `QUERY` request without a body failed with `FST_ERR_ROUTE_MISSING_CONTENT`. Now the request reaches the handler with no body. The error code stays exported but is no longer thrown. This applies only to routes registered for the `QUERY` method. _(behavior change, not in the usage shown)_ Evidence: `lib/handle-request.js:7-11` (partly seen), `lib/errors.js:461-465`, `docs/Reference/Routes.md:33-37` (partly seen), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), `src/server.ts:9`

#### new feature

- **`routerOptions.compile`: new option for find-my-way compiler mode**: A new `compile` boolean on `FastifyRouterOptions` switches find-my-way into its compiler mode, which replaces `router.lookup`. To support that, the routing function now calls `router.lookup` on each request instead of a bound copy. It only takes effect when `compile` is set; the default is not visible in the cut config schema excerpt. _(not in the usage shown)_ Evidence: `fastify.d.ts:98-102`, `lib/route.js:113-120` (partly seen), `docs/Reference/Server.md:44-48` (partly seen), `test/router-compile.test.js:1-14` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/server.ts:5`
- **`onClose` hook: now accepts disposable objects**: `addHook('onClose', resource)` now also accepts an object implementing `Symbol.asyncDispose` or `Symbol.dispose`, and Fastify calls the matching method on `close()`. Function hooks work as before. _(not in the usage shown)_ Evidence: `docs/Reference/Hooks.md:481-490` (partly seen), `test/close-disposable.test.js:1-23` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/plugins/auth.ts:7`

#### bug fix

- **with `http2`: `reply.trailer` responses no longer crash**: Under `http2: true`, a response carrying trailers from `reply.trailer` could hit an unhandled exception and take the process down. The 5.12.5 notes list the fix for that advisory, and a new HTTP/2 test asserts that trailer responses no longer use `transfer-encoding`. The reply hunks that carry the code change are cut from the excerpt, so the exact fix is not visible. _(applies to our code: `src/server.ts:5`)_ Evidence: [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), `test/http2/plain.test.js:69-82` (partly seen), [GHSA-4mh8-r7rc-xpvc](https://osv.dev/vulnerability/GHSA-4mh8-r7rc-xpvc), `src/server.ts:5`, `src/server.ts:22`
- **errors after headers sent: response aborted instead of crashing**: When an error reached the fallback error handler after the headers were already sent (for example a streaming reply hitting `handlerTimeout`), Fastify tried to write a new error response and raised an uncaught `ERR_HTTP_HEADERS_SENT`. Now, if `reply.raw.headersSent` or `reply.raw.destroyed` is true, the in-flight response is aborted and the server stays up. The rest of the hunk is cut in the excerpt. Evidence: `lib/error-handler.js:34-39` (partly seen), `test/handler-timeout.test.js:203-209` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **stream payloads: trailers now sent after the stream finishes**: The 5.12.8 notes state that trailers on a stream payload are now sent once the stream has actually finished, rather than earlier. This applies when a route returns a stream and sets trailers with `reply.trailer`. The reply hunks are cut from the excerpt, so only the notes and the new trailer test support it. Evidence: [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `test/reply-trailers.test.js:5-14` (partly seen), `src/server.ts:22`
- **`reply.mediaType`: now reads a `content-type` set via `reply.raw`**: `reply.mediaType` read only the header store Fastify keeps, so a `content-type` set with `reply.raw.setHeader` was missed. It now reads through `reply.getHeader('content-type')`, and the new test shows it matching a header set on the raw response. _(not in the usage shown)_ Evidence: `lib/reply.js:96-100` (partly seen), `test/reply-media-type.test.js:130-140` (partly seen), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), `src/plugins/auth.ts:8`, `src/server.ts:22`

#### internal change

- **body parsing: FIFO content-type cache, one-time string decode**: The parsed content-type cache is now FIFO instead of LRU, and custom parser lookups are cached. String bodies are decoded once instead of per chunk (a test covers multi-byte characters split across chunks). The parser callback keeps the request async context via `runInAsyncScope` instead of `AsyncResource.bind`. The 5.12.8 notes also state that synchronous throws from custom content type parsers are now contained. Evidence: `lib/content-type-parser.js:141-214` (partly seen), `lib/content-type.js:62-68` (partly seen), `test/content-parser.test.js:769-779` (partly seen), `test/content-type-parser-async-context.test.js:1-10` (partly seen), [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **`find-my-way` dependency raised from `^9.6.0` to `^9.10.0`**: The router dependency range moves from `^9.6.0` to `^9.10.0`. Every install resolves the newer router, and route matching for all routes runs on it regardless of options. Evidence: `package.json dependencies.find-my-way`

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

- [#​7268 os.networkInterfaces() can throw and crash the process when listening on 0.0.0.0](https://github.com/fastify/fastify/issues/7268): Open report that `os.networkInterfaces()` can throw and crash the process when listening on `0.0.0.0`, through the address logging path. src/server.ts:27 passes only `port` and src/server.ts:5 enables `logger`, so this matters only if the deployment binds the wildcard address.
- [#​7231 Router-level errors (FST\_ERR\_MAX\_PARAM\_LENGTH, FST\_ERR\_BAD\_URL) bypass hooks, setErrorHandler and request logging](https://github.com/fastify/fastify/issues/7231): Router-level errors such as `FST_ERR_MAX_PARAM_LENGTH` reportedly skip hooks, `setErrorHandler` and request logging. The report lists 5.9.0 to 5.12.6 as affected too, so this bump neither adds nor fixes it.

#### Impact on our code

- `src/server.ts:22`: This trailer on the src/server.ts:5 HTTP/2 server is the case the 5.12.5 trailer fix covers. The bump removes a crash path here, and the response no longer carries `transfer-encoding`.
- `src/server.ts:9`: The `headers` schema uses `type`, `properties` and `required` with no `propertyNames`, so the header-name lowercasing fix does not change its validation.
- `src/plugins/auth.ts:1`: `FastifyPluginAsync` changed only through referenced types. A typecheck confirms the plugin does not depend on the changed members.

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

<sub>bumplens, model: claude, package-lock.json, 5359fa8..88024ae, analyzed 2026-11-27 08:49 UTC</sub>
