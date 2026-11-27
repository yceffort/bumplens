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

export const auth: FastifyPluginAsync = async (app) => {
  app.decorateRequest('user', null)
  app.addHook('onRequest', async (request, reply) => {
    if (!request.headers['x-api-key']) return reply.code(401).send({error: 'missing key'})
  })
}
```

The first section of the package details, "What changed", shows how behavior differs between 5.12.4 and 5.12.8, the security fixes included, with the evidence for each change.

The rest of this page is the pull request comment bumplens posts, unchanged.

---

<!-- bumplens -->
## bumplens dependency change analysis

> [!WARNING]
> **Some changes have items a person should review.** Analyzed 1: 🟡 review 1.
>
> - `fastify` 5.12.4 → 5.12.8, 🟡 review: the declaration of `FastifyPluginAsync`, which we use, changed and 1 more (deterministic rule). Security change: 2 resolved, 0 introduced, 0 remaining. Main changes: fastify 5.12.8 stops sending Transfer-Encoding on HTTP/2 trailer replies, lowercases header names in propertyNames enum….
>
> How verdicts are made is explained in "How to read this report" at the end.

| Package | Version | Type | Main changes | Verdict | Reason | Evidence |
|---|---|---|---|---|---|---|
| `fastify` | 5.12.4 → 5.12.8 | direct, patch | fastify 5.12.8 stops sending Transfer-Encoding on HTTP/2 trailer replies, lowercases header names in propertyNames enum… | 🟡 review | used `FastifyPluginAsync` changed and 1 more | releases partial |

<details><summary><b>fastify</b> 5.12.4 → 5.12.8: 🟡 review, used <code>FastifyPluginAsync</code> changed and 1 more</summary>

### What changed (5.12.4 → 5.12.8)

**In one line**: fastify 5.12.8 stops sending Transfer-Encoding on HTTP/2 trailer replies, lowercases header names in propertyNames enum/const, limits error status codes to 400 to 599, and aborts instead of crashing when an error occurs after headers were sent.

#### ⚠️ May break existing code

- Before, header schemas were lowercased, but enum/const values under propertyNames kept their original case, so header-name allow-lists or deny-lists with uppercase letters never matched the lowercased request headers. Now enum/const strings inside propertyNames are lowercased (per the shown comment; the hunks doing it are cut). A new FSTSEC003 warning fires when propertyNames uses a $ref that cannot be normalized. This applies to routes whose headers schema uses propertyNames. _(behavior change)_ Evidence: `lib/validation.js:13-83` (partly seen), `lib/warnings.js:7-100`, [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [GHSA-389g-gv7q-r4x8](https://osv.dev/vulnerability/GHSA-389g-gv7q-r4x8)
- Before, an error's statusCode (or its status, but only when statusCode was falsy) was used whenever it was 400 or higher, including values above 599. Now statusCode is used only if it is between 400 and 599, then status is tried in the same range, and otherwise the reply gets 500. This applies when an error is sent and the reply has no explicit status or is still 200. _(behavior change)_ Evidence: `lib/error-status.js:6-15`, [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- Before, an HTTP QUERY request that had a Content-Type but an empty body was rejected with 400 FST\_ERR\_ROUTE\_MISSING\_CONTENT. Now that check is removed and the request proceeds to parsing and the handler. The error code is still exported but is no longer thrown. This applies only to routes that handle the QUERY method. _(behavior change)_ Evidence: `lib/handle-request.js:6-64` (partly seen), `lib/errors.js:460-466`, [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6)
- FastifyInstance.addresses() was typed as AddressInfo\[\] and is now Array&lt;AddressInfo \| string&gt;, so it can include socket paths. TypeScript code that reads .port or .address from the entries without narrowing will fail type checking; the shown lines do not change runtime behavior. This is the main change that reaches FastifyPluginAsync and the default export through FastifyInstance. _(bug fix, an API our code uses)_ Evidence: `types/instance.d.ts:130-136` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `fastify: FastifyPluginAsync changed`, `fastify: default changed`

#### new feature

- New opt-in routerOptions.compile: when true, routes are compiled in find-my-way compiler mode at preReady, and later route changes recompile lazily. Router lookup is now called through an arrow function instead of a bound function, so a compiled lookup is picked up. The find-my-way minimum rises from ^9.6.0 to ^9.10.0 for every install, but routing is unchanged unless compile is set. Evidence: `lib/route.js:6-121` (partly seen), `fastify.js:1-411` (partly seen), `fastify.d.ts:97-103`, `package.json dependencies.find-my-way`, [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- onClose can now accept disposables. Helpers wrap objects that have Symbol.asyncDispose or Symbol.dispose into close hooks that call them and pass errors to done. The helpers are shown, but the hunk that wires them into onClose is cut, so the notes are the source for the integration. This applies only when such an object is registered; existing function hooks are unaffected. Evidence: `fastify.js:1-411` (partly seen), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)

#### bug fix

- Before, a reply with trailers always got Transfer-Encoding: chunked, even though HTTP/2 forbids that header. Now the header is set only for non-HTTP/2 replies, and HTTP/2 sends trailers natively. This applies to http2 servers on routes that call reply.trailer(). The 5.12.8 notes also state that stream trailers are now sent after the stream finishes; the shown hunks do not cover that part. Evidence: `lib/reply.js:95-620` (partly seen), [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), [GHSA-4mh8-r7rc-xpvc](https://osv.dev/vulnerability/GHSA-4mh8-r7rc-xpvc), `src/server.ts:1`
- Before, the fallback error handler called writeHead even after the response had started (for example, a stream that timed out after its headers were sent), which could raise an uncaught ERR\_HTTP\_HEADERS\_SENT. Now it destroys the raw response with the error in that case, and also when writeHead fails with ERR\_HTTP\_HEADERS\_SENT. This applies to the fallback error path; part of the hunk is cut. Evidence: `lib/error-handler.js:33-56` (partly seen)
- Before, a synchronous throw from a custom content type parser escaped the parser run. Now it is caught and passed to the done callback as a request error. The done callback keeps the async context through runInAsyncScope instead of AsyncResource.bind, and parsers matched by media type are now cached per content-type string. This applies to apps that register parsers with addContentTypeParser. Evidence: `lib/content-type-parser.js:140-234` (partly seen), [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- Before, reply.header('set-cookie', array) stored the caller's array, so later set-cookie calls pushed into it and a shared constant could grow across requests. Now the array is copied. reply.mediaType now reads content-type through getHeader, which per the 5.12.6 notes resolves headers from the raw response. This applies to code that sets cookies as arrays or reads reply.mediaType. Evidence: `lib/reply.js:95-620` (partly seen), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6)
- Route shorthand hook types now keep the this type of the underlying hook handler, and RouteShorthandOptions gains an optional logSerializers field. The 5.12.6 notes also state that the types for route lookup methods were restricted; that diff is not shown. These changes affect TypeScript checking only. Evidence: `types/route.d.ts:46-74`, [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6)

#### internal change

- The shared content-type cache switches from LRU to FIFO, still with 100 entries. getDecorator now reads an instance getter once instead of twice, and the request port regex moves to module level. The 5.12.5 and 5.12.6 notes also list performance work on validation reads, string body decoding and child logger levels, but those diffs are not shown. None of these is meant to change behavior. Evidence: `lib/content-type.js:1-88`, `lib/decorate.js:38-49`, `lib/request.js:20-267`, [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6)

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

- [#7268 os.networkInterfaces() can throw and crash the process when listening on 0.0.0.0](https://github.com/fastify/fastify/issues/7268): Open report: os.networkInterfaces() can throw during startup address logging when the server binds to 0.0.0.0. Our server enables the logger (src/server.ts:1), so if it listens on 0.0.0.0 on an affected platform, startup could crash. This is unconfirmed, and the evidence does not show it was introduced in this range.
- [#7231 Router-level errors (FST\_ERR\_MAX\_PARAM\_LENGTH, FST\_ERR\_BAD\_URL) bypass hooks, setErrorHandler and request logging](https://github.com/fastify/fastify/issues/7231): Open report, said to affect 5.9.0 through 5.12.8: router-level errors such as FST\_ERR\_BAD\_URL and FST\_ERR\_MAX\_PARAM\_LENGTH skip hooks and setErrorHandler. This predates the range, so it is not a regression from this bump, but the onRequest hook in our auth plugin (src/plugins/auth.ts:1) would not run for those requests.
- [#7258 Using $ref in response work really strange/not at all](https://github.com/fastify/fastify/issues/7258): Open report that $ref in response schemas misbehaves on 5.12.8. It matters only if our routes use $ref in response schemas, which the usage evidence does not show.

#### Impact on our code

- `src/server.ts:1`: This server is created with http2: true, so the HTTP/2 trailer fix applies to any route that calls reply.trailer(). Without trailers, that path is not exercised. The error status limit, the headers-sent guard and the propertyNames lowercasing apply to every route registered on this server. The default export's type changed only through FastifyInstance (addresses() and FastifyRouterOptions.compile), and the logger and http2 options used here are unaffected.
- `src/plugins/auth.ts:1`: FastifyPluginAsync's declared signature is identical before and after. The difference comes from FastifyInstance, mainly addresses() now returning AddressInfo \| string. The decorateRequest and onRequest hook code shown here should keep compiling and running, unless the plugin calls addresses() or throws errors whose statusCode falls outside 400 to 599.

#### Recommendation

Take the upgrade: it resolves GHSA-389g-gv7q-r4x8 and GHSA-4mh8-r7rc-xpvc, and the HTTP/2 trailer fix applies to us because the server runs with http2. Before merging, check three things in our code: headers schemas that use propertyNames with enum/const or $ref (validation results can change, and FSTSEC003 may appear), errors thrown with a statusCode outside 400 to 599 or code that relies on status when statusCode is also set, and any TypeScript use of app.addresses(). Then run the type check and the tests against the HTTP/2 s…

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

<sub>bumplens, model: claude, package-lock.json, 5454c6e..d9a0689, analyzed 2026-11-27 02:42 UTC</sub>
