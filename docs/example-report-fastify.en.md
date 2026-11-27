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
> - `fastify` 5.12.4 → 5.12.8, 🟡 review: the declaration of `FastifyPluginAsync`, which we use, changed and 1 more (deterministic rule). Security change: 2 resolved, 0 introduced, 0 remaining. Main changes: HTTP/2 trailers fixed, post-header errors abort, header propertyNames lowercased.
>
> How verdicts are made is explained in "How to read this report" at the end.

| Package | Version | Type | Main changes | Verdict | Reason | Evidence |
|---|---|---|---|---|---|---|
| `fastify` | 5.12.4 → 5.12.8 | direct, patch | HTTP/2 trailers fixed, post-header errors abort, header propertyNames lowercased | 🟡 review | used `FastifyPluginAsync` changed and 1 more | releases partial |

### `fastify` 5.12.4 → 5.12.8

**Verdict**: 🟡 review. It can go in once the HTTP/2 trailer route and the `/items/:id` validation tests pass on 5.12.8. The evidence shows no code change is required.

#### Before merging, check

1. **Test the HTTP/2 route that sends the `server-timing` trailer**: src/server.ts:22 calls `reply.trailer()` on an `http2: true` server (src/server.ts:5). That is the path fixed for GHSA-4mh8-r7rc-xpvc, and 5.12.8 touched it again for stream trailers. A regression would drop `server-timing` or reset the stream. Confirm with a test like test/http2/plain.test.js: open `http2.connect` to the server, request that route, and assert that the `trailers` event carries `server-timing`. Evidence: `src/server.ts:22`, `src/server.ts:5`, [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `test/http2/plain.test.js:69-82` (partly seen), [GHSA-4mh8-r7rc-xpvc](https://osv.dev/vulnerability/GHSA-4mh8-r7rc-xpvc)
2. **Re-run `/items/:id` tests for params and header validation**: src/server.ts:9 validates `params` and a `headers` schema with `required`. Validation internals changed (lib/validation.js, test/internals/validation.test.js, only partly shown), and the router moves to `find-my-way` `^9.10.0` (dependencies.find-my-way). A regression would show up as wrong 400 or 404 responses. Confirm with `inject()` tests for a valid request, a missing required header and a mixed-case header name. Also check that the lockfile resolves `find-my-way` 9.10 or later. Evidence: `src/server.ts:9`, `lib/validation.js:71-82` (partly seen), `test/internals/validation.test.js:11-20` (partly seen), `package.json dependencies.find-my-way`

#### What changed

- **⚠️ May break existing code**
  - headers schema: `propertyNames` `enum`/`const` values now lowercased _(not in the usage shown)_
  - error status: codes outside 400-599 now fall back to 500
  - `QUERY` requests: empty body no longer raises an error _(not in the usage shown)_
  - reply: `mediaType` reads raw headers, set-cookie arrays are copied _(not in the usage shown)_
  - types: `addresses()` now returns `AddressInfo | string` items _(an API our code uses, not in the usage shown)_
- **new feature**
  - new opt-ins: `routerOptions.compile` and disposable `onClose` hooks _(not in the usage shown)_
- **bug fix**
  - with `http2`: trailer responses no longer crash the process _(applies to our code: `src/server.ts:5`)_
  - error after headers sent: response is aborted instead of crashing
  - stream payloads: trailers now sent after the stream finishes
  - custom content type parsers: synchronous throws are now contained _(not in the usage shown, per the release notes)_
- **internal change**
  - router: `find-my-way` range raised from `^9.6.0` to `^9.10.0`
  - content-type and validation internals: fewer reads, FIFO cache

<details><summary><b>fastify</b> 5.12.4 → 5.12.8: 🟡 review, used <code>FastifyPluginAsync</code> changed and 1 more</summary>

### Changes in detail (5.12.4 → 5.12.8)

#### ⚠️ May break existing code

- **headers schema: `propertyNames` `enum`/`const` values now lowercased**: Before, the `headers` schema normalization did not lowercase `enum` and `const` values inside `propertyNames`, so a mixed-case deny-list there never matched the lowercase names Node.js exposes (GHSA-389g-gv7q-r4x8). Now those values are lowercased inside `propertyNames` only. A `$ref` inside `propertyNames`, which the normalization cannot follow, emits the new `FSTSEC003` warning. src/server.ts:9 uses `type`, `properties` and `required` in its `headers` schema, with no `propertyNames`. _(bug fix, not in the usage shown)_ Evidence: `lib/validation.js:71-82` (partly seen), `docs/Reference/Validation-and-Serialization.md:168-177` (partly seen), `test/schema-validation.test.js:1922-1933` (partly seen), `lib/warnings.js:8-12` (partly seen), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [GHSA-389g-gv7q-r4x8](https://osv.dev/vulnerability/GHSA-389g-gv7q-r4x8), `src/server.ts:9`
- **error status: codes outside 400-599 now fall back to 500**: Before, the default error path used `err.statusCode || err.status` and kept any value of 400 or more, so `600` was sent as is. Now `statusCode` is used only within 400 to 599, then `status` within the same range, and otherwise `500`. This applies when a thrown or rejected error carries a status outside that range, or an invalid `statusCode` alongside a valid `status`. _(behavior change)_ Evidence: `lib/error-status.js:7-14`, `test/reply-error.test.js:246-262` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **`QUERY` requests: empty body no longer raises an error**: Before, a `QUERY` request with an empty body was rejected with `FST_ERR_ROUTE_MISSING_CONTENT`. Now that error is no longer thrown (the code stays exported until v6), and the request reaches the handler. This applies only to `QUERY` routes, and src/server.ts:9 is a `GET` route. _(behavior change, not in the usage shown)_ Evidence: `lib/handle-request.js:7-11` (partly seen), `lib/errors.js:461-465`, [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), `docs/Reference/Routes.md:33-37` (partly seen), `src/server.ts:9`
- **reply: `mediaType` reads raw headers, set-cookie arrays are copied**: `reply.mediaType` used to read only headers stored by `reply.header()`. It now reads through `getHeader`, so a `content-type` set with `reply.raw.setHeader()` is reflected. The 5.12.6 notes also state that a `set-cookie` array passed to `reply.header()` is now copied instead of stored, so mutating that array afterwards no longer changes the response. Our calls (src/plugins/auth.ts:8, src/server.ts:22) use neither. _(bug fix, not in the usage shown)_ Evidence: `lib/reply.js:96-100` (partly seen), `test/reply-media-type.test.js:130-140` (partly seen), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), `src/plugins/auth.ts:8`, `src/server.ts:22`
- **types: `addresses()` now returns `AddressInfo | string` items**: `FastifyInstance.addresses()` was typed `AddressInfo[]` and is now `Array<AddressInfo | string>` so that socket paths fit. TypeScript code that reads `.port` from its items without narrowing will stop compiling. Route shorthand hook types now keep `this`, and `RouteShorthandOptions` gains `logSerializers`. These changes reach `FastifyPluginAsync` and the default export through `FastifyInstance`, while their own signatures read the same. Our code (src/plugins/auth.ts:1, src/server.ts:1, src/server.ts:9, src/server.ts:27) calls no `addresses()` and passes no shorthand hooks. _(behavior change, an API our code uses, not in the usage shown)_ Evidence: `types/instance.d.ts:131-135` (partly seen), `types/route.d.ts:47-73`, `fastify: FastifyPluginAsync changed`, `fastify: default changed`, [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/plugins/auth.ts:1`, `src/server.ts:1`, `src/server.ts:9`, `src/server.ts:27`

#### new feature

- **new opt-ins: `routerOptions.compile` and disposable `onClose` hooks**: `routerOptions.compile: true` switches the router to `find-my-way` compiler mode. `onClose` hooks may now also be objects that implement `Symbol.asyncDispose` or `Symbol.dispose`. Nothing changes unless these are used: src/server.ts:5 passes no `routerOptions`, and src/plugins/auth.ts:7 registers only an `onRequest` hook. _(not in the usage shown)_ Evidence: `fastify.d.ts:98-102`, `lib/route.js:113-120` (partly seen), `test/router-compile.test.js:1-14` (partly seen), `docs/Reference/Hooks.md:481-490` (partly seen), `test/close-disposable.test.js:1-23` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/server.ts:5`, `src/plugins/auth.ts:7`

#### bug fix

- **with `http2`: trailer responses no longer crash the process**: Before, according to GHSA-4mh8-r7rc-xpvc and the 5.12.5 notes, a response with trailers served over HTTP/2 could raise an unhandled exception and take the process down. A new test now asserts that HTTP/2 trailer responses do not use `transfer-encoding`. The reply hunks that carry the fix are not among the shown lines. This applies with `http2: true` plus `reply.trailer()`, which is exactly src/server.ts:5 with src/server.ts:22. _(applies to our code: `src/server.ts:5`)_ Evidence: [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), `test/http2/plain.test.js:69-82` (partly seen), [GHSA-4mh8-r7rc-xpvc](https://osv.dev/vulnerability/GHSA-4mh8-r7rc-xpvc), `src/server.ts:5`, `src/server.ts:22`
- **error after headers sent: response is aborted instead of crashing**: Before, an error that reached the fallback error handler after the response headers were sent made Fastify try to write an error response, which raised an uncaught `ERR_HTTP_HEADERS_SENT`. The regression test uses a streaming reply whose `handlerTimeout` expires. Now the in-flight response is aborted and the server stays up, and the 5.12.8 notes list this as a security fix. src/server.ts:5 and src/server.ts:9 set no `handlerTimeout` (default `0`), but other late errors on a started response may take the same path. Evidence: `lib/error-handler.js:34-39` (partly seen), `test/handler-timeout.test.js:203-209` (partly seen), `lib/config-validator.js:4-5` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/server.ts:5`, `src/server.ts:9`
- **stream payloads: trailers now sent after the stream finishes**: The 5.12.8 notes state that trailers for stream payloads are now sent after the stream actually finishes. Only new trailer tests are shown, not the reply code itself. This applies to `reply.trailer()` with a stream payload. src/server.ts:22 adds a `server-timing` trailer, but the evidence does not show whether that route sends a stream. Evidence: [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `test/reply-trailers.test.js:5-14` (partly seen), `src/server.ts:22`
- **custom content type parsers: synchronous throws are now contained**: The 5.12.8 notes state that a synchronous throw from a custom content type parser is now contained. The shown parser hunks do not include that code. This applies only with `addContentTypeParser()`, and none of our calls (src/plugins/auth.ts:1, src/server.ts:1) use it. _(not in the usage shown, per the release notes)_ Evidence: [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/plugins/auth.ts:1`, `src/server.ts:1`

#### internal change

- **router: `find-my-way` range raised from `^9.6.0` to `^9.10.0`**: Every install now requires `find-my-way` `^9.10.0` instead of `^9.6.0`. The router lookup is now called through a wrapper instead of a bound function, so that compile mode can replace it. This evidence does not show what changed inside `find-my-way` between those versions. Evidence: `package.json dependencies.find-my-way`, `lib/route.js:113-120` (partly seen)
- **content-type and validation internals: fewer reads, FIFO cache**: The notes list these as performance changes, and every request goes through them. The content-type cache is now FIFO instead of LRU, parser lookups by media type are cached, string bodies are decoded once instead of per chunk, and validation reads each request part once. Parser callbacks now keep the request async context with `runInAsyncScope` instead of `AsyncResource.bind()`, and new tests cover split multi-byte characters and async context restore. Evidence: `lib/content-type-parser.js:141-214` (partly seen), `lib/content-type.js:62-68` (partly seen), `test/content-parser.test.js:769-779` (partly seen), `test/content-type-parser-async-context.test.js:1-10` (partly seen), `test/internals/validation.test.js:11-20` (partly seen), [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6)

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

- [#​7231 Router-level errors (FST\_ERR\_MAX\_PARAM\_LENGTH, FST\_ERR\_BAD\_URL) bypass hooks, setErrorHandler and request logging](https://github.com/fastify/fastify/issues/7231): This issue is open, and the report says 5.9.0 to 5.12.6 are affected too, so this bump does not introduce it. Router errors such as `FST_ERR_MAX_PARAM_LENGTH` on the src/server.ts:9 route would skip the `onRequest` hook (src/plugins/auth.ts:7) and request logging.
- [#​7268 os.networkInterfaces() can throw and crash the process when listening on 0.0.0.0](https://github.com/fastify/fastify/issues/7268): This is an open crash candidate when listening on `0.0.0.0`. src/server.ts:27 passes only `port`, so it matters only if the server is bound to the wildcard address some other way.

#### Impact on our code

- `src/server.ts:22`: This call runs on the HTTP/2 trailer path that was fixed for GHSA-4mh8-r7rc-xpvc and changed again for streams. Confirm that `server-timing` still arrives.
- `src/server.ts:5`: `http2: true` puts every response on the changed HTTP/2 path. No `handlerTimeout` or `routerOptions` is set, so the timeout and compile changes stay inactive.
- `src/server.ts:9`: Params and headers validation and route lookup run through changed internals and `find-my-way` `^9.10.0`. The schema has no `propertyNames`, so the GHSA-389g-gv7q-r4x8 fix does not change its result.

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

<sub>bumplens, model: claude, package-lock.json, 5359fa8..88024ae, analyzed 2026-11-27 07:40 UTC</sub>
