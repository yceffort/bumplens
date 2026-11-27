<!-- markdownlint-disable MD024 MD033 MD038 MD041 -->

# 예시 리포트: fastify 5.12.4 → 5.12.8 (최근 취약점 버전에서 최신으로)

npm 저장소에서 fastify를 5.12.4에서 당시 최신인 5.12.8로 올린 PR에 bumplens가 남기는 댓글입니다. 5.12.4는 최근 공개된 취약점 두 건에 해당합니다. GHSA-4mh8-r7rc-xpvc(HTTP/2 trailer 응답의 처리되지 않은 예외로 인한 서비스 거부, MODERATE, 2026-09-30 공개, 5.12.5에서 수정)와 GHSA-389g-gv7q-r4x8(대소문자를 구분하는 propertyNames로 인한 헤더 검증 우회, LOW, 2026-10-22 공개, 5.12.6에서 수정)입니다. 아래 앱은 HTTP/2 서버에서 `reply.trailer`를 쓰므로 첫 번째 취약점의 조건에 해당합니다. 헤더 스키마 검증도 쓰지만 `propertyNames`는 쓰지 않으므로 두 번째 취약점의 조건에는 해당하지 않습니다. 실제 npm registry, OSV, GitHub를 조회했고 LLM은 `claude -p --tools "" --strict-mcp-config`를 썼습니다.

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

펼쳐 둔 "판단"과 "올리기 전에 확인할 것"이 이 앱에서 무엇을 어떻게 확인하고 올릴지를, "무엇이 바뀌었나"가 취약점 수정을 포함해 5.12.4와 5.12.8 사이의 동작 변화를 보여 줍니다. 변경마다 근거는 접힌 패키지 상세의 "변경 상세"에 있습니다.

아래는 bumplens가 PR 댓글로 남기는 내용 그대로입니다.

---

<!-- bumplens -->
## bumplens 의존성 변경 분석

> [!WARNING]
> **사람이 검토할 항목이 있는 변경이 있습니다.** 분석 1개: 🟡 검토 필요 1.
>
> - `fastify` 5.12.4 → 5.12.8, 🟡 검토 필요: 사용 중인 `FastifyPluginAsync` 선언 변경 외 1건 (결정론적 규칙). 보안 변화: 해소 2, 신규 0, 남음 0. 주요 변경: 헤더 propertyNames enum/const 소문자화, 오류 상태 400\~599로 제한, HTTP/2 trailer 충돌 수정.
>
> 판정 방식과 용어는 맨 아래 "이 리포트 읽는 법"에 있습니다.

| 패키지 | 버전 | 구분 | 주요 변경 | 판정 | 사유 | 근거 수집 |
|---|---|---|---|---|---|---|
| `fastify` | 5.12.4 → 5.12.8 | 직접, patch | 헤더 propertyNames enum/const 소문자화, 오류 상태 400\~599로 제한, HTTP/2 trailer 충돌 수정 | 🟡 검토 필요 | 쓰는 `FastifyPluginAsync` 선언 변경 외 1건 | release 일부만 |

### `fastify` 5.12.4 → 5.12.8

**판단**: 🟡 검토 필요. HTTP/2에서 `reply.trailer` 응답이 정상 전달되고 타입 검사가 통과하는지 확인한 뒤 병합하십시오. 400\~599 밖 `statusCode` 오류를 던지는 곳이 있다면 응답 상태 변화도 함께 확인해야 합니다.

#### 올리기 전에 확인할 것

