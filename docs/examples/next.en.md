<!-- markdownlint-disable MD024 MD033 MD038 MD041 -->

# Example report: next 15.5.6 to 16.4.6 (from the React2Shell version to the latest, without an LLM)

The comment bumplens leaves on a pull request that bumps `next` from 15.5.6 to 16.4.6, the latest at the time, in a pnpm 12 repository (`react` and `react-dom` stay at 19.1.0). It is a major upgrade. 15.5.6 is affected by 38 advisories (four CRITICAL), among them GHSA-9qr9-h5gf-34mp (CRITICAL, published 2025-12-03), the Next.js advisory for React2Shell (CVE-2025-55182); 16.4.6 is affected by none. It ran without an LLM, so the verdicts come from the deterministic rules alone. It queried the real npm registry, OSV and GitHub on 2026-11-29. The `dev`, `build` and `start` scripts in `package.json` run `next` as a command.

```tsx
// app/layout.tsx
import type {Metadata} from 'next'
import type {ReactNode} from 'react'

export const metadata: Metadata = {title: 'Orders'}

export default function RootLayout({children}: {children: ReactNode}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}

// app/page.tsx
import Image from 'next/image'
import Link from 'next/link'

import {createOrder} from './actions'

export default function Page() {
  return (
    <main>
      <Image src="https://cdn.example.com/hero.avif" alt="" width={1200} height={400} />
      <form action={createOrder}>
        <input name="sku" />
        <button type="submit">Order</button>
      </form>
      <Link href="/orders">Orders</Link>
    </main>
  )
}

// app/actions.ts
'use server'

import {revalidatePath} from 'next/cache'
import {cookies} from 'next/headers'
import {redirect} from 'next/navigation'

export async function createOrder(form: FormData) {
  const session = (await cookies()).get('session')
  if (!session) redirect('/login')
  await fetch('https://api.example.com/orders', {
    method: 'POST',
    headers: {authorization: `Bearer ${session.value}`},
    body: JSON.stringify({sku: form.get('sku')}),
  })
  revalidatePath('/orders')
}

// app/api/health/route.ts
import {NextResponse} from 'next/server'

export function GET() {
  return NextResponse.json({ok: true})
}

// middleware.ts
import {type NextRequest, NextResponse} from 'next/server'

export function middleware(request: NextRequest) {
  if (!request.cookies.has('session')) {
    return NextResponse.redirect(new URL('/login', request.url))
  }
  return NextResponse.next()
}

export const config = {matcher: ['/orders/:path*', '/admin/:path*']}

// next.config.ts
import type {NextConfig} from 'next'

const config: NextConfig = {
  images: {remotePatterns: [{protocol: 'https', hostname: 'cdn.example.com'}]},
}

export default config
```

`next` is rated review because the type declarations of exports our code uses changed. "Before merging, check" lists the five with their declarations before and after and the file that uses each: `Metadata` (`app/layout.tsx`), `NextConfig` (`next.config.ts`), the default exports of `next/image` and `next/link` (`app/page.tsx`), and `RedirectType`, which `redirect` refers to (`app/actions.ts`). That 38 vulnerabilities are resolved shows in the security change of the summary box and in the folded "Collected facts".

The transitive dependencies that move with it (`@next/env`, `postcss`, `sharp`, `@swc/helpers`) are analyzed too, but no rule flags them, so without an LLM they get no verdict. The 36 packages that are new, removed or platform-specific are listed, not analyzed. The release lookup of `next` shows as partial: bumplens reads the 300 most recent GitHub releases, and found the 37 release notes in the range that are among them.

The rest of this page is the pull request comment bumplens posts, unchanged.

---

<!-- bumplens -->
## bumplens dependency change analysis

> [!WARNING]
> **Some changes have items a person should review.** Analyzed 5: 🟡 review 1, ⚪ unknown 4. 36 changes not analyzed. Vulnerabilities overall: 45 resolved, 0 introduced, 0 remaining.
>
> - `next` 15.5.6 → 16.4.6, 🟡 review: the declaration of `Metadata`, which we use, changed and 3 more (deterministic rule). Security change: 38 resolved, 0 introduced, 0 remaining. Main changes: 6 code files changed.
> - `@next/env` 15.5.6 → 16.4.6, ⚪ unknown: neither the LLM nor the deterministic rules gave a verdict. Main changes: 1 code file changed.
> - `postcss` 8.4.31 → 8.5.23, ⚪ unknown: neither the LLM nor the deterministic rules gave a verdict. Security change: 4 resolved, 0 introduced, 0 remaining. Main changes: 20 code files changed.
> - `sharp` 0.34.5 → 0.35.5, ⚪ unknown: neither the LLM nor the deterministic rules gave a verdict. Security change: 3 resolved, 0 introduced, 0 remaining. Main changes: 15 code files changed.
> - `@swc/helpers` 0.5.15 → 0.5.23, ⚪ unknown: neither the LLM nor the deterministic rules gave a verdict. Main changes: 38 code files changed.
>
> How verdicts are made is explained in "How to read this report" at the end.

| Package | Version | Type | Main changes | Verdict | Reason | Evidence |
|---|---|---|---|---|---|---|
| `next` | 15.5.6 → 16.4.6 | direct, major | 6 code files changed | 🟡 review | used `Metadata` changed and 3 more | releases partial |
| `@next/env` | 15.5.6 → 16.4.6 | transitive, major | 1 code file changed | ⚪ unknown | neither the LLM nor the deterministic rules gave a verdict | releases partial |
| `postcss` | 8.4.31 → 8.5.23 | transitive, minor | 20 code files changed | ⚪ unknown | neither the LLM nor the deterministic rules gave a verdict | all collected |
| `sharp` | 0.34.5 → 0.35.5 | transitive, minor | 15 code files changed | ⚪ unknown | neither the LLM nor the deterministic rules gave a verdict | all collected |
| `@swc/helpers` | 0.5.15 → 0.5.23 | transitive, patch | 38 code files changed | ⚪ unknown | neither the LLM nor the deterministic rules gave a verdict | releases partial |

36 changes not analyzed:

- Added with the `next` 15.5.6 → 16.4.6 upgrade: `baseline-browser-mapping` 2.11.40, and below them `@img/sharp-freebsd-wasm32` 0.35.5, `@img/sharp-wasm32` 0.35.5, `@img/sharp-webcontainers-wasm32` 0.35.5
- Removed with the `next` 15.5.6 → 16.4.6 upgrade: and below them `@img/sharp-wasm32` 0.34.5
- Added with the `sharp` 0.34.5 → 0.35.5 upgrade: `@img/sharp-freebsd-wasm32` 0.35.5, `@img/sharp-webcontainers-wasm32` 0.35.5, and below them `@img/sharp-wasm32` 0.35.5
- Removed with the `sharp` 0.34.5 → 0.35.5 upgrade: `@img/sharp-wasm32` 0.34.5
- Platform-specific packages (os or cpu constraint), not analyzed: `@next/swc-darwin-arm64` 15.5.6 → 16.4.6, `@next/swc-darwin-x64` 15.5.6 → 16.4.6, `@next/swc-linux-arm64-gnu` 15.5.6 → 16.4.6, `@next/swc-linux-arm64-musl` 15.5.6 → 16.4.6, `@next/swc-linux-x64-gnu` 15.5.6 → 16.4.6, `@next/swc-linux-x64-musl` 15.5.6 → 16.4.6, `@next/swc-win32-arm64-msvc` 15.5.6 → 16.4.6, `@next/swc-win32-x64-msvc` 15.5.6 → 16.4.6, `@img/sharp-darwin-arm64` 0.34.5 → 0.35.5, `@img/sharp-darwin-x64` 0.34.5 → 0.35.5 and 21 more
- Full list: bumplens-report.json

