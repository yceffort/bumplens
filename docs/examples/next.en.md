<!-- markdownlint-disable MD024 MD033 MD038 MD041 -->

# Example report: next 15.5.6 to 15.5.7 (the React2Shell fix, without an LLM)

The comment bumplens leaves on a pull request that bumps `next` from 15.5.6 to 15.5.7 in a pnpm 12 repository (`react` and `react-dom` stay at 19.1.0). 15.5.7 is the version that fixed GHSA-9qr9-h5gf-34mp (CRITICAL, published 2025-12-03), the Next.js advisory for React2Shell (CVE-2025-55182). It ran without an LLM, so the verdicts come from the deterministic rules alone. It queried the real npm registry, OSV and GitHub.

The analysis ran on 2026-11-29. As of that day 37 advisories (3 CRITICAL) match 15.5.7, and npm marks it as deprecated. So the report says the bump leaves React2Shell behind, and also names the advisories that remain and the lowest later version with no OSV match (15.5.29). The `dev`, `build` and `start` scripts in `package.json` run `next` as a command.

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

Of the 91 bundle files that changed, 56 are the `react-server-dom-*` copies inside `next`, and the public API did not change. `@next/env`, a transitive dependency, is analyzed along with it; the eight platform packages (`@next/swc-*`) are listed, not analyzed. The release lookup shows as partial: bumplens reads the 300 most recent GitHub releases and the release of 15.5.7 is not among them, so no release note in the range was found. Without an LLM, "What changed" holds only the collected evidence (how many files changed).

The rest of this page is the pull request comment bumplens posts, unchanged.

---

<!-- bumplens -->
## bumplens dependency change analysis

> [!WARNING]
> **Some changes have items a person should review.** Analyzed 2: 🟡 review 1, ⚪ unknown 1. 8 changes not analyzed. Vulnerabilities overall: 1 resolved, 0 introduced, 37 remaining.
>
> - `next` 15.5.6 → 15.5.7, 🟡 review: still affected by GHSA-2464-fhr4-w9xw, GHSA-267c-6grr-h53f, GHSA-26hh-7cqf-hhc6, GHSA-2xp9-vwfh-vxw4, GHSA-36qx-fr4f-26g5 +32 and 1 more (deterministic rule). Security change: 1 resolved, 0 introduced, 37 remaining. Lowest later version with no OSV match: `15.5.29` (21 of 21 later stable versions looked up, compatibility not checked). Main changes: 91 code files changed.
> - `@next/env` 15.5.6 → 15.5.7, ⚪ unknown: neither the LLM nor the deterministic rules gave a verdict.
>
> How verdicts are made is explained in "How to read this report" at the end.

| Package | Version | Type | Main changes | Verdict | Reason | Evidence |
|---|---|---|---|---|---|---|
| `next` | 15.5.6 → 15.5.7 | direct, patch | 91 code files changed | 🟡 review | 37 remaining vulnerabilities and 1 more | releases partial |
| `@next/env` | 15.5.6 → 15.5.7 | transitive, patch | - | ⚪ unknown | neither the LLM nor the deterministic rules gave a verdict | releases partial |

8 changes not analyzed:

- Platform-specific packages (os or cpu constraint), not analyzed: `@next/swc-darwin-arm64` 15.5.6 → 15.5.7, `@next/swc-darwin-x64` 15.5.6 → 15.5.7, `@next/swc-linux-arm64-gnu` 15.5.6 → 15.5.7, `@next/swc-linux-arm64-musl` 15.5.6 → 15.5.7, `@next/swc-linux-x64-gnu` 15.5.6 → 15.5.7, `@next/swc-linux-x64-musl` 15.5.6 → 15.5.7, `@next/swc-win32-arm64-msvc` 15.5.6 → 15.5.7, `@next/swc-win32-x64-msvc` 15.5.6 → 15.5.7

### `next` 15.5.6 → 15.5.7

