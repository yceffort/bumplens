<!-- markdownlint-disable MD024 MD033 MD041 -->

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

The first section of the package details, "What changed", shows how behavior differs between 5.12.4 and 5.12.8, the security fixes included, with the evidence for each change.

The rest of this page is the pull request comment bumplens posts, unchanged.

---

<!-- bumplens -->
## bumplens dependency change analysis

> [!WARNING]
> **Some changes have items a person should review.** Analyzed 1: 🟡 review 1.
>
> - `fastify` 5.12.4 → 5.12.8, 🟡 review: the declaration of `FastifyPluginAsync`, which we use, changed and 1 more (deterministic rule). Security change: 2 resolved, 0 introduced, 0 remaining. Main changes: This patch range fixes HTTP/2 trailer handling and a case-sensitivity bypass in header propertyNames, stops the fallbac….
>
> How verdicts are made is explained in "How to read this report" at the end.

| Package | Version | Type | Main changes | Verdict | Reason | Evidence |
|---|---|---|---|---|---|---|
| `fastify` | 5.12.4 → 5.12.8 | direct, patch | This patch range fixes HTTP/2 trailer handling and a case-sensitivity bypass in header propertyNames, stops the fallbac… | 🟡 review | used `FastifyPluginAsync` changed and 1 more | releases partial |

<details><summary><b>fastify</b> 5.12.4 → 5.12.8: 🟡 review, used <code>FastifyPluginAsync</code> changed and 1 more</summary>

### What changed (5.12.4 → 5.12.8)

**In one line**: This patch range fixes HTTP/2 trailer handling and a case-sensitivity bypass in header propertyNames, stops the fallback error handler from crashing on responses whose headers were already sent, limits error status codes to 400 through 599, and widens the addresses() type.

#### ⚠️ May break existing code

