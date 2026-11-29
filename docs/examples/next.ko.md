<!-- markdownlint-disable MD024 MD033 MD038 MD041 -->

# 예시 리포트: next 15.5.6 → 15.5.7 (React2Shell 수정, LLM 없이)

pnpm 12 저장소에서 `next`를 15.5.6에서 15.5.7로 올린 PR에 bumplens가 남기는 댓글입니다(`react`와 `react-dom`은 19.1.0 그대로). 15.5.7은 React2Shell(CVE-2025-55182)의 Next.js 쪽 권고인 GHSA-9qr9-h5gf-34mp(CRITICAL, 2025-12-03 공개)를 고친 버전입니다. LLM 없이 실행해서 판정은 결정론적 규칙에서만 나옵니다. 실제 npm registry, OSV, GitHub를 조회했습니다.

분석한 날은 2026-11-29이고, 이날 기준으로 15.5.7에는 권고 37건(CRITICAL 3건)이 해당하며 npm에서 deprecated로 표시돼 있습니다. 그래서 리포트는 React2Shell에서 벗어난다는 것과 함께, 남는 취약점과 OSV 매칭이 없는 가장 낮은 후속 버전(15.5.29)을 알려 줍니다. `package.json`의 `dev`, `build`, `start` scripts는 `next`를 명령으로 실행합니다.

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

바뀐 번들 파일 91개 중 56개가 `next`에 들어 있는 `react-server-dom-*`이고, 공개 API는 바뀌지 않았습니다. 전이 의존성인 `@next/env`는 함께 분석하고, 플랫폼별 패키지인 `@next/swc-*` 8개는 분석하지 않고 목록으로만 보여 줍니다. release 수집은 "일부만"으로 나옵니다. GitHub 릴리즈 목록을 최근 300개까지만 읽는데 15.5.7의 릴리즈가 그 안에 없어, 범위 안 릴리즈 노트를 찾지 못했습니다. LLM이 없으면 "무엇이 바뀌었나"에는 수집한 근거(바뀐 파일 수)만 나옵니다.

아래는 bumplens가 PR 댓글로 남기는 내용 그대로입니다.

---

<!-- bumplens -->
## bumplens 의존성 변경 분석

> [!WARNING]
> **사람이 검토할 항목이 있는 변경이 있습니다.** 분석 2개: 🟡 검토 필요 1, ⚪ 판정 없음 1. 분석하지 않은 변경 8개. 전체 취약점 변화: 해소 1, 신규 0, 남음 37.
>
> - `next` 15.5.6 → 15.5.7, 🟡 검토 필요: 여전히 남는 취약점: GHSA-2464-fhr4-w9xw, GHSA-267c-6grr-h53f, GHSA-26hh-7cqf-hhc6, GHSA-2xp9-vwfh-vxw4, GHSA-36qx-fr4f-26g5 +32 외 1건 (결정론적 규칙). 보안 변화: 해소 1, 신규 0, 남음 37. OSV 매칭이 없는 가장 낮은 후속 버전: `15.5.29` (후속 안정 버전 21개 중 21개 조회, 호환성 미검증). 주요 변경: 코드 91개 파일 변경.
> - `@next/env` 15.5.6 → 15.5.7, ⚪ 판정 없음: LLM과 결정론적 규칙 모두 판정하지 못함.
>
> 판정 방식과 용어는 맨 아래 "이 리포트 읽는 법"에 있습니다.

| 패키지 | 버전 | 구분 | 주요 변경 | 판정 | 사유 | 근거 수집 |
|---|---|---|---|---|---|---|
| `next` | 15.5.6 → 15.5.7 | 직접, patch | 코드 91개 파일 변경 | 🟡 검토 필요 | 남는 취약점 37건 외 1건 | release 일부만 |
| `@next/env` | 15.5.6 → 15.5.7 | 전이, patch | - | ⚪ 판정 없음 | LLM과 결정론적 규칙 모두 판정하지 못함 | release 일부만 |

분석하지 않은 변경 8개:

- 플랫폼별 패키지(os, cpu 제약)라 분석하지 않음: `@next/swc-darwin-arm64` 15.5.6 → 15.5.7, `@next/swc-darwin-x64` 15.5.6 → 15.5.7, `@next/swc-linux-arm64-gnu` 15.5.6 → 15.5.7, `@next/swc-linux-arm64-musl` 15.5.6 → 15.5.7, `@next/swc-linux-x64-gnu` 15.5.6 → 15.5.7, `@next/swc-linux-x64-musl` 15.5.6 → 15.5.7, `@next/swc-win32-arm64-msvc` 15.5.6 → 15.5.7, `@next/swc-win32-x64-msvc` 15.5.6 → 15.5.7

