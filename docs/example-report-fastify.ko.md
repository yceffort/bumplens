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
> - `fastify` 5.12.4 → 5.12.8, 🟡 검토 필요: 사용 중인 `FastifyPluginAsync` 선언 변경 외 1건 (결정론적 규칙). 보안 변화: 해소 2, 신규 0, 남음 0. 주요 변경: 에러 statusCode 400-599 밖은 500, HTTP/2 trailer 크래시 수정, propertyNames 헤더명 소문자화.
>
> 판정 방식과 용어는 맨 아래 "이 리포트 읽는 법"에 있습니다.

| 패키지 | 버전 | 구분 | 주요 변경 | 판정 | 사유 | 근거 수집 |
|---|---|---|---|---|---|---|
| `fastify` | 5.12.4 → 5.12.8 | 직접, patch | 에러 statusCode 400-599 밖은 500, HTTP/2 trailer 크래시 수정, propertyNames 헤더명 소문자화 | 🟡 검토 필요 | 쓰는 `FastifyPluginAsync` 선언 변경 외 1건 | release 일부만 |

### `fastify` 5.12.4 → 5.12.8

**판단**: 🟡 검토 필요. HTTP/2 클라이언트로 `server-timing` trailer 응답이 정상인지와 `tsc` 타입체크 통과를 확인하면 병합해도 됩니다. 에러 `statusCode` 사용처도 함께 점검하십시오.

#### 올리기 전에 확인할 것

