<!-- markdownlint-disable MD024 MD033 MD038 MD041 -->

# 예시 리포트: react-server-dom-webpack 19.2.0 → 19.2.1 (React2Shell 수정, LLM 없이)

pnpm 12 저장소(`"type": "module"`)에서 `react`, `react-dom`, `react-server-dom-webpack`을 19.2.0에서 19.2.1로 함께 올린 PR에 bumplens가 남기는 댓글입니다. 19.2.1은 React2Shell(CVE-2025-55182, GHSA-fv66-9v8q-g76r, CRITICAL, 2025-12-03 공개)을 고친 버전입니다. LLM 없이 실행해서 판정은 결정론적 규칙에서만 나옵니다. 실제 npm registry, OSV, GitHub를 조회했습니다.

분석한 날은 2026-11-29로, 수정이 나오고 1년 가까이 지난 뒤입니다. 그 사이 19.2.1에 해당하는 권고 7건이 공개됐고, 그중 GHSA-xqc2-xf4c-x3h3(CRITICAL, 2026-11-10 공개, 19.2.9에서 수정)은 또 다른 원격 코드 실행입니다. 19.2.1은 npm에서 deprecated로도 표시돼 있습니다. 그래서 리포트는 React2Shell에서 벗어난다는 것과 함께, 남는 취약점 7건과 OSV 매칭이 없는 가장 낮은 후속 버전(19.2.9)을 알려 줍니다.

```ts
// src/rsc.ts
import type {IncomingMessage, ServerResponse} from 'node:http'

import {createElement} from 'react'
import {decodeReply, renderToPipeableStream} from 'react-server-dom-webpack/server'

import {actions} from './actions.ts'
import {App} from './app.ts'

const manifest = {}

async function text(req: IncomingMessage): Promise<string> {
  let body = ''
  for await (const chunk of req) body += chunk
  return body
}

export async function handleAction(req: IncomingMessage, res: ServerResponse) {
  const id = String(req.headers['rsc-action'])
  const args = await decodeReply(await text(req), manifest)
  const result = await actions[id]!(...(args as unknown[]))
  renderToPipeableStream(result, manifest).pipe(res)
}

export function render(res: ServerResponse) {
  renderToPipeableStream(createElement(App), manifest).pipe(res)
}

// src/actions.ts
export const actions: Record<string, (...args: unknown[]) => Promise<unknown>> = {
  async createOrder(sku) {
    return {ok: true, sku}
  },
}

// src/app.ts
import {createElement} from 'react'

export function App() {
  return createElement('main', null, 'orders')
}

// src/client.ts
import {createFromFetch, encodeReply} from 'react-server-dom-webpack/client'

export async function callServer(id: string, args: unknown[]) {
  return createFromFetch(
    fetch('/rsc', {method: 'POST', headers: {'rsc-action': id}, body: await encodeReply(args)}),
  )
}
```

LLM이 없으면 "무엇이 바뀌었나"에는 수집한 근거(바뀐 파일 수)만 나오고, 결정론적 규칙에 걸리지 않은 `react`와 `react-dom`은 판정 없음이 됩니다. `react-server-dom-webpack`은 타입 선언이 없어 API 비교를 하지 않습니다. 세 패키지 모두 이슈 수집이 실패로 나오는 것은, 19.2.1의 `repository`가 가리키는 `facebook/react`가 `react/react`로 옮겨져 GitHub 이슈 검색이 실패했기 때문입니다. release 조회는 옮겨진 저장소를 따라가서 릴리즈 노트는 수집됐습니다.

아래는 bumplens가 PR 댓글로 남기는 내용 그대로입니다.

---

<!-- bumplens -->
## bumplens 의존성 변경 분석

> [!WARNING]
> **사람이 검토할 항목이 있는 변경이 있습니다.** 분석 3개: 🟡 검토 필요 1, ⚪ 판정 없음 2. 전체 취약점 변화: 해소 1, 신규 0, 남음 7.
>
> - `react-server-dom-webpack` 19.2.0 → 19.2.1, 🟡 검토 필요: 여전히 남는 취약점: GHSA-2m3v-v2m8-q956, GHSA-479c-33wc-g2pg, GHSA-83fc-fqcc-2hmg, GHSA-925w-6v3x-g4j4, GHSA-rv78-f8rc-xrxh +2 외 1건 (결정론적 규칙). 보안 변화: 해소 1, 신규 0, 남음 7. OSV 매칭이 없는 가장 낮은 후속 버전: `19.2.9` (후속 안정 버전 10개 중 10개 조회, 호환성 미검증). 주요 변경: 코드 16개 파일 변경.
> - `react` 19.2.0 → 19.2.1, ⚪ 판정 없음: LLM과 결정론적 규칙 모두 판정하지 못함. 주요 변경: 코드 4개 파일 변경.
> - `react-dom` 19.2.0 → 19.2.1, ⚪ 판정 없음: LLM과 결정론적 규칙 모두 판정하지 못함. 주요 변경: 코드 10개 파일 변경.
>
> 판정 방식과 용어는 맨 아래 "이 리포트 읽는 법"에 있습니다.