### `next` 15.5.6 → 16.4.6

**Verdict**: 🟡 review, the declaration of `Metadata`, which we use, changed and 3 more (deterministic rule).

#### Before merging, check

- The type declarations of 5 exports our code uses changed. Run the type check, and check the behavior of the code that uses what changed.
  - The declaration of `Metadata` changed: `metadataBase` changed (`metadataBase?: null | URL | undefined;` → `metadataBase?: null | string | URL | undefined;`), `other` changed (`other?: ({ [name: string]: string | number | Array<string | number>; } & DeprecatedMetadataFields) …` → `other?: { [name: string]: string | number | Array<string | number>; } | undefined;`). Used at `app/layout.tsx:1`.
  - The declaration of `NextConfig` changed: `export interface NextConfig extends Record<string, any>` → `export interface NextConfig`, `adapterPath` added (`adapterPath?: string;`), `agentRules` added (`agentRules?: boolean;`), `amp` removed (`amp?: { canonicalBase?: string; };`), and 19 more. Used at `next.config.ts:1`.
  - The declaration of `default` changed (require): `…ageElement>, HTMLImageElement>, "height" | "width" | "loading" | "ref" | "alt" | "src" | "srcSet"> …` → `…ageElement>, HTMLImageElement>, "src" | "height" | "width" | "loading" | "ref" | "alt" | "srcSet"> …`. Used at `app/page.tsx:1`.
  - `default` is declared the same, but types it references (InternalLinkProps) changed (require): `InternalLinkProps` (`…prefetch?: boolean | 'auto' | null | 'unstable_forceStale'; locale?: string | false; legacyBehavior…` → `…prefetch?: boolean | 'auto' | null; locale?: string | false; legacyBehavior?: boolean; onMouseEnter…`). Used at `app/page.tsx:2`.
  - `redirect` is declared the same, but types it references (RedirectType) changed (require): `RedirectType` (`export declare enum RedirectType { push = "push", replace = "replace" }` → `export type RedirectType = 'push' | 'replace';`). Used at `app/actions.ts:5`.

#### What changed

No LLM is configured, so the collected change evidence is shown as is.

- 6 code files changed

<details><summary><b>next</b> 15.5.6 → 16.4.6: 🟡 review, used <code>Metadata</code> changed and 3 more</summary>

### Changes in detail (15.5.6 → 16.4.6)

