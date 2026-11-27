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

The main changes in the table and the open "what changed" list below it show how behavior differs between 5.12.4 and 5.12.8, the security fixes included. The evidence for each change is in "Changes in detail" in the folded package details.

The rest of this page is the pull request comment bumplens posts, unchanged.

---

<!-- bumplens -->
## bumplens dependency change analysis

> [!WARNING]
> **Some changes have items a person should review.** Analyzed 1: 🟡 review 1.
>
> - `fastify` 5.12.4 → 5.12.8, 🟡 review: the declaration of `FastifyPluginAsync`, which we use, changed and 1 more (deterministic rule). Security change: 2 resolved, 0 introduced, 0 remaining. Main changes: statusCode clamped to 400-599, HTTP/2 trailers fixed, propertyNames lowercased.
>
> How verdicts are made is explained in "How to read this report" at the end.

| Package | Version | Type | Main changes | Verdict | Reason | Evidence |
|---|---|---|---|---|---|---|
| `fastify` | 5.12.4 → 5.12.8 | direct, patch | statusCode clamped to 400-599, HTTP/2 trailers fixed, propertyNames lowercased | 🟡 review | used `FastifyPluginAsync` changed and 1 more | releases partial |

### `fastify` 5.12.4 → 5.12.8: what changed

- **⚠️ May break existing code**
  - error statusCode: clamped to 400-599, else 500
  - headers schema: propertyNames enum/const lowercased
  - QUERY requests: empty body no longer rejected with 400
  - types: `addresses()` may return strings, hook `this` kept
- **new feature**
  - routerOptions.compile: new find-my-way compiler mode
  - onClose: accepts disposable objects
- **bug fix**
  - HTTP/2 trailers: Transfer-Encoding no longer set
  - custom content-type parsers: sync throws now caught
  - fallback error handler: aborts if headers already sent
  - reply.header: set-cookie arrays are copied
  - reply.mediaType: content-type read via getHeader
- **internal change**
  - internals: FIFO content-type cache, single getter read

<details><summary><b>fastify</b> 5.12.4 → 5.12.8: 🟡 review, used <code>FastifyPluginAsync</code> changed and 1 more</summary>

### Changes in detail (5.12.4 → 5.12.8)

#### ⚠️ May break existing code

