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
> **Some changes have items a person should review.** Analyzed 1.
>
> - `fastify` 5.12.4 → 5.12.8 (direct, patch), 🟡 review: the declaration of `FastifyPluginAsync`, which we use, changed and 1 more (deterministic rule). Security change: 2 resolved, 0 introduced, 0 remaining. Main changes: HTTP/2 trailer crash fixed, error status 400-599 only, propertyNames lowercased. Evidence: releases partial.
>
> How verdicts are made is explained in "How to read this report" at the end.

### `fastify` 5.12.4 → 5.12.8

**Verdict**: 🟡 review. Merge after the type check passes and the `server-timing` trailer is seen arriving over HTTP/2. The upgrade closes the HTTP/2 trailer exception that this server's setup matches.

#### Before merging, check

1. **Confirm the `server-timing` trailer arrives over HTTP/2**: `src/server.ts:5` creates the server with `http2: true` and `src/server.ts:22` sets a `server-timing` trailer on the route from `src/server.ts:9`, the exact path the trailer fixes changed. If the trailer or the body is lost, clients stop receiving it. Start the server on this branch, request the route with a `node:http2` client (the added upstream test uses `http2.connect`), and confirm both the body and the trailer arrive. Evidence: `src/server.ts:5`, `src/server.ts:22`, `src/server.ts:9`, [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `test/http2/plain.test.js:69-82` (partly seen), `test/reply-trailers.test.js:5-14` (partly seen), [GHSA-4mh8-r7rc-xpvc](https://osv.dev/vulnerability/GHSA-4mh8-r7rc-xpvc)
2. **Run the type check on the plugin and server entry files**: `src/plugins/auth.ts:5` annotates the auth plugin as `FastifyPluginAsync` and `src/server.ts:5` calls the default export; both resolve to types that changed transitively (`FastifyInstance`, `HTTPMethods`, `FastifyRouterOptions`), and the notes mention restricted route lookup methods. A narrowed type would show up as a compile error. Run the project's TypeScript check, for example `tsc --noEmit`, on this branch. Evidence: `fastify: FastifyPluginAsync changed`, `fastify: default changed`, `src/plugins/auth.ts:5`, `src/server.ts:5`, `types/instance.d.ts:131-135` (partly seen), `types/route.d.ts:47-52` (partly seen), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6)

#### What changed

- **⚠️ May break existing code**
  - error replies: `statusCode` outside 400 to 599 now becomes 500
  - headers schema: `propertyNames` `enum`/`const` now lowercased _(not in the usage shown)_
  - `reply.mediaType`: now reflects `content-type` set on `reply.raw`
  - types: `addresses()` now returns `Array<AddressInfo | string>` _(not in the usage shown)_
- **new feature**
  - `routerOptions.compile`: new opt-in find-my-way compiler mode _(not in the usage shown)_
- **bug fix**
  - HTTP/2: replies with trailers no longer raise an unhandled exception _(applies to our code: `src/server.ts:5`)_
  - error after headers were sent: reply aborted instead of crashing
  - trailers on a stream payload: now sent after the stream finishes
  - `reply.header`: a `set-cookie` array is now copied, not stored _(not in the usage shown, per the release notes)_
  - types: hook `this` restored, route lookup methods restricted _(an API our code uses)_
  - custom content-type parsers: synchronous throws are now contained _(not in the usage shown)_
- **internal change**
  - dependency: `find-my-way` range raised from `^9.6.0` to `^9.10.0`

<details><summary><b>fastify</b> 5.12.4 → 5.12.8: 🟡 review, used <code>FastifyPluginAsync</code> changed and 1 more</summary>

### Changes in detail (5.12.4 → 5.12.8)

#### ⚠️ May break existing code

- **error replies: `statusCode` outside 400 to 599 now becomes 500**: Before, an error's `statusCode` (or `status` when `statusCode` was falsy) was passed to `reply.code` whenever it was `>= 400`, including values above 599. Now only 400 to 599 is used and anything else becomes 500; `status` is also consulted when `statusCode` is set but out of range, so such an error can now get its `status` where it got 500. Applies when the reply has no status code yet or it is still 200. _(behavior change)_ Evidence: `lib/error-status.js:7-14`, `test/reply-error.test.js:246-262` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **headers schema: `propertyNames` `enum`/`const` now lowercased**: Before, header names listed in `enum` or `const` under `propertyNames` of a route `headers` schema kept their case, so a list written in canonical case (such as `X-Api-Key`) never matched the lowercase names Node.js exposes. Now those values are lowercased, inside `propertyNames` only, so a deny-list that requests slipped past now rejects them. A `$ref` inside `propertyNames` is not normalized and emits the new `FSTSEC003` warning. _(bug fix, not in the usage shown)_ Evidence: `lib/validation.js:71-82` (partly seen), `docs/Reference/Validation-and-Serialization.md:168-177` (partly seen), `test/schema-validation.test.js:1922-1933` (partly seen), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [GHSA-389g-gv7q-r4x8](https://osv.dev/vulnerability/GHSA-389g-gv7q-r4x8), `src/server.ts:9`
- **`reply.mediaType`: now reflects `content-type` set on `reply.raw`**: Before, the getter read only Fastify's own reply header store, so a `content-type` set with `reply.raw.setHeader` was not seen. Now it reads through `getHeader('content-type')`, and the added test expects `application/json` after a raw `setHeader`. Code that read `reply.mediaType` in that situation gets a different value. _(bug fix)_ Evidence: `lib/reply.js:96-100` (partly seen), `test/reply-media-type.test.js:130-140` (partly seen), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6)
- **types: `addresses()` now returns `Array<AddressInfo | string>`**: Before, `addresses()` on a `FastifyInstance` was typed as `AddressInfo[]`. Now it is `Array<AddressInfo | string>`, which the 5.12.8 notes describe as allowing socket path strings. TypeScript code that reads `.port` or `.address` from an element without narrowing no longer compiles. No runtime change is shown. _(bug fix, not in the usage shown)_ Evidence: `types/instance.d.ts:131-135` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/plugins/auth.ts:6`, `src/plugins/auth.ts:7`, `src/server.ts:7`, `src/server.ts:9`, `src/server.ts:27`

#### new feature

- **`routerOptions.compile`: new opt-in find-my-way compiler mode**: New option: `routerOptions.compile` (typed `compile?: boolean`) makes Fastify call `router.compile()` to use find-my-way's compiler mode, per the 5.12.8 notes; it did not exist in 5.12.4. Nothing changes unless the option is set. The regenerated config validator hunk is cut, so the option's validation is not shown beyond a test that imports `FST_ERR_INIT_OPTS_INVALID`. _(not in the usage shown)_ Evidence: `fastify.d.ts:98-102`, `lib/route.js:113-120` (partly seen), `docs/Reference/Server.md:44-48` (partly seen), `test/router-compile.test.js:1-14` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/server.ts:5`

#### bug fix

- **HTTP/2: replies with trailers no longer raise an unhandled exception**: Before, a reply that set trailers on an HTTP/2 server could raise an unhandled exception, which the advisory classes as a denial of service. The 5.12.5 notes state the fix, and the added test shows an `http2: true` server answering a route that calls `reply.trailer` without using `transfer-encoding`. The hunks that implement it are not among the shown diff lines. _(applies to our code: `src/server.ts:5`)_ Evidence: [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), `test/http2/plain.test.js:69-82` (partly seen), [GHSA-4mh8-r7rc-xpvc](https://osv.dev/vulnerability/GHSA-4mh8-r7rc-xpvc), `src/server.ts:5`, `src/server.ts:22`
- **error after headers were sent: reply aborted instead of crashing**: Before, when `handlerTimeout` expired on a streaming response whose headers were already sent, Fastify tried to send an error response, which raised an uncaught `ERR_HTTP_HEADERS_SENT` and crashed the server (GHSA-3qgw-9275-xf8w, per the 5.12.8 notes and the regression test). Now the fallback error path checks `reply.raw.headersSent` and `reply.raw.destroyed` and aborts the in-flight response instead. The hunk is cut, so the abort itself is not shown. Evidence: `lib/error-handler.js:34-39` (partly seen), `test/handler-timeout.test.js:203-209` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **trailers on a stream payload: now sent after the stream finishes**: The 5.12.8 notes state that trailers for a stream payload are now sent after the stream actually finishes. The implementing hunks are not among the shown diff lines, only a reworked trailers test that reads trailers over `node:http`. What happened before is not shown, so whether a client can observe a different result is not settled. Applies when `reply.trailer` is used and the payload is a stream. Evidence: [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `test/reply-trailers.test.js:5-14` (partly seen), `src/server.ts:22`
- **`reply.header`: a `set-cookie` array is now copied, not stored**: The 5.12.6 notes state that an array passed as `set-cookie` to `reply.header` is copied instead of being kept by reference; the hunk is not among the shown diff lines. Code that mutated the same array after the call would have changed the header before and no longer does, which is the only case where the result differs. _(not in the usage shown, per the release notes)_ Evidence: [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), `src/plugins/auth.ts:8`, `src/server.ts:22`
- **types: hook `this` restored, route lookup methods restricted**: `RouteShorthandHook` now carries the hook's `this` (`ThisParameterType<T>`), so `this` inside route-level hooks is typed as the instance again, and the notes add `logSerializers` to `RouteShorthandOptions`. The 5.12.6 notes also state that route lookup method types were restricted; that hunk is not shown, so whether it rejects code that compiled is not settled. These reach `FastifyInstance`, `FastifyPluginAsync` and the default export transitively. Types only. _(an API our code uses)_ Evidence: `types/route.d.ts:47-52` (partly seen), `test/types/route.tst.ts:59-71` (partly seen), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `fastify: FastifyPluginAsync changed`, `fastify: default changed`, `src/plugins/auth.ts:5`, `src/server.ts:5`
- **custom content-type parsers: synchronous throws are now contained**: The 5.12.8 notes state that a synchronous throw from a custom content type parser is now contained; that hunk is not shown, so the resulting response is not confirmed. The shown lines also cache a matched custom parser per content-type string and run the parser callback through `runInAsyncScope` instead of `AsyncResource.bind`, keeping the request's async context. Applies when `addContentTypeParser` is used. _(not in the usage shown)_ Evidence: [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `lib/content-type-parser.js:141-214` (partly seen), `test/content-type-parser-async-context.test.js:1-10` (partly seen), `test/custom-parser.4.test.js:7-15` (partly seen), `src/plugins/auth.ts:6`, `src/plugins/auth.ts:7`, `src/server.ts:7`, `src/server.ts:9`, `src/server.ts:27`

#### internal change

- **dependency: `find-my-way` range raised from `^9.6.0` to `^9.10.0`**: The router dependency's minimum moves from `^9.6.0` to `^9.10.0`, so installs that resolved an older 9.x now pull at least 9.10.0. The routing entry point also changed from a bound `router.lookup` to a wrapper that calls `router.lookup` on each request, because `router.compile()` replaces that method. What changed inside `find-my-way` itself is not part of this evidence. Evidence: `package.json dependencies.find-my-way`, `lib/route.js:113-120` (partly seen)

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
| 📦 What changed | no install script added or changed (see the LLM interpretation for the rest) | 54 files changed (3 added, 0 removed), code 14, bundle 1, types 3, docs 11, tests 24, API `fastify`: 58 changes, 1 package.json change, diff excerpts 59,973 chars collected (44 files), 43 diff excerpts given to the LLM (38 in part), 12 changes in the LLM summary |
| 🛡️ Known issues | none | 2 OSV ids (2 with details), 2 resolved, 4 upstream issue candidates (unconfirmed), 4 release notes in range, releases partial, not deprecated |
| 🎯 Our code | 🟡 used `FastifyPluginAsync` changed, 🟡 used `default` changed | 2 references (2 files), 2 use a changed declaration |

### What the rules flag

- The type declarations of 2 exports our code uses changed. Run the type check, and check the behavior of the code that uses what changed.
  - `FastifyPluginAsync` is declared the same, but types it references (FastifyInstance, HTTPMethods, preSerializationAsyncHookHandler) changed: `FastifyInstance` (`…listeningOrigin: string; addresses(): AddressInfo[]; withTypeProvider<Provider extends FastifyTypeP…` → `…listeningOrigin: string; addresses(): Array<AddressInfo | string>; withTypeProvider<Provider extend…`). Used at `src/plugins/auth.ts:1`.
  - `default` is declared the same, but types it references (FastifyInstance, fastify, fastify.FastifyRouterOptions) changed: `FastifyInstance` (`…listeningOrigin: string; addresses(): AddressInfo[]; withTypeProvider<Provider extends FastifyTypeP…` → `…listeningOrigin: string; addresses(): Array<AddressInfo | string>; withTypeProvider<Provider extend…`), `fastify` (`…'onMaxParamLength' | 'querystringParser'> & { defaultRoute?: (req: RawRequestDefaultExpression<RawS…` → `…'onMaxParamLength' | 'querystringParser'> & { compile?: boolean; defaultRoute?: (req: RawRequestDef…`), `fastify.FastifyRouterOptions` (`…'onMaxParamLength' | 'querystringParser'> & { defaultRoute?: (req: RawRequestDefaultExpression<RawS…` → `…'onMaxParamLength' | 'querystringParser'> & { compile?: boolean; defaultRoute?: (req: RawRequestDef…`). Used at `src/server.ts:1`.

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

- **Public API changes** (`fastify`)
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
- Target version published 26 days ago
- **Release notes in range**: [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [v5.12.7](https://github.com/fastify/fastify/releases/tag/v5.12.7), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **Related issue candidates**
  - [#​7231 Router-level errors (FST\_ERR\_MAX\_PARAM\_LENGTH, FST\_ERR\_BAD\_URL) bypass hooks, setErrorHandler and request logging](https://github.com/fastify/fastify/issues/7231) (open)
  - [#​7258 Using $ref in response work really strange/not at all](https://github.com/fastify/fastify/issues/7258) (open)
  - [#​7268 os.networkInterfaces() can throw and crash the process when listening on 0.0.0.0](https://github.com/fastify/fastify/issues/7268) (closed)
  - [#​7208 Explicit HEAD routes on \`/\` under a prefix ignore \`prefixTrailingSlash\`](https://github.com/fastify/fastify/issues/7208) (closed)
- diff excerpts 59,973 chars collected, 8 files omitted, 43 files given to the LLM (prompt budget)

### LLM interpretation

#### Known issues

- [#​7231 Router-level errors (FST\_ERR\_MAX\_PARAM\_LENGTH, FST\_ERR\_BAD\_URL) bypass hooks, setErrorHandler and request logging](https://github.com/fastify/fastify/issues/7231): Candidate, not confirmed. Reported against 5.12.8 and, per the issue, earlier 5.x versions as well, so it is not new in this range. If accurate, requests the router itself rejects (bad URL, over-long `:id`) would be answered without running the `onRequest` key check in `src/plugins/auth.ts:7` or the request logging enabled in `src/server.ts:5`.

#### Impact on our code

- `src/server.ts:22`: `reply.trailer` on an HTTP/2 server is the path the trailer exception fix and the stream trailer timing fix changed; trailer delivery should be confirmed once.
- `src/server.ts:5`: `http2: true` puts this server on the fixed HTTP/2 trailer path. Only `logger` and `http2` are passed, so `routerOptions.compile` and `handlerTimeout` are not opted into.
- `src/plugins/auth.ts:5`: `FastifyPluginAsync` resolves to instance and hook types that changed transitively; a type check confirms the plugin still compiles.
- `src/server.ts:9`: The `headers` schema has only `type`, `properties` and `required`, no `propertyNames`, so the lowercasing change and `FSTSEC003` do not touch this route.
- `src/plugins/auth.ts:8`: Sets 401 explicitly and sends a plain object, so the error status clamp does not change this reply.

</details>

<details><summary>How to read this report</summary>

- **Verdict**: ✅ safe means no risk signal was found in the collected evidence; it is not a guarantee. 🟡 review means there are items a person should check, 🔴 risky means there is evidence the upgrade will cause problems as is, and ⚪ unknown means there was nothing to base a verdict on.
- **Rules**: deterministic rules (a used export removed or redeclared, the type entry of a used path gone, new or remaining vulnerabilities, deprecation, an install script added or changed, a repository change) set a floor. The final verdict is never below that floor. Without a floor the LLM verdict is used, and with neither the verdict is unknown. If the tarball, file diff, API, usage or vulnerability lookup fails, the verdict cannot be safe.
- **Type**: direct is a dependency written in `package.json`, transitive is a package those bring in. (dev) marks a package installed only through devDependencies, which no runtime dependency (dependencies, optionalDependencies) reaches. It does not change the verdict.
- **Evidence collection**: collected means the lookup succeeded, not that nothing is wrong. Partial means some results are missing.
- **References**: the number of `import`, `export from`, `require()` and `import()` statements that point at this package in git-tracked JS and TS files. They do not mean the code runs or that a vulnerability is reachable.
- **Vulnerabilities**: counted by OSV id. Resolved ones affect only the old version, remaining ones affect both, and introduced ones affect only the target version.
- **New packages**: a package new to the lockfile has no older version to compare with and is not analyzed. Only its known vulnerabilities (OSV), its deprecation and a script it runs on install (which only npm lockfiles record) are checked and listed; they do not enter a verdict.
- **Issue candidates**: upstream issues opened since the target version was published that mention it, without those marked as a feature request, documentation or a question. They are not confirmed defects of that version, and closed does not mean fixed.
- **LLM interpretation**: the LLM reading of the collected evidence, which includes guesses. Links and code locations are built by bumplens from evidence ids.

</details>

<sub>bumplens, model: claude, package-lock.json, 1f578da..c63c255, analyzed 2026-11-29 04:16 UTC</sub>