### `next` 15.5.6 → 15.5.7

**판단**: 🟡 검토 필요, 여전히 남는 취약점: GHSA-2464-fhr4-w9xw, GHSA-267c-6grr-h53f, GHSA-26hh-7cqf-hhc6, GHSA-2xp9-vwfh-vxw4, GHSA-36qx-fr4f-26g5 +32 외 1건 (결정론적 규칙).

#### 올리기 전에 확인할 것

- 이 버전에도 남는 취약점 37개 (CRITICAL 3, HIGH 14, MODERATE 18, LOW 2)는 이 변경으로 해소되지 않습니다.
- 조회한 후속 안정 버전 21개 중 OSV 매칭이 없는 가장 낮은 버전은 `15.5.29`입니다. 호환성은 검증하지 않았으니 대상을 이 버전으로 바꿔 다시 분석하세요.
- 대상 버전이 deprecated입니다: This version has a security vulnerability. Please upgrade to a patched version. See https:​//nextjs.org/blog/security-update-2025-12-11 for more details.. 다른 버전을 검토하세요.

#### 무엇이 바뀌었나

LLM이 설정되지 않아 수집한 변경 근거를 그대로 보여 줍니다.

- 코드 91개 파일 변경

<details><summary><b>next</b> 15.5.6 → 15.5.7: 🟡 검토 필요, 남는 취약점 37건 외 1건</summary>

### 변경 상세 (15.5.6 → 15.5.7)

- 배포본에 CHANGELOG가 없습니다.
- **바뀐 번들 파일 (번들 밖 코드 변경 없음)**
  - `dist/compiled/react-server-dom-turbopack-experimental/cjs/react-server-dom-turbopack-server.node.development.js` (수정, 603줄)
  - `dist/compiled/react-server-dom-turbopack/cjs/react-server-dom-turbopack-server.node.development.js` (수정, 603줄)
  - `dist/compiled/react-server-dom-webpack-experimental/cjs/react-server-dom-webpack-server.node.development.js` (수정, 603줄)
  - `dist/compiled/react-server-dom-webpack/cjs/react-server-dom-webpack-server.node.development.js` (수정, 603줄)
  - `dist/compiled/react-server-dom-webpack-experimental/cjs/react-server-dom-webpack-server.node.unbundled.development.js` (수정, 600줄)
  - `dist/compiled/react-server-dom-webpack/cjs/react-server-dom-webpack-server.node.unbundled.development.js` (수정, 600줄)
  - `dist/compiled/react-server-dom-turbopack-experimental/cjs/react-server-dom-turbopack-server.node.production.js` (수정, 572줄)
  - `dist/compiled/react-server-dom-turbopack/cjs/react-server-dom-turbopack-server.node.production.js` (수정, 572줄)
  - `dist/compiled/react-server-dom-webpack-experimental/cjs/react-server-dom-webpack-server.node.production.js` (수정, 572줄)
  - `dist/compiled/react-server-dom-webpack/cjs/react-server-dom-webpack-server.node.production.js` (수정, 572줄)
  - … +81
- 그 밖에 바뀐 파일: 기타 17
- **package.json 변화**
  - `dependencies.@next/env`: `"15.5.6"` → `"15.5.7"`
  - `optionalDependencies.@next/swc-darwin-arm64`: `"15.5.6"` → `"15.5.7"`
  - `optionalDependencies.@next/swc-darwin-x64`: `"15.5.6"` → `"15.5.7"`
  - `optionalDependencies.@next/swc-linux-arm64-gnu`: `"15.5.6"` → `"15.5.7"`
  - `optionalDependencies.@next/swc-linux-arm64-musl`: `"15.5.6"` → `"15.5.7"`
  - `optionalDependencies.@next/swc-linux-x64-gnu`: `"15.5.6"` → `"15.5.7"`
  - `optionalDependencies.@next/swc-linux-x64-musl`: `"15.5.6"` → `"15.5.7"`
  - `optionalDependencies.@next/swc-win32-arm64-msvc`: `"15.5.6"` → `"15.5.7"`
  - `optionalDependencies.@next/swc-win32-x64-msvc`: `"15.5.6"` → `"15.5.7"`

