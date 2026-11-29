<!-- markdownlint-disable MD024 MD033 MD038 MD041 -->

# 예시 리포트: next 15.5.6 → 16.4.6 (React2Shell 버전에서 최신으로, LLM 없이)

pnpm 12 저장소에서 `next`를 15.5.6에서 당시 최신인 16.4.6으로 올린 PR에 bumplens가 남기는 댓글입니다(`react`와 `react-dom`은 19.1.0 그대로). major 업그레이드입니다. 15.5.6은 React2Shell(CVE-2025-55182)의 Next.js 쪽 권고인 GHSA-9qr9-h5gf-34mp(CRITICAL, 2025-12-03 공개)를 포함해 권고 38건(CRITICAL 4건)에 해당하고, 16.4.6은 해당하는 권고가 없습니다. LLM 없이 실행해서 판정은 결정론적 규칙에서만 나옵니다. 2026-11-29에 실제 npm registry, OSV, GitHub를 조회했습니다. `package.json`의 `dev`, `build`, `start` scripts는 `next`를 명령으로 실행합니다.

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

`next`가 검토 필요인 것은 우리 코드가 쓰는 export의 타입 선언이 바뀌었기 때문입니다. "올리기 전에 확인할 것"이 그 다섯 개를 전후 선언, 쓰는 파일과 함께 보여 줍니다: `Metadata`(`app/layout.tsx`), `NextConfig`(`next.config.ts`), `next/image`와 `next/link`의 default(`app/page.tsx`), `redirect`가 참조하는 `RedirectType`(`app/actions.ts`). 취약점 38건이 해소된다는 것은 요약 상자의 보안 변화와 접힌 "수집된 사실"에 나옵니다.

함께 올라가는 전이 의존성 `@next/env`, `postcss`, `sharp`, `@swc/helpers`도 분석하지만, 규칙에 걸리지 않아 LLM 없이는 판정 없음입니다. 새로 들어오거나 빠지는 패키지와 플랫폼별 패키지 36개는 분석하지 않고 목록으로만 보여 줍니다. `next`의 release 수집은 "일부만"으로 나옵니다. GitHub 릴리즈 목록을 최근 300개까지만 읽어, 범위 안 릴리즈 노트 가운데 그 안에 있는 37개만 찾았습니다.

아래는 bumplens가 PR 댓글로 남기는 내용 그대로입니다.

---

<!-- bumplens -->
## bumplens 의존성 변경 분석

> [!WARNING]
> **사람이 검토할 항목이 있는 변경이 있습니다.** 분석 5개: 🟡 검토 필요 1, ⚪ 판정 없음 4. 분석하지 않은 변경 36개. 전체 취약점 변화: 해소 45, 신규 0, 남음 0.
>
> - `next` 15.5.6 → 16.4.6, 🟡 검토 필요: 사용 중인 `Metadata` 선언 변경 외 3건 (결정론적 규칙). 보안 변화: 해소 38, 신규 0, 남음 0. 주요 변경: 코드 6개 파일 변경.
> - `@next/env` 15.5.6 → 16.4.6, ⚪ 판정 없음: LLM과 결정론적 규칙 모두 판정하지 못함. 주요 변경: 코드 1개 파일 변경.
> - `postcss` 8.4.31 → 8.5.23, ⚪ 판정 없음: LLM과 결정론적 규칙 모두 판정하지 못함. 보안 변화: 해소 4, 신규 0, 남음 0. 주요 변경: 코드 20개 파일 변경.
> - `sharp` 0.34.5 → 0.35.5, ⚪ 판정 없음: LLM과 결정론적 규칙 모두 판정하지 못함. 보안 변화: 해소 3, 신규 0, 남음 0. 주요 변경: 코드 15개 파일 변경.
> - `@swc/helpers` 0.5.15 → 0.5.23, ⚪ 판정 없음: LLM과 결정론적 규칙 모두 판정하지 못함. 주요 변경: 코드 38개 파일 변경.
>
> 판정 방식과 용어는 맨 아래 "이 리포트 읽는 법"에 있습니다.

| 패키지 | 버전 | 구분 | 주요 변경 | 판정 | 사유 | 근거 수집 |
|---|---|---|---|---|---|---|
| `next` | 15.5.6 → 16.4.6 | 직접, major | 코드 6개 파일 변경 | 🟡 검토 필요 | 쓰는 `Metadata` 선언 변경 외 3건 | release 일부만 |
| `@next/env` | 15.5.6 → 16.4.6 | 전이, major | 코드 1개 파일 변경 | ⚪ 판정 없음 | LLM과 결정론적 규칙 모두 판정하지 못함 | release 일부만 |
| `postcss` | 8.4.31 → 8.5.23 | 전이, minor | 코드 20개 파일 변경 | ⚪ 판정 없음 | LLM과 결정론적 규칙 모두 판정하지 못함 | 모두 수집됨 |
| `sharp` | 0.34.5 → 0.35.5 | 전이, minor | 코드 15개 파일 변경 | ⚪ 판정 없음 | LLM과 결정론적 규칙 모두 판정하지 못함 | 모두 수집됨 |
| `@swc/helpers` | 0.5.15 → 0.5.23 | 전이, patch | 코드 38개 파일 변경 | ⚪ 판정 없음 | LLM과 결정론적 규칙 모두 판정하지 못함 | release 일부만 |

분석하지 않은 변경 36개:

- `next` 15.5.6 → 16.4.6 업그레이드로 새로 들어옴: `baseline-browser-mapping` 2.11.40, 그 하위 `@img/sharp-freebsd-wasm32` 0.35.5, `@img/sharp-wasm32` 0.35.5, `@img/sharp-webcontainers-wasm32` 0.35.5
- `next` 15.5.6 → 16.4.6 업그레이드로 빠짐: 그 하위 `@img/sharp-wasm32` 0.34.5
- `sharp` 0.34.5 → 0.35.5 업그레이드로 새로 들어옴: `@img/sharp-freebsd-wasm32` 0.35.5, `@img/sharp-webcontainers-wasm32` 0.35.5, 그 하위 `@img/sharp-wasm32` 0.35.5
- `sharp` 0.34.5 → 0.35.5 업그레이드로 빠짐: `@img/sharp-wasm32` 0.34.5
- 플랫폼별 패키지(os, cpu 제약)라 분석하지 않음: `@next/swc-darwin-arm64` 15.5.6 → 16.4.6, `@next/swc-darwin-x64` 15.5.6 → 16.4.6, `@next/swc-linux-arm64-gnu` 15.5.6 → 16.4.6, `@next/swc-linux-arm64-musl` 15.5.6 → 16.4.6, `@next/swc-linux-x64-gnu` 15.5.6 → 16.4.6, `@next/swc-linux-x64-musl` 15.5.6 → 16.4.6, `@next/swc-win32-arm64-msvc` 15.5.6 → 16.4.6, `@next/swc-win32-x64-msvc` 15.5.6 → 16.4.6, `@img/sharp-darwin-arm64` 0.34.5 → 0.35.5, `@img/sharp-darwin-x64` 0.34.5 → 0.35.5 외 21건
- 전체 목록: bumplens-report.json

### `next` 15.5.6 → 16.4.6

**판단**: 🟡 검토 필요, 사용 중인 `Metadata` 선언 변경 외 3건 (결정론적 규칙).

#### 올리기 전에 확인할 것

- 쓰는 export 5개의 타입 선언이 바뀌었습니다. 타입 검사를 실행하고, 바뀐 부분을 쓰는 코드의 동작을 확인하세요.
  - `Metadata` 선언이 바뀌었습니다: `metadataBase` 변경 (`metadataBase?: null | URL | undefined;` → `metadataBase?: null | string | URL | undefined;`), `other` 변경 (`other?: ({ [name: string]: string | number | Array<string | number>; } & DeprecatedMetadataFields) …` → `other?: { [name: string]: string | number | Array<string | number>; } | undefined;`). 쓰는 곳: `app/layout.tsx:1`.
  - `NextConfig` 선언이 바뀌었습니다: `export interface NextConfig extends Record<string, any>` → `export interface NextConfig`, `adapterPath` 추가 (`adapterPath?: string;`), `agentRules` 추가 (`agentRules?: boolean;`), `amp` 제거 (`amp?: { canonicalBase?: string; };`), 외 19건. 쓰는 곳: `next.config.ts:1`.
  - `default` 선언이 바뀌었습니다 (require): `…ageElement>, HTMLImageElement>, "height" | "width" | "loading" | "ref" | "alt" | "src" | "srcSet"> …` → `…ageElement>, HTMLImageElement>, "src" | "height" | "width" | "loading" | "ref" | "alt" | "srcSet"> …`. 쓰는 곳: `app/page.tsx:1`.
  - `default` 선언은 같고 참조하는 타입(InternalLinkProps)이 바뀌었습니다 (require): `InternalLinkProps` (`…prefetch?: boolean | 'auto' | null | 'unstable_forceStale'; locale?: string | false; legacyBehavior…` → `…prefetch?: boolean | 'auto' | null; locale?: string | false; legacyBehavior?: boolean; onMouseEnter…`). 쓰는 곳: `app/page.tsx:2`.
  - `redirect` 선언은 같고 참조하는 타입(RedirectType)이 바뀌었습니다 (require): `RedirectType` (`export declare enum RedirectType { push = "push", replace = "replace" }` → `export type RedirectType = 'push' | 'replace';`). 쓰는 곳: `app/actions.ts:5`.

#### 무엇이 바뀌었나

LLM이 설정되지 않아 수집한 변경 근거를 그대로 보여 줍니다.

- 코드 6개 파일 변경

<details><summary><b>next</b> 15.5.6 → 16.4.6: 🟡 검토 필요, 쓰는 <code>Metadata</code> 선언 변경 외 3건</summary>

### 변경 상세 (15.5.6 → 16.4.6)