**Verdict**: 🟡 review, still affected by GHSA-2464-fhr4-w9xw, GHSA-267c-6grr-h53f, GHSA-26hh-7cqf-hhc6, GHSA-2xp9-vwfh-vxw4, GHSA-36qx-fr4f-26g5 +32 and 1 more (deterministic rule).

#### Before merging, check

- 37 vulnerabilities (CRITICAL 3, HIGH 14, MODERATE 18, LOW 2) remain in this version; this change does not resolve them.
- Of the 21 later stable versions looked up, the lowest with no OSV match is `15.5.29`. Compatibility was not checked; retarget to it and analyze again.
- The target version is deprecated: This version has a security vulnerability. Please upgrade to a patched version. See https:​//nextjs.org/blog/security-update-2025-12-11 for more details.. Consider another version.

#### What changed

No LLM is configured, so the collected change evidence is shown as is.

- 91 code files changed

<details><summary><b>next</b> 15.5.6 → 15.5.7: 🟡 review, 37 remaining vulnerabilities and 1 more</summary>

### Changes in detail (15.5.6 → 15.5.7)

- The package ships no changelog.
- **Changed bundle files (no code outside bundles changed)**
  - `dist/compiled/react-server-dom-turbopack-experimental/cjs/react-server-dom-turbopack-server.node.development.js` (modified, 603 lines)
  - `dist/compiled/react-server-dom-turbopack/cjs/react-server-dom-turbopack-server.node.development.js` (modified, 603 lines)
  - `dist/compiled/react-server-dom-webpack-experimental/cjs/react-server-dom-webpack-server.node.development.js` (modified, 603 lines)
  - `dist/compiled/react-server-dom-webpack/cjs/react-server-dom-webpack-server.node.development.js` (modified, 603 lines)
  - `dist/compiled/react-server-dom-webpack-experimental/cjs/react-server-dom-webpack-server.node.unbundled.development.js` (modified, 600 lines)
  - `dist/compiled/react-server-dom-webpack/cjs/react-server-dom-webpack-server.node.unbundled.development.js` (modified, 600 lines)
  - `dist/compiled/react-server-dom-turbopack-experimental/cjs/react-server-dom-turbopack-server.node.production.js` (modified, 572 lines)
  - `dist/compiled/react-server-dom-turbopack/cjs/react-server-dom-turbopack-server.node.production.js` (modified, 572 lines)
  - `dist/compiled/react-server-dom-webpack-experimental/cjs/react-server-dom-webpack-server.node.production.js` (modified, 572 lines)
  - `dist/compiled/react-server-dom-webpack/cjs/react-server-dom-webpack-server.node.production.js` (modified, 572 lines)
  - … +81
- Other changed files: other 17
- **package.json changes**
  - `dependencies.@next/env`: `"15.5.6"` → `"15.5.7"`
  - `optionalDependencies.@next/swc-darwin-arm64`: `"15.5.6"` → `"15.5.7"`
  - `optionalDependencies.@next/swc-darwin-x64`: `"15.5.6"` → `"15.5.7"`
  - `optionalDependencies.@next/swc-linux-arm64-gnu`: `"15.5.6"` → `"15.5.7"`
  - `optionalDependencies.@next/swc-linux-arm64-musl`: `"15.5.6"` → `"15.5.7"`
  - `optionalDependencies.@next/swc-linux-x64-gnu`: `"15.5.6"` → `"15.5.7"`
  - `optionalDependencies.@next/swc-linux-x64-musl`: `"15.5.6"` → `"15.5.7"`
  - `optionalDependencies.@next/swc-win32-arm64-msvc`: `"15.5.6"` → `"15.5.7"`
  - `optionalDependencies.@next/swc-win32-x64-msvc`: `"15.5.6"` → `"15.5.7"`

| Area | Verdict signals | What was collected |
|---|---|---|
| 📦 What changed | no install script added or changed (see the LLM interpretation for the rest) | 109 files changed (0 added, 0 removed), bundle 91, other 17, no public API changes, 9 package.json changes, diff excerpts 59,953 chars collected (42 files) |
| 🛡️ Known issues | 🟡 37 remaining vulnerabilities, 🟡 target version deprecated | 38 OSV ids (38 with details), 1 resolved, 21 of 21 later versions looked up, lowest without a match `15.5.29`, 10 upstream issue candidates (unconfirmed), releases partial |
| 🎯 Our code | none | 9 references (6 files), 0 use a changed declaration, run in 3 scripts |

