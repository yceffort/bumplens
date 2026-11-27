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
> - `fastify` 5.12.4 → 5.12.8, 🟡 review: the declaration of `FastifyPluginAsync`, which we use, changed and 1 more (deterministic rule). Security change: 2 resolved, 0 introduced, 0 remaining. Main changes: errors clamp status to 400-599, propertyNames lowercased, HTTP/2 trailers fixed.
>
> How verdicts are made is explained in "How to read this report" at the end.

| Package | Version | Type | Main changes | Verdict | Reason | Evidence |
|---|---|---|---|---|---|---|
| `fastify` | 5.12.4 → 5.12.8 | direct, patch | errors clamp status to 400-599, propertyNames lowercased, HTTP/2 trailers fixed | 🟡 review | used `FastifyPluginAsync` changed and 1 more | releases partial |

### `fastify` 5.12.4 → 5.12.8

**Verdict**: 🟡 review. Can go in once an HTTP/2 request to `/items/:id` still returns the `server-timing` trailer and validates headers as before, the typecheck passes, and thrown errors keep 4xx/5xx statuses.

#### Before merging, check

1. **Test the `server-timing` trailer over HTTP/2**: src/server.ts:5 enables `http2: true` and src/server.ts:22 adds a trailer, the path the GHSA-4mh8-r7rc-xpvc fix changed; with a stream payload, trailers now go out after the stream ends. A regression would show as a missing `server-timing` trailer or a reset stream. Send an HTTP/2 request with `x-api-key` (src/plugins/auth.ts:7), for example `curl --http2-prior-knowledge -v`, and confirm the trailer arrives. Evidence: `src/server.ts:5`, `src/server.ts:22`, `src/plugins/auth.ts:7`, `test/http2/plain.test.js:69-82` (partly seen), `test/reply-trailers.test.js:5-14` (partly seen), [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), [GHSA-4mh8-r7rc-xpvc](https://osv.dev/vulnerability/GHSA-4mh8-r7rc-xpvc)
2. **Run the TypeScript typecheck on plugin and server**: src/plugins/auth.ts:1 types the plugin as `FastifyPluginAsync` and src/server.ts:1 imports the default export. Both are reported changed through `FastifyInstance` and router option types, and `addresses()` now returns `Array<AddressInfo | string>`. A type error would surface at src/plugins/auth.ts:1 or src/server.ts:5. Confirm with the project's typecheck, for example `tsc --noEmit`. Evidence: `src/plugins/auth.ts:1`, `src/server.ts:1`, `fastify: FastifyPluginAsync changed`, `fastify: default changed`, `types/instance.d.ts:131-135` (partly seen)
3. **Check status codes of errors thrown by `/items/:id`**: The handler at src/server.ts:9 is not fully shown. If it or a hook throws errors whose `statusCode` is above 599, or out of range with a `status` set, the response now gets 500 or that `status` instead of the old value. Search the handler for custom `statusCode`/`status` on thrown errors and run the tests that assert error statuses. Evidence: `src/server.ts:9`, `lib/error-status.js:7-14`, `test/reply-error.test.js:246-262` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
4. **Run tests for the `/items/:id` header validation**: src/server.ts:9 validates `headers` with `required`, and both the header schema transform and the request-part reads during validation were reworked (one of 12 hunks shown for the transform). A regression would let a request missing the header through or reject a valid one with 400. Send requests with and without the required header and compare statuses with 5.12.4. Evidence: `src/server.ts:9`, `lib/validation.js:71-82` (partly seen), `test/internals/validation.test.js:11-20` (partly seen), [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5)

#### What changed

- **⚠️ May break existing code**
  - thrown errors: `statusCode` outside 400-599 now yields 500
  - headers schema: `propertyNames` `enum`/`const` names now lowercased _(not in the usage shown)_
  - `reply.mediaType`: now reads `content-type` set via `reply.raw` _(not in the usage shown)_
  - types: `addresses()` now returns `Array<AddressInfo | string>` _(an API our code uses, not in the usage shown)_
- **new feature**
  - new `routerOptions.compile` for find-my-way compiler mode _(an API our code uses, not in the usage shown)_
- **bug fix**
  - with `http2`: trailer replies no longer use `transfer-encoding` _(applies to our code: `src/server.ts:5`)_
  - stream payloads: trailers now sent after the stream finishes
  - error after headers sent: response is aborted instead of crashing
  - `QUERY` requests: an empty body no longer raises an error _(not in the usage shown)_
  - custom content type parsers: synchronous throws are now contained _(not in the usage shown)_
  - types: shorthand route hooks keep `this`, accept `logSerializers` _(not in the usage shown)_
- **internal change**
  - dependency: `find-my-way` range raised to `^9.10.0`

<details><summary><b>fastify</b> 5.12.4 → 5.12.8: 🟡 review, used <code>FastifyPluginAsync</code> changed and 1 more</summary>

### Changes in detail (5.12.4 → 5.12.8)

#### ⚠️ May break existing code

- **thrown errors: `statusCode` outside 400-599 now yields 500**: Before, the status for an error was `err.statusCode || err.status`. It was sent as is when `>= 400` (so `600` went out unchanged) and 500 otherwise. Now `statusCode` is used only when it is within 400-599, then `status` under the same rule, else 500. This applies when a handler or hook throws or rejects and the reply has no status other than 200 yet. Errors with `statusCode` above 599, or with an out-of-range `statusCode` plus a valid `status`, now get a different status. _(behavior change)_ Evidence: `lib/error-status.js:7-14`, `test/reply-error.test.js:246-262` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **headers schema: `propertyNames` `enum`/`const` names now lowercased**: Before, `enum` and `const` values inside the `propertyNames` of a `headers` schema were compiled as written. A deny-list in canonical header case never matched the lowercase names Node.js exposes and could be bypassed. Now those values are lowercased, so requests carrying a listed header are rejected where they passed before. A `$ref` inside `propertyNames` is not normalized and now emits the new `FSTSEC003` warning. Applies only to header schemas that use `propertyNames`. _(bug fix, not in the usage shown)_ Evidence: `lib/validation.js:71-82` (partly seen), `docs/Reference/Validation-and-Serialization.md:168-177` (partly seen), `test/schema-validation.test.js:1922-1933` (partly seen), `lib/warnings.js:8-12` (partly seen), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [GHSA-389g-gv7q-r4x8](https://osv.dev/vulnerability/GHSA-389g-gv7q-r4x8), `src/server.ts:9`
- **`reply.mediaType`: now reads `content-type` set via `reply.raw`**: Before, `reply.mediaType` read only the headers stored through Fastify's own header map, so a `content-type` set with `reply.raw.setHeader()` was ignored. Now it uses `this.getHeader('content-type')`, which also sees the raw response header. The getter therefore returns a different value when the content type was set on the raw response. _(behavior change, not in the usage shown)_ Evidence: `lib/reply.js:96-100` (partly seen), `test/reply-media-type.test.js:130-140` (partly seen), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), `src/plugins/auth.ts:7`, `src/plugins/auth.ts:8`, `src/server.ts:22`
- **types: `addresses()` now returns `Array<AddressInfo | string>`**: Before, `FastifyInstance.addresses()` was typed as `AddressInfo[]`. Now it is `Array<AddressInfo | string>` to allow socket path strings. TypeScript code that reads `.port` or `.address` from the result without narrowing no longer compiles. Runtime behavior is not changed by this hunk. `FastifyInstance` is among the types through which `FastifyPluginAsync` and the default export are reported as changed. _(behavior change, an API our code uses, not in the usage shown)_ Evidence: `types/instance.d.ts:131-135` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `fastify: FastifyPluginAsync changed`, `fastify: default changed`, `src/plugins/auth.ts:6`, `src/plugins/auth.ts:7`, `src/server.ts:7`, `src/server.ts:9`, `src/server.ts:27`

#### new feature

- **new `routerOptions.compile` for find-my-way compiler mode**: Adds a `compile` boolean to `routerOptions` that uses the find-my-way compiler mode. Route lookup is now called through a wrapper instead of a bound `router.lookup`, because `router.compile()` replaces that method. The option is optional in the types; the shown hunks do not state its default value. _(an API our code uses, not in the usage shown)_ Evidence: `lib/route.js:113-120` (partly seen), `fastify.d.ts:98-102`, `docs/Reference/Server.md:44-48` (partly seen), `test/router-compile.test.js:1-14` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `fastify: default changed`, `src/server.ts:5`

#### bug fix

- **with `http2`: trailer replies no longer use `transfer-encoding`**: The 5.12.5 notes list the fix for an unhandled exception (denial of service) on HTTP/2 responses that carry trailers. The added test asserts that such responses no longer use `transfer-encoding`. The reply code hunks that implement it are not in the shown diff. Applies when the server runs with `http2: true` and a reply uses `reply.trailer()`. _(applies to our code: `src/server.ts:5`)_ Evidence: `test/http2/plain.test.js:69-82` (partly seen), [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [GHSA-4mh8-r7rc-xpvc](https://osv.dev/vulnerability/GHSA-4mh8-r7rc-xpvc), `src/server.ts:5`, `src/server.ts:22`
- **stream payloads: trailers now sent after the stream finishes**: The 5.12.8 notes state that trailers for stream payloads are now sent after the stream actually finishes, which implies they could go out earlier before. A new test reads trailers over a real HTTP connection. Applies only to replies that send a stream and use `reply.trailer()`. The implementing hunks are not shown, so the exact callback timing cannot be confirmed from this diff. Evidence: `test/reply-trailers.test.js:5-14` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/server.ts:22`
- **error after headers sent: response is aborted instead of crashing**: Before, when an error reached the fallback error handler after the response had started (for example a streaming reply hit by `handlerTimeout` after its headers were sent), Fastify tried to write a new error response. This raised an uncaught `ERR_HTTP_HEADERS_SENT` that could crash the server. Now, when `raw.headersSent` or `raw.destroyed` is true, it aborts the in-flight response instead. The 5.12.8 notes list this as the fix for GHSA-3qgw-9275-xf8w. Evidence: `lib/error-handler.js:34-39` (partly seen), `test/handler-timeout.test.js:203-209` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/server.ts:5`
- **`QUERY` requests: an empty body no longer raises an error**: Before, a `QUERY` request with an empty body failed with `FST_ERR_ROUTE_MISSING_CONTENT`. Now that error is no longer thrown (the code stays exported until v6) and the request proceeds. Applies only to routes registered for the `QUERY` method, which the route docs now list among the supported methods. _(not in the usage shown)_ Evidence: `lib/handle-request.js:7-11` (partly seen), `lib/errors.js:461-465`, `docs/Reference/Routes.md:33-37` (partly seen), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), `src/server.ts:9`
- **custom content type parsers: synchronous throws are now contained**: The 5.12.8 notes state that a synchronous throw from a parser registered with `addContentTypeParser()` is now contained instead of escaping request handling. The shown diff hunks do not include this code, so how the error is then reported is not visible here. Applies only to apps with custom content type parsers. _(not in the usage shown)_ Evidence: [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `test/custom-parser.4.test.js:7-15` (partly seen), `src/plugins/auth.ts:6`, `src/plugins/auth.ts:7`, `src/server.ts:7`, `src/server.ts:9`, `src/server.ts:27`
- **types: shorthand route hooks keep `this`, accept `logSerializers`**: Before, hooks passed in route shorthand options were typed without a `this` parameter, so `this` inside them was not typed as the Fastify instance. Now the hook's `this` type is kept. `RouteShorthandOptions` also gains an optional `logSerializers` field. Applies to TypeScript code passing hooks or `logSerializers` in route options. _(not in the usage shown)_ Evidence: `types/route.d.ts:47-73`, `test/types/route.tst.ts:59-71` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/server.ts:9`

#### internal change

- **dependency: `find-my-way` range raised to `^9.10.0`**: The `find-my-way` dependency range moves from `^9.6.0` to `^9.10.0`, so installs resolve a newer release of the router behind every route lookup. Every app gets this the same way. What changed between those router versions is not part of this evidence. Evidence: `package.json dependencies.find-my-way`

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

- [#​7231 Router-level errors (FST\_ERR\_MAX\_PARAM\_LENGTH, FST\_ERR\_BAD\_URL) bypass hooks, setErrorHandler and request logging](https://github.com/fastify/fastify/issues/7231): Open report that router errors such as `FST_ERR_MAX_PARAM_LENGTH` skip hooks, `setErrorHandler` and request logging, reported for 5.9.0 to 5.12.6 and 5.12.8, so not new in this range. An over-long `:id` on src/server.ts:9 would skip the `onRequest` hook in src/plugins/auth.ts:7 and the request log.
- [#​7268 os.networkInterfaces() can throw and crash the process when listening on 0.0.0.0](https://github.com/fastify/fastify/issues/7268): Open report that startup can crash when listening on `0.0.0.0` and `os.networkInterfaces()` throws. src/server.ts:27 passes only `port`, so it matters only if the deployment binds the server to `0.0.0.0` some other way.

#### Impact on our code

- `src/server.ts:22`: Uses `reply.trailer()` on an HTTP/2 server, the path the GHSA-4mh8-r7rc-xpvc fix changed. If this reply sends a stream, trailers now go out after it ends.
- `src/server.ts:5`: `http2: true` puts every trailer reply on the changed HTTP/2 path. `handlerTimeout` and `routerOptions.compile` are not set here.
- `src/server.ts:9`: Header schema uses `required`, not `propertyNames`, so the lowercasing fix does not reach it. Errors thrown by this handler with `statusCode` outside 400-599 would now produce 500.
- `src/plugins/auth.ts:1`: Typed as `FastifyPluginAsync`, which is reported changed through `FastifyInstance`; a compile error would surface here.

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

<sub>bumplens, model: claude, package-lock.json, 5359fa8..88024ae, analyzed 2026-11-27 10:57 UTC</sub>