| 축 | 판정 근거 | 수집한 범위 |
|---|---|---|
| 📦 변경 내용 | 설치 스크립트 추가나 변경 없음 (나머지는 LLM 해석 참고) | 파일 109개 변경 (추가 0, 삭제 0), 번들 91, 기타 17, 공개 API 변경 없음, package.json 9건, diff 발췌 59,953자 수집 (파일 42개) |
| 🛡️ 알려진 이슈 | 🟡 남는 취약점 37건, 🟡 대상 버전 deprecated | OSV ID 38개 (상세 38개 조회), 해소 1, 후속 버전 21개 중 21개 조회, 매칭 없는 가장 낮은 버전 `15.5.29`, upstream 이슈 후보 10개 (확정 아님), release 일부만 |
| 🎯 우리 코드 | 없음 | 참조 지점 9개 (파일 6개), 바뀐 선언을 쓰는 지점 0개, scripts에서 실행 3곳 |

### 판정 근거

- 여전히 남는 취약점: GHSA-2464-fhr4-w9xw, GHSA-267c-6grr-h53f, GHSA-26hh-7cqf-hhc6, GHSA-2xp9-vwfh-vxw4, GHSA-36qx-fr4f-26g5 +32
- 대상 버전이 deprecated: This version has a security vulnerability. Please upgrade to a patched version. See https:​//nextjs.org/blog/security-update-2025-12-11 for more details.

### 수집된 사실

**근거 수집**: 배포물 수집됨, 파일 diff 수집됨, API 수집됨, 사용처 수집됨, 취약점 수집됨, registry 수집됨, release 일부만, 이슈 수집됨

- **`package.json` scripts에서 실행 3곳**
  - `package.json:6` `dev`: `next dev`
  - `package.json:7` `build`: `next build`
  - `package.json:8` `start`: `next start`
- **참조 지점 9개**
  - `app/actions.ts:3` `next/cache`
  - `app/actions.ts:4` `next/headers`
  - `app/actions.ts:5` `next/navigation`
  - `app/api/health/route.ts:1` `next/server`
  - `app/layout.tsx:1` `next`
  - `app/page.tsx:1` `next/image`
  - `app/page.tsx:2` `next/link`
  - `middleware.ts:1` `next/server`
  - `next.config.ts:1` `next`
- **취약점 심각도**

  | 구분 | CRITICAL | HIGH | MODERATE | LOW | 미확인 |
  |---|---|---|---|---|---|
  | 남음 | 3 | 14 | 18 | 2 | 0 |
  | 해소 | 1 | 0 | 0 | 0 | 0 |