### Verdict floor

- still affected by GHSA-2464-fhr4-w9xw, GHSA-267c-6grr-h53f, GHSA-26hh-7cqf-hhc6, GHSA-2xp9-vwfh-vxw4, GHSA-36qx-fr4f-26g5 +32
- target version is deprecated: This version has a security vulnerability. Please upgrade to a patched version. See https:​//nextjs.org/blog/security-update-2025-12-11 for more details.

### Collected facts

**Evidence collection**: tarball collected, file diff collected, API collected, usage collected, vulnerabilities collected, registry collected, releases partial, issues collected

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
  | remaining | 3 | 14 | 18 | 2 | 0 |
  | resolved | 1 | 0 | 0 | 0 | 0 |

- **Vulnerabilities still present**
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
  - … +27
- **Vulnerabilities this change moves out of**
  - [GHSA-9qr9-h5gf-34mp](https://osv.dev/vulnerability/GHSA-9qr9-h5gf-34mp) (CRITICAL): Next.js is vulnerable to RCE in React flight protocol
- **Target version deprecated**: This version has a security vulnerability. Please upgrade to a patched version. See https:​//nextjs.org/blog/security-update-2025-12-11 for more details.
- Target version published 360 days ago
- **Later versions (first 10 of 21)**: `15.5.8`, `15.5.9`, `15.5.10`, `15.5.11`, `15.5.12`, `15.5.13`, `15.5.14`, `15.5.15`, `15.5.16`, `15.5.18`
- **OSV matches per later version**: `15.5.8` 36, `15.5.9` 35, `15.5.10` 33, `15.5.11` 33, `15.5.12` 33, `15.5.13` 32, `15.5.14` 31, `15.5.15` 30, `15.5.16` 18, `15.5.18` 17, `15.5.19` 17, `15.5.20` 17, `15.5.21` 9, `15.5.22` 9, `15.5.23` 9, `15.5.24` 7, `15.5.25` 7, `15.5.26` 7, `15.5.27` 5, `15.5.28` 3, `15.5.29` 0
- **Related issue candidates**
  - [#​102105 Turbopack: webpack loader options cost memory for every matched module](https://github.com/vercel/next.js/issues/102105) (open)
  - [#​91411 Turbopack resolves @​emotion/react to both CJS and ESM builds in the same server graph, causing hydration](https://github.com/vercel/next.js/issues/91411) (open)
  - [#​86944 Pre-patch React canaries in patched Next.js versions (CVE-2025-55182)](https://github.com/vercel/next.js/issues/86944) (closed)
  - [#​87068 Bug Report: \`params.slug\` is empty object \`{}\` in Edge Runtime with catch-all optional routes \`\\...slug\\\`](https://github.com/vercel/next.js/issues/87068) (closed)
  - [#​91551 Bug: CSS minification error in next.js@14.2.35 via CssMinimizerPlugin](https://github.com/vercel/next.js/issues/91551) (closed)
  - [#​88501 Azure Maps Incompatible with Turbopack](https://github.com/vercel/next.js/issues/88501) (closed)
  - [#​90008 Router Cache misses on every navigation when Link href includes search params (15.x)](https://github.com/vercel/next.js/issues/90008) (closed)
  - [#​89251 Unresolvable warnings on latest 15.x: "Mismatching @​next/swc version"](https://github.com/vercel/next.js/issues/89251) (closed)
  - [#​86872 The @​next/swc-win32-x64-msvc package seems to conflict with the pnpm environment.](https://github.com/vercel/next.js/issues/86872) (closed)
  - [#​86887 Tailwind class changes not applied until restarting npm run dev](https://github.com/vercel/next.js/issues/86887) (closed)
- diff excerpts 59,953 chars collected, 46 files omitted

### LLM interpretation

No LLM configured; the verdict uses deterministic evidence only.

</details>

<details><summary><b>@next/env</b> 15.5.6 → 15.5.7: ⚪ unknown, neither the LLM nor the deterministic rules gave a verdict</summary>

### Changes in detail (15.5.6 → 15.5.7)

- The package ships no changelog.

| Area | Verdict signals | What was collected |
|---|---|---|
| 📦 What changed | no install script added or changed (see the LLM interpretation for the rest) | 1 file changed (0 added, 0 removed), no public API changes |
| 🛡️ Known issues | none | 0 OSV ids (0 with details), 0 resolved, 10 upstream issue candidates (unconfirmed), releases partial, not deprecated |
| 🎯 Our code | transitive, so usage is not scanned | shortest dependency path: root (.) → `next@15.5.7` → `@next/env@15.5.7` |

### What the rules flag

The deterministic rules found nothing to check.

### Dependency paths (from the lockfile)

```mermaid
flowchart LR
  n1["root (.)"]:::importer
  n2["next@15.5.7"]
  n3["@next/env 15.5.6 → 15.5.7"]:::target
  n1 --> n2
  n2 --> n3
  classDef importer fill:#f6f8fa,stroke:#57606a,color:#24292f
  classDef target fill:#fff8c5,stroke:#9a6700,color:#4d2d00
  classDef removed fill:#ffebe9,stroke:#cf222e,color:#82071e
  classDef changed fill:#fff8c5,stroke:#9a6700,color:#4d2d00
  classDef via fill:#ddf4ff,stroke:#0969da,color:#0a3069
```

- root (.) → `next@15.5.7` → `@next/env@15.5.7`

### Collected facts

**Evidence collection**: tarball collected, file diff collected, API collected, usage off, vulnerabilities collected, registry collected, releases partial, issues collected

- **Depended on by**: `next@15.5.7`
- Target version published 360 days ago
- **Later versions (first 10 of 21)**: `15.5.8`, `15.5.9`, `15.5.10`, `15.5.11`, `15.5.12`, `15.5.13`, `15.5.14`, `15.5.15`, `15.5.16`, `15.5.18`
- **Related issue candidates**
  - [#​102105 Turbopack: webpack loader options cost memory for every matched module](https://github.com/vercel/next.js/issues/102105) (open)
  - [#​91411 Turbopack resolves @​emotion/react to both CJS and ESM builds in the same server graph, causing hydration](https://github.com/vercel/next.js/issues/91411) (open)
  - [#​86944 Pre-patch React canaries in patched Next.js versions (CVE-2025-55182)](https://github.com/vercel/next.js/issues/86944) (closed)
  - [#​87068 Bug Report: \`params.slug\` is empty object \`{}\` in Edge Runtime with catch-all optional routes \`\\...slug\\\`](https://github.com/vercel/next.js/issues/87068) (closed)
  - [#​91551 Bug: CSS minification error in next.js@14.2.35 via CssMinimizerPlugin](https://github.com/vercel/next.js/issues/91551) (closed)
  - [#​88501 Azure Maps Incompatible with Turbopack](https://github.com/vercel/next.js/issues/88501) (closed)
  - [#​90008 Router Cache misses on every navigation when Link href includes search params (15.x)](https://github.com/vercel/next.js/issues/90008) (closed)
  - [#​89251 Unresolvable warnings on latest 15.x: "Mismatching @​next/swc version"](https://github.com/vercel/next.js/issues/89251) (closed)
  - [#​86872 The @​next/swc-win32-x64-msvc package seems to conflict with the pnpm environment.](https://github.com/vercel/next.js/issues/86872) (closed)
  - [#​86887 Tailwind class changes not applied until restarting npm run dev](https://github.com/vercel/next.js/issues/86887) (closed)
- diff excerpts 0 chars collected, 0 files omitted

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

<sub>bumplens, pnpm-lock.yaml, df36473..286903b, analyzed 2026-11-29 05:48 UTC</sub>