- The package ships no changelog.
- **Release notes in range (newest 10 of 37)**: [v16.3.6](https://github.com/vercel/next.js/releases/tag/v16.3.6), [v16.3.7](https://github.com/vercel/next.js/releases/tag/v16.3.7), [v16.3.8](https://github.com/vercel/next.js/releases/tag/v16.3.8), [v16.4.0](https://github.com/vercel/next.js/releases/tag/v16.4.0) (body cut), [v16.4.1](https://github.com/vercel/next.js/releases/tag/v16.4.1), [v16.4.2](https://github.com/vercel/next.js/releases/tag/v16.4.2), [v16.4.3](https://github.com/vercel/next.js/releases/tag/v16.4.3), [v16.4.4](https://github.com/vercel/next.js/releases/tag/v16.4.4), [v16.4.5](https://github.com/vercel/next.js/releases/tag/v16.4.5), [v16.4.6](https://github.com/vercel/next.js/releases/tag/v16.4.6)
- **Changed code files**
  - `cache.js` (modified, 106 lines)
  - `config.js` (removed, 13 lines)
  - `error.js` (modified, 8 lines)
  - `server.js` (modified, 3 lines)
  - `amp.js` (removed, 2 lines)
  - `offline.js` (added, 2 lines)
- Other changed files: types 935, bundle 2437, docs 527, tests 6, other 2610
- **package.json changes**
  - `dependencies.@next/env`: `"15.5.6"` → `"16.4.6"`
  - `dependencies.@swc/helpers`: `"0.5.15"` → `"0.5.23"`
  - `dependencies.baseline-browser-mapping`: - → `"^2.9.19"`
  - `dependencies.postcss`: `"8.4.31"` → `"8.5.23"`
  - `optionalDependencies.@next/swc-darwin-arm64`: `"15.5.6"` → `"16.4.6"`
  - `optionalDependencies.@next/swc-darwin-x64`: `"15.5.6"` → `"16.4.6"`
  - `optionalDependencies.@next/swc-linux-arm64-gnu`: `"15.5.6"` → `"16.4.6"`
  - `optionalDependencies.@next/swc-linux-arm64-musl`: `"15.5.6"` → `"16.4.6"`
  - `optionalDependencies.@next/swc-linux-x64-gnu`: `"15.5.6"` → `"16.4.6"`
  - `optionalDependencies.@next/swc-linux-x64-musl`: `"15.5.6"` → `"16.4.6"`
  - … +4

| Area | Verdict signals | What was collected |
|---|---|---|
| 📦 What changed | no install script added or changed (see the LLM interpretation for the rest) | 6522 files changed (2050 added, 594 removed), code 6, bundle 2437, types 935, docs 527, tests 6, other 2610, API `next`: 17 changes, API `next/cache` require: 6 changes, API `next/headers` require: 4 changes, and 3 more, 14 package.json changes, diff excerpts 59,969 chars collected (37 files) |
| 🛡️ Known issues | none | 38 OSV ids (38 with details), 38 resolved, 10 upstream issue candidates (unconfirmed), 37 release notes in range, releases partial, not deprecated |
| 🎯 Our code | 🟡 used `Metadata` changed, 🟡 used `NextConfig` changed, 🟡 used `default` changed, and 1 more | 9 references (6 files), 5 use a changed declaration, run in 3 scripts |

### Changed declarations and where they are imported

```mermaid
flowchart LR
  subgraph ours["our code"]
    n1["app/page.tsx"]
    n2["app/actions.ts"]
    n3["app/layout.tsx"]
    n4["next.config.ts"]
  end
  subgraph pkg["next 15.5.6 → 16.4.6"]
    n5["Metadata (changed)"]:::changed
    n6["next/image default (changed)"]:::changed
    n7["NextConfig (changed)"]:::changed
    n8["next/link default (types it uses changed)"]:::via
    n9["next/navigation redirect (types it uses changed)"]:::via
  end
  n1 --> n6
  n1 --> n8
  n2 --> n9
  n3 --> n5
  n4 --> n7
  classDef importer fill:#f6f8fa,stroke:#57606a,color:#24292f
  classDef target fill:#fff8c5,stroke:#9a6700,color:#4d2d00
  classDef removed fill:#ffebe9,stroke:#cf222e,color:#82071e
  classDef changed fill:#fff8c5,stroke:#9a6700,color:#4d2d00
  classDef via fill:#ddf4ff,stroke:#0969da,color:#0a3069
```

- `app/page.tsx`: `next/image default` changed, `next/link default` types it uses changed
- `app/actions.ts`: `next/navigation redirect` types it uses changed
- `app/layout.tsx`: `Metadata` changed
- `next.config.ts`: `NextConfig` changed

### Verdict floor

- the declaration of `Metadata`, which we use, changed
- the declaration of `NextConfig`, which we use, changed
- the declaration of `default`, which we use, changed
- the declaration of `redirect`, which we use, changed

### Collected facts

**Evidence collection**: tarball collected, file diff collected, API collected, usage collected, vulnerabilities collected, registry collected, releases partial, issues collected

- **Public API changes** (`next`)
  - ⚠️ `Metadata` changed \[metadataBase changed, other changed\]
  - ⚠️ `NextConfig` changed \[adapterPath added, agentRules added, amp removed, cacheComponents added, cacheHandlers added, cacheLife added, compiler changed, deprecated added, devIndicators changed, enablePrerenderSourceMaps added, eslint removed, headers changed, instrumentationClientInject added, outputHashSalt added, partialPrefetching added, publicRuntimeConfig removed, reactCompiler added, redirects changed, rewrites changed, serverRuntimeConfig removed, skipProxyUrlNormalize added, supportsImmutableAssets added\]
  - `AdapterOutput` added
  - `Instant` added
  - `Instrumentation` changed (via RequestErrorContext)
  - `MetadataRoute` changed (via RobotsFile, RobotsRuleBase)
  - `NextAdapter` changed \[modifyConfig changed, onBuildComplete changed\]
  - `PageConfig` changed
  - `ParamMatching` added
  - `ResolvedMetadata` changed
  - … +7
- **Public API changes** (`next/cache`, require)
  - `CacheEntry` added
  - `CacheHandler` added
  - `CacheLifeProfiles` added
  - `cacheLife` added
  - `unstable_cacheLife` changed
  - `unstable_cacheTag` changed
- **Public API changes** (`next/headers`, require)
  - `UnsafeUnwrappedCookies` removed
  - `UnsafeUnwrappedDraftMode` removed
  - `UnsafeUnwrappedHeaders` removed
  - `draftMode` changed (via BaseNextRequest, DraftModeProvider, NextRequest)
- **Public API changes** (`next/image`, require)
  - ⚠️ `default` changed
  - `ImageProps` changed
  - `getImageProps` changed (via ImageProps)
- **Public API changes** (`next/link`, require)
  - ⚠️ `default` changed (via InternalLinkProps)
  - `LinkProps` changed (via InternalLinkProps)
- **Public API changes** (`next/navigation`, require)
  - ⚠️ `redirect` changed (via RedirectType)
  - `ReadonlyURLSearchParams` changed
  - `RedirectType` changed
  - `permanentRedirect` changed (via RedirectType)
  - `unstable_rethrow` changed
  - `useRouter` changed (via AppRouterInstance, NavigateOptions, PrefetchKind)
  - `useSearchParams` changed (via ReadonlyURLSearchParams)
- **Run in `package.json` scripts: 3**
  - `package.json:6` `dev`: `next dev`
  - `package.json:7` `build`: `next build`
  - `package.json:8` `start`: `next start`
- **9 references**
  - `app/actions.ts:3` `next/cache`
  - `app/actions.ts:4` `next/headers`
  - `app/actions.ts:5` `next/navigation`
  - `app/api/health/route.ts:1` `next/server`
  - `app/layout.tsx:1` `next`
  - `app/page.tsx:1` `next/image`
  - `app/page.tsx:2` `next/link`
  - `middleware.ts:1` `next/server`
  - `next.config.ts:1` `next`
- **Vulnerability severity**

  | Group | CRITICAL | HIGH | MODERATE | LOW | Unknown |
  |---|---|---|---|---|---|
  | resolved | 4 | 14 | 18 | 2 | 0 |

- **Vulnerabilities this change moves out of**
  - [GHSA-2464-fhr4-w9xw](https://osv.dev/vulnerability/GHSA-2464-fhr4-w9xw) (CRITICAL): Next.js: Unauthenticated Remote Code Execution in Image Optimization API when SVG files are used
  - [GHSA-267c-6grr-h53f](https://osv.dev/vulnerability/GHSA-267c-6grr-h53f) (HIGH): Next.js has a Middleware / Proxy bypass in App Router applications via segment-prefetch routes
  - [GHSA-26hh-7cqf-hhc6](https://osv.dev/vulnerability/GHSA-26hh-7cqf-hhc6) (HIGH): Next.js has a Middleware / Proxy bypass in App Router applications via segment-prefetch routes - Incomplete Fix Follow-Up
  - [GHSA-2xp9-vwfh-vxw4](https://osv.dev/vulnerability/GHSA-2xp9-vwfh-vxw4) (CRITICAL): Next.js: Unauthenticated Remote Code Execution in Image Optimization API when AVIF files are used
  - [GHSA-36qx-fr4f-26g5](https://osv.dev/vulnerability/GHSA-36qx-fr4f-26g5) (HIGH): Next.js has a Middleware / Proxy bypass in Pages Router applications using i18n
  - [GHSA-3g8h-86w9-wvmq](https://osv.dev/vulnerability/GHSA-3g8h-86w9-wvmq) (LOW): Next.js's Middleware / Proxy redirects can be cache-poisoned
  - [GHSA-3x4c-7xq6-9pq8](https://osv.dev/vulnerability/GHSA-3x4c-7xq6-9pq8) (MODERATE): Next.js: Unbounded next/image disk cache growth can exhaust storage
  - [GHSA-4633-3j49-mh5q](https://osv.dev/vulnerability/GHSA-4633-3j49-mh5q) (MODERATE): Next.js: Cache confusion of response bodies for requests with bodies containing invalid UTF-8 byte sequences
  - [GHSA-492v-c6pp-mqqv](https://osv.dev/vulnerability/GHSA-492v-c6pp-mqqv) (HIGH): Next.js has a Middleware / Proxy bypass through dynamic route parameter injection
  - [GHSA-4c39-4ccg-62r3](https://osv.dev/vulnerability/GHSA-4c39-4ccg-62r3) (MODERATE): Next.js: Unbounded Server Action payload in Edge runtime
  - … +28
- Target version published 19 days ago
- **Release notes in range (newest 10 of 37)**: [v16.3.6](https://github.com/vercel/next.js/releases/tag/v16.3.6), [v16.3.7](https://github.com/vercel/next.js/releases/tag/v16.3.7), [v16.3.8](https://github.com/vercel/next.js/releases/tag/v16.3.8), [v16.4.0](https://github.com/vercel/next.js/releases/tag/v16.4.0), [v16.4.1](https://github.com/vercel/next.js/releases/tag/v16.4.1), [v16.4.2](https://github.com/vercel/next.js/releases/tag/v16.4.2), [v16.4.3](https://github.com/vercel/next.js/releases/tag/v16.4.3), [v16.4.4](https://github.com/vercel/next.js/releases/tag/v16.4.4), [v16.4.5](https://github.com/vercel/next.js/releases/tag/v16.4.5), [v16.4.6](https://github.com/vercel/next.js/releases/tag/v16.4.6)
- **Related issue candidates**
  - [#​101854 Route Handlers still drop Content-Length in 16.4.6 and canary; follow-up to #​101120.](https://github.com/vercel/next.js/issues/101854) (open)
  - [#​102131 refresh() in server action causes full-page reload when a retained parallel route's URL was changed with history.replaceState](https://github.com/vercel/next.js/issues/102131) (open)
  - [#​102491 Proxy rewrite to the same origin is handled as an external rewrite (and the proxy runs twice) when the server binds to a loopback address (next start -H 127.0.0.1 / HOSTNAME=127.0.0.1)](https://github.com/vercel/next.js/issues/102491) (open)
  - [#​101720 RSC client cancellation is reported as a destination-write error in 16.4.6 and 16.5.0-canary.49](https://github.com/vercel/next.js/issues/101720) (open)
  - [#​102249 blank page after a no-JS server action](https://github.com/vercel/next.js/issues/102249) (open)
  - [#​102502 Turbopack drops instrumentation-client top-level code when package.json declares sideEffects (regression in 16.4)](https://github.com/vercel/next.js/issues/102502) (open)
  - [#​102250 cookies() InvariantError](https://github.com/vercel/next.js/issues/102250) (open)
  - [#​102251 new export is undefined until next dev restarts](https://github.com/vercel/next.js/issues/102251) (open)
  - [#​101979 Cache Components: \`instant = false\` on an intercepted route page is ignored; a client navigation into it reports "uncached data during prerendering or a navigation" (dev)](https://github.com/vercel/next.js/issues/101979) (open)
  - [#​101932 Turbopack: a client module shared by a page and its error/unauthorized boundaries is downloaded once per boundary chunk on every page](https://github.com/vercel/next.js/issues/101932) (open)
- diff excerpts 59,969 chars collected, 1471 files omitted

### LLM interpretation

No LLM configured; the verdict uses deterministic evidence only.

</details>

<details><summary><b>@next/env</b> 15.5.6 → 16.4.6: ⚪ unknown, neither the LLM nor the deterministic rules gave a verdict</summary>

### Changes in detail (15.5.6 → 16.4.6)

- The package ships no changelog.
- **Release notes in range (newest 10 of 37)**: [v16.3.6](https://github.com/vercel/next.js/releases/tag/v16.3.6), [v16.3.7](https://github.com/vercel/next.js/releases/tag/v16.3.7), [v16.3.8](https://github.com/vercel/next.js/releases/tag/v16.3.8), [v16.4.0](https://github.com/vercel/next.js/releases/tag/v16.4.0) (body cut), [v16.4.1](https://github.com/vercel/next.js/releases/tag/v16.4.1), [v16.4.2](https://github.com/vercel/next.js/releases/tag/v16.4.2), [v16.4.3](https://github.com/vercel/next.js/releases/tag/v16.4.3), [v16.4.4](https://github.com/vercel/next.js/releases/tag/v16.4.4), [v16.4.5](https://github.com/vercel/next.js/releases/tag/v16.4.5), [v16.4.6](https://github.com/vercel/next.js/releases/tag/v16.4.6)
- **Changed bundle files (no code outside bundles changed)**
  - `dist/index.js` (modified, 2 lines)

| Area | Verdict signals | What was collected |
|---|---|---|
| 📦 What changed | no install script added or changed (see the LLM interpretation for the rest) | 2 files changed (0 added, 0 removed), bundle 1, no public API changes, diff excerpts 7,973 chars collected (1 file) |
| 🛡️ Known issues | none | 0 OSV ids (0 with details), 0 resolved, 10 upstream issue candidates (unconfirmed), 37 release notes in range, releases partial, not deprecated |
| 🎯 Our code | transitive, so usage is not scanned | shortest dependency path: root (.) → `next@16.4.6` → `@next/env@16.4.6` |

### What the rules flag

The deterministic rules found nothing to check.

### Dependency paths (from the lockfile)

```mermaid
flowchart LR
  n1["root (.)"]:::importer
  n2["next@16.4.6"]
  n3["@next/env 15.5.6 → 16.4.6"]:::target
  n1 --> n2
  n2 --> n3
  classDef importer fill:#f6f8fa,stroke:#57606a,color:#24292f
  classDef target fill:#fff8c5,stroke:#9a6700,color:#4d2d00
  classDef removed fill:#ffebe9,stroke:#cf222e,color:#82071e
  classDef changed fill:#fff8c5,stroke:#9a6700,color:#4d2d00
  classDef via fill:#ddf4ff,stroke:#0969da,color:#0a3069
```

- root (.) → `next@16.4.6` → `@next/env@16.4.6`

### Collected facts

**Evidence collection**: tarball collected, file diff collected, API collected, usage off, vulnerabilities collected, registry collected, releases partial, issues collected

- **Depended on by**: `next@16.4.6`
- Target version published 19 days ago
- **Release notes in range (newest 10 of 37)**: [v16.3.6](https://github.com/vercel/next.js/releases/tag/v16.3.6), [v16.3.7](https://github.com/vercel/next.js/releases/tag/v16.3.7), [v16.3.8](https://github.com/vercel/next.js/releases/tag/v16.3.8), [v16.4.0](https://github.com/vercel/next.js/releases/tag/v16.4.0), [v16.4.1](https://github.com/vercel/next.js/releases/tag/v16.4.1), [v16.4.2](https://github.com/vercel/next.js/releases/tag/v16.4.2), [v16.4.3](https://github.com/vercel/next.js/releases/tag/v16.4.3), [v16.4.4](https://github.com/vercel/next.js/releases/tag/v16.4.4), [v16.4.5](https://github.com/vercel/next.js/releases/tag/v16.4.5), [v16.4.6](https://github.com/vercel/next.js/releases/tag/v16.4.6)
- **Related issue candidates**
  - [#​101854 Route Handlers still drop Content-Length in 16.4.6 and canary; follow-up to #​101120.](https://github.com/vercel/next.js/issues/101854) (open)
  - [#​102131 refresh() in server action causes full-page reload when a retained parallel route's URL was changed with history.replaceState](https://github.com/vercel/next.js/issues/102131) (open)
  - [#​102491 Proxy rewrite to the same origin is handled as an external rewrite (and the proxy runs twice) when the server binds to a loopback address (next start -H 127.0.0.1 / HOSTNAME=127.0.0.1)](https://github.com/vercel/next.js/issues/102491) (open)
  - [#​101720 RSC client cancellation is reported as a destination-write error in 16.4.6 and 16.5.0-canary.49](https://github.com/vercel/next.js/issues/101720) (open)
  - [#​102249 blank page after a no-JS server action](https://github.com/vercel/next.js/issues/102249) (open)
  - [#​102502 Turbopack drops instrumentation-client top-level code when package.json declares sideEffects (regression in 16.4)](https://github.com/vercel/next.js/issues/102502) (open)
  - [#​102250 cookies() InvariantError](https://github.com/vercel/next.js/issues/102250) (open)
  - [#​102251 new export is undefined until next dev restarts](https://github.com/vercel/next.js/issues/102251) (open)
  - [#​101979 Cache Components: \`instant = false\` on an intercepted route page is ignored; a client navigation into it reports "uncached data during prerendering or a navigation" (dev)](https://github.com/vercel/next.js/issues/101979) (open)
  - [#​101932 Turbopack: a client module shared by a page and its error/unauthorized boundaries is downloaded once per boundary chunk on every page](https://github.com/vercel/next.js/issues/101932) (open)
- diff excerpts 7,973 chars collected, 0 files omitted

### LLM interpretation

No LLM configured; the verdict uses deterministic evidence only.

</details>

<details><summary><b>postcss</b> 8.4.31 → 8.5.23: ⚪ unknown, neither the LLM nor the deterministic rules gave a verdict</summary>

### Changes in detail (8.4.31 → 8.5.23)

- The package ships no changelog.
- **Release notes in range (newest 10 of 42)**: [8.5.14](https://github.com/postcss/postcss/releases/tag/8.5.14), [8.5.15](https://github.com/postcss/postcss/releases/tag/8.5.15), [8.5.16](https://github.com/postcss/postcss/releases/tag/8.5.16), [8.5.17](https://github.com/postcss/postcss/releases/tag/8.5.17), [8.5.18](https://github.com/postcss/postcss/releases/tag/8.5.18), [8.5.19](https://github.com/postcss/postcss/releases/tag/8.5.19), [8.5.20](https://github.com/postcss/postcss/releases/tag/8.5.20), [8.5.21](https://github.com/postcss/postcss/releases/tag/8.5.21), [8.5.22](https://github.com/postcss/postcss/releases/tag/8.5.22), [8.5.23](https://github.com/postcss/postcss/releases/tag/8.5.23)
- **Changed code files**
  - `lib/node.js` (modified, 247 lines)
  - `lib/stringifier.js` (modified, 161 lines)
  - `lib/container.js` (modified, 131 lines)
  - `lib/fromJSON.js` (modified, 89 lines)
  - `lib/lazy-result.js` (modified, 81 lines)
  - `lib/input.js` (modified, 78 lines)
  - `lib/parser.js` (modified, 74 lines)
  - `lib/css-syntax-error.js` (modified, 49 lines)
  - `lib/previous-map.js` (modified, 44 lines)
  - `lib/map-generator.js` (modified, 33 lines)
  - … +10
- Other changed files: types 23, docs 2
- **package.json changes**
  - `dependencies.nanoid`: `"^3.3.6"` → `"^3.3.16"`
  - `dependencies.picocolors`: `"^1.0.0"` → `"^1.1.1"`
  - `dependencies.source-map-js`: `"^1.0.2"` → `"^1.2.1"`
  - `exports["."]`: `{"require":"./lib/postcss.js","import":"./lib/postcss.mjs"}` → `{"import":"./lib/postcss.mjs","require":"./lib/postcss.js"}`

| Area | Verdict signals | What was collected |
|---|---|---|
| 📦 What changed | no install script added or changed (see the LLM interpretation for the rest) | 46 files changed (0 added, 0 removed), code 20, types 23, docs 2, API `postcss` import: 54 changes, API `postcss` require: 55 changes, 4 package.json changes, diff excerpts 59,890 chars collected (45 files) |
| 🛡️ Known issues | none | 4 OSV ids (4 with details), 4 resolved, 3 upstream issue candidates (unconfirmed), 42 release notes in range, not deprecated |
| 🎯 Our code | transitive, so usage is not scanned | shortest dependency path: root (.) → `next@16.4.6` → `postcss@8.5.23` |

### What the rules flag

The deterministic rules found nothing to check.

### Dependency paths (from the lockfile)

```mermaid
flowchart LR
  n1["root (.)"]:::importer
  n2["next@16.4.6"]
  n3["postcss 8.4.31 → 8.5.23"]:::target
  n1 --> n2
  n2 --> n3
  classDef importer fill:#f6f8fa,stroke:#57606a,color:#24292f
  classDef target fill:#fff8c5,stroke:#9a6700,color:#4d2d00
  classDef removed fill:#ffebe9,stroke:#cf222e,color:#82071e
  classDef changed fill:#fff8c5,stroke:#9a6700,color:#4d2d00
  classDef via fill:#ddf4ff,stroke:#0969da,color:#0a3069
```

- root (.) → `next@16.4.6` → `postcss@8.5.23`

### Collected facts

**Evidence collection**: tarball collected, file diff collected, API collected, usage off, vulnerabilities collected, registry collected, releases collected, issues collected

- **Public API changes** (`postcss`, import)
  - `AcceptedPlugin` changed (via Container\_, Document, Document.DocumentProps, Document\_, LazyResult\_, NoWorkResult\_, Processor\_, Result\_, Root, Root\_, postcss.Parser, postcss.ProcessOptions, postcss.SourceMap)
  - `AnyNode` changed (via AtRule, AtRule\_, Child, Comment, Comment\_, Container, Container.ContainerProps, Container.ContainerWithChildren, Container.NewChild, Container.ValueOptions, Container\_, Declaration, Declaration\_, Document, Document.DocumentProps, Document\_, Node.ChildProps, Node\_, Processor\_, Result\_, Root, Root\_, Rule, Rule.RuleProps, Rule\_, postcss.Parser, postcss.ProcessOptions, postcss.SourceMap)
  - `AtRule` changed \[clone changed, cloneAfter changed, cloneBefore changed, name changed, nodes added, params changed, parent changed\]
  - `AtRuleProps` changed (via AtRule\_, Comment\_, Container.ContainerProps, Declaration\_, Node, Node.ChildNode, Node\_, Rule.RuleProps, Rule\_)
  - `Builder` changed (via AtRule, AtRule\_, Comment, Comment\_, Container.ContainerWithChildren, Container\_, Declaration, Declaration\_, Document, Document.DocumentProps, Document\_, Result\_, Root, Root\_, Rule, Rule.RuleProps, Rule\_, postcss.ProcessOptions)
  - `ChildNode` changed (via AtRule, AtRule\_, Child, Comment, Comment\_, Container, Container.ContainerProps, Container.ContainerWithChildren, Container.NewChild, Container.ValueOptions, Container\_, Declaration, Declaration\_, Node.ChildProps, Node\_, Root\_, Rule, Rule.RuleProps, Rule\_)
  - `ChildProps` changed (via Container.ContainerProps, Node, Node.ChildNode, Rule.RuleProps)
  - `Comment` changed \[clone changed, cloneAfter changed, cloneBefore changed, text changed\]
  - `CommentProps` changed (via Input\_)
  - `Container` changed \[append changed, clone changed, cloneAfter changed, cloneBefore changed, insertAfter changed, insertBefore changed, nodes changed, normalize added, prepend changed\]
  - … +44
- **Public API changes** (`postcss`, require)
  - `AcceptedPlugin` changed (via Container\_, Document, Document.DocumentProps, Document\_, LazyResult\_, NoWorkResult\_, Processor\_, Result\_, Root, Root\_, postcss.Parser, postcss.ProcessOptions, postcss.SourceMap)
  - `AnyNode` changed (via AtRule, AtRule\_, Child, Comment, Comment\_, Container, Container.ContainerProps, Container.ContainerWithChildren, Container.NewChild, Container.ValueOptions, Container\_, Declaration, Declaration\_, Document, Document.DocumentProps, Document\_, Node.ChildProps, Node\_, Processor\_, Result\_, Root, Root\_, Rule, Rule.RuleProps, Rule\_, postcss.Parser, postcss.ProcessOptions, postcss.SourceMap)
  - `AtRule` changed \[clone changed, cloneAfter changed, cloneBefore changed, name changed, nodes added, params changed, parent changed\]
  - `AtRuleProps` changed (via AtRule\_, Comment\_, Container.ContainerProps, Declaration\_, Node, Node.ChildNode, Node\_, Rule.RuleProps, Rule\_)
  - `Builder` changed (via AtRule, AtRule\_, Comment, Comment\_, Container.ContainerWithChildren, Container\_, Declaration, Declaration\_, Document, Document.DocumentProps, Document\_, Result\_, Root, Root\_, Rule, Rule.RuleProps, Rule\_, postcss.ProcessOptions)
  - `ChildNode` changed (via AtRule, AtRule\_, Child, Comment, Comment\_, Container, Container.ContainerProps, Container.ContainerWithChildren, Container.NewChild, Container.ValueOptions, Container\_, Declaration, Declaration\_, Node.ChildProps, Node\_, Root\_, Rule, Rule.RuleProps, Rule\_)
  - `ChildProps` changed (via Container.ContainerProps, Node, Node.ChildNode, Rule.RuleProps)
  - `Comment` changed \[clone changed, cloneAfter changed, cloneBefore changed, text changed\]
  - `CommentProps` changed (via Input\_)
  - `Container` changed \[append changed, clone changed, cloneAfter changed, cloneBefore changed, insertAfter changed, insertBefore changed, nodes changed, normalize added, prepend changed\]
  - … +45
- **Depended on by**: `next@16.4.6`
- **Vulnerability severity**

  | Group | CRITICAL | HIGH | MODERATE | LOW | Unknown |
  |---|---|---|---|---|---|
  | resolved | 0 | 2 | 2 | 0 | 0 |

- **Vulnerabilities this change moves out of**
  - [GHSA-6g55-p6wh-862q](https://osv.dev/vulnerability/GHSA-6g55-p6wh-862q) (HIGH): PostCSS: Arbitrary file read and information disclosure via attacker-controlled sourceMappingURL in CSS comments
  - [GHSA-fxqj-rqcc-2cmp](https://osv.dev/vulnerability/GHSA-fxqj-rqcc-2cmp) (MODERATE): PostCSS: incomplete fix of GHSA-6g55-p6wh-862q — attacker-controlled sourceMappingURL reads arbitrary .map files when \`from\` is unset
  - [GHSA-qx2v-qp2m-jg93](https://osv.dev/vulnerability/GHSA-qx2v-qp2m-jg93) (MODERATE): PostCSS has XSS via Unescaped &lt;/style&gt; in its CSS Stringify Output
  - [GHSA-r28c-9q8g-f849](https://osv.dev/vulnerability/GHSA-r28c-9q8g-f849) (HIGH): PostCSS: Path Traversal in Previous Source Map Auto-Loading (sourceMappingURL) leads to Arbitrary .map File Disclosure
- Target version published 127 days ago
- **Later versions (first 10 of 11)**: `8.5.24`, `8.5.25`, `8.5.26`, `8.5.27`, `8.5.28`, `8.5.29`, `8.5.30`, `8.5.31`, `8.5.32`, `8.5.33`
- **Release notes in range (newest 10 of 42)**: [8.5.14](https://github.com/postcss/postcss/releases/tag/8.5.14), [8.5.15](https://github.com/postcss/postcss/releases/tag/8.5.15), [8.5.16](https://github.com/postcss/postcss/releases/tag/8.5.16), [8.5.17](https://github.com/postcss/postcss/releases/tag/8.5.17), [8.5.18](https://github.com/postcss/postcss/releases/tag/8.5.18), [8.5.19](https://github.com/postcss/postcss/releases/tag/8.5.19), [8.5.20](https://github.com/postcss/postcss/releases/tag/8.5.20), [8.5.21](https://github.com/postcss/postcss/releases/tag/8.5.21), [8.5.22](https://github.com/postcss/postcss/releases/tag/8.5.22), [8.5.23](https://github.com/postcss/postcss/releases/tag/8.5.23)
- **Related issue candidates**
  - [#​2133 Multiple BOM symbols inside generated css in v8.5.24](https://github.com/postcss/postcss/issues/2133) (open)
  - [#​2140 variables missing after upgrade to 8.5.24](https://github.com/postcss/postcss/issues/2140) (closed)
  - [#​2122 Postcss 8.5.24 breaks \`@​layer\` at rule](https://github.com/postcss/postcss/issues/2122) (closed)
- diff excerpts 59,890 chars collected, 0 files omitted

### LLM interpretation

No LLM configured; the verdict uses deterministic evidence only.

</details>

<details><summary><b>sharp</b> 0.34.5 → 0.35.5: ⚪ unknown, neither the LLM nor the deterministic rules gave a verdict</summary>

### Changes in detail (0.34.5 → 0.35.5)

- The package ships no changelog.
- **Release notes in range**: [v0.35.0](https://github.com/lovell/sharp/releases/tag/v0.35.0), [v0.35.1](https://github.com/lovell/sharp/releases/tag/v0.35.1), [v0.35.2](https://github.com/lovell/sharp/releases/tag/v0.35.2), [v0.35.3](https://github.com/lovell/sharp/releases/tag/v0.35.3), [v0.35.4](https://github.com/lovell/sharp/releases/tag/v0.35.4), [v0.35.5](https://github.com/lovell/sharp/releases/tag/v0.35.5)
- **Changed code files**
  - `lib/output.js` (removed, 1667 lines)
  - `lib/operation.js` (removed, 1017 lines)
  - `lib/input.js` (removed, 810 lines)
  - `lib/resize.js` (removed, 596 lines)
  - `lib/constructor.js` (removed, 500 lines)
  - `lib/utility.js` (removed, 292 lines)
  - `lib/composite.js` (removed, 213 lines)
  - `lib/libvips.js` (removed, 208 lines)
  - `lib/colour.js` (removed, 196 lines)
  - `lib/channel.js` (removed, 178 lines)
  - … +5
- Other changed files: types 3, bundle 26, docs 1, other 11
- **package.json changes**
  - `dependencies.@img/colour`: `"^1.0.0"` → `"^1.1.0"`
  - `dependencies.semver`: `"^7.7.3"` → `"^7.8.5"`
  - `optionalDependencies.@img/sharp-darwin-arm64`: `"0.34.5"` → `"0.35.5"`
  - `optionalDependencies.@img/sharp-darwin-x64`: `"0.34.5"` → `"0.35.5"`
  - `optionalDependencies.@img/sharp-freebsd-wasm32`: - → `"0.35.5"`
  - `optionalDependencies.@img/sharp-libvips-darwin-arm64`: `"1.2.4"` → `"1.3.4"`
  - `optionalDependencies.@img/sharp-libvips-darwin-x64`: `"1.2.4"` → `"1.3.4"`
  - `optionalDependencies.@img/sharp-libvips-linux-arm`: `"1.2.4"` → `"1.3.4"`
  - `optionalDependencies.@img/sharp-libvips-linux-arm64`: `"1.2.4"` → `"1.3.4"`
  - `optionalDependencies.@img/sharp-libvips-linux-ppc64`: `"1.2.4"` → `"1.3.4"`
  - … +25

| Area | Verdict signals | What was collected |
|---|---|---|
| 📦 What changed | no install script added or changed (see the LLM interpretation for the rest) | 57 files changed (28 added, 14 removed), code 15, bundle 26, types 3, docs 1, other 11, API `sharp` import: 106 changes, API `sharp` require: 49 changes, 35 package.json changes, diff excerpts 59,949 chars collected (30 files) |
| 🛡️ Known issues | none | 3 OSV ids (3 with details), 3 resolved, 9 upstream issue candidates (unconfirmed), 6 release notes in range, not deprecated |
| 🎯 Our code | transitive, so usage is not scanned | shortest dependency path: root (.) → `next@16.4.6` → `sharp@0.35.5` |

### What the rules flag

The deterministic rules found nothing to check.

### Dependency paths (from the lockfile)

```mermaid
flowchart LR
  n1["root (.)"]:::importer
  n2["next@16.4.6"]
  n3["sharp 0.34.5 → 0.35.5"]:::target
  n1 --> n2
  n2 --> n3
  classDef importer fill:#f6f8fa,stroke:#57606a,color:#24292f
  classDef target fill:#fff8c5,stroke:#9a6700,color:#4d2d00
  classDef removed fill:#ffebe9,stroke:#cf222e,color:#82071e
  classDef changed fill:#fff8c5,stroke:#9a6700,color:#4d2d00
  classDef via fill:#ddf4ff,stroke:#0969da,color:#0a3069
```

- root (.) → `next@16.4.6` → `sharp@0.35.5`

### Collected facts

**Evidence collection**: tarball collected, file diff collected, API collected, usage off, vulnerabilities collected, registry collected, releases collected, issues collected

- **Public API changes** (`sharp`, import)
  - `AffineOptions` changed
  - `AnimationOptions` changed
  - `AvailableFormatInfo` changed
  - `AvifOptions` changed \[tune added\]
  - `Blend` changed
  - `BlurOptions` changed
  - `BoolEnum` changed
  - `CacheOptions` changed
  - `CacheResult` changed
  - `ChannelStats` changed
  - … +96
- **Public API changes** (`sharp`, require)
  - `AffineOptions` changed (via sharp.Interpolators)
  - `AvifOptions` changed \[tune added\]
  - `BlurOptions` changed (via sharp.Precision)
  - `Color` changed
  - `Colour` changed
  - `Create` changed \[background changed\]
  - `CreateRaw` changed (via sharp.Channels, sharp.Raw)
  - `CreateText` changed (via sharp.TextAlign, sharp.TextWrap)
  - `Exif` changed (via sharp.ExifDir)
  - `ExtendOptions` changed \[background changed\]
  - … +39
- **Depended on by**: `next@16.4.6`
- **Vulnerability severity**

  | Group | CRITICAL | HIGH | MODERATE | LOW | Unknown |
  |---|---|---|---|---|---|
  | resolved | 0 | 3 | 0 | 0 | 0 |

- **Vulnerabilities this change moves out of**
  - [GHSA-f88m-g3jw-g9cj](https://osv.dev/vulnerability/GHSA-f88m-g3jw-g9cj) (HIGH): sharp inherited vulnerabilities in libvips: CVE-2026-33327, CVE-2026-33328, CVE-2026-35590, CVE-2026-35591
  - [GHSA-rgj7-g3m4-5g8c](https://osv.dev/vulnerability/GHSA-rgj7-g3m4-5g8c) (HIGH): sharp: Vulnerabilities in libheif: GHSA-g89c-p67h-r497 and GHSA-2jg2-4ch7-h545
  - [GHSA-wq5f-xc86-pv6w](https://osv.dev/vulnerability/GHSA-wq5f-xc86-pv6w) (HIGH): sharp : Vulnerability in librsvg dependency CVE-2026-96889
- Target version published 62 days ago
- **Later versions**: `0.35.6`
- **Release notes in range**: [v0.35.0](https://github.com/lovell/sharp/releases/tag/v0.35.0), [v0.35.1](https://github.com/lovell/sharp/releases/tag/v0.35.1), [v0.35.2](https://github.com/lovell/sharp/releases/tag/v0.35.2), [v0.35.3](https://github.com/lovell/sharp/releases/tag/v0.35.3), [v0.35.4](https://github.com/lovell/sharp/releases/tag/v0.35.4), [v0.35.5](https://github.com/lovell/sharp/releases/tag/v0.35.5)
- **Related issue candidates**
  - [#​4639 SVG density applied twice for physical units (pt, in), causing "Input image exceeds pixel limit"](https://github.com/lovell/sharp/issues/4639) (open)
  - [#​4651 16-bit RGB input with an embedded ICC profile is not converted to sRGB on default 8-bit output](https://github.com/lovell/sharp/issues/4651) (open)
  - [#​4662 Sharp 0.35.5 Linux x64 prebuild: PBDS/native regex build applicability](https://github.com/lovell/sharp/issues/4662) (closed)
  - [#​4644 PNG decode regression in 0.35 (zlib-ng prebuilds): files that zlib accepts fail with "vipspng: libpng read error", and failOn: 'none' silently returns all-black pixels](https://github.com/lovell/sharp/issues/4644) (closed)
  - [#​4660 \`stats()\` resolves with no channels for an image that failed to decode, when other operations run concurrently](https://github.com/lovell/sharp/issues/4660) (closed)
  - [#​4612 keepGainMap() retains P3 channel gains after converting the base to sRGB](https://github.com/lovell/sharp/issues/4612) (open)
  - [#​4658 Error: Could not load the "sharp" module using the linux-x64 runtime](https://github.com/lovell/sharp/issues/4658) (closed)
  - [#​4621 heif() with compression 'hevc' fails with 'Invalid parameter value (5.2006)' due to default tune 'auto'](https://github.com/lovell/sharp/issues/4621) (closed)
  - [#​4620 Copied ICC profile leaks when processing rejects before ownership transfer](https://github.com/lovell/sharp/issues/4620) (closed)
- diff excerpts 59,949 chars collected, 0 files omitted

### LLM interpretation

No LLM configured; the verdict uses deterministic evidence only.

</details>

<details><summary><b>@swc/helpers</b> 0.5.15 → 0.5.23: ⚪ unknown, neither the LLM nor the deterministic rules gave a verdict</summary>

### Changes in detail (0.5.15 → 0.5.23)

- The package ships no changelog.
- **Changed code files**
  - `cjs/_apply_decs_2311.cjs` (added, 347 lines)
  - `esm/_apply_decs_2311.js` (added, 345 lines)
  - `scripts/ast_grep.js` (modified, 95 lines)
  - `cjs/_wrap_reg_exp.cjs` (added, 85 lines)
  - `esm/_wrap_reg_exp.js` (added, 83 lines)
  - `cjs/_apply_decs_2203_r.cjs` (modified, 42 lines)
  - `esm/_apply_decs_2203_r.js` (modified, 42 lines)
  - `cjs/_ts_generator.cjs` (modified, 30 lines)
  - `esm/_ts_generator.js` (modified, 30 lines)
  - `cjs/_async_generator.cjs` (modified, 22 lines)
  - … +28
- Other changed files: other 4
- **package.json changes**
  - `exports["."]`: `{"import":"./esm/index.js","default":"./cjs/index.cjs"}` → `{"module-sync":"./esm/index.js","webpack":"./esm/index.js","import":"./esm/index.js","default":"./cjs/index.cjs"}`
  - `exports["./_"]`: `{"import":"./esm/index.js","default":"./cjs/index.cjs"}` → `{"module-sync":"./esm/index.js","webpack":"./esm/index.js","import":"./esm/index.js","default":"./cjs/index.cjs"}`
  - `exports["./_/_apply_decorated_descriptor"]`: `{"import":"./esm/_apply_decorated_descriptor.js","default":"./cjs/_apply_decorated_descriptor.cjs"}` → `{"module-sync":"./esm/_apply_decorated_descriptor.js","webpack":"./esm/_apply_decorated_descriptor.js","import":"./esm/_apply_decorated_descriptor.js","default":"./cjs/_apply_decorated_descriptor.cjs…`
  - `exports["./_/_apply_decs_2203_r"]`: `{"import":"./esm/_apply_decs_2203_r.js","default":"./cjs/_apply_decs_2203_r.cjs"}` → `{"module-sync":"./esm/_apply_decs_2203_r.js","webpack":"./esm/_apply_decs_2203_r.js","import":"./esm/_apply_decs_2203_r.js","default":"./cjs/_apply_decs_2203_r.cjs"}`
  - `exports["./_/_apply_decs_2311"]`: - → `{"module-sync":"./esm/_apply_decs_2311.js","webpack":"./esm/_apply_decs_2311.js","import":"./esm/_apply_decs_2311.js","default":"./cjs/_apply_decs_2311.cjs"}`
  - `exports["./_/_array_like_to_array"]`: `{"import":"./esm/_array_like_to_array.js","default":"./cjs/_array_like_to_array.cjs"}` → `{"module-sync":"./esm/_array_like_to_array.js","webpack":"./esm/_array_like_to_array.js","import":"./esm/_array_like_to_array.js","default":"./cjs/_array_like_to_array.cjs"}`
  - `exports["./_/_array_with_holes"]`: `{"import":"./esm/_array_with_holes.js","default":"./cjs/_array_with_holes.cjs"}` → `{"module-sync":"./esm/_array_with_holes.js","webpack":"./esm/_array_with_holes.js","import":"./esm/_array_with_holes.js","default":"./cjs/_array_with_holes.cjs"}`
  - `exports["./_/_array_without_holes"]`: `{"import":"./esm/_array_without_holes.js","default":"./cjs/_array_without_holes.cjs"}` → `{"module-sync":"./esm/_array_without_holes.js","webpack":"./esm/_array_without_holes.js","import":"./esm/_array_without_holes.js","default":"./cjs/_array_without_holes.cjs"}`
  - `exports["./_/_assert_this_initialized"]`: `{"import":"./esm/_assert_this_initialized.js","default":"./cjs/_assert_this_initialized.cjs"}` → `{"module-sync":"./esm/_assert_this_initialized.js","webpack":"./esm/_assert_this_initialized.js","import":"./esm/_assert_this_initialized.js","default":"./cjs/_assert_this_initialized.cjs"}`
  - `exports["./_/_async_generator"]`: `{"import":"./esm/_async_generator.js","default":"./cjs/_async_generator.cjs"}` → `{"module-sync":"./esm/_async_generator.js","webpack":"./esm/_async_generator.js","import":"./esm/_async_generator.js","default":"./cjs/_async_generator.cjs"}`
  - … +100

| Area | Verdict signals | What was collected |
|---|---|---|
| 📦 What changed | no install script added or changed (see the LLM interpretation for the rest) | 43 files changed (16 added, 0 removed), code 38, other 4, no type declarations, so the API was not compared, 110 package.json changes, diff excerpts 58,631 chars collected (42 files) |
| 🛡️ Known issues | none | 0 OSV ids (0 with details), 0 resolved, 9 upstream issue candidates (unconfirmed), releases partial, not deprecated |
| 🎯 Our code | transitive, so usage is not scanned | shortest dependency path: root (.) → `next@16.4.6` → `@swc/helpers@0.5.23` |

### What the rules flag

The deterministic rules found nothing to check.

### Dependency paths (from the lockfile)

```mermaid
flowchart LR
  n1["root (.)"]:::importer
  n2["next@16.4.6"]
  n3["@swc/helpers 0.5.15 → 0.5.23"]:::target
  n1 --> n2
  n2 --> n3
  classDef importer fill:#f6f8fa,stroke:#57606a,color:#24292f
  classDef target fill:#fff8c5,stroke:#9a6700,color:#4d2d00
  classDef removed fill:#ffebe9,stroke:#cf222e,color:#82071e
  classDef changed fill:#fff8c5,stroke:#9a6700,color:#4d2d00
  classDef via fill:#ddf4ff,stroke:#0969da,color:#0a3069
```

- root (.) → `next@16.4.6` → `@swc/helpers@0.5.23`

### Collected facts

**Evidence collection**: tarball collected, file diff collected, API collected, usage off, vulnerabilities collected, registry collected, releases partial, issues collected

- **Depended on by**: `next@16.4.6`
- Target version published 185 days ago
- **Later versions**: `0.5.24`
- **Related issue candidates**
  - [#​12438 es/minifier: shadowed \`undefined\` parameter renamed to \`undefined1\`, leaving an undeclared reference](https://github.com/swc-project/swc/issues/12438) (open)
  - [#​12527 @​swc/core 1.16.18 native addon cache validation rejects directories on Windows](https://github.com/swc-project/swc/issues/12527) (closed)
  - [#​12498 \`@​swc/core\` 1.16 fails to load on Unix when the user cache root has a shared ancestor (e.g. Vercel)](https://github.com/swc-project/swc/issues/12498) (closed)
  - [#​12442 @​swc/core 1.16: native addon cache validation rejects ordinary Windows directories, so require('@​swc/core') throws](https://github.com/swc-project/swc/issues/12442) (closed)
  - [#​12127 release metadata in npmjs.org does not match repository tags](https://github.com/swc-project/swc/issues/12127) (closed)
  - [#​12382 hstr::Wtf8::starts\_with panics when pattern.len() is not a code point boundary](https://github.com/swc-project/swc/issues/12382) (closed)
  - [#​12576 \`\_unsupported\_iterable\_to\_array\` calls \`Array.from\` on the type name instead of the Map/Set](https://github.com/swc-project/swc/issues/12576) (closed)
  - [#​12399 \`env\` (preset-env style) targets don't lower \`for await\` inside a plain \`async function\`, unlike \`jsc.target\`](https://github.com/swc-project/swc/issues/12399) (closed)
  - [#​11990 JSX source location is not generated for fragments](https://github.com/swc-project/swc/issues/11990) (closed)
- diff excerpts 58,631 chars collected, 0 files omitted

### LLM interpretation

No LLM configured; the verdict uses deterministic evidence only.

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

<sub>bumplens, pnpm-lock.yaml, 352e527..27686e2, analyzed 2026-11-29 06:03 UTC</sub>