- **error statusCode: clamped to 400-599, else 500**: Before, the error status was `err.statusCode || err.status` whenever it was `>= 400`, so values like `600` or `999` passed through. Now `err.statusCode` is used only when it is between 400 and 599, then `err.status` in the same range, and otherwise `500`. This applies when an error is sent on a reply with no explicit status or with status 200. _(behavior change)_ Evidence: `lib/error-status.js:6-15`, [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **headers schema: propertyNames enum/const lowercased**: Before, `enum` and `const` values inside a headers schema `propertyNames` kept their case, so allow-lists or deny-lists of header names did not match the lowercased request headers. Now those values are lowercased, but only inside `propertyNames`. A `$ref` inside `propertyNames` is not normalized and emits the new `FSTSEC003` warning. Validation results can change for routes whose `headers` schema uses `propertyNames`. _(bug fix)_ Evidence: `lib/validation.js:13-83` (partly seen), `lib/warnings.js:7-100`, [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [GHSA-389g-gv7q-r4x8](https://osv.dev/vulnerability/GHSA-389g-gv7q-r4x8)
- **QUERY requests: empty body no longer rejected with 400**: Before, a request on the method branch shown here that had a `Content-Type` but an empty body got a 400 `FST_ERR_ROUTE_MISSING_CONTENT`. Now that check is removed. The error stays exported but is never thrown. A missing `Content-Type` still returns `FST_ERR_ROUTE_MISSING_CONTENT_TYPE`. The notes identify this as the HTTP `QUERY` method. The method condition itself is cut from the shown diff. _(behavior change)_ Evidence: `lib/handle-request.js:6-64` (partly seen), `lib/errors.js:460-466`, [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6)
- **types: `addresses()` may return strings, hook `this` kept**: `FastifyInstance.addresses()` was typed `AddressInfo[]` and is now `Array<AddressInfo | string>` to allow socket paths. TypeScript code that reads `.port` on the items without narrowing stops compiling. Route shorthand hooks now keep the `this` type of the hook they wrap, and `RouteShorthandOptions` gains `logSerializers`. The 5.12.6 notes also mention restricted route lookup method types, which are not in the shown diff. _(bug fix)_ Evidence: `types/instance.d.ts:130-136` (partly seen), `types/route.d.ts:46-74`, [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `fastify: FastifyInstance changed`, `fastify: RouteShorthandOptions changed`

#### new feature

- **routerOptions.compile: new find-my-way compiler mode**: This adds a new `routerOptions.compile` option. When it is `true`, the main and 404 routers are compiled at `preReady`, and find-my-way lazily recompiles routes added or removed later. The option is off unless set. For all apps, `find-my-way` moves from `^9.6.0` to `^9.10.0`, and routing now calls `router.lookup` through a wrapper instead of a bound copy. Evidence: `lib/route.js:6-121` (partly seen), `fastify.js:1-411` (partly seen), `fastify.d.ts:97-103`, `docs/Reference/Server.md:43-49` (partly seen), `package.json dependencies.find-my-way`, [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **onClose: accepts disposable objects**: The 5.12.8 notes state that `onClose` now supports disposables. The diff adds helpers that call `Symbol.asyncDispose` or `Symbol.dispose` and forward errors to `done`. The hunk that wires them into `onClose` is cut. Existing function hooks are not shown to change. Evidence: `fastify.js:1-411` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)

#### bug fix

- **HTTP/2 trailers: Transfer-Encoding no longer set**: Before, any reply with trailers got `Transfer-Encoding: chunked`, a header that HTTP/2 forbids. This lines up with the HTTP/2 trailer DoS advisory. Now that header is added only for HTTP/1 replies, and `Trailer` is still set. The 5.12.8 notes also state that stream trailers are now sent after the stream actually finishes. That hunk is not in the shown diff. Evidence: `lib/reply.js:95-620` (partly seen), [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), [GHSA-4mh8-r7rc-xpvc](https://osv.dev/vulnerability/GHSA-4mh8-r7rc-xpvc)
- **custom content-type parsers: sync throws now caught**: Before, a custom parser `fn` that threw synchronously propagated out of `ContentTypeParser.run`. Now the throw is caught and passed to `done`, so the request fails through the normal error path. Lookups that resolve to a custom parser by media type are now also cached. This only applies to custom parsers. Evidence: `lib/content-type-parser.js:140-234` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **fallback error handler: aborts if headers already sent**: Before, if the fallback error handler ran after the response had started (for example a stream that timed out after its headers were sent), `writeHead` could raise an uncaught `ERR_HTTP_HEADERS_SENT`. Now the handler checks `headersSent` and `destroyed` and destroys the raw response with the error instead. The rest of this hunk is cut in the shown diff. Evidence: `lib/error-handler.js:33-56` (partly seen)
- **reply.header: set-cookie arrays are copied**: Before, `reply.header('set-cookie', array)` stored the caller's array. Later `set-cookie` calls pushed into it, so a module-level array could grow across requests. Now the array is copied with `slice()` when it is stored. Evidence: `lib/reply.js:95-620` (partly seen), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6)
- **reply.mediaType: content-type read via getHeader**: Before, `reply.mediaType` read `content-type` only from Fastify's internal header map. Now it goes through `reply.getHeader('content-type')`. The 5.12.6 notes state this resolves the value from raw response headers as well. Evidence: `lib/reply.js:95-620` (partly seen), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6)

#### internal change

- **internals: FIFO content-type cache, single getter read**: The shared cache of parsed content-types switched from LRU to FIFO (100 entries), and the port regex is now defined at module level. The parser `done` callback now uses `runInAsyncScope` instead of `AsyncResource.bind`. `getDecorator` on instance decorators now reads a getter once instead of twice, which only changes behavior for getters with side effects. Evidence: `lib/content-type.js:1-88`, `lib/request.js:20-267`, `lib/content-type-parser.js:140-234` (partly seen), `lib/decorate.js:38-49`, [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)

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
| 📦 What changed | not used for the verdict directly (see the LLM interpretation) | 54 files changed (3 added, 0 removed), code 14, bundle 1, types 3, docs 11, tests 24, API `fastify` both: 58 changes, 1 package.json change, diff excerpts 59,964 chars collected (48 files), 21 diff excerpts given to the LLM (13 in part), 12 changes in the LLM summary |
| 🛡️ Known issues | none | 2 OSV ids (2 with details), 2 resolved, 4 upstream issue candidates (unconfirmed), 4 release notes in range, releases partial, not deprecated |
| 🎯 Our code | 🟡 used `FastifyPluginAsync` changed, 🟡 used `default` changed | 2 references (2 files), 2 use a changed declaration |

### What to check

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
- diff excerpts 59,964 chars collected, 4 files omitted, 21 files given to the LLM (prompt budget)

### LLM interpretation

#### Known issues

- [#​7268 os.networkInterfaces() can throw and crash the process when listening on 0.0.0.0](https://github.com/fastify/fastify/issues/7268): Open candidate: when the server binds to `0.0.0.0`, `logServerAddress()` calls `os.networkInterfaces()` without a guard, which can crash the process on some platforms. This matters if our server listens on `0.0.0.0`. The listen call is not in our usage snippets.
- [#​7231 Router-level errors (FST\_ERR\_MAX\_PARAM\_LENGTH, FST\_ERR\_BAD\_URL) bypass hooks, setErrorHandler and request logging](https://github.com/fastify/fastify/issues/7231): Open candidate, reported for 5.9.0 through 5.12.8, so not introduced by this range: router-level errors such as `FST_ERR_BAD_URL` skip hooks and `setErrorHandler`, which would include our `onRequest` hook.
- [#​7258 Using $ref in response work really strange/not at all](https://github.com/fastify/fastify/issues/7258): Open candidate reported on 5.12.8 about `$ref` in response schemas. The body is truncated, so the defect is unconfirmed. It only matters if we use `$ref` in response schemas.

#### Impact on our code

- `src/plugins/auth.ts:1`: `FastifyPluginAsync` (FastifyPluginAsync) is flagged as changed only through referenced types (`FastifyInstance`, `HTTPMethods`). Its own signature text is identical. `decorateRequest` and the `onRequest` hook are not shown to change, so a TypeScript build is the check here. Routes in this plugin that throw errors with a `statusCode` outside 400-599 now respond with 500.
- `src/server.ts:1`: `Fastify({logger: true, http2: true})` (default) runs the HTTP/2 path, so the trailer fix and GHSA-4mh8-r7rc-xpvc apply if any route uses `reply.trailer`. The snippet does not show trailers. The `default` export change comes from `FastifyRouterOptions` gaining an optional `compile` field, which is additive and does not affect this call.

#### Recommendation

Take the upgrade. It resolves GHSA-389g-gv7q-r4x8 and GHSA-4mh8-r7rc-xpvc, and GHSA-4mh8-r7rc-xpvc concerns the HTTP/2 mode we enable. The 5.12.8 notes also list a third advisory fix. Before merging, run the TypeScript build to confirm the plugin typings and any `addresses()` callers. Also search for errors thrown with a `statusCode` outside 400-599 and for `headers` schemas using `propertyNames`, since both now behave differently. If any route sends trailers over HTTP/2, exercise it once. The registry data lists no later versions.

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

<sub>bumplens, model: claude, package-lock.json, 5359fa8..88024ae, analyzed 2026-11-27 03:18 UTC</sub>