- 배포본에 CHANGELOG가 없습니다.
- **범위 안 릴리즈 노트 (전체 37개 중 최신 10개)**: [v16.3.6](https://github.com/vercel/next.js/releases/tag/v16.3.6), [v16.3.7](https://github.com/vercel/next.js/releases/tag/v16.3.7), [v16.3.8](https://github.com/vercel/next.js/releases/tag/v16.3.8), [v16.4.0](https://github.com/vercel/next.js/releases/tag/v16.4.0) (본문 일부 잘림), [v16.4.1](https://github.com/vercel/next.js/releases/tag/v16.4.1), [v16.4.2](https://github.com/vercel/next.js/releases/tag/v16.4.2), [v16.4.3](https://github.com/vercel/next.js/releases/tag/v16.4.3), [v16.4.4](https://github.com/vercel/next.js/releases/tag/v16.4.4), [v16.4.5](https://github.com/vercel/next.js/releases/tag/v16.4.5), [v16.4.6](https://github.com/vercel/next.js/releases/tag/v16.4.6)
- **바뀐 코드 파일**
  - `cache.js` (수정, 106줄)
  - `config.js` (삭제, 13줄)
  - `error.js` (수정, 8줄)
  - `server.js` (수정, 3줄)
  - `amp.js` (삭제, 2줄)
  - `offline.js` (추가, 2줄)
- 그 밖에 바뀐 파일: 타입 935, 번들 2437, 문서 527, 테스트 6, 기타 2610
- **package.json 변화**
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

| 축 | 판정 근거 | 수집한 범위 |
|---|---|---|
| 📦 변경 내용 | 설치 스크립트 추가나 변경 없음 (나머지는 LLM 해석 참고) | 파일 6522개 변경 (추가 2050, 삭제 594), 코드 6, 번들 2437, 타입 935, 문서 527, 테스트 6, 기타 2610, API `next` 17개 변경, API `next/cache` require 조건 6개 변경, API `next/headers` require 조건 4개 변경, 외 3건, package.json 14건, diff 발췌 59,969자 수집 (파일 37개) |
| 🛡️ 알려진 이슈 | 없음 | OSV ID 38개 (상세 38개 조회), 해소 38, upstream 이슈 후보 10개 (확정 아님), 범위 안 릴리즈 노트 37개, release 일부만, deprecated 아님 |
| 🎯 우리 코드 | 🟡 쓰는 `Metadata` 선언 변경, 🟡 쓰는 `NextConfig` 선언 변경, 🟡 쓰는 `default` 선언 변경, 외 1건 | 참조 지점 9개 (파일 6개), 바뀐 선언을 쓰는 지점 5개, scripts에서 실행 3곳 |

### 바뀐 선언과 import 관계

```mermaid
flowchart LR
  subgraph ours["우리 코드"]
    n1["app/page.tsx"]
    n2["app/actions.ts"]
    n3["app/layout.tsx"]
    n4["next.config.ts"]
  end
  subgraph pkg["next 15.5.6 → 16.4.6"]
    n5["Metadata (변경)"]:::changed
    n6["next/image default (변경)"]:::changed
    n7["NextConfig (변경)"]:::changed
    n8["next/link default (참조 타입 변경)"]:::via
    n9["next/navigation redirect (참조 타입 변경)"]:::via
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

- `app/page.tsx`: `next/image default` 변경, `next/link default` 참조 타입 변경
- `app/actions.ts`: `next/navigation redirect` 참조 타입 변경
- `app/layout.tsx`: `Metadata` 변경
- `next.config.ts`: `NextConfig` 변경

### 판정 근거

- 사용 중인 `Metadata` 선언 변경
- 사용 중인 `NextConfig` 선언 변경
- 사용 중인 `default` 선언 변경
- 사용 중인 `redirect` 선언 변경

### 수집된 사실

**근거 수집**: 배포물 수집됨, 파일 diff 수집됨, API 수집됨, 사용처 수집됨, 취약점 수집됨, registry 수집됨, release 일부만, 이슈 수집됨

- **공개 API 변화** (`next`)
  - ⚠️ `Metadata` 변경 \[metadataBase 변경, other 변경\]
  - ⚠️ `NextConfig` 변경 \[adapterPath 추가, agentRules 추가, amp 제거, cacheComponents 추가, cacheHandlers 추가, cacheLife 추가, compiler 변경, deprecated 추가, devIndicators 변경, enablePrerenderSourceMaps 추가, eslint 제거, headers 변경, instrumentationClientInject 추가, outputHashSalt 추가, partialPrefetching 추가, publicRuntimeConfig 제거, reactCompiler 추가, redirects 변경, rewrites 변경, serverRuntimeConfig 제거, skipProxyUrlNormalize 추가, supportsImmutableAssets 추가\]
  - `AdapterOutput` 추가
  - `Instant` 추가
  - `Instrumentation` 변경 (참조 타입: RequestErrorContext)
  - `MetadataRoute` 변경 (참조 타입: RobotsFile, RobotsRuleBase)
  - `NextAdapter` 변경 \[modifyConfig 변경, onBuildComplete 변경\]
  - `PageConfig` 변경
  - `ParamMatching` 추가
  - `ResolvedMetadata` 변경
  - … +7
- **공개 API 변화** (`next/cache`, require)
  - `CacheEntry` 추가
  - `CacheHandler` 추가
  - `CacheLifeProfiles` 추가
  - `cacheLife` 추가
  - `unstable_cacheLife` 변경
  - `unstable_cacheTag` 변경
- **공개 API 변화** (`next/headers`, require)
  - `UnsafeUnwrappedCookies` 제거
  - `UnsafeUnwrappedDraftMode` 제거
  - `UnsafeUnwrappedHeaders` 제거
  - `draftMode` 변경 (참조 타입: BaseNextRequest, DraftModeProvider, NextRequest)
- **공개 API 변화** (`next/image`, require)
  - ⚠️ `default` 변경
  - `ImageProps` 변경
  - `getImageProps` 변경 (참조 타입: ImageProps)
- **공개 API 변화** (`next/link`, require)
  - ⚠️ `default` 변경 (참조 타입: InternalLinkProps)
  - `LinkProps` 변경 (참조 타입: InternalLinkProps)
- **공개 API 변화** (`next/navigation`, require)
  - ⚠️ `redirect` 변경 (참조 타입: RedirectType)
  - `ReadonlyURLSearchParams` 변경
  - `RedirectType` 변경
  - `permanentRedirect` 변경 (참조 타입: RedirectType)
  - `unstable_rethrow` 변경
  - `useRouter` 변경 (참조 타입: AppRouterInstance, NavigateOptions, PrefetchKind)
  - `useSearchParams` 변경 (참조 타입: ReadonlyURLSearchParams)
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
  | 해소 | 4 | 14 | 18 | 2 | 0 |

- **이번 변경으로 벗어나는 취약점**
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
- 대상 버전 배포 후 19일
- **범위 안 릴리즈 노트 (전체 37개 중 최신 10개)**: [v16.3.6](https://github.com/vercel/next.js/releases/tag/v16.3.6), [v16.3.7](https://github.com/vercel/next.js/releases/tag/v16.3.7), [v16.3.8](https://github.com/vercel/next.js/releases/tag/v16.3.8), [v16.4.0](https://github.com/vercel/next.js/releases/tag/v16.4.0), [v16.4.1](https://github.com/vercel/next.js/releases/tag/v16.4.1), [v16.4.2](https://github.com/vercel/next.js/releases/tag/v16.4.2), [v16.4.3](https://github.com/vercel/next.js/releases/tag/v16.4.3), [v16.4.4](https://github.com/vercel/next.js/releases/tag/v16.4.4), [v16.4.5](https://github.com/vercel/next.js/releases/tag/v16.4.5), [v16.4.6](https://github.com/vercel/next.js/releases/tag/v16.4.6)
- **관련 이슈 후보**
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
- diff 발췌 59,969자 수집, 생략 1471개 파일

### LLM 해석

LLM이 설정되지 않아 결정론적 근거로만 판정했습니다.

</details>

<details><summary><b>@next/env</b> 15.5.6 → 16.4.6: ⚪ 판정 없음, LLM과 결정론적 규칙 모두 판정하지 못함</summary>

### 변경 상세 (15.5.6 → 16.4.6)

- 배포본에 CHANGELOG가 없습니다.
- **범위 안 릴리즈 노트 (전체 37개 중 최신 10개)**: [v16.3.6](https://github.com/vercel/next.js/releases/tag/v16.3.6), [v16.3.7](https://github.com/vercel/next.js/releases/tag/v16.3.7), [v16.3.8](https://github.com/vercel/next.js/releases/tag/v16.3.8), [v16.4.0](https://github.com/vercel/next.js/releases/tag/v16.4.0) (본문 일부 잘림), [v16.4.1](https://github.com/vercel/next.js/releases/tag/v16.4.1), [v16.4.2](https://github.com/vercel/next.js/releases/tag/v16.4.2), [v16.4.3](https://github.com/vercel/next.js/releases/tag/v16.4.3), [v16.4.4](https://github.com/vercel/next.js/releases/tag/v16.4.4), [v16.4.5](https://github.com/vercel/next.js/releases/tag/v16.4.5), [v16.4.6](https://github.com/vercel/next.js/releases/tag/v16.4.6)
- **바뀐 번들 파일 (번들 밖 코드 변경 없음)**
  - `dist/index.js` (수정, 2줄)

| 축 | 판정 근거 | 수집한 범위 |
|---|---|---|
| 📦 변경 내용 | 설치 스크립트 추가나 변경 없음 (나머지는 LLM 해석 참고) | 파일 2개 변경 (추가 0, 삭제 0), 번들 1, 공개 API 변경 없음, diff 발췌 7,973자 수집 (파일 1개) |
| 🛡️ 알려진 이슈 | 없음 | OSV ID 0개 (상세 0개 조회), 해소 0, upstream 이슈 후보 10개 (확정 아님), 범위 안 릴리즈 노트 37개, release 일부만, deprecated 아님 |
| 🎯 우리 코드 | 전이 의존성이라 사용처를 보지 않음 | 가장 짧은 의존 경로: 루트(.) → `next@16.4.6` → `@next/env@16.4.6` |

### 규칙으로 찾은 확인 항목

결정론적 규칙에서 확인할 항목을 찾지 못했습니다.

### 의존 경로 (lockfile 기준)

```mermaid
flowchart LR
  n1["루트(.)"]:::importer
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

- 루트(.) → `next@16.4.6` → `@next/env@16.4.6`

### 수집된 사실

**근거 수집**: 배포물 수집됨, 파일 diff 수집됨, API 수집됨, 사용처 꺼짐, 취약점 수집됨, registry 수집됨, release 일부만, 이슈 수집됨

- **이 버전에 의존하는 패키지**: `next@16.4.6`
- 대상 버전 배포 후 19일
- **범위 안 릴리즈 노트 (전체 37개 중 최신 10개)**: [v16.3.6](https://github.com/vercel/next.js/releases/tag/v16.3.6), [v16.3.7](https://github.com/vercel/next.js/releases/tag/v16.3.7), [v16.3.8](https://github.com/vercel/next.js/releases/tag/v16.3.8), [v16.4.0](https://github.com/vercel/next.js/releases/tag/v16.4.0), [v16.4.1](https://github.com/vercel/next.js/releases/tag/v16.4.1), [v16.4.2](https://github.com/vercel/next.js/releases/tag/v16.4.2), [v16.4.3](https://github.com/vercel/next.js/releases/tag/v16.4.3), [v16.4.4](https://github.com/vercel/next.js/releases/tag/v16.4.4), [v16.4.5](https://github.com/vercel/next.js/releases/tag/v16.4.5), [v16.4.6](https://github.com/vercel/next.js/releases/tag/v16.4.6)
- **관련 이슈 후보**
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
- diff 발췌 7,973자 수집, 생략 0개 파일

### LLM 해석

LLM이 설정되지 않아 결정론적 근거로만 판정했습니다.

</details>

<details><summary><b>postcss</b> 8.4.31 → 8.5.23: ⚪ 판정 없음, LLM과 결정론적 규칙 모두 판정하지 못함</summary>

### 변경 상세 (8.4.31 → 8.5.23)

- 배포본에 CHANGELOG가 없습니다.
- **범위 안 릴리즈 노트 (전체 42개 중 최신 10개)**: [8.5.14](https://github.com/postcss/postcss/releases/tag/8.5.14), [8.5.15](https://github.com/postcss/postcss/releases/tag/8.5.15), [8.5.16](https://github.com/postcss/postcss/releases/tag/8.5.16), [8.5.17](https://github.com/postcss/postcss/releases/tag/8.5.17), [8.5.18](https://github.com/postcss/postcss/releases/tag/8.5.18), [8.5.19](https://github.com/postcss/postcss/releases/tag/8.5.19), [8.5.20](https://github.com/postcss/postcss/releases/tag/8.5.20), [8.5.21](https://github.com/postcss/postcss/releases/tag/8.5.21), [8.5.22](https://github.com/postcss/postcss/releases/tag/8.5.22), [8.5.23](https://github.com/postcss/postcss/releases/tag/8.5.23)
- **바뀐 코드 파일**
  - `lib/node.js` (수정, 247줄)
  - `lib/stringifier.js` (수정, 161줄)
  - `lib/container.js` (수정, 131줄)
  - `lib/fromJSON.js` (수정, 89줄)
  - `lib/lazy-result.js` (수정, 81줄)
  - `lib/input.js` (수정, 78줄)
  - `lib/parser.js` (수정, 74줄)
  - `lib/css-syntax-error.js` (수정, 49줄)
  - `lib/previous-map.js` (수정, 44줄)
  - `lib/map-generator.js` (수정, 33줄)
  - … +10
- 그 밖에 바뀐 파일: 타입 23, 문서 2
- **package.json 변화**
  - `dependencies.nanoid`: `"^3.3.6"` → `"^3.3.16"`
  - `dependencies.picocolors`: `"^1.0.0"` → `"^1.1.1"`
  - `dependencies.source-map-js`: `"^1.0.2"` → `"^1.2.1"`
  - `exports["."]`: `{"require":"./lib/postcss.js","import":"./lib/postcss.mjs"}` → `{"import":"./lib/postcss.mjs","require":"./lib/postcss.js"}`

| 축 | 판정 근거 | 수집한 범위 |
|---|---|---|
| 📦 변경 내용 | 설치 스크립트 추가나 변경 없음 (나머지는 LLM 해석 참고) | 파일 46개 변경 (추가 0, 삭제 0), 코드 20, 타입 23, 문서 2, API `postcss` import 조건 54개 변경, API `postcss` require 조건 55개 변경, package.json 4건, diff 발췌 59,890자 수집 (파일 45개) |
| 🛡️ 알려진 이슈 | 없음 | OSV ID 4개 (상세 4개 조회), 해소 4, upstream 이슈 후보 3개 (확정 아님), 범위 안 릴리즈 노트 42개, deprecated 아님 |
| 🎯 우리 코드 | 전이 의존성이라 사용처를 보지 않음 | 가장 짧은 의존 경로: 루트(.) → `next@16.4.6` → `postcss@8.5.23` |

### 규칙으로 찾은 확인 항목

결정론적 규칙에서 확인할 항목을 찾지 못했습니다.

### 의존 경로 (lockfile 기준)

```mermaid
flowchart LR
  n1["루트(.)"]:::importer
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

- 루트(.) → `next@16.4.6` → `postcss@8.5.23`

### 수집된 사실

**근거 수집**: 배포물 수집됨, 파일 diff 수집됨, API 수집됨, 사용처 꺼짐, 취약점 수집됨, registry 수집됨, release 수집됨, 이슈 수집됨

- **공개 API 변화** (`postcss`, import)
  - `AcceptedPlugin` 변경 (참조 타입: Container\_, Document, Document.DocumentProps, Document\_, LazyResult\_, NoWorkResult\_, Processor\_, Result\_, Root, Root\_, postcss.Parser, postcss.ProcessOptions, postcss.SourceMap)
  - `AnyNode` 변경 (참조 타입: AtRule, AtRule\_, Child, Comment, Comment\_, Container, Container.ContainerProps, Container.ContainerWithChildren, Container.NewChild, Container.ValueOptions, Container\_, Declaration, Declaration\_, Document, Document.DocumentProps, Document\_, Node.ChildProps, Node\_, Processor\_, Result\_, Root, Root\_, Rule, Rule.RuleProps, Rule\_, postcss.Parser, postcss.ProcessOptions, postcss.SourceMap)
  - `AtRule` 변경 \[clone 변경, cloneAfter 변경, cloneBefore 변경, name 변경, nodes 추가, params 변경, parent 변경\]
  - `AtRuleProps` 변경 (참조 타입: AtRule\_, Comment\_, Container.ContainerProps, Declaration\_, Node, Node.ChildNode, Node\_, Rule.RuleProps, Rule\_)
  - `Builder` 변경 (참조 타입: AtRule, AtRule\_, Comment, Comment\_, Container.ContainerWithChildren, Container\_, Declaration, Declaration\_, Document, Document.DocumentProps, Document\_, Result\_, Root, Root\_, Rule, Rule.RuleProps, Rule\_, postcss.ProcessOptions)
  - `ChildNode` 변경 (참조 타입: AtRule, AtRule\_, Child, Comment, Comment\_, Container, Container.ContainerProps, Container.ContainerWithChildren, Container.NewChild, Container.ValueOptions, Container\_, Declaration, Declaration\_, Node.ChildProps, Node\_, Root\_, Rule, Rule.RuleProps, Rule\_)
  - `ChildProps` 변경 (참조 타입: Container.ContainerProps, Node, Node.ChildNode, Rule.RuleProps)
  - `Comment` 변경 \[clone 변경, cloneAfter 변경, cloneBefore 변경, text 변경\]
  - `CommentProps` 변경 (참조 타입: Input\_)
  - `Container` 변경 \[append 변경, clone 변경, cloneAfter 변경, cloneBefore 변경, insertAfter 변경, insertBefore 변경, nodes 변경, normalize 추가, prepend 변경\]
  - … +44
- **공개 API 변화** (`postcss`, require)
  - `AcceptedPlugin` 변경 (참조 타입: Container\_, Document, Document.DocumentProps, Document\_, LazyResult\_, NoWorkResult\_, Processor\_, Result\_, Root, Root\_, postcss.Parser, postcss.ProcessOptions, postcss.SourceMap)
  - `AnyNode` 변경 (참조 타입: AtRule, AtRule\_, Child, Comment, Comment\_, Container, Container.ContainerProps, Container.ContainerWithChildren, Container.NewChild, Container.ValueOptions, Container\_, Declaration, Declaration\_, Document, Document.DocumentProps, Document\_, Node.ChildProps, Node\_, Processor\_, Result\_, Root, Root\_, Rule, Rule.RuleProps, Rule\_, postcss.Parser, postcss.ProcessOptions, postcss.SourceMap)
  - `AtRule` 변경 \[clone 변경, cloneAfter 변경, cloneBefore 변경, name 변경, nodes 추가, params 변경, parent 변경\]
  - `AtRuleProps` 변경 (참조 타입: AtRule\_, Comment\_, Container.ContainerProps, Declaration\_, Node, Node.ChildNode, Node\_, Rule.RuleProps, Rule\_)
  - `Builder` 변경 (참조 타입: AtRule, AtRule\_, Comment, Comment\_, Container.ContainerWithChildren, Container\_, Declaration, Declaration\_, Document, Document.DocumentProps, Document\_, Result\_, Root, Root\_, Rule, Rule.RuleProps, Rule\_, postcss.ProcessOptions)
  - `ChildNode` 변경 (참조 타입: AtRule, AtRule\_, Child, Comment, Comment\_, Container, Container.ContainerProps, Container.ContainerWithChildren, Container.NewChild, Container.ValueOptions, Container\_, Declaration, Declaration\_, Node.ChildProps, Node\_, Root\_, Rule, Rule.RuleProps, Rule\_)
  - `ChildProps` 변경 (참조 타입: Container.ContainerProps, Node, Node.ChildNode, Rule.RuleProps)
  - `Comment` 변경 \[clone 변경, cloneAfter 변경, cloneBefore 변경, text 변경\]
  - `CommentProps` 변경 (참조 타입: Input\_)
  - `Container` 변경 \[append 변경, clone 변경, cloneAfter 변경, cloneBefore 변경, insertAfter 변경, insertBefore 변경, nodes 변경, normalize 추가, prepend 변경\]
  - … +45
- **이 버전에 의존하는 패키지**: `next@16.4.6`
- **취약점 심각도**

  | 구분 | CRITICAL | HIGH | MODERATE | LOW | 미확인 |
  |---|---|---|---|---|---|
  | 해소 | 0 | 2 | 2 | 0 | 0 |

- **이번 변경으로 벗어나는 취약점**
  - [GHSA-6g55-p6wh-862q](https://osv.dev/vulnerability/GHSA-6g55-p6wh-862q) (HIGH): PostCSS: Arbitrary file read and information disclosure via attacker-controlled sourceMappingURL in CSS comments
  - [GHSA-fxqj-rqcc-2cmp](https://osv.dev/vulnerability/GHSA-fxqj-rqcc-2cmp) (MODERATE): PostCSS: incomplete fix of GHSA-6g55-p6wh-862q — attacker-controlled sourceMappingURL reads arbitrary .map files when \`from\` is unset
  - [GHSA-qx2v-qp2m-jg93](https://osv.dev/vulnerability/GHSA-qx2v-qp2m-jg93) (MODERATE): PostCSS has XSS via Unescaped &lt;/style&gt; in its CSS Stringify Output
  - [GHSA-r28c-9q8g-f849](https://osv.dev/vulnerability/GHSA-r28c-9q8g-f849) (HIGH): PostCSS: Path Traversal in Previous Source Map Auto-Loading (sourceMappingURL) leads to Arbitrary .map File Disclosure
- 대상 버전 배포 후 127일
- **이후 버전 (전체 11개 중 처음 10개)**: `8.5.24`, `8.5.25`, `8.5.26`, `8.5.27`, `8.5.28`, `8.5.29`, `8.5.30`, `8.5.31`, `8.5.32`, `8.5.33`
- **범위 안 릴리즈 노트 (전체 42개 중 최신 10개)**: [8.5.14](https://github.com/postcss/postcss/releases/tag/8.5.14), [8.5.15](https://github.com/postcss/postcss/releases/tag/8.5.15), [8.5.16](https://github.com/postcss/postcss/releases/tag/8.5.16), [8.5.17](https://github.com/postcss/postcss/releases/tag/8.5.17), [8.5.18](https://github.com/postcss/postcss/releases/tag/8.5.18), [8.5.19](https://github.com/postcss/postcss/releases/tag/8.5.19), [8.5.20](https://github.com/postcss/postcss/releases/tag/8.5.20), [8.5.21](https://github.com/postcss/postcss/releases/tag/8.5.21), [8.5.22](https://github.com/postcss/postcss/releases/tag/8.5.22), [8.5.23](https://github.com/postcss/postcss/releases/tag/8.5.23)
- **관련 이슈 후보**
  - [#​2133 Multiple BOM symbols inside generated css in v8.5.24](https://github.com/postcss/postcss/issues/2133) (open)
  - [#​2140 variables missing after upgrade to 8.5.24](https://github.com/postcss/postcss/issues/2140) (closed)
  - [#​2122 Postcss 8.5.24 breaks \`@​layer\` at rule](https://github.com/postcss/postcss/issues/2122) (closed)
- diff 발췌 59,890자 수집, 생략 0개 파일

### LLM 해석

LLM이 설정되지 않아 결정론적 근거로만 판정했습니다.

</details>

<details><summary><b>sharp</b> 0.34.5 → 0.35.5: ⚪ 판정 없음, LLM과 결정론적 규칙 모두 판정하지 못함</summary>

### 변경 상세 (0.34.5 → 0.35.5)

- 배포본에 CHANGELOG가 없습니다.
- **범위 안 릴리즈 노트**: [v0.35.0](https://github.com/lovell/sharp/releases/tag/v0.35.0), [v0.35.1](https://github.com/lovell/sharp/releases/tag/v0.35.1), [v0.35.2](https://github.com/lovell/sharp/releases/tag/v0.35.2), [v0.35.3](https://github.com/lovell/sharp/releases/tag/v0.35.3), [v0.35.4](https://github.com/lovell/sharp/releases/tag/v0.35.4), [v0.35.5](https://github.com/lovell/sharp/releases/tag/v0.35.5)
- **바뀐 코드 파일**
  - `lib/output.js` (삭제, 1667줄)
  - `lib/operation.js` (삭제, 1017줄)
  - `lib/input.js` (삭제, 810줄)
  - `lib/resize.js` (삭제, 596줄)
  - `lib/constructor.js` (삭제, 500줄)
  - `lib/utility.js` (삭제, 292줄)
  - `lib/composite.js` (삭제, 213줄)
  - `lib/libvips.js` (삭제, 208줄)
  - `lib/colour.js` (삭제, 196줄)
  - `lib/channel.js` (삭제, 178줄)
  - … +5
- 그 밖에 바뀐 파일: 타입 3, 번들 26, 문서 1, 기타 11
- **package.json 변화**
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

| 축 | 판정 근거 | 수집한 범위 |
|---|---|---|
| 📦 변경 내용 | 설치 스크립트 추가나 변경 없음 (나머지는 LLM 해석 참고) | 파일 57개 변경 (추가 28, 삭제 14), 코드 15, 번들 26, 타입 3, 문서 1, 기타 11, API `sharp` import 조건 106개 변경, API `sharp` require 조건 49개 변경, package.json 35건, diff 발췌 59,949자 수집 (파일 30개) |
| 🛡️ 알려진 이슈 | 없음 | OSV ID 3개 (상세 3개 조회), 해소 3, upstream 이슈 후보 9개 (확정 아님), 범위 안 릴리즈 노트 6개, deprecated 아님 |
| 🎯 우리 코드 | 전이 의존성이라 사용처를 보지 않음 | 가장 짧은 의존 경로: 루트(.) → `next@16.4.6` → `sharp@0.35.5` |

### 규칙으로 찾은 확인 항목

결정론적 규칙에서 확인할 항목을 찾지 못했습니다.

### 의존 경로 (lockfile 기준)

```mermaid
flowchart LR
  n1["루트(.)"]:::importer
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

- 루트(.) → `next@16.4.6` → `sharp@0.35.5`

### 수집된 사실

**근거 수집**: 배포물 수집됨, 파일 diff 수집됨, API 수집됨, 사용처 꺼짐, 취약점 수집됨, registry 수집됨, release 수집됨, 이슈 수집됨

- **공개 API 변화** (`sharp`, import)
  - `AffineOptions` 변경
  - `AnimationOptions` 변경
  - `AvailableFormatInfo` 변경
  - `AvifOptions` 변경 \[tune 추가\]
  - `Blend` 변경
  - `BlurOptions` 변경
  - `BoolEnum` 변경
  - `CacheOptions` 변경
  - `CacheResult` 변경
  - `ChannelStats` 변경
  - … +96
- **공개 API 변화** (`sharp`, require)
  - `AffineOptions` 변경 (참조 타입: sharp.Interpolators)
  - `AvifOptions` 변경 \[tune 추가\]
  - `BlurOptions` 변경 (참조 타입: sharp.Precision)
  - `Color` 변경
  - `Colour` 변경
  - `Create` 변경 \[background 변경\]
  - `CreateRaw` 변경 (참조 타입: sharp.Channels, sharp.Raw)
  - `CreateText` 변경 (참조 타입: sharp.TextAlign, sharp.TextWrap)
  - `Exif` 변경 (참조 타입: sharp.ExifDir)
  - `ExtendOptions` 변경 \[background 변경\]
  - … +39
- **이 버전에 의존하는 패키지**: `next@16.4.6`
- **취약점 심각도**

  | 구분 | CRITICAL | HIGH | MODERATE | LOW | 미확인 |
  |---|---|---|---|---|---|
  | 해소 | 0 | 3 | 0 | 0 | 0 |

- **이번 변경으로 벗어나는 취약점**
  - [GHSA-f88m-g3jw-g9cj](https://osv.dev/vulnerability/GHSA-f88m-g3jw-g9cj) (HIGH): sharp inherited vulnerabilities in libvips: CVE-2026-33327, CVE-2026-33328, CVE-2026-35590, CVE-2026-35591
  - [GHSA-rgj7-g3m4-5g8c](https://osv.dev/vulnerability/GHSA-rgj7-g3m4-5g8c) (HIGH): sharp: Vulnerabilities in libheif: GHSA-g89c-p67h-r497 and GHSA-2jg2-4ch7-h545
  - [GHSA-wq5f-xc86-pv6w](https://osv.dev/vulnerability/GHSA-wq5f-xc86-pv6w) (HIGH): sharp : Vulnerability in librsvg dependency CVE-2026-96889
- 대상 버전 배포 후 62일
- **이후 버전**: `0.35.6`
- **범위 안 릴리즈 노트**: [v0.35.0](https://github.com/lovell/sharp/releases/tag/v0.35.0), [v0.35.1](https://github.com/lovell/sharp/releases/tag/v0.35.1), [v0.35.2](https://github.com/lovell/sharp/releases/tag/v0.35.2), [v0.35.3](https://github.com/lovell/sharp/releases/tag/v0.35.3), [v0.35.4](https://github.com/lovell/sharp/releases/tag/v0.35.4), [v0.35.5](https://github.com/lovell/sharp/releases/tag/v0.35.5)
- **관련 이슈 후보**
  - [#​4639 SVG density applied twice for physical units (pt, in), causing "Input image exceeds pixel limit"](https://github.com/lovell/sharp/issues/4639) (open)
  - [#​4651 16-bit RGB input with an embedded ICC profile is not converted to sRGB on default 8-bit output](https://github.com/lovell/sharp/issues/4651) (open)
  - [#​4662 Sharp 0.35.5 Linux x64 prebuild: PBDS/native regex build applicability](https://github.com/lovell/sharp/issues/4662) (closed)
  - [#​4644 PNG decode regression in 0.35 (zlib-ng prebuilds): files that zlib accepts fail with "vipspng: libpng read error", and failOn: 'none' silently returns all-black pixels](https://github.com/lovell/sharp/issues/4644) (closed)
  - [#​4660 \`stats()\` resolves with no channels for an image that failed to decode, when other operations run concurrently](https://github.com/lovell/sharp/issues/4660) (closed)
  - [#​4612 keepGainMap() retains P3 channel gains after converting the base to sRGB](https://github.com/lovell/sharp/issues/4612) (open)
  - [#​4658 Error: Could not load the "sharp" module using the linux-x64 runtime](https://github.com/lovell/sharp/issues/4658) (closed)
  - [#​4621 heif() with compression 'hevc' fails with 'Invalid parameter value (5.2006)' due to default tune 'auto'](https://github.com/lovell/sharp/issues/4621) (closed)
  - [#​4620 Copied ICC profile leaks when processing rejects before ownership transfer](https://github.com/lovell/sharp/issues/4620) (closed)
- diff 발췌 59,949자 수집, 생략 0개 파일

### LLM 해석

LLM이 설정되지 않아 결정론적 근거로만 판정했습니다.

</details>

<details><summary><b>@swc/helpers</b> 0.5.15 → 0.5.23: ⚪ 판정 없음, LLM과 결정론적 규칙 모두 판정하지 못함</summary>

### 변경 상세 (0.5.15 → 0.5.23)

- 배포본에 CHANGELOG가 없습니다.
- **바뀐 코드 파일**
  - `cjs/_apply_decs_2311.cjs` (추가, 347줄)
  - `esm/_apply_decs_2311.js` (추가, 345줄)
  - `scripts/ast_grep.js` (수정, 95줄)
  - `cjs/_wrap_reg_exp.cjs` (추가, 85줄)
  - `esm/_wrap_reg_exp.js` (추가, 83줄)
  - `cjs/_apply_decs_2203_r.cjs` (수정, 42줄)
  - `esm/_apply_decs_2203_r.js` (수정, 42줄)
  - `cjs/_ts_generator.cjs` (수정, 30줄)
  - `esm/_ts_generator.js` (수정, 30줄)
  - `cjs/_async_generator.cjs` (수정, 22줄)
  - … +28
- 그 밖에 바뀐 파일: 기타 4
- **package.json 변화**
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

| 축 | 판정 근거 | 수집한 범위 |
|---|---|---|
| 📦 변경 내용 | 설치 스크립트 추가나 변경 없음 (나머지는 LLM 해석 참고) | 파일 43개 변경 (추가 16, 삭제 0), 코드 38, 기타 4, 타입 선언이 없어 API 비교 안 함, package.json 110건, diff 발췌 58,631자 수집 (파일 42개) |
| 🛡️ 알려진 이슈 | 없음 | OSV ID 0개 (상세 0개 조회), 해소 0, upstream 이슈 후보 9개 (확정 아님), release 일부만, deprecated 아님 |
| 🎯 우리 코드 | 전이 의존성이라 사용처를 보지 않음 | 가장 짧은 의존 경로: 루트(.) → `next@16.4.6` → `@swc/helpers@0.5.23` |

### 규칙으로 찾은 확인 항목

결정론적 규칙에서 확인할 항목을 찾지 못했습니다.

### 의존 경로 (lockfile 기준)

```mermaid
flowchart LR
  n1["루트(.)"]:::importer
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

- 루트(.) → `next@16.4.6` → `@swc/helpers@0.5.23`

### 수집된 사실

**근거 수집**: 배포물 수집됨, 파일 diff 수집됨, API 수집됨, 사용처 꺼짐, 취약점 수집됨, registry 수집됨, release 일부만, 이슈 수집됨

- **이 버전에 의존하는 패키지**: `next@16.4.6`
- 대상 버전 배포 후 185일
- **이후 버전**: `0.5.24`
- **관련 이슈 후보**
  - [#​12438 es/minifier: shadowed \`undefined\` parameter renamed to \`undefined1\`, leaving an undeclared reference](https://github.com/swc-project/swc/issues/12438) (open)
  - [#​12527 @​swc/core 1.16.18 native addon cache validation rejects directories on Windows](https://github.com/swc-project/swc/issues/12527) (closed)
  - [#​12498 \`@​swc/core\` 1.16 fails to load on Unix when the user cache root has a shared ancestor (e.g. Vercel)](https://github.com/swc-project/swc/issues/12498) (closed)
  - [#​12442 @​swc/core 1.16: native addon cache validation rejects ordinary Windows directories, so require('@​swc/core') throws](https://github.com/swc-project/swc/issues/12442) (closed)
  - [#​12127 release metadata in npmjs.org does not match repository tags](https://github.com/swc-project/swc/issues/12127) (closed)
  - [#​12382 hstr::Wtf8::starts\_with panics when pattern.len() is not a code point boundary](https://github.com/swc-project/swc/issues/12382) (closed)
  - [#​12576 \`\_unsupported\_iterable\_to\_array\` calls \`Array.from\` on the type name instead of the Map/Set](https://github.com/swc-project/swc/issues/12576) (closed)
  - [#​12399 \`env\` (preset-env style) targets don't lower \`for await\` inside a plain \`async function\`, unlike \`jsc.target\`](https://github.com/swc-project/swc/issues/12399) (closed)
  - [#​11990 JSX source location is not generated for fragments](https://github.com/swc-project/swc/issues/11990) (closed)
- diff 발췌 58,631자 수집, 생략 0개 파일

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

<sub>bumplens, pnpm-lock.yaml, 352e527..27686e2, 분석 2026-11-29 06:03 UTC</sub>