1. **HTTP/2에서 `reply.trailer()` 응답을 실제로 호출해 확인**: src/server.ts:5(`http2: true`)와 src/server.ts:22(`reply.trailer('server-timing', ...)`)가 GHSA-4mh8-r7rc-xpvc 수정 경로에 정확히 해당합니다. trailer 전송 방식이 바뀌었으므로 HTTP/2 클라이언트로 해당 라우트를 호출해 `server-timing` trailer가 도착하고 응답이 끊기지 않는지 확인하십시오(test/http2/plain.test.js처럼 `node:http2` 클라이언트 테스트). payload가 stream이면 trailer 전송 시점도 바뀝니다. 근거: `src/server.ts:5`, `src/server.ts:22`, `test/http2/plain.test.js:69-82` (일부만 봄), [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), [GHSA-4mh8-r7rc-xpvc](https://osv.dev/vulnerability/GHSA-4mh8-r7rc-xpvc)
2. **`tsc --noEmit`으로 타입 변경 영향 확인**: src/plugins/auth.ts:1의 `FastifyPluginAsync`와 src/server.ts:1의 기본 export가 참조하는 `FastifyInstance` 등의 타입이 바뀌었습니다(FastifyPluginAsync, default). `addresses()` 반환 타입 확대, 노트상 route lookup 메서드 타입 제한, shorthand hook의 `this` 타입이 들어갔으므로 프로젝트 타입체크를 돌려 새 에러가 없는지 확인하십시오. 근거: `fastify: FastifyPluginAsync changed`, `fastify: default changed`, `types/instance.d.ts:131-135` (일부만 봄), `types/route.d.ts:47-73`, [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), `src/plugins/auth.ts:1`, `src/server.ts:1`
3. **핸들러가 던지는 에러의 `statusCode` 범위 확인**: src/server.ts:9 핸들러 본문과 src/server.ts:7로 등록한 plugin의 에러 경로는 스캔에 보이지 않습니다. 600 이상이거나 400 미만인 `statusCode`를 가진 에러를 던지는 곳이 있으면 응답 코드가 500이나 `status` 값으로 바뀝니다. 소스에서 `statusCode`와 `status` 할당을 검색하고, 상태 코드를 단언하는 테스트를 돌려 확인하십시오. 근거: `lib/error-status.js:7-14`, `test/reply-error.test.js:246-262` (일부만 봄), `src/server.ts:7`, `src/server.ts:9`

#### 무엇이 바뀌었나

- **⚠️ 깨질 수 있는 변경**
  - 에러 `statusCode`: 400-599 밖이면 `status` 또는 500 사용
  - headers 스키마 `propertyNames`: `enum`/`const`를 소문자화 _(보이는 사용처에는 해당 없음)_
  - `reply.mediaType`: `raw.setHeader`로 넣은 content-type도 반영 _(보이는 사용처에는 해당 없음)_
  - `addresses()` 타입: 반환 요소에 소켓 경로 `string` 추가 _(보이는 사용처에는 해당 없음)_
- **새 기능**
  - `routerOptions.compile`: find-my-way compiler 모드 옵션 추가 _(보이는 사용처에는 해당 없음)_
  - `onClose` hook: dispose 메서드를 가진 객체 등록 가능 _(보이는 사용처에는 해당 없음)_
- **버그 수정**
  - `http2` 사용 시: trailer 응답을 transfer-encoding 없이 전송 _(우리 코드 해당: `src/server.ts:5`)_
  - 헤더 전송 후 에러: 새 응답 대신 진행 중 응답을 중단
  - stream payload: trailer를 스트림이 끝난 뒤 전송
  - `QUERY` 요청: 빈 body에 에러를 내지 않음 _(보이는 사용처에는 해당 없음)_
- **내부 변경**
  - `find-my-way`: 의존 범위 `^9.6.0`에서 `^9.10.0`으로
  - content-type 파서: FIFO 캐시와 async context 처리 변경

<details><summary><b>fastify</b> 5.12.4 → 5.12.8: 🟡 검토 필요, 쓰는 <code>FastifyPluginAsync</code> 선언 변경 외 1건</summary>

### 변경 상세 (5.12.4 → 5.12.8)

#### ⚠️ 깨질 수 있는 변경

- **에러 `statusCode`: 400-599 밖이면 `status` 또는 500 사용**: 이전에는 에러의 `statusCode || status` 값이 400 이상이면 그대로 응답 코드로 썼고, 400 미만이면 500을 썼습니다. 이제 `statusCode`가 400-599일 때만 쓰고, 아니면 400-599 범위의 `status`를, 둘 다 아니면 500을 씁니다. reply에 코드를 따로 지정하지 않은 채 에러로 응답할 때 적용됩니다. 600 이상 `statusCode`를 가진 에러와, 400 미만 `statusCode`에 유효한 `status`가 함께 있는 에러는 응답 코드가 달라집니다. _(동작 변경)_ 근거: `lib/error-status.js:7-14`, `test/reply-error.test.js:246-262` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **headers 스키마 `propertyNames`: `enum`/`const`를 소문자화**: 이전에는 headers 스키마를 소문자로 정규화할 때 `propertyNames` 안의 `enum`/`const` 값은 쓴 그대로 두었습니다. 그래서 `X-Foo`처럼 대소문자를 섞은 deny-list가 소문자로 들어오는 실제 헤더명과 맞지 않아 요청이 통과했습니다(GHSA-389g-gv7q-r4x8). 이제 그 값도 소문자로 바꾸므로 그런 헤더가 있는 요청은 거부됩니다. `propertyNames` 안에 `$ref`가 있으면 정규화가 닿지 않아 경고 `FSTSEC003`을 냅니다. _(버그 수정, 보이는 사용처에는 해당 없음, 근거에서 찾지 못한 이름: `Foo`)_ 근거: `lib/validation.js:71-82` (일부만 봄), `docs/Reference/Validation-and-Serialization.md:168-177` (일부만 봄), `test/schema-validation.test.js:1922-1933` (일부만 봄), `lib/warnings.js:8-12` (일부만 봄), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [GHSA-389g-gv7q-r4x8](https://osv.dev/vulnerability/GHSA-389g-gv7q-r4x8), `src/server.ts:9`
- **`reply.mediaType`: `raw.setHeader`로 넣은 content-type도 반영**: 이전에는 `reply.mediaType`이 Fastify 내부 헤더 저장소의 `content-type`만 읽어, `reply.raw.setHeader`로 지정한 값은 반영하지 않았습니다. 이제 `reply.getHeader('content-type')`로 읽어 raw 응답 헤더에 있는 값도 돌려줍니다. raw 응답에 직접 content-type을 넣은 뒤 `reply.mediaType`을 읽는 코드는 다른 값을 받습니다. _(버그 수정, 보이는 사용처에는 해당 없음)_ 근거: `lib/reply.js:96-100` (일부만 봄), `test/reply-media-type.test.js:130-140` (일부만 봄), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), `src/plugins/auth.ts:8`, `src/server.ts:22`
- **`addresses()` 타입: 반환 요소에 소켓 경로 `string` 추가**: `FastifyInstance.addresses()`의 반환 타입이 `AddressInfo[]`에서 `Array<AddressInfo | string>`으로 바뀌었습니다. 노트에 따르면 socket 경로 문자열을 반영한 것입니다. 요소를 좁히지 않고 `.port`나 `.address`를 읽던 TypeScript 코드는 타입 에러가 납니다. _(버그 수정, 보이는 사용처에는 해당 없음)_ 근거: `types/instance.d.ts:131-135` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/server.ts:1`, `src/server.ts:27`

#### 새 기능

- **`routerOptions.compile`: find-my-way compiler 모드 옵션 추가**: `routerOptions.compile` 옵션이 추가되어, 켜면 find-my-way의 compiler 모드를 씁니다. 이를 위해 내부 `routing`이 `router.lookup`을 bind해 두지 않고 호출 시마다 `router.lookup`을 부르도록 바뀌었습니다. 옵션을 넘기지 않는 경우의 처리는 잘린 diff에 보이지 않습니다. _(보이는 사용처에는 해당 없음)_ 근거: `lib/route.js:113-120` (일부만 봄), `fastify.d.ts:98-102`, `docs/Reference/Server.md:44-48` (일부만 봄), `test/router-compile.test.js:1-14` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/server.ts:5`
- **`onClose` hook: dispose 메서드를 가진 객체 등록 가능**: `addHook('onClose', ...)`에 함수 대신 `Symbol.asyncDispose` 또는 `Symbol.dispose`를 구현한 객체를 넘길 수 있게 되었고, 서버를 닫을 때 해당 메서드를 호출합니다. 새 opt-in 형식입니다. _(보이는 사용처에는 해당 없음)_ 근거: `docs/Reference/Hooks.md:481-490` (일부만 봄), `test/close-disposable.test.js:1-23` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/plugins/auth.ts:7`

#### 버그 수정

- **`http2` 사용 시: trailer 응답을 transfer-encoding 없이 전송**: GHSA-4mh8-r7rc-xpvc에 따르면 이전에는 HTTP/2에서 trailer가 있는 응답이 처리되지 않은 예외를 일으켜 프로세스를 죽일 수 있었습니다. 이제 HTTP/2 응답의 trailer는 `transfer-encoding` 없이 전송되며 테스트(test/http2/plain.test.js)가 이를 확인합니다. `http2: true`에서 `reply.trailer()`를 쓸 때 해당하고, 수정 코드 자체는 잘린 diff에 보이지 않습니다. _(우리 코드 해당: `src/server.ts:5`)_ 근거: `test/http2/plain.test.js:69-82` (일부만 봄), [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [GHSA-4mh8-r7rc-xpvc](https://osv.dev/vulnerability/GHSA-4mh8-r7rc-xpvc), `src/server.ts:5`, `src/server.ts:22`
- **헤더 전송 후 에러: 새 응답 대신 진행 중 응답을 중단**: 이전에는 응답 헤더가 이미 전송된 뒤(예: `handlerTimeout`이 만료된 스트리밍 응답) 에러가 나면 새 에러 응답을 쓰려다 잡히지 않은 `ERR_HTTP_HEADERS_SENT`로 서버가 죽을 수 있었습니다. 이제 기본 에러 처리 경로에서 `reply.raw.headersSent`나 `destroyed`가 참이면 새 응답을 쓰지 않고 진행 중인 응답을 중단합니다. 보이는 hunk는 3개 중 1개입니다. 근거: `lib/error-handler.js:34-39` (일부만 봄), `test/handler-timeout.test.js:203-209` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **stream payload: trailer를 스트림이 끝난 뒤 전송**: 릴리스 노트에 따르면 stream payload에 trailer를 붙일 때 이제 스트림이 실제로 끝난 뒤에 trailer를 보냅니다. 보이는 diff에는 해당 코드가 없고 테스트 helper(test/reply-trailers.test.js)만 있어, 이전 전송 시점이 정확히 어땠는지는 자료로 확인되지 않습니다. `reply.trailer()`와 stream 응답을 함께 쓸 때만 해당합니다. 근거: [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `test/reply-trailers.test.js:5-14` (일부만 봄), `src/server.ts:22`
- **`QUERY` 요청: 빈 body에 에러를 내지 않음**: 이전에는 `QUERY` 메서드 요청의 body가 비어 있으면 `FST_ERR_ROUTE_MISSING_CONTENT` 에러가 났습니다. 이제 이 에러를 던지지 않으며, 에러 코드는 v6까지 export만 유지합니다. `QUERY` 라우트를 쓸 때만 해당합니다. _(보이는 사용처에는 해당 없음)_ 근거: `lib/handle-request.js:7-11` (일부만 봄), `lib/errors.js:461-465`, `docs/Reference/Routes.md:33-37` (일부만 봄), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), `src/server.ts:9`

#### 내부 변경

- **`find-my-way`: 의존 범위 `^9.6.0`에서 `^9.10.0`으로**: `dependencies`의 `find-my-way` 범위가 `^9.6.0`에서 `^9.10.0`으로 올라가, 설치되는 router가 9.10.0 이상이 됩니다. `routerOptions.compile` 지원과 관련된 상향으로 추정합니다. 모든 사용자에게 같게 적용됩니다. 근거: `package.json dependencies.find-my-way`, `test/router-compile.test.js:1-14` (일부만 봄)
- **content-type 파서: FIFO 캐시와 async context 처리 변경**: content-type 캐시가 LRU에서 FIFO로 바뀌고, 사용자 정의 parser의 media type 매칭 결과도 캐시에 넣습니다. parser 콜백은 `AsyncResource.bind()` 대신 `runInAsyncScope`로 요청의 async context를 유지하고, 노트에 따르면 문자열 body를 chunk마다가 아니라 한 번에 decode합니다. 결과가 같도록 의도된 성능 변경입니다. 근거: `lib/content-type-parser.js:141-214` (일부만 봄), `lib/content-type.js:62-68` (일부만 봄), `test/content-type-parser-async-context.test.js:1-10` (일부만 봄), `test/content-parser.test.js:769-779` (일부만 봄), [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6)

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
| 📦 변경 내용 | 설치 스크립트 추가나 변경 없음 (나머지는 LLM 해석 참고) | 파일 54개 변경 (추가 3, 삭제 0), 코드 14, 번들 1, 타입 3, 문서 11, 테스트 24, API `fastify` both 조건 58개 변경, package.json 1건, diff 발췌 59,973자 수집 (파일 44개), LLM에 diff 발췌 43개 전달 (일부만 38개), LLM 변경 요약 12개 |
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

- [#​7268 os.networkInterfaces() can throw and crash the process when listening on 0.0.0.0](https://github.com/fastify/fastify/issues/7268): 열린 이슈 후보로, `0.0.0.0`에 바인딩하면 `os.networkInterfaces()` 예외로 프로세스가 죽을 수 있다는 내용입니다. src/server.ts:27은 `host` 없이 `port`만 넘기므로, 배포 설정에서 wildcard 주소로 바꾸는 경우에만 같은 조건이 됩니다.
- [#​7231 Router-level errors (FST\_ERR\_MAX\_PARAM\_LENGTH, FST\_ERR\_BAD\_URL) bypass hooks, setErrorHandler and request logging](https://github.com/fastify/fastify/issues/7231): 열린 이슈 후보로, router 단계 에러(`FST_ERR_MAX_PARAM_LENGTH`, `FST_ERR_BAD_URL`)가 hook, `setErrorHandler`, 요청 로그를 건너뛴다는 주장입니다. 본문상 이전 버전부터 있던 동작이라 이번 업그레이드로 생긴 것은 아니며, 사실이라면 그런 요청에는 src/plugins/auth.ts:7의 `onRequest` hook과 `logger: true` 요청 로그가 돌지 않습니다.

#### 우리 코드 영향

- `src/server.ts:22`: `reply.trailer()`가 GHSA-4mh8-r7rc-xpvc 수정 대상이라 HTTP/2 trailer 전송 방식이 바뀝니다. payload가 stream이면 trailer 전송 시점도 달라집니다.
- `src/server.ts:5`: `http2: true`라서 HTTP/2 trailer 수정 경로에 들어갑니다. `routerOptions`는 넘기지 않아 `compile` 옵션과는 무관합니다.
- `src/server.ts:9`: headers 스키마가 `type`, `properties`, `required`만 써서 `propertyNames` 변경(GHSA-389g-gv7q-r4x8)에는 해당하지 않습니다. 핸들러가 던지는 에러의 응답 코드는 새 400-599 규칙을 따릅니다.
- `src/plugins/auth.ts:1`: `FastifyPluginAsync`가 바뀐 `FastifyInstance` 타입을 참조하므로 타입체크 결과가 달라질 수 있습니다.

</details>

<details><summary>이 리포트 읽는 법</summary>

- **판정**: ✅ 안전은 수집한 근거에서 위험 신호를 찾지 못했다는 뜻이며 안전을 보증하지 않습니다. 🟡 검토 필요는 사람이 확인할 항목이 있다는 뜻, 🔴 위험은 그대로 올리면 문제가 될 근거가 있다는 뜻, ⚪ 판정 없음은 판정할 근거가 없다는 뜻입니다.
- **판정 규칙**: 결정론적 규칙(쓰는 export의 제거나 선언 변경, 쓰는 경로의 타입 entry 사라짐, 새로 생기거나 남는 취약점, deprecated, 설치할 때 실행되는 스크립트의 추가나 변경, repository 변경)이 하한을 정합니다. 최종 판정은 이 하한보다 낮아지지 않습니다. 하한이 없으면 LLM 판정을 쓰고, 둘 다 없으면 판정 없음입니다. 배포물, 파일 diff, API, 사용처, 취약점 조회 중 하나라도 실패하면 안전 판정을 줄 수 없습니다.
- **근거 수집**: 수집됨은 조회가 성공했다는 뜻이지 문제가 없다는 뜻이 아닙니다. 일부만은 결과 일부가 빠졌다는 뜻입니다.
- **참조 지점**: git이 추적하는 JS, TS 파일에서 이 패키지를 가리키는 `import`, `export from`, `require()`, `import()` 문의 수입니다. 실제 실행 경로나 취약점 도달 가능성을 뜻하지 않습니다.
- **취약점**: OSV ID 단위로 셉니다. 해소는 이번 변경으로 벗어나는 것, 남음은 두 버전 모두 해당하는 것, 신규는 대상 버전에만 해당하는 것입니다.
- **이슈 후보**: 대상 버전이 언급된 upstream 이슈입니다. 그 버전의 결함으로 확인된 것이 아니고, closed가 해결을 뜻하지도 않습니다.
- **LLM 해석**: 수집한 근거를 LLM이 읽고 쓴 추정입니다. 링크와 코드 위치는 bumplens가 근거 ID로 직접 만듭니다.

</details>

<sub>bumplens, model: claude, package-lock.json, 5359fa8..88024ae, 분석 2026-11-27 15:23 UTC</sub>
