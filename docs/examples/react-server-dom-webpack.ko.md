<!-- markdownlint-disable MD024 MD033 MD038 MD041 -->

# 예시 리포트: react-server-dom-webpack 19.2.0 → 19.3.1 (React2Shell 버전에서 최신으로, LLM 없이)

pnpm 12 저장소(`"type": "module"`)에서 `react`, `react-dom`, `react-server-dom-webpack`을 19.2.0에서 당시 최신인 19.3.1로 함께 올린 PR에 bumplens가 남기는 댓글입니다. `react-server-dom-webpack` 19.2.0은 React2Shell(CVE-2025-55182, GHSA-fv66-9v8q-g76r, CRITICAL, 2025-12-03 공개)을 포함해 권고 8건(CRITICAL 2건)에 해당하고, 19.3.1은 해당하는 권고가 없습니다. LLM 없이 실행해서 판정은 결정론적 규칙에서만 나옵니다. 2026-11-29에 실제 npm registry, OSV, GitHub를 조회했습니다.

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

네 패키지가 모두 검토 필요인 것은 취약점이 아니라 repository 규칙 때문입니다. 두 버전 사이에 `package.json`의 `repository`가 `facebook/react`에서 `react/react`로 바뀌었고, bumplens는 패키지를 관리하는 쪽이 바뀌었는지 확인하라고 합니다. `scheduler`는 `react-dom`이 끌어오는 전이 의존성으로 함께 올라갑니다. 취약점 8건이 해소된다는 것은 요약 상자의 보안 변화와 접힌 "수집된 사실"에 나옵니다.

LLM이 없으면 "무엇이 바뀌었나"에는 수집한 근거(바뀐 파일 수)만 나옵니다. 네 패키지 모두 타입 선언이 없어 API 비교는 하지 않습니다.

아래는 bumplens가 PR 댓글로 남기는 내용 그대로입니다.

---

<!-- bumplens -->
## bumplens 의존성 변경 분석

> [!WARNING]
> **사람이 검토할 항목이 있는 변경이 있습니다.** 분석 4개: 🟡 검토 필요 4. 전체 취약점 변화: 해소 8, 신규 0, 남음 0.
>
> - `react` 19.2.0 → 19.3.1, 🟡 검토 필요: repository 변경: `git+https://github.com/facebook/react.git` → `git+https://github.com/react/react.git` (결정론적 규칙). 주요 변경: 코드 8개 파일 변경.
> - `react-dom` 19.2.0 → 19.3.1, 🟡 검토 필요: repository 변경: `git+https://github.com/facebook/react.git` → `git+https://github.com/react/react.git` (결정론적 규칙). 주요 변경: 코드 11개 파일 변경.
> - `react-server-dom-webpack` 19.2.0 → 19.3.1, 🟡 검토 필요: repository 변경: `git+https://github.com/facebook/react.git` → `git+https://github.com/react/react.git` (결정론적 규칙). 보안 변화: 해소 8, 신규 0, 남음 0. 주요 변경: 코드 20개 파일 변경.
> - `scheduler` 0.27.0 → 0.28.0, 🟡 검토 필요: repository 변경: `git+https://github.com/facebook/react.git` → `git+https://github.com/react/react.git` (결정론적 규칙).
>
> 판정 방식과 용어는 맨 아래 "이 리포트 읽는 법"에 있습니다.

| 패키지 | 버전 | 구분 | 주요 변경 | 판정 | 사유 | 근거 수집 |
|---|---|---|---|---|---|---|
| `react` | 19.2.0 → 19.3.1 | 직접, minor | 코드 8개 파일 변경 | 🟡 검토 필요 | repository 변경 | 모두 수집됨 |
| `react-dom` | 19.2.0 → 19.3.1 | 직접, minor | 코드 11개 파일 변경 | 🟡 검토 필요 | repository 변경 | 모두 수집됨 |
| `react-server-dom-webpack` | 19.2.0 → 19.3.1 | 직접, minor | 코드 20개 파일 변경 | 🟡 검토 필요 | repository 변경 | 모두 수집됨 |
| `scheduler` | 0.27.0 → 0.28.0 | 전이, minor | - | 🟡 검토 필요 | repository 변경 | release 일부만 |