| 패키지 | 버전 | 구분 | 주요 변경 | 판정 | 사유 | 근거 수집 |
|---|---|---|---|---|---|---|
| `react-server-dom-webpack` | 19.2.0 → 19.2.1 | 직접, patch | 코드 16개 파일 변경 | 🟡 검토 필요 | 남는 취약점 7건 외 1건 | 이슈 실패 |
| `react` | 19.2.0 → 19.2.1 | 직접, patch | 코드 4개 파일 변경 | ⚪ 판정 없음 | LLM과 결정론적 규칙 모두 판정하지 못함 | 이슈 실패 |
| `react-dom` | 19.2.0 → 19.2.1 | 직접, patch | 코드 10개 파일 변경 | ⚪ 판정 없음 | LLM과 결정론적 규칙 모두 판정하지 못함 | 이슈 실패 |

### `react-server-dom-webpack` 19.2.0 → 19.2.1

**판단**: 🟡 검토 필요, 여전히 남는 취약점: GHSA-2m3v-v2m8-q956, GHSA-479c-33wc-g2pg, GHSA-83fc-fqcc-2hmg, GHSA-925w-6v3x-g4j4, GHSA-rv78-f8rc-xrxh +2 외 1건 (결정론적 규칙).

#### 올리기 전에 확인할 것

- 이 버전에도 남는 취약점 7개 (CRITICAL 1, HIGH 5, MODERATE 1)는 이 변경으로 해소되지 않습니다.
- 조회한 후속 안정 버전 10개 중 OSV 매칭이 없는 가장 낮은 버전은 `19.2.9`입니다. 호환성은 검증하지 않았으니 대상을 이 버전으로 바꿔 다시 분석하세요.
- 대상 버전이 deprecated입니다: High Security Vulnerability in React Server Components. 다른 버전을 검토하세요.

#### 무엇이 바뀌었나

LLM이 설정되지 않아 수집한 변경 근거를 그대로 보여 줍니다.

- 코드 16개 파일 변경

<details><summary><b>react-server-dom-webpack</b> 19.2.0 → 19.2.1: 🟡 검토 필요, 남는 취약점 7건 외 1건</summary>

### 변경 상세 (19.2.0 → 19.2.1)