- Before, an error's statusCode was used whenever it was 400 or above, so values such as 600 or 999 were sent as is. The status field was used only when statusCode was falsy. Now statusCode is used only if it is between 400 and 599, then status if it is in that range, and otherwise 500. This applies when an error is sent while the reply has no explicit status (or still has 200), including errors thrown from hooks and handlers. _(behavior change)_ Evidence: `lib/error-status.js:6-15`, [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- Before, enum and const values inside a headers schema's propertyNames kept their original case. Mixed-case names therefore never matched the lowercased request headers, so deny-lists or allow-lists on header names did not apply as written. Now those values are lowercased, but only inside propertyNames. A $ref inside propertyNames emits the new FSTSEC003 warning because it is not normalized. This applies only to routes whose headers schema uses propertyNames. The diff is cut (2 of 10 hunks shown). _(behavior change)_ Evidence: `lib/validation.js:13-83` (partly seen), `lib/warnings.js:7-100`, [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [GHSA-389g-gv7q-r4x8](https://osv.dev/vulnerability/GHSA-389g-gv7q-r4x8)
- The return type of FastifyInstance.addresses() changes from AddressInfo\[\] to Array&lt;AddressInfo \| string&gt;. TypeScript code that reads .port or .address from its elements without narrowing will stop compiling. The 5.12.6 notes also say the types of route lookup methods were restricted, but that diff is not shown, and the instance.d.ts diff is cut (1 of 3 hunks shown). This affects type-checking only, not runtime. _(behavior change, an API our code uses)_ Evidence: `types/instance.d.ts:130-136` (partly seen), `fastify: FastifyInstance changed`, `fastify: default changed`, [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6)
- Before, in the branch for methods that must carry content (the notes identify this as HTTP QUERY), a request with a Content-Type but an empty body was rejected with 400 FST\_ERR\_ROUTE\_MISSING\_CONTENT. Now that check is gone and such requests reach the handler. FST\_ERR\_ROUTE\_MISSING\_CONTENT stays exported but is no longer thrown. This applies only to QUERY routes. _(behavior change)_ Evidence: `lib/handle-request.js:6-64` (partly seen), `lib/errors.js:460-466`, [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6)

#### new feature

- A new opt-in routerOptions.compile option makes Fastify call find-my-way compile() on the main and 404 routers at preReady. Routes changed later are recompiled lazily. To support this, routing now calls router.lookup through a wrapper instead of a bound function, and the find-my-way range rises from ^9.6.0 to ^9.10.0. Routing behavior is unchanged unless compile is true. Evidence: `lib/route.js:6-121` (partly seen), `fastify.js:1-411` (partly seen), `fastify.d.ts:97-103`, `docs/Reference/Server.md:43-49` (partly seen), `package.json dependencies.find-my-way`, [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- The 5.12.8 notes say onClose now supports disposables. fastify.js adds wrappers that call Symbol.asyncDispose or Symbol.dispose at close time and pass any error to done. How a disposable is handed to onClose is in a hunk that is not shown (3 of 4 hunks shown). Existing function hooks are unaffected. Evidence: `fastify.js:1-411` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)

#### bug fix

- Before, a reply with trailers always got Transfer-Encoding: chunked, a header that HTTP/2 forbids. Now that header is set only for HTTP/1 replies, and HTTP/2 uses native trailers. The 5.12.8 notes also say stream trailers are now sent after the stream actually finishes. This applies to servers created with http2: true that use reply.trailer(). The diff is cut (3 of 7 hunks shown), and GHSA-4mh8-r7rc-xpvc, fixed in this range, concerns HTTP/2 trailer responses. Evidence: `lib/reply.js:95-620` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [GHSA-4mh8-r7rc-xpvc](https://osv.dev/vulnerability/GHSA-4mh8-r7rc-xpvc), `src/server.ts:1`
- Before, if an error reached the fallback error handler after response headers were sent (for example, a stream timing out mid-response), writeHead was called again. That could raise an uncaught ERR\_HTTP\_HEADERS\_SENT and end the process. Now the in-flight response is destroyed instead. This applies only when the fallback handler runs on a response that has started or been destroyed. The diff is cut (1 of 2 hunks shown). Evidence: `lib/error-handler.js:33-56` (partly seen)
- Before, a synchronous throw from a custom content type parser propagated out of the parser call. Now the throw is caught and passed to done, so it is handled as a request error. This applies to parsers registered with addContentTypeParser that do not use asString or asBuffer. The diff is cut (3 of 7 hunks shown). Evidence: `lib/content-type-parser.js:140-234` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `fastify: AddContentTypeParser changed`, `fastify: FastifyContentTypeParser changed`
- reply.mediaType used to read only headers stored through reply.header. It now uses getHeader, which the notes say also resolves headers set on the raw response. Passing an array for set-cookie to reply.header used to store the caller's array, so later set-cookie calls pushed into it and a shared constant could grow across requests. Now the array is copied. This applies when those reply APIs are used. Evidence: `lib/reply.js:95-620` (partly seen), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6)
- Before, the RouteShorthandHook type dropped the this parameter, so hooks given in shorthand route options lost their this context type. It now keeps ThisParameterType of the original hook. RouteShorthandOptions also gains an optional logSerializers field. These are type-only changes and affect TypeScript code that passes hooks or logSerializers in shorthand route options. Evidence: `types/route.d.ts:46-74`, `fastify: RouteShorthandMethod changed`, `fastify: RouteShorthandOptions changed`, [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)

#### internal change

- The shared Content-Type cache switches from LRU to FIFO (100 entries), and custom parsers matched by media type are now cached. The parser callback uses runInAsyncScope instead of AsyncResource.bind, and the port regex is hoisted to module level. getDecorator now reads an instance getter once instead of twice. The generated config validator was rebuilt (diff cut, 1 of 10 hunks shown). The notes also list performance work on body decoding and on child logger levels. Evidence: `lib/content-type.js:1-88`, `lib/content-type-parser.js:140-234` (partly seen), `lib/request.js:20-267`, `lib/decorate.js:38-49`, `lib/config-validator.js:3-5` (partly seen), [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6)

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
  - [#7268 os.networkInterfaces() can throw and crash the process when listening on 0.0.0.0](https://github.com/fastify/fastify/issues/7268) (open)
  - [#7231 Router-level errors (FST\_ERR\_MAX\_PARAM\_LENGTH, FST\_ERR\_BAD\_URL) bypass hooks, setErrorHandler and request logging](https://github.com/fastify/fastify/issues/7231) (open)
  - [#7258 Using $ref in response work really strange/not at all](https://github.com/fastify/fastify/issues/7258) (open)
  - [#7208 Explicit HEAD routes on \`/\` under a prefix ignore \`prefixTrailingSlash\`](https://github.com/fastify/fastify/issues/7208) (closed)
- diff excerpts 59,964 chars collected, 4 files omitted, 21 files given to the LLM (prompt budget)

### LLM interpretation

#### Known issues

- [#7268 os.networkInterfaces() can throw and crash the process when listening on 0.0.0.0](https://github.com/fastify/fastify/issues/7268): Open report: when binding to 0.0.0.0, logServerAddress calls os.networkInterfaces() without a guard, which can throw and crash the process on some platforms. Our server enables logger: true (src/server.ts:1). If it listens on 0.0.0.0, verify startup on the deployment platform. This is a candidate, not a confirmed defect.
- [#7231 Router-level errors (FST\_ERR\_MAX\_PARAM\_LENGTH, FST\_ERR\_BAD\_URL) bypass hooks, setErrorHandler and request logging](https://github.com/fastify/fastify/issues/7231): Open report: router-level errors such as FST\_ERR\_MAX\_PARAM\_LENGTH and FST\_ERR\_BAD\_URL skip hooks, setErrorHandler and request logging. It lists versions from 5.9.0 through 5.12.8, so this bump did not introduce it. Our onRequest auth hook (src/plugins/auth.ts:1) would not run for those requests, which matters only if they must be logged or rejected by that hook.
- [#7258 Using $ref in response work really strange/not at all](https://github.com/fastify/fastify/issues/7258): Open report: $ref in response schemas misbehaves on 5.12.8. The usage shown for our code has no response schemas, so this is low relevance unless other routes use them.

#### Impact on our code

- `src/server.ts:1`: Fastify({logger: true, http2: true}) is exactly the setup that the HTTP/2 trailer change and GHSA-4mh8-r7rc-xpvc cover, so any route using reply.trailer() benefits. The type of the default export changes through FastifyInstance (default). If app.addresses() is read anywhere, its elements now need narrowing for strings.
- `src/plugins/auth.ts:1`: The text of FastifyPluginAsync is unchanged, but it resolves through FastifyInstance, which changed (FastifyPluginAsync), so the plugin should be type-checked again. If the onRequest hook throws errors whose statusCode or status falls outside 400 through 599, clients now get 500 instead of that code. Errors such as 401 or 403 are unaffected. None of the shown diffs touch decorateRequest('user', null).

#### Recommendation

Take the upgrade, since it fixes the HTTP/2 trailer DoS that applies to our http2: true server. Before merging, run the TypeScript type-check on the auth plugin and the server entry, and confirm the auth hook only throws errors with status codes between 400 and 599. If the server listens on 0.0.0.0, verify startup on the target platform because of the open candidate #7268. The registry lists no later versions to move to instead.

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

<sub>bumplens, model: claude, package-lock.json, 5359fa8..88024ae, analyzed 2026-11-27 02:55 UTC</sub>