1. **HTTP/2에서 `reply.trailer` 응답이 오는지 확인**: src/server.ts:5(`http2: true`)과 src/server.ts:22(`reply.trailer`)는 5.12.5와 5.12.8에서 바뀐 trailer 처리 경로에 그대로 해당합니다. trailer가 빠지거나 응답이 중간에 끊기면 `server-timing` 값이 사라집니다. 서버를 띄우고 Node `http2.connect` 클라이언트로 src/server.ts:22가 있는 라우트를 호출해 `trailers` 이벤트에 `server-timing`이 오고 프로세스 오류가 없는지 확인하십시오. 근거: `src/server.ts:5`, `src/server.ts:22`, [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `test/http2/plain.test.js:69-82` (일부만 봄), [GHSA-4mh8-r7rc-xpvc](https://osv.dev/vulnerability/GHSA-4mh8-r7rc-xpvc)
2. **타입 검사로 플러그인과 서버 정의 컴파일 확인**: FastifyPluginAsync(`FastifyPluginAsync`)과 default(`default`)은 선언 문자열은 같지만 참조하는 `FastifyInstance`, `HTTPMethods`, `FastifyRouterOptions` 등이 바뀌었습니다. src/plugins/auth.ts:1의 플러그인 정의와 src/server.ts:1의 `Fastify(...)`, `app.get` 호출이 컴파일되지 않으면 CI가 깨집니다. 프로젝트 타입 검사(`tsc --noEmit` 등)를 실행해 확인하십시오. 근거: `src/plugins/auth.ts:1`, `src/server.ts:1`, `fastify: FastifyPluginAsync changed`, `fastify: default changed`, `types/instance.d.ts:131-135` (일부만 봄), `types/route.d.ts:47-73`
3. **범위 밖 `statusCode`를 단 오류를 던지는지 확인**: 이제 오류의 `statusCode`/`status`가 400\~599 밖이면 500으로 응답합니다. src/server.ts:9 핸들러나 src/plugins/auth.ts:7 훅에서 이런 오류를 throw/reject하고 클라이언트가 그 상태에 의존하면 응답이 바뀝니다. 스캔은 핸들러 본문 전체를 보여주지 않으므로 `rg -n 'statusCode|status'`로 찾아 값의 범위를 확인하십시오. 근거: `src/plugins/auth.ts:7`, `src/server.ts:9`, `lib/error-status.js:7-14`, [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)

#### 무엇이 바뀌었나

- **⚠️ 깨질 수 있는 변경**
  - 헤더 스키마 `propertyNames`: `enum`/`const` 값을 소문자로 정규화 _(보이는 사용처에는 해당 없음)_
  - 오류 `statusCode`: 400\~599 밖이면 `status` 또는 500으로 응답
  - `addresses()` 타입: 반환 요소가 `AddressInfo | string`으로 확장 _(보이는 사용처에는 해당 없음)_
  - `reply.mediaType`: `raw.setHeader`로 설정한 content-type도 반영 _(보이는 사용처에는 해당 없음)_
- **동작 변경**
  - 헤더 스키마 `propertyNames` 안의 `$ref`: `FSTSEC003` 경고 추가 _(보이는 사용처에는 해당 없음)_
- **새 기능**
  - `routerOptions.compile`: find-my-way 컴파일러 모드 옵션 추가 _(보이는 사용처에는 해당 없음)_
- **버그 수정**
  - `http2`에서 `reply.trailer` 사용 시: 처리 안 된 예외로 인한 종료 수정 _(우리 코드 해당: `src/server.ts:5`)_
  - 헤더 전송 후 오류 발생 시: 새 응답 대신 진행 중 응답을 중단
  - 스트림 응답의 trailer: 스트림이 실제로 끝난 뒤 전송
  - 커스텀 content-type 파서: 동기 throw를 프레임워크가 포착 _(보이는 사용처에는 해당 없음, 릴리즈 노트 기준)_
  - HTTP `QUERY` 요청: 빈 본문에 대한 오류 제거 _(보이는 사용처에는 해당 없음)_
- **내부 변경**
  - `find-my-way` 의존성 범위: `^9.6.0`에서 `^9.10.0`으로 상향

<details><summary><b>fastify</b> 5.12.4 → 5.12.8: 🟡 검토 필요, 쓰는 <code>FastifyPluginAsync</code> 선언 변경 외 1건</summary>

### 변경 상세 (5.12.4 → 5.12.8)

#### ⚠️ 깨질 수 있는 변경

- **헤더 스키마 `propertyNames`: `enum`/`const` 값을 소문자로 정규화**: 이전에는 `headers` 스키마의 `propertyNames` 안 `enum`/`const` 값이 작성한 대소문자 그대로 컴파일되어, 소문자로 들어오는 실제 헤더 이름과 맞지 않았습니다(GHSA-389g-gv7q-r4x8의 우회 원인). 이제 `propertyNames`와 그 하위 스키마의 `enum`/`const` 문자열만 소문자로 바꿉니다. 대문자로 쓴 거부 목록은 이제 해당 헤더가 있는 요청을 거부하고, 허용 목록은 이제 일치하므로 같은 요청의 결과가 달라집니다. lib/validation.js는 12개 hunk 중 1개만 보입니다. _(동작 변경, 보이는 사용처에는 해당 없음)_ 근거: `lib/validation.js:71-82` (일부만 봄), `docs/Reference/Validation-and-Serialization.md:168-177` (일부만 봄), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [GHSA-389g-gv7q-r4x8](https://osv.dev/vulnerability/GHSA-389g-gv7q-r4x8), `src/server.ts:9`
- **오류 `statusCode`: 400\~599 밖이면 `status` 또는 500으로 응답**: 이전에는 오류의 `statusCode || status` 값이 400 이상이면 600 이상도 그대로 응답 상태로 썼고, 400 미만이면 500이었습니다. 이제 `statusCode`가 400\~599일 때만 쓰고, 아니면 400\~599 범위의 `status`를, 둘 다 아니면 500을 씁니다. 상태가 아직 설정되지 않았거나 200인 응답에서 핸들러나 훅이 throw/reject한 오류에 적용됩니다. _(동작 변경)_ 근거: `lib/error-status.js:7-14`, `test/reply-error.test.js:246-262` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **`addresses()` 타입: 반환 요소가 `AddressInfo | string`으로 확장**: 이전 타입은 `addresses(): AddressInfo[]`였고 이제 `Array<AddressInfo | string>`입니다(v5.12.8의 유닉스 소켓 경로 문자열 허용). TypeScript에서 반환 요소의 `.port`나 `.address`를 바로 읽던 코드는 타입 좁히기 없이는 컴파일되지 않습니다. 런타임 동작 변경은 증거에 없습니다. _(동작 변경, 보이는 사용처에는 해당 없음)_ 근거: `types/instance.d.ts:131-135` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/server.ts:5`, `src/server.ts:7`, `src/server.ts:9`, `src/server.ts:22`, `src/server.ts:27`
- **`reply.mediaType`: `raw.setHeader`로 설정한 content-type도 반영**: 이전 `reply.mediaType` getter는 Fastify가 보관하는 응답 헤더(`kReplyHeaders`)만 읽었습니다. 이제 `getHeader('content-type')`를 써서 `reply.raw.setHeader`로 직접 설정한 값도 반영합니다(test/reply-media-type.test.js). raw 응답에 content-type을 직접 설정하고 `mediaType`을 읽는 코드는 다른 값을 받습니다. _(동작 변경, 보이는 사용처에는 해당 없음)_ 근거: `lib/reply.js:96-100` (일부만 봄), `test/reply-media-type.test.js:130-140` (일부만 봄), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), `src/plugins/auth.ts:8`, `src/server.ts:22`

#### 동작 변경

- **헤더 스키마 `propertyNames` 안의 `$ref`: `FSTSEC003` 경고 추가**: 헤더 스키마의 `propertyNames` 안에 `$ref`가 있으면 대소문자 정규화가 그 대상에 닿지 않으므로, 이제 `FSTSEC003` 경고를 냅니다(test/schema-validation.test.js). 새 경고이며 요청 처리 결과 변경은 증거에 없습니다. _(보이는 사용처에는 해당 없음)_ 근거: `lib/warnings.js:8-12` (일부만 봄), `docs/Reference/Warnings.md:12-16` (일부만 봄), `test/schema-validation.test.js:1922-1933` (일부만 봄), `src/server.ts:9`

#### 새 기능

- **`routerOptions.compile`: find-my-way 컴파일러 모드 옵션 추가**: 새 옵트인 옵션 `routerOptions.compile`로 find-my-way 컴파일러 모드(`router.compile()`)를 켤 수 있습니다. 이를 위해 내부 `routing` 함수가 bind된 `router.lookup`에서 호출 때마다 `router.lookup`을 찾는 화살표 함수로 바뀌었습니다. 옵션을 켜지 않을 때의 동작 변화는 증거에 없습니다. _(보이는 사용처에는 해당 없음)_ 근거: `fastify.d.ts:98-102`, `lib/route.js:113-120` (일부만 봄), `docs/Reference/Server.md:44-48` (일부만 봄), `test/router-compile.test.js:1-14` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/server.ts:5`

#### 버그 수정

- **`http2`에서 `reply.trailer` 사용 시: 처리 안 된 예외로 인한 종료 수정**: 릴리스 노트 v5.12.5에 따르면 5.12.5는 HTTP/2 trailer 응답에서 처리되지 않은 예외로 프로세스가 종료되는 문제(GHSA-4mh8-r7rc-xpvc)를 고쳤습니다. 추가된 테스트 test/http2/plain.test.js는 `http2: true`에서 `reply.trailer`를 쓴 응답이 `transfer-encoding`을 쓰지 않는지 검증합니다. 응답 코드 diff(lib/reply.js)는 7개 hunk 중 1개만 보여 수정 세부는 노트와 테스트로만 판단합니다. src/server.ts:5과 src/server.ts:22가 정확히 이 조합입니다. _(우리 코드 해당: `src/server.ts:5`)_ 근거: [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), `test/http2/plain.test.js:69-82` (일부만 봄), [GHSA-4mh8-r7rc-xpvc](https://osv.dev/vulnerability/GHSA-4mh8-r7rc-xpvc), `src/server.ts:5`, `src/server.ts:22`
- **헤더 전송 후 오류 발생 시: 새 응답 대신 진행 중 응답을 중단**: 이전에는 응답 헤더가 이미 전송된 뒤(예: 헤더를 보낸 스트림이 `handlerTimeout`에 걸린 경우) 오류가 fallback 오류 처리기로 가면 새 오류 응답을 쓰려다 잡히지 않은 `ERR_HTTP_HEADERS_SENT`로 서버가 죽을 수 있었습니다(test/handler-timeout.test.js 설명). 이제 `reply.raw.headersSent`나 `destroyed`가 참이면 진행 중인 응답을 중단하고 서버는 계속 동작합니다. hunk가 잘려 중단 방식의 세부는 보이지 않습니다. 근거: `lib/error-handler.js:34-39` (일부만 봄), `test/handler-timeout.test.js:203-209` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **스트림 응답의 trailer: 스트림이 실제로 끝난 뒤 전송**: 릴리스 노트 v5.12.8에 따르면 스트림 페이로드에 trailer를 붙인 경우 이제 스트림이 실제로 끝난 뒤에 trailer를 보냅니다. 이전 전송 시점은 diff가 보이지 않아 확인할 수 없고, test/reply-trailers.test.js 테스트가 실제 HTTP 클라이언트로 trailer 수신을 검증하도록 바뀐 것만 보입니다. src/server.ts:22는 `reply.trailer`를 쓰지만 그 라우트의 페이로드가 스트림인지는 스캔에 없습니다. 근거: [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `test/reply-trailers.test.js:5-14` (일부만 봄), `src/server.ts:22`
- **커스텀 content-type 파서: 동기 throw를 프레임워크가 포착**: 릴리스 노트 v5.12.8에 따르면 `addContentTypeParser`로 등록한 커스텀 파서가 동기적으로 throw할 때 이제 Fastify가 이를 포착합니다. 이전 동작과 결과 응답은 diff로 보이지 않으며 노트만 이를 말합니다. 오류를 막는 수정이므로 breaking이 아닙니다. _(보이는 사용처에는 해당 없음, 릴리즈 노트 기준)_ 근거: [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/plugins/auth.ts:6`, `src/plugins/auth.ts:7`, `src/server.ts:5`, `src/server.ts:7`, `src/server.ts:9`
- **HTTP `QUERY` 요청: 빈 본문에 대한 오류 제거**: 이전에는 HTTP `QUERY` 요청의 본문이 비어 있으면 `FST_ERR_ROUTE_MISSING_CONTENT` 오류가 났습니다. 이제 이 오류를 던지지 않으며, 오류 코드는 v6까지 export만 유지됩니다(lib/errors.js). 오류를 없애는 수정이라 breaking이 아닙니다. _(보이는 사용처에는 해당 없음)_ 근거: `lib/handle-request.js:7-11` (일부만 봄), `lib/errors.js:461-465`, [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), `src/server.ts:9`

#### 내부 변경

- **`find-my-way` 의존성 범위: `^9.6.0`에서 `^9.10.0`으로 상향**: `find-my-way` 의존성 범위가 `^9.6.0`에서 `^9.10.0`으로 올라 설치되는 라우터 최소 버전이 바뀝니다. 그 사이 라우터 자체의 변경 내용은 증거에 없습니다. 모든 사용자에게 똑같이 적용됩니다. 근거: `package.json dependencies.find-my-way`

<details><summary>변경 근거 (CHANGELOG, 릴리즈 노트, 바뀐 파일, package.json)</summary>

- 배포본에 CHANGELOG가 없습니다.
- **범위 안 릴리즈 노트**: [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [v5.12.7](https://github.com/fastify/fastify/releases/tag/v5.12.7), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **바뀐 코드 파일**
  - `lib/config-validator.js` (수정, 115줄)
  - `lib/validation.js` (수정, 85줄)
  - `lib/content-type-parser.js` (수정, 49줄)
  - `lib/route.js` (수정, 48줄)
  - `fastify.js` (수정, 36줄)
  - `lib/reply.js` (수정, 34줄)
  - `lib/handle-request.js` (수정, 25줄)
  - `lib/error-handler.js` (수정, 23줄)
  - `lib/warnings.js` (수정, 9줄)
  - `lib/content-type.js` (수정, 8줄)
  - … +4
- 그 밖에 바뀐 파일: 타입 3, 번들 1, 문서 11, 테스트 24
- **package.json 변화**
  - `dependencies.find-my-way`: `"^9.6.0"` → `"^9.10.0"`

</details>

| 축 | 판정 근거 | 수집한 범위 |
|---|---|---|
| 📦 변경 내용 | 판정에 직접 쓰지 않음 (LLM 해석 참고) | 파일 54개 변경 (추가 3, 삭제 0), 코드 14, 번들 1, 타입 3, 문서 11, 테스트 24, API `fastify` both 조건 58개 변경, package.json 1건, diff 발췌 59,973자 수집 (파일 44개), LLM에 diff 발췌 43개 전달 (일부만 38개), LLM 변경 요약 12개 |
| 🛡️ 알려진 이슈 | 없음 | OSV ID 2개 (상세 2개 조회), 해소 2, upstream 이슈 후보 4개 (확정 아님), 범위 안 릴리즈 노트 4개, release 일부만, deprecated 아님 |
| 🎯 우리 코드 | 🟡 쓰는 `FastifyPluginAsync` 선언 변경, 🟡 쓰는 `default` 선언 변경 | 참조 지점 2개 (파일 2개), 바뀐 선언을 쓰는 지점 2개 |

### 규칙으로 찾은 확인 항목

- `FastifyPluginAsync` 선언은 같고 참조하는 타입(FastifyInstance, HTTPMethods, preSerializationAsyncHookHandler)이 바뀌었습니다 (both). 쓰는 곳: `src/plugins/auth.ts:1`. 그 타입을 쓰는 부분을 확인하세요.
- `default` 선언은 같고 참조하는 타입(FastifyInstance, fastify, fastify.FastifyRouterOptions)이 바뀌었습니다 (both). 쓰는 곳: `src/server.ts:1`. 그 타입을 쓰는 부분을 확인하세요.

### 바뀐 선언과 import 관계

```mermaid
flowchart LR
  subgraph ours["우리 코드"]
    n1["src/plugins/auth.ts"]
    n2["src/server.ts"]
  end
  subgraph pkg["fastify 5.12.4 → 5.12.8"]
    n3["default (참조 타입 변경)"]:::via
    n4["FastifyPluginAsync (참조 타입 변경)"]:::via
  end
  n1 --> n4
  n2 --> n3
  classDef importer fill:#f6f8fa,stroke:#57606a,color:#24292f
  classDef target fill:#fff8c5,stroke:#9a6700,color:#4d2d00
  classDef removed fill:#ffebe9,stroke:#cf222e,color:#82071e
  classDef changed fill:#fff8c5,stroke:#9a6700,color:#4d2d00
  classDef via fill:#ddf4ff,stroke:#0969da,color:#0a3069
```

- `src/plugins/auth.ts`: `FastifyPluginAsync` 참조 타입 변경
- `src/server.ts`: `default` 참조 타입 변경

### 판정 근거

- 사용 중인 `FastifyPluginAsync` 선언 변경
- 사용 중인 `default` 선언 변경

### 수집된 사실

**근거 수집**: 배포물 수집됨, 파일 diff 수집됨, API 수집됨, 사용처 수집됨, 취약점 수집됨, registry 수집됨, release 일부만, 이슈 수집됨

- **공개 API 변화** (`fastify`, both, bundled)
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
- **참조 지점 2개**
  - `src/plugins/auth.ts:1` `fastify`
  - `src/server.ts:1` `fastify`
- **취약점 심각도**

  | 구분 | CRITICAL | HIGH | MODERATE | LOW | 미확인 |
  |---|---|---|---|---|---|
  | 해소 | 0 | 0 | 1 | 1 | 0 |

- **이번 변경으로 벗어나는 취약점**
  - [GHSA-389g-gv7q-r4x8](https://osv.dev/vulnerability/GHSA-389g-gv7q-r4x8) (LOW): fastify is vulnerable to header validation bypass via case-sensitive propertyNames
  - [GHSA-4mh8-r7rc-xpvc](https://osv.dev/vulnerability/GHSA-4mh8-r7rc-xpvc) (MODERATE): fastify vulnerable to Denial of Service via unhandled exception on HTTP/2 trailer responses
- 대상 버전 배포 후 25일
- **범위 안 릴리즈 노트**: [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [v5.12.7](https://github.com/fastify/fastify/releases/tag/v5.12.7), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **관련 이슈 후보**
  - [#​7268 os.networkInterfaces() can throw and crash the process when listening on 0.0.0.0](https://github.com/fastify/fastify/issues/7268) (open)
  - [#​7231 Router-level errors (FST\_ERR\_MAX\_PARAM\_LENGTH, FST\_ERR\_BAD\_URL) bypass hooks, setErrorHandler and request logging](https://github.com/fastify/fastify/issues/7231) (open)
  - [#​7258 Using $ref in response work really strange/not at all](https://github.com/fastify/fastify/issues/7258) (open)
  - [#​7208 Explicit HEAD routes on \`/\` under a prefix ignore \`prefixTrailingSlash\`](https://github.com/fastify/fastify/issues/7208) (closed)
- diff 발췌 59,973자 수집, 생략 8개 파일, LLM에는 43개 파일 전달 (프롬프트 예산)

### LLM 해석

#### 알려진 이슈

- [#​7268 os.networkInterfaces() can throw and crash the process when listening on 0.0.0.0](https://github.com/fastify/fastify/issues/7268): 열린 후보입니다. `0.0.0.0`에 바인딩할 때 `os.networkInterfaces()` 예외로 프로세스가 종료될 수 있다는 보고입니다. src/server.ts:27은 `host`를 넘기지 않지만, 배포 환경에서 host를 `0.0.0.0`으로 바꾸는 설정이 있다면 관련이 있습니다.
- [#​7231 Router-level errors (FST\_ERR\_MAX\_PARAM\_LENGTH, FST\_ERR\_BAD\_URL) bypass hooks, setErrorHandler and request logging](https://github.com/fastify/fastify/issues/7231): 열린 후보입니다. 본문상 5.9.0부터 5.12.6에도 있던 문제로 이번 범위에서 새로 생긴 것은 아닙니다. `:id`가 `maxParamLength`(기본 100)를 넘는 등 라우터 수준 오류는 src/plugins/auth.ts:7 `onRequest` 훅과 요청 로그를 거치지 않는다는 보고입니다.
- [#​7258 Using $ref in response work really strange/not at all](https://github.com/fastify/fastify/issues/7258): 응답 스키마에서 `$ref`가 제대로 동작하지 않는다는 5.12.8 보고입니다. src/server.ts:9의 `schema`에는 `response`가 없어 해당 가능성은 낮습니다.

#### 우리 코드 영향

- `src/server.ts:22`: `reply.trailer`를 HTTP/2(src/server.ts:5)와 함께 써서 GHSA-4mh8-r7rc-xpvc 수정(v5.12.5)과 스트림 trailer 전송 시점 변경(v5.12.8)의 대상입니다. 페이로드가 스트림이면 trailer가 스트림 종료 뒤에 전송됩니다.
- `src/server.ts:9`: 헤더 스키마에 `propertyNames`가 없어 GHSA-389g-gv7q-r4x8 관련 정규화 변경과 `FSTSEC003` 경고는 해당하지 않습니다. 핸들러가 400\~599 밖 `statusCode` 오류를 던지면 응답 상태가 500으로 바뀝니다.
- `src/plugins/auth.ts:1`: `FastifyPluginAsync`가 참조하는 타입이 바뀌어 타입 검사 결과를 확인해야 합니다. `decorateRequest`와 `addHook('onRequest')`의 런타임 변경은 증거에 없습니다.

</details>

<details><summary>이 리포트 읽는 법</summary>

- **판정**: ✅ 안전은 수집한 근거에서 위험 신호를 찾지 못했다는 뜻이며 안전을 보증하지 않습니다. 🟡 검토 필요는 사람이 확인할 항목이 있다는 뜻, 🔴 위험은 그대로 올리면 문제가 될 근거가 있다는 뜻, ⚪ 판정 없음은 판정할 근거가 없다는 뜻입니다.
- **판정 규칙**: 결정론적 규칙(쓰는 export의 제거나 선언 변경, 쓰는 경로의 타입 entry 사라짐, 새로 생기거나 남는 취약점, deprecated)이 하한을 정합니다. 최종 판정은 이 하한보다 낮아지지 않습니다. 하한이 없으면 LLM 판정을 쓰고, 둘 다 없으면 판정 없음입니다. 배포물, 파일 diff, API, 사용처, 취약점 조회 중 하나라도 실패하면 안전 판정을 줄 수 없습니다.
- **근거 수집**: 수집됨은 조회가 성공했다는 뜻이지 문제가 없다는 뜻이 아닙니다. 일부만은 결과 일부가 빠졌다는 뜻입니다.
- **참조 지점**: git이 추적하는 JS, TS 파일에서 이 패키지를 가리키는 `import`, `export from`, `require()`, `import()` 문의 수입니다. 실제 실행 경로나 취약점 도달 가능성을 뜻하지 않습니다.
- **취약점**: OSV ID 단위로 셉니다. 해소는 이번 변경으로 벗어나는 것, 남음은 두 버전 모두 해당하는 것, 신규는 대상 버전에만 해당하는 것입니다.
- **이슈 후보**: 대상 버전이 언급된 upstream 이슈입니다. 그 버전의 결함으로 확인된 것이 아니고, closed가 해결을 뜻하지도 않습니다.
- **LLM 해석**: 수집한 근거를 LLM이 읽고 쓴 추정입니다. 링크와 코드 위치는 bumplens가 근거 ID로 직접 만듭니다.

</details>

<sub>bumplens, model: claude, package-lock.json, 5359fa8..88024ae, 분석 2026-11-27 10:57 UTC</sub>