- 배포본에 CHANGELOG가 없습니다.
- **범위 안 릴리즈 노트**: [v19.2.1](https://github.com/react/react/releases/tag/v19.2.1)
- **바뀐 코드 파일**
  - `cjs/react-server-dom-webpack-server.node.production.js` (수정, 676줄)
  - `cjs/react-server-dom-webpack-server.node.development.js` (수정, 675줄)
  - `cjs/react-server-dom-webpack-server.node.unbundled.production.js` (수정, 673줄)
  - `cjs/react-server-dom-webpack-server.node.unbundled.development.js` (수정, 672줄)
  - `cjs/react-server-dom-webpack-server.edge.development.js` (수정, 620줄)
  - `cjs/react-server-dom-webpack-server.edge.production.js` (수정, 615줄)
  - `cjs/react-server-dom-webpack-server.browser.production.js` (수정, 612줄)
  - `cjs/react-server-dom-webpack-server.browser.development.js` (수정, 607줄)
  - `cjs/react-server-dom-webpack-client.browser.development.js` (수정, 16줄)
  - `cjs/react-server-dom-webpack-client.browser.production.js` (수정, 15줄)
  - … +6
- **package.json 변화**
  - `peerDependencies.react`: `"^19.2.0"` → `"^19.2.1"`
  - `peerDependencies.react-dom`: `"^19.2.0"` → `"^19.2.1"`

| 축 | 판정 근거 | 수집한 범위 |
|---|---|---|
| 📦 변경 내용 | 설치 스크립트 추가나 변경 없음 (나머지는 LLM 해석 참고) | 파일 17개 변경 (추가 0, 삭제 0), 코드 16, 타입 선언이 없어 API 비교 안 함, package.json 2건, diff 발췌 58,221자 수집 (파일 16개) |
| 🛡️ 알려진 이슈 | 🟡 남는 취약점 7건, 🟡 대상 버전 deprecated | OSV ID 8개 (상세 8개 조회), 해소 1, 후속 버전 10개 중 10개 조회, 매칭 없는 가장 낮은 버전 `19.2.9`, 이슈 실패, 범위 안 릴리즈 노트 1개 |
| 🎯 우리 코드 | 없음 | 참조 지점 2개 (파일 2개), 바뀐 선언을 쓰는 지점 0개 |

### 판정 근거

- 여전히 남는 취약점: GHSA-2m3v-v2m8-q956, GHSA-479c-33wc-g2pg, GHSA-83fc-fqcc-2hmg, GHSA-925w-6v3x-g4j4, GHSA-rv78-f8rc-xrxh +2
- 대상 버전이 deprecated: High Security Vulnerability in React Server Components

### 수집된 사실

**근거 수집**: 배포물 수집됨, 파일 diff 수집됨, API 수집됨, 사용처 수집됨, 취약점 수집됨, registry 수집됨, release 수집됨, 이슈 실패

- **참조 지점 2개**
  - `src/client.ts:1` `react-server-dom-webpack/client`
  - `src/rsc.ts:4` `react-server-dom-webpack/server`
- **취약점 심각도**

  | 구분 | CRITICAL | HIGH | MODERATE | LOW | 미확인 |
  |---|---|---|---|---|---|
  | 남음 | 1 | 5 | 1 | 0 | 0 |
  | 해소 | 1 | 0 | 0 | 0 | 0 |

- **여전히 남는 취약점**
  - [GHSA-2m3v-v2m8-q956](https://osv.dev/vulnerability/GHSA-2m3v-v2m8-q956) (HIGH): Denial of Service Vulnerability in React Server Components
  - [GHSA-479c-33wc-g2pg](https://osv.dev/vulnerability/GHSA-479c-33wc-g2pg) (HIGH): React Server Components have a Denial of Service Vulnerability
  - [GHSA-83fc-fqcc-2hmg](https://osv.dev/vulnerability/GHSA-83fc-fqcc-2hmg) (HIGH): React Server Components have multiple Denial of Service Vulnerabilities
  - [GHSA-925w-6v3x-g4j4](https://osv.dev/vulnerability/GHSA-925w-6v3x-g4j4) (MODERATE): Source Code Exposure Vulnerability in React Server Components
  - [GHSA-rv78-f8rc-xrxh](https://osv.dev/vulnerability/GHSA-rv78-f8rc-xrxh) (HIGH): Facebook React has a Denial of Service Vulnerability in React Server Components
  - [GHSA-wx67-qw84-cm4g](https://osv.dev/vulnerability/GHSA-wx67-qw84-cm4g) (HIGH): react-server-dom: Denial of Service in Server Functions
  - [GHSA-xqc2-xf4c-x3h3](https://osv.dev/vulnerability/GHSA-xqc2-xf4c-x3h3) (CRITICAL): React: Unauthenticated Remote Code Execution in React Server Components
- **이번 변경으로 벗어나는 취약점**
  - [GHSA-fv66-9v8q-g76r](https://osv.dev/vulnerability/GHSA-fv66-9v8q-g76r) (CRITICAL): React Server Components are Vulnerable to RCE
- **대상 버전 deprecated**: High Security Vulnerability in React Server Components
- 대상 버전 배포 후 360일
- **이후 버전**: `19.2.2`, `19.2.3`, `19.2.4`, `19.2.5`, `19.2.6`, `19.2.7`, `19.2.8`, `19.2.9`, `19.3.0`, `19.3.1`
- **후속 버전별 OSV 매칭 수**: `19.2.2` 6, `19.2.3` 5, `19.2.4` 4, `19.2.5` 3, `19.2.6` 2, `19.2.7` 2, `19.2.8` 1, `19.2.9` 0, `19.3.0` 1, `19.3.1` 0
- **범위 안 릴리즈 노트**: [v19.2.1](https://github.com/react/react/releases/tag/v19.2.1)
- diff 발췌 58,221자 수집, 생략 0개 파일

### LLM 해석

LLM이 설정되지 않아 결정론적 근거로만 판정했습니다.

</details>

<details><summary><b>react</b> 19.2.0 → 19.2.1: ⚪ 판정 없음, LLM과 결정론적 규칙 모두 판정하지 못함</summary>

### 변경 상세 (19.2.0 → 19.2.1)

- 배포본에 CHANGELOG가 없습니다.
- **범위 안 릴리즈 노트**: [v19.2.1](https://github.com/react/react/releases/tag/v19.2.1)
- **바뀐 코드 파일**
  - `cjs/react.development.js` (수정, 2줄)
  - `cjs/react.production.js` (수정, 2줄)
  - `cjs/react.react-server.development.js` (수정, 2줄)
  - `cjs/react.react-server.production.js` (수정, 2줄)

| 축 | 판정 근거 | 수집한 범위 |
|---|---|---|
| 📦 변경 내용 | 설치 스크립트 추가나 변경 없음 (나머지는 LLM 해석 참고) | 파일 5개 변경 (추가 0, 삭제 0), 코드 4, 타입 선언이 없어 API 비교 안 함, diff 발췌 1,039자 수집 (파일 4개) |
| 🛡️ 알려진 이슈 | 없음 | OSV ID 0개 (상세 0개 조회), 해소 0, 이슈 실패, 범위 안 릴리즈 노트 1개, deprecated 아님 |
| 🎯 우리 코드 | 없음 | 참조 지점 2개 (파일 2개), 바뀐 선언을 쓰는 지점 0개 |

### 규칙으로 찾은 확인 항목

결정론적 규칙에서 확인할 항목을 찾지 못했습니다.

### 수집된 사실

**근거 수집**: 배포물 수집됨, 파일 diff 수집됨, API 수집됨, 사용처 수집됨, 취약점 수집됨, registry 수집됨, release 수집됨, 이슈 실패

- **참조 지점 2개**
  - `src/app.ts:1` `react`
  - `src/rsc.ts:3` `react`
- 대상 버전 배포 후 360일
- **이후 버전**: `19.2.2`, `19.2.3`, `19.2.4`, `19.2.5`, `19.2.6`, `19.2.7`, `19.2.8`, `19.2.9`, `19.3.0`, `19.3.1`
- **범위 안 릴리즈 노트**: [v19.2.1](https://github.com/react/react/releases/tag/v19.2.1)
- diff 발췌 1,039자 수집, 생략 0개 파일

### LLM 해석

LLM이 설정되지 않아 결정론적 근거로만 판정했습니다.

</details>

<details><summary><b>react-dom</b> 19.2.0 → 19.2.1: ⚪ 판정 없음, LLM과 결정론적 규칙 모두 판정하지 못함</summary>

### 변경 상세 (19.2.0 → 19.2.1)

- 배포본에 CHANGELOG가 없습니다.
- **범위 안 릴리즈 노트**: [v19.2.1](https://github.com/react/react/releases/tag/v19.2.1)
- **바뀐 코드 파일**
  - `cjs/react-dom-server.browser.production.js` (수정, 6줄)
  - `cjs/react-dom-server.bun.production.js` (수정, 6줄)
  - `cjs/react-dom-server.edge.production.js` (수정, 6줄)
  - `cjs/react-dom-server.node.production.js` (수정, 6줄)
  - `cjs/react-dom-server-legacy.browser.production.js` (수정, 2줄)
  - `cjs/react-dom-server-legacy.node.production.js` (수정, 2줄)
  - `cjs/react-dom.development.js` (수정, 2줄)
  - `cjs/react-dom.production.js` (수정, 2줄)
  - `cjs/react-dom.react-server.development.js` (수정, 2줄)
  - `cjs/react-dom.react-server.production.js` (수정, 2줄)
- 그 밖에 바뀐 파일: 번들 10
- **package.json 변화**
  - `peerDependencies.react`: `"^19.2.0"` → `"^19.2.1"`

| 축 | 판정 근거 | 수집한 범위 |
|---|---|---|
| 📦 변경 내용 | 설치 스크립트 추가나 변경 없음 (나머지는 LLM 해석 참고) | 파일 21개 변경 (추가 0, 삭제 0), 코드 10, 번들 10, 타입 선언이 없어 API 비교 안 함, package.json 1건, diff 발췌 5,094자 수집 (파일 10개) |
| 🛡️ 알려진 이슈 | 없음 | OSV ID 0개 (상세 0개 조회), 해소 0, 이슈 실패, 범위 안 릴리즈 노트 1개, deprecated 아님 |
| 🎯 우리 코드 | 없음 | 참조 지점 0개 (파일 0개), 바뀐 선언을 쓰는 지점 0개 |

### 규칙으로 찾은 확인 항목

결정론적 규칙에서 확인할 항목을 찾지 못했습니다.

### 수집된 사실

**근거 수집**: 배포물 수집됨, 파일 diff 수집됨, API 수집됨, 사용처 수집됨, 취약점 수집됨, registry 수집됨, release 수집됨, 이슈 실패

- 우리 코드에서 이 패키지를 참조하는 곳을 찾지 못했습니다.
- 대상 버전 배포 후 360일
- **이후 버전**: `19.2.2`, `19.2.3`, `19.2.4`, `19.2.5`, `19.2.6`, `19.2.7`, `19.2.8`, `19.2.9`, `19.3.0`, `19.3.1`
- **범위 안 릴리즈 노트**: [v19.2.1](https://github.com/react/react/releases/tag/v19.2.1)
- diff 발췌 5,094자 수집, 생략 0개 파일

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

<sub>bumplens, pnpm-lock.yaml, ef5ede3..48fc108, 분석 2026-11-29 05:45 UTC</sub>