### `react` 19.2.0 → 19.3.1

**판단**: 🟡 검토 필요, repository 변경: `git+https://github.com/facebook/react.git` → `git+https://github.com/react/react.git` (결정론적 규칙).

#### 올리기 전에 확인할 것

- repository가 바뀌었습니다: `git+https://github.com/facebook/react.git` → `git+https://github.com/react/react.git`. 패키지를 관리하는 쪽이 바뀌었는지 확인하세요.

#### 무엇이 바뀌었나

LLM이 설정되지 않아 수집한 변경 근거를 그대로 보여 줍니다.

- 코드 8개 파일 변경

<details><summary><b>react</b> 19.2.0 → 19.3.1: 🟡 검토 필요, repository 변경</summary>

### 변경 상세 (19.2.0 → 19.3.1)

- 배포본에 CHANGELOG가 없습니다.
- **범위 안 릴리즈 노트 (전체 11개 중 최신 10개)**: [v19.2.2](https://github.com/react/react/releases/tag/v19.2.2), [v19.2.3](https://github.com/react/react/releases/tag/v19.2.3), [v19.2.4](https://github.com/react/react/releases/tag/v19.2.4), [v19.2.5](https://github.com/react/react/releases/tag/v19.2.5), [v19.2.6](https://github.com/react/react/releases/tag/v19.2.6), [v19.2.7](https://github.com/react/react/releases/tag/v19.2.7), [v19.2.8](https://github.com/react/react/releases/tag/v19.2.8), [v19.2.9](https://github.com/react/react/releases/tag/v19.2.9), [v19.3.0](https://github.com/react/react/releases/tag/v19.3.0) (본문 일부 잘림), [v19.3.1](https://github.com/react/react/releases/tag/v19.3.1)
- **바뀐 코드 파일**
  - `cjs/react.production.js` (수정, 159줄)
  - `cjs/react.development.js` (수정, 66줄)
  - `cjs/react.react-server.development.js` (수정, 48줄)
  - `cjs/react-jsx-dev-runtime.react-server.development.js` (수정, 33줄)
  - `cjs/react-jsx-runtime.react-server.development.js` (수정, 33줄)
  - `cjs/react.react-server.production.js` (수정, 29줄)
  - `cjs/react-jsx-runtime.development.js` (수정, 23줄)
  - `cjs/react-jsx-dev-runtime.development.js` (수정, 13줄)

| 축 | 판정 근거 | 수집한 범위 |
|---|---|---|
| 📦 변경 내용 | 설치 스크립트 추가나 변경 없음 (나머지는 LLM 해석 참고) | 파일 9개 변경 (추가 0, 삭제 0), 코드 8, 타입 선언이 없어 API 비교 안 함, diff 발췌 31,075자 수집 (파일 8개) |
| 🛡️ 알려진 이슈 | 🟡 repository 변경 | OSV ID 0개 (상세 0개 조회), 해소 0, upstream 이슈 후보 10개 (확정 아님), 범위 안 릴리즈 노트 11개, deprecated 아님 |
| 🎯 우리 코드 | 없음 | 참조 지점 2개 (파일 2개), 바뀐 선언을 쓰는 지점 0개 |

### 판정 근거

- repository 변경: `git+https://github.com/facebook/react.git` → `git+https://github.com/react/react.git`

### 수집된 사실

**근거 수집**: 배포물 수집됨, 파일 diff 수집됨, API 수집됨, 사용처 수집됨, 취약점 수집됨, registry 수집됨, release 수집됨, 이슈 수집됨

- **참조 지점 2개**
  - `src/app.ts:1` `react`
  - `src/rsc.ts:3` `react`
- 대상 버전 배포 후 45일
- **범위 안 릴리즈 노트 (전체 11개 중 최신 10개)**: [v19.2.2](https://github.com/react/react/releases/tag/v19.2.2), [v19.2.3](https://github.com/react/react/releases/tag/v19.2.3), [v19.2.4](https://github.com/react/react/releases/tag/v19.2.4), [v19.2.5](https://github.com/react/react/releases/tag/v19.2.5), [v19.2.6](https://github.com/react/react/releases/tag/v19.2.6), [v19.2.7](https://github.com/react/react/releases/tag/v19.2.7), [v19.2.8](https://github.com/react/react/releases/tag/v19.2.8), [v19.2.9](https://github.com/react/react/releases/tag/v19.2.9), [v19.3.0](https://github.com/react/react/releases/tag/v19.3.0), [v19.3.1](https://github.com/react/react/releases/tag/v19.3.1)
- **관련 이슈 후보**
  - [#​38161 Bug: \DEV\ "ReferenceError: window is not defined" from Scheduler tasks after DOM environment teardown — still present in 19.3.1](https://github.com/react/react/issues/38161) (open)
  - [#​38119 Bug: encodeReply silently drops null-prototype objects when temporaryReferences is set](https://github.com/react/react/issues/38119) (open)
  - [#​38408 Bug: A queued no-op useState update can roll back a guarded render-phase update.](https://github.com/react/react/issues/38408) (open)
  - [#​38330 Bug: credentialless="" is dropped](https://github.com/react/react/issues/38330) (open)
  - [#​38000 Bug: Fizz leaves a Suspense boundary unresolved when a nested boundary's fallback suspends after the shell](https://github.com/react/react/issues/38000) (open)
  - [#​37967 Bug: State update made during render is lost when an earlier same-value setState is still queued at a different priority](https://github.com/react/react/issues/37967) (open)
  - [#​38183 Bug: Replacing a submit button during onSubmit aborts the form action](https://github.com/react/react/issues/38183) (open)
  - [#​38389 Bug: a portal that mounts in a transition with a not-yet-settled node as its own child throws when it is replayed (\`stateNode\` was reset to null), and the unwind then pops the fiber stack twice: a context's default value becomes \`null\` for the rest of the page's life](https://github.com/react/react/issues/38389) (open)
  - [#​38177 Bug: destroying an unread Node prerender prelude leaves its abort listener attached](https://github.com/react/react/issues/38177) (open)
  - [#​38042 Bug: shapeImageThreshold and mathDepth have 'px' erroneously appended](https://github.com/react/react/issues/38042) (open)
- diff 발췌 31,075자 수집, 생략 0개 파일

### LLM 해석

LLM이 설정되지 않아 결정론적 근거로만 판정했습니다.

</details>

### `react-dom` 19.2.0 → 19.3.1

**판단**: 🟡 검토 필요, repository 변경: `git+https://github.com/facebook/react.git` → `git+https://github.com/react/react.git` (결정론적 규칙).

#### 올리기 전에 확인할 것

- repository가 바뀌었습니다: `git+https://github.com/facebook/react.git` → `git+https://github.com/react/react.git`. 패키지를 관리하는 쪽이 바뀌었는지 확인하세요.

#### 무엇이 바뀌었나

LLM이 설정되지 않아 수집한 변경 근거를 그대로 보여 줍니다.

- 코드 11개 파일 변경

<details><summary><b>react-dom</b> 19.2.0 → 19.3.1: 🟡 검토 필요, repository 변경</summary>

### 변경 상세 (19.2.0 → 19.3.1)

- 배포본에 CHANGELOG가 없습니다.
- **범위 안 릴리즈 노트 (전체 11개 중 최신 10개)**: [v19.2.2](https://github.com/react/react/releases/tag/v19.2.2), [v19.2.3](https://github.com/react/react/releases/tag/v19.2.3), [v19.2.4](https://github.com/react/react/releases/tag/v19.2.4), [v19.2.5](https://github.com/react/react/releases/tag/v19.2.5), [v19.2.6](https://github.com/react/react/releases/tag/v19.2.6), [v19.2.7](https://github.com/react/react/releases/tag/v19.2.7), [v19.2.8](https://github.com/react/react/releases/tag/v19.2.8), [v19.2.9](https://github.com/react/react/releases/tag/v19.2.9), [v19.3.0](https://github.com/react/react/releases/tag/v19.3.0) (본문 일부 잘림), [v19.3.1](https://github.com/react/react/releases/tag/v19.3.1)
- **바뀐 코드 파일**
  - `cjs/react-dom-server.bun.production.js` (수정, 2644줄)
  - `cjs/react-dom-server.node.production.js` (수정, 2179줄)
  - `cjs/react-dom-server.edge.production.js` (수정, 2135줄)
  - `cjs/react-dom-server.browser.production.js` (수정, 2120줄)
  - `cjs/react-dom-server-legacy.node.production.js` (수정, 1894줄)
  - `cjs/react-dom-server-legacy.browser.production.js` (수정, 1887줄)
  - `cjs/react-dom.development.js` (수정, 55줄)
  - `cjs/react-dom.production.js` (수정, 29줄)
  - `cjs/react-dom.react-server.production.js` (수정, 15줄)
  - `cjs/react-dom.react-server.development.js` (수정, 13줄)
  - … +1
- 그 밖에 바뀐 파일: 번들 10
- **package.json 변화**
  - `dependencies.scheduler`: `"^0.27.0"` → `"^0.28.0"`
  - `peerDependencies.react`: `"^19.2.0"` → `"^19.3.1"`
  - `exports["./server"]`: `{"react-server":"./server.react-server.js","workerd":"./server.edge.js","bun":"./server.bun.js","deno":"./server.browser.js","worker":"./server.browser.js","node":"./server.node.js","edge-light":"./s…` → `{"react-server":"./server.react-server.js","workerd":"./server.edge.js","bun":"./server.bun.js","deno":"./server.node.js","worker":"./server.browser.js","node":"./server.node.js","edge-light":"./serv…`

| 축 | 판정 근거 | 수집한 범위 |
|---|---|---|
| 📦 변경 내용 | 설치 스크립트 추가나 변경 없음 (나머지는 LLM 해석 참고) | 파일 22개 변경 (추가 0, 삭제 0), 코드 11, 번들 10, 타입 선언이 없어 API 비교 안 함, package.json 3건, diff 발췌 54,482자 수집 (파일 11개) |
| 🛡️ 알려진 이슈 | 🟡 repository 변경 | OSV ID 0개 (상세 0개 조회), 해소 0, upstream 이슈 후보 10개 (확정 아님), 범위 안 릴리즈 노트 11개, deprecated 아님 |
| 🎯 우리 코드 | 없음 | 참조 지점 0개 (파일 0개), 바뀐 선언을 쓰는 지점 0개 |

### 판정 근거

- repository 변경: `git+https://github.com/facebook/react.git` → `git+https://github.com/react/react.git`

### 수집된 사실

**근거 수집**: 배포물 수집됨, 파일 diff 수집됨, API 수집됨, 사용처 수집됨, 취약점 수집됨, registry 수집됨, release 수집됨, 이슈 수집됨

- 우리 코드에서 이 패키지를 참조하는 곳을 찾지 못했습니다.
- 대상 버전 배포 후 45일
- **범위 안 릴리즈 노트 (전체 11개 중 최신 10개)**: [v19.2.2](https://github.com/react/react/releases/tag/v19.2.2), [v19.2.3](https://github.com/react/react/releases/tag/v19.2.3), [v19.2.4](https://github.com/react/react/releases/tag/v19.2.4), [v19.2.5](https://github.com/react/react/releases/tag/v19.2.5), [v19.2.6](https://github.com/react/react/releases/tag/v19.2.6), [v19.2.7](https://github.com/react/react/releases/tag/v19.2.7), [v19.2.8](https://github.com/react/react/releases/tag/v19.2.8), [v19.2.9](https://github.com/react/react/releases/tag/v19.2.9), [v19.3.0](https://github.com/react/react/releases/tag/v19.3.0), [v19.3.1](https://github.com/react/react/releases/tag/v19.3.1)
- **관련 이슈 후보**
  - [#​38161 Bug: \DEV\ "ReferenceError: window is not defined" from Scheduler tasks after DOM environment teardown — still present in 19.3.1](https://github.com/react/react/issues/38161) (open)
  - [#​38119 Bug: encodeReply silently drops null-prototype objects when temporaryReferences is set](https://github.com/react/react/issues/38119) (open)
  - [#​38408 Bug: A queued no-op useState update can roll back a guarded render-phase update.](https://github.com/react/react/issues/38408) (open)
  - [#​38330 Bug: credentialless="" is dropped](https://github.com/react/react/issues/38330) (open)
  - [#​38000 Bug: Fizz leaves a Suspense boundary unresolved when a nested boundary's fallback suspends after the shell](https://github.com/react/react/issues/38000) (open)
  - [#​37967 Bug: State update made during render is lost when an earlier same-value setState is still queued at a different priority](https://github.com/react/react/issues/37967) (open)
  - [#​38183 Bug: Replacing a submit button during onSubmit aborts the form action](https://github.com/react/react/issues/38183) (open)
  - [#​38389 Bug: a portal that mounts in a transition with a not-yet-settled node as its own child throws when it is replayed (\`stateNode\` was reset to null), and the unwind then pops the fiber stack twice: a context's default value becomes \`null\` for the rest of the page's life](https://github.com/react/react/issues/38389) (open)
  - [#​38177 Bug: destroying an unread Node prerender prelude leaves its abort listener attached](https://github.com/react/react/issues/38177) (open)
  - [#​38042 Bug: shapeImageThreshold and mathDepth have 'px' erroneously appended](https://github.com/react/react/issues/38042) (open)
- diff 발췌 54,482자 수집, 생략 0개 파일

### LLM 해석

LLM이 설정되지 않아 결정론적 근거로만 판정했습니다.

</details>

### `react-server-dom-webpack` 19.2.0 → 19.3.1

**판단**: 🟡 검토 필요, repository 변경: `git+https://github.com/facebook/react.git` → `git+https://github.com/react/react.git` (결정론적 규칙).

#### 올리기 전에 확인할 것

- repository가 바뀌었습니다: `git+https://github.com/facebook/react.git` → `git+https://github.com/react/react.git`. 패키지를 관리하는 쪽이 바뀌었는지 확인하세요.

#### 무엇이 바뀌었나

LLM이 설정되지 않아 수집한 변경 근거를 그대로 보여 줍니다.

- 코드 20개 파일 변경

<details><summary><b>react-server-dom-webpack</b> 19.2.0 → 19.3.1: 🟡 검토 필요, repository 변경</summary>

### 변경 상세 (19.2.0 → 19.3.1)

- 배포본에 CHANGELOG가 없습니다.
- **범위 안 릴리즈 노트 (전체 11개 중 최신 10개)**: [v19.2.2](https://github.com/react/react/releases/tag/v19.2.2), [v19.2.3](https://github.com/react/react/releases/tag/v19.2.3), [v19.2.4](https://github.com/react/react/releases/tag/v19.2.4), [v19.2.5](https://github.com/react/react/releases/tag/v19.2.5), [v19.2.6](https://github.com/react/react/releases/tag/v19.2.6), [v19.2.7](https://github.com/react/react/releases/tag/v19.2.7), [v19.2.8](https://github.com/react/react/releases/tag/v19.2.8), [v19.2.9](https://github.com/react/react/releases/tag/v19.2.9), [v19.3.0](https://github.com/react/react/releases/tag/v19.3.0) (본문 일부 잘림), [v19.3.1](https://github.com/react/react/releases/tag/v19.3.1)
- **바뀐 코드 파일**
  - `cjs/react-server-dom-webpack-server.node.unbundled.development.js` (삭제, 6135줄)
  - `cjs/react-server-dom-webpack-client.node.unbundled.development.js` (삭제, 5058줄)
  - `cjs/react-server-dom-webpack-server.node.unbundled.production.js` (삭제, 3256줄)
  - `cjs/react-server-dom-webpack-server.node.development.js` (수정, 2949줄)
  - `cjs/react-server-dom-webpack-server.edge.development.js` (수정, 2383줄)
  - `cjs/react-server-dom-webpack-server.browser.development.js` (수정, 2328줄)
  - `cjs/react-server-dom-webpack-client.node.unbundled.production.js` (삭제, 2180줄)
  - `cjs/react-server-dom-webpack-server.node.production.js` (수정, 2090줄)
  - `cjs/react-server-dom-webpack-server.browser.production.js` (수정, 2050줄)
  - `cjs/react-server-dom-webpack-server.edge.production.js` (수정, 1969줄)
  - … +10
- **package.json 변화**
  - `peerDependencies.react`: `"^19.2.0"` → `"^19.3.1"`
  - `peerDependencies.react-dom`: `"^19.2.0"` → `"^19.3.1"`
  - `exports["./client"]`: `{"workerd":"./client.edge.js","deno":"./client.edge.js","worker":"./client.edge.js","node":{"webpack":"./client.node.js","default":"./client.node.unbundled.js"},"edge-light":"./client.edge.js","brows…` → `{"workerd":"./client.edge.js","deno":"./client.edge.js","worker":"./client.edge.js","node":"./client.node.js","edge-light":"./client.edge.js","browser":"./client.browser.js","default":"./client.brows…`
  - `exports["./client.node.unbundled"]`: `"./client.node.unbundled.js"` → -
  - `exports["./server"]`: `{"react-server":{"workerd":"./server.edge.js","deno":"./server.browser.js","node":{"webpack":"./server.node.js","default":"./server.node.unbundled.js"},"edge-light":"./server.edge.js","browser":"./se…` → `{"react-server":{"workerd":"./server.edge.js","deno":"./server.browser.js","node":"./server.node.js","edge-light":"./server.edge.js","browser":"./server.browser.js"},"default":"./server.js"}`
  - `exports["./server.node.unbundled"]`: `"./server.node.unbundled.js"` → -
  - `exports["./static"]`: `{"react-server":{"workerd":"./static.edge.js","deno":"./static.browser.js","node":{"webpack":"./static.node.js","default":"./static.node.unbundled.js"},"edge-light":"./static.edge.js","browser":"./st…` → `{"react-server":{"workerd":"./static.edge.js","deno":"./static.browser.js","node":"./static.node.js","edge-light":"./static.edge.js","browser":"./static.browser.js"},"default":"./static.js"}`
  - `exports["./static.node.unbundled"]`: `"./static.node.unbundled.js"` → -

| 축 | 판정 근거 | 수집한 범위 |
|---|---|---|
| 📦 변경 내용 | 설치 스크립트 추가나 변경 없음 (나머지는 LLM 해석 참고) | 파일 21개 변경 (추가 0, 삭제 7), 코드 20, 타입 선언이 없어 API 비교 안 함, package.json 8건, diff 발췌 59,952자 수집 (파일 20개) |
| 🛡️ 알려진 이슈 | 🟡 repository 변경 | OSV ID 8개 (상세 8개 조회), 해소 8, upstream 이슈 후보 10개 (확정 아님), 범위 안 릴리즈 노트 11개, deprecated 아님 |
| 🎯 우리 코드 | 없음 | 참조 지점 2개 (파일 2개), 바뀐 선언을 쓰는 지점 0개 |

### 판정 근거

- repository 변경: `git+https://github.com/facebook/react.git` → `git+https://github.com/react/react.git`

### 수집된 사실

**근거 수집**: 배포물 수집됨, 파일 diff 수집됨, API 수집됨, 사용처 수집됨, 취약점 수집됨, registry 수집됨, release 수집됨, 이슈 수집됨

- **참조 지점 2개**
  - `src/client.ts:1` `react-server-dom-webpack/client`
  - `src/rsc.ts:4` `react-server-dom-webpack/server`
- **취약점 심각도**

  | 구분 | CRITICAL | HIGH | MODERATE | LOW | 미확인 |
  |---|---|---|---|---|---|
  | 해소 | 2 | 5 | 1 | 0 | 0 |

- **이번 변경으로 벗어나는 취약점**
  - [GHSA-2m3v-v2m8-q956](https://osv.dev/vulnerability/GHSA-2m3v-v2m8-q956) (HIGH): Denial of Service Vulnerability in React Server Components
  - [GHSA-479c-33wc-g2pg](https://osv.dev/vulnerability/GHSA-479c-33wc-g2pg) (HIGH): React Server Components have a Denial of Service Vulnerability
  - [GHSA-83fc-fqcc-2hmg](https://osv.dev/vulnerability/GHSA-83fc-fqcc-2hmg) (HIGH): React Server Components have multiple Denial of Service Vulnerabilities
  - [GHSA-925w-6v3x-g4j4](https://osv.dev/vulnerability/GHSA-925w-6v3x-g4j4) (MODERATE): Source Code Exposure Vulnerability in React Server Components
  - [GHSA-fv66-9v8q-g76r](https://osv.dev/vulnerability/GHSA-fv66-9v8q-g76r) (CRITICAL): React Server Components are Vulnerable to RCE
  - [GHSA-rv78-f8rc-xrxh](https://osv.dev/vulnerability/GHSA-rv78-f8rc-xrxh) (HIGH): Facebook React has a Denial of Service Vulnerability in React Server Components
  - [GHSA-wx67-qw84-cm4g](https://osv.dev/vulnerability/GHSA-wx67-qw84-cm4g) (HIGH): react-server-dom: Denial of Service in Server Functions
  - [GHSA-xqc2-xf4c-x3h3](https://osv.dev/vulnerability/GHSA-xqc2-xf4c-x3h3) (CRITICAL): React: Unauthenticated Remote Code Execution in React Server Components
- 대상 버전 배포 후 45일
- **범위 안 릴리즈 노트 (전체 11개 중 최신 10개)**: [v19.2.2](https://github.com/react/react/releases/tag/v19.2.2), [v19.2.3](https://github.com/react/react/releases/tag/v19.2.3), [v19.2.4](https://github.com/react/react/releases/tag/v19.2.4), [v19.2.5](https://github.com/react/react/releases/tag/v19.2.5), [v19.2.6](https://github.com/react/react/releases/tag/v19.2.6), [v19.2.7](https://github.com/react/react/releases/tag/v19.2.7), [v19.2.8](https://github.com/react/react/releases/tag/v19.2.8), [v19.2.9](https://github.com/react/react/releases/tag/v19.2.9), [v19.3.0](https://github.com/react/react/releases/tag/v19.3.0), [v19.3.1](https://github.com/react/react/releases/tag/v19.3.1)
- **관련 이슈 후보**
  - [#​38161 Bug: \DEV\ "ReferenceError: window is not defined" from Scheduler tasks after DOM environment teardown — still present in 19.3.1](https://github.com/react/react/issues/38161) (open)
  - [#​38119 Bug: encodeReply silently drops null-prototype objects when temporaryReferences is set](https://github.com/react/react/issues/38119) (open)
  - [#​38408 Bug: A queued no-op useState update can roll back a guarded render-phase update.](https://github.com/react/react/issues/38408) (open)
  - [#​38330 Bug: credentialless="" is dropped](https://github.com/react/react/issues/38330) (open)
  - [#​38000 Bug: Fizz leaves a Suspense boundary unresolved when a nested boundary's fallback suspends after the shell](https://github.com/react/react/issues/38000) (open)
  - [#​37967 Bug: State update made during render is lost when an earlier same-value setState is still queued at a different priority](https://github.com/react/react/issues/37967) (open)
  - [#​38183 Bug: Replacing a submit button during onSubmit aborts the form action](https://github.com/react/react/issues/38183) (open)
  - [#​38389 Bug: a portal that mounts in a transition with a not-yet-settled node as its own child throws when it is replayed (\`stateNode\` was reset to null), and the unwind then pops the fiber stack twice: a context's default value becomes \`null\` for the rest of the page's life](https://github.com/react/react/issues/38389) (open)
  - [#​38177 Bug: destroying an unread Node prerender prelude leaves its abort listener attached](https://github.com/react/react/issues/38177) (open)
  - [#​38042 Bug: shapeImageThreshold and mathDepth have 'px' erroneously appended](https://github.com/react/react/issues/38042) (open)
- diff 발췌 59,952자 수집, 생략 0개 파일

### LLM 해석

LLM이 설정되지 않아 결정론적 근거로만 판정했습니다.

</details>

### `scheduler` 0.27.0 → 0.28.0

**판단**: 🟡 검토 필요, repository 변경: `git+https://github.com/facebook/react.git` → `git+https://github.com/react/react.git` (결정론적 규칙).

#### 올리기 전에 확인할 것

- repository가 바뀌었습니다: `git+https://github.com/facebook/react.git` → `git+https://github.com/react/react.git`. 패키지를 관리하는 쪽이 바뀌었는지 확인하세요.

#### 무엇이 바뀌었나

LLM이 설정되지 않아 수집한 변경 근거를 그대로 보여 줍니다.

<details><summary><b>scheduler</b> 0.27.0 → 0.28.0: 🟡 검토 필요, repository 변경</summary>

### 변경 상세 (0.27.0 → 0.28.0)

- 배포본에 CHANGELOG가 없습니다.

| 축 | 판정 근거 | 수집한 범위 |
|---|---|---|
| 📦 변경 내용 | 설치 스크립트 추가나 변경 없음 (나머지는 LLM 해석 참고) | 파일 1개 변경 (추가 0, 삭제 0), 타입 선언이 없어 API 비교 안 함 |
| 🛡️ 알려진 이슈 | 🟡 repository 변경 | OSV ID 0개 (상세 0개 조회), 해소 0, upstream 이슈 후보 0개 (확정 아님), release 일부만, deprecated 아님 |
| 🎯 우리 코드 | 전이 의존성이라 사용처를 보지 않음 | 가장 짧은 의존 경로: 루트(.) → `react-dom@19.3.1` → `scheduler@0.28.0` |

### 의존 경로 (lockfile 기준)

```mermaid
flowchart LR
  n1["루트(.)"]:::importer
  n2["react-dom@19.3.1"]
  n3["scheduler 0.27.0 → 0.28.0"]:::target
  n4["react-server-dom-webpack@19.3.1"]
  n1 --> n2
  n2 --> n3
  n1 --> n4
  n4 --> n2
  classDef importer fill:#f6f8fa,stroke:#57606a,color:#24292f
  classDef target fill:#fff8c5,stroke:#9a6700,color:#4d2d00
  classDef removed fill:#ffebe9,stroke:#cf222e,color:#82071e
  classDef changed fill:#fff8c5,stroke:#9a6700,color:#4d2d00
  classDef via fill:#ddf4ff,stroke:#0969da,color:#0a3069
```

- 루트(.) → `react-dom@19.3.1` → `scheduler@0.28.0`
- 루트(.) → `react-server-dom-webpack@19.3.1` → `react-dom@19.3.1` → `scheduler@0.28.0`

### 판정 근거

- repository 변경: `git+https://github.com/facebook/react.git` → `git+https://github.com/react/react.git`

### 수집된 사실

**근거 수집**: 배포물 수집됨, 파일 diff 수집됨, API 수집됨, 사용처 꺼짐, 취약점 수집됨, registry 수집됨, release 일부만, 이슈 수집됨

- **이 버전에 의존하는 패키지**: `react-dom@19.3.1`
- 대상 버전 배포 후 80일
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

<sub>bumplens, pnpm-lock.yaml, e786bb3..15910a8, 분석 2026-11-29 06:02 UTC</sub>