- **여전히 남는 취약점**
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
- **이번 변경으로 벗어나는 취약점**
  - [GHSA-9qr9-h5gf-34mp](https://osv.dev/vulnerability/GHSA-9qr9-h5gf-34mp) (CRITICAL): Next.js is vulnerable to RCE in React flight protocol
- **대상 버전 deprecated**: This version has a security vulnerability. Please upgrade to a patched version. See https:​//nextjs.org/blog/security-update-2025-12-11 for more details.
- 대상 버전 배포 후 360일
- **이후 버전 (전체 21개 중 처음 10개)**: `15.5.8`, `15.5.9`, `15.5.10`, `15.5.11`, `15.5.12`, `15.5.13`, `15.5.14`, `15.5.15`, `15.5.16`, `15.5.18`
- **후속 버전별 OSV 매칭 수**: `15.5.8` 36, `15.5.9` 35, `15.5.10` 33, `15.5.11` 33, `15.5.12` 33, `15.5.13` 32, `15.5.14` 31, `15.5.15` 30, `15.5.16` 18, `15.5.18` 17, `15.5.19` 17, `15.5.20` 17, `15.5.21` 9, `15.5.22` 9, `15.5.23` 9, `15.5.24` 7, `15.5.25` 7, `15.5.26` 7, `15.5.27` 5, `15.5.28` 3, `15.5.29` 0
- **관련 이슈 후보**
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
- diff 발췌 59,953자 수집, 생략 46개 파일

### LLM 해석

LLM이 설정되지 않아 결정론적 근거로만 판정했습니다.

</details>

<details><summary><b>@next/env</b> 15.5.6 → 15.5.7: ⚪ 판정 없음, LLM과 결정론적 규칙 모두 판정하지 못함</summary>

### 변경 상세 (15.5.6 → 15.5.7)

- 배포본에 CHANGELOG가 없습니다.

| 축 | 판정 근거 | 수집한 범위 |
|---|---|---|
| 📦 변경 내용 | 설치 스크립트 추가나 변경 없음 (나머지는 LLM 해석 참고) | 파일 1개 변경 (추가 0, 삭제 0), 공개 API 변경 없음 |
| 🛡️ 알려진 이슈 | 없음 | OSV ID 0개 (상세 0개 조회), 해소 0, upstream 이슈 후보 10개 (확정 아님), release 일부만, deprecated 아님 |
| 🎯 우리 코드 | 전이 의존성이라 사용처를 보지 않음 | 가장 짧은 의존 경로: 루트(.) → `next@15.5.7` → `@next/env@15.5.7` |

### 규칙으로 찾은 확인 항목

결정론적 규칙에서 확인할 항목을 찾지 못했습니다.

### 의존 경로 (lockfile 기준)

```mermaid
flowchart LR
  n1["루트(.)"]:::importer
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

- 루트(.) → `next@15.5.7` → `@next/env@15.5.7`

### 수집된 사실

**근거 수집**: 배포물 수집됨, 파일 diff 수집됨, API 수집됨, 사용처 꺼짐, 취약점 수집됨, registry 수집됨, release 일부만, 이슈 수집됨

- **이 버전에 의존하는 패키지**: `next@15.5.7`
- 대상 버전 배포 후 360일
- **이후 버전 (전체 21개 중 처음 10개)**: `15.5.8`, `15.5.9`, `15.5.10`, `15.5.11`, `15.5.12`, `15.5.13`, `15.5.14`, `15.5.15`, `15.5.16`, `15.5.18`
- **관련 이슈 후보**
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
- diff 발췌 0자 수집, 생략 0개 파일

### LLM 해석

LLM이 설정되지 않아 결정론적 근거로만 판정했습니다.

</details>

<details><summary>이 리포트 읽는 법</summary>

- **판정**: ✅ 안전은 수집한 근거에서 위험 신호를 찾지 못했다는 뜻이며 안전을 보증하지 않습니다. 🟡 검토 필요는 사람이 확인할 항목이 있다는 뜻, 🔴 위험은 그대로 올리면 문제가 될 근거가 있다는 뜻, ⚪ 판정 없음은 판정할 근거가 없다는 뜻입니다.
- **판정 규칙**: 결정론적 규칙(쓰는 export의 제거나 선언 변경, 쓰는 경로의 타입 entry 사라짐, 새로 생기거나 남는 취약점, deprecated, 설치할 때 실행되는 스크립트의 추가나 변경, repository 변경)이 하한을 정합니다. 최종 판정은 이 하한보다 낮아지지 않습니다. 하한이 없으면 LLM 판정을 쓰고, 둘 다 없으면 판정 없음입니다. 배포물, 파일 diff, API, 사용처, 취약점 조회 중 하나라도 실패하면 안전 판정을 줄 수 없습니다.
- **구분**: 직접은 `package.json`에 적은 의존성, 전이는 그 의존성이 끌어오는 패키지입니다. (dev)는 devDependencies를 통해서만 설치되고 런타임 의존성(dependencies, optionalDependencies)에서는 닿지 않는 패키지입니다. 판정에는 쓰지 않습니다.
- **근거 수집**: 수집됨은 조회가 성공했다는 뜻이지 문제가 없다는 뜻이 아닙니다. 일부만은 결과 일부가 빠졌다는 뜻입니다.
- **참조 지점**: git이 추적하는 JS, TS 파일에서 이 패키지를 가리키는 `import`, `export from`, `require()`, `import()` 문의 수입니다. 실제 실행 경로나 취약점 도달 가능성을 뜻하지 않습니다.
- **취약점**: OSV ID 단위로 셉니다. 해소는 이번 변경으로 벗어나는 것, 남음은 두 버전 모두 해당하는 것, 신규는 대상 버전에만 해당하는 것입니다.
- **새로 들어오는 패키지**: lockfile에 새로 생긴 패키지는 비교할 이전 버전이 없어 분석하지 않습니다. 알려진 취약점(OSV), deprecated, 설치할 때 실행되는 스크립트(npm lockfile에만 적혀 있음)만 확인해 목록으로 보여 주고, 판정에는 넣지 않습니다.
- **이슈 후보**: 대상 버전이 배포된 뒤 올라온 upstream 이슈 중 그 버전을 언급한 것입니다. 기능 요청, 문서, 질문으로 표시된 것은 뺍니다. 그 버전의 결함으로 확인된 것이 아니고, closed가 해결을 뜻하지도 않습니다.
- **LLM 해석**: 수집한 근거를 LLM이 읽고 쓴 추정입니다. 링크와 코드 위치는 bumplens가 근거 ID로 직접 만듭니다.

</details>

<sub>bumplens, pnpm-lock.yaml, df36473..286903b, 분석 2026-11-29 05:48 UTC</sub>
