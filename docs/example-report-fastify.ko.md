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
> - `fastify` 5.12.4 → 5.12.8, 🟡 검토 필요: 사용 중인 `FastifyPluginAsync` 선언 변경 외 1건 (결정론적 규칙). 보안 변화: 해소 2, 신규 0, 남음 0. 주요 변경: HTTP/2 트레일러 예외 수정, 헤더 propertyNames enum 소문자화, 에러 코드 400\~599 제한.
>
> 판정 방식과 용어는 맨 아래 "이 리포트 읽는 법"에 있습니다.

| 패키지 | 버전 | 구분 | 주요 변경 | 판정 | 사유 | 근거 수집 |
|---|---|---|---|---|---|---|
| `fastify` | 5.12.4 → 5.12.8 | 직접, patch | HTTP/2 트레일러 예외 수정, 헤더 propertyNames enum 소문자화, 에러 코드 400\~599 제한 | 🟡 검토 필요 | 쓰는 `FastifyPluginAsync` 선언 변경 외 1건 | release 일부만 |

### `fastify` 5.12.4 → 5.12.8

**판단**: 🟡 검토 필요. HTTP/2 경로에서 `server-timing` 트레일러가 정상 수신되고, `tsc --noEmit`이 통과하며, 우리 에러의 상태 코드가 400\~599 범위임을 확인한 뒤 병합하면 됩니다.

#### 올리기 전에 확인할 것

1. **HTTP/2에서 `server-timing` 트레일러 수신 확인**: src/server.ts:5의 `http2: true` 서버에서 src/server.ts:22가 트레일러를 보냅니다. 트레일러 응답 처리 방식이 바뀌어(`transfer-encoding` 미사용, 스트림이면 종료 후 전송) 클라이언트나 프록시가 트레일러를 기대와 다르게 받을 수 있습니다. test/http2/plain.test.js처럼 `node:http2` 클라이언트로 해당 라우트를 호출해 `trailers` 이벤트에 `server-timing`이 오고 서버가 살아 있는지 확인하십시오. 근거: `src/server.ts:5`, `src/server.ts:22`, `test/http2/plain.test.js:69-82` (일부만 봄), [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), [GHSA-4mh8-r7rc-xpvc](https://osv.dev/vulnerability/GHSA-4mh8-r7rc-xpvc)
2. **우리 에러의 `statusCode`, `status`가 400\~599인지 확인**: src/server.ts:9 라우트 핸들러를 비롯해 우리 코드가 던지는 에러에 600 이상의 `statusCode`가 있으면 이제 500으로 응답됩니다. `statusCode`가 범위 밖이고 `status`가 범위 안이면 `status`가 쓰입니다. 스캔은 핸들러 본문의 throw를 보지 못하므로, 저장소에서 `statusCode`와 `status` 대입을 검색해 값을 확인하십시오. 근거: `src/server.ts:9`, `lib/error-status.js:7-14`, `test/reply-error.test.js:246-262` (일부만 봄)
3. **`tsc --noEmit`으로 타입 변경 영향 확인**: src/plugins/auth.ts:1이 쓰는 `FastifyPluginAsync`(FastifyPluginAsync)와 src/server.ts:1가 쓰는 기본 export(default)가 `FastifyInstance` 등 참조 타입 변경으로 바뀐 것으로 표시됐습니다. 타입 diff는 일부만 보입니다(types/instance.d.ts). 우리 호출에 `addresses()`는 없지만 플러그인 인자 `app`의 타입이 달라졌으므로, `tsc --noEmit`(또는 프로젝트의 타입 검사 명령)이 통과하는지 확인하십시오. 근거: `fastify: FastifyPluginAsync changed`, `fastify: default changed`, `src/plugins/auth.ts:1`, `src/server.ts:1`, `types/instance.d.ts:131-135` (일부만 봄)

#### 무엇이 바뀌었나

- **⚠️ 깨질 수 있는 변경**
  - 헤더 스키마: `propertyNames`의 `enum`/`const` 값을 이제 소문자화 _(보이는 사용처에는 해당 없음)_
  - 에러 상태 코드: 400\~599 밖의 값은 이제 500으로 대체
  - 타입: `addresses()` 반환 타입에 문자열(소켓 경로)이 추가됨 _(우리 코드가 쓰는 API)_
- **새 기능**
  - `routerOptions.compile`: find-my-way 컴파일 모드를 켜는 새 옵션 _(보이는 사용처에는 해당 없음)_
- **버그 수정**
  - `http2: true` 트레일러 응답: 처리 안 된 예외 수정, `transfer-encoding` 미사용 _(우리 코드 해당: `src/server.ts:5`)_
  - 헤더 전송 후 에러: 새 에러 응답 대신 진행 중인 응답을 중단
  - 스트림 응답 트레일러: 스트림이 실제로 끝난 뒤 전송
  - 커스텀 콘텐츠 타입 파서: 동기적으로 던진 예외를 이제 가둠 _(보이는 사용처에는 해당 없음)_
  - `reply.mediaType`: 이제 원본 응답에 설정된 `content-type`도 반영 _(보이는 사용처에는 해당 없음)_
  - `QUERY` 요청: 본문이 비어도 더 이상 에러를 내지 않음 _(보이는 사용처에는 해당 없음)_
- **내부 변경**
  - `find-my-way` 의존 범위: `^9.6.0`에서 `^9.10.0`으로 상향
  - 본문 파싱과 검증 내부: content-type 캐시 FIFO화, 중복 읽기 제거

<details><summary><b>fastify</b> 5.12.4 → 5.12.8: 🟡 검토 필요, 쓰는 <code>FastifyPluginAsync</code> 선언 변경 외 1건</summary>

### 변경 상세 (5.12.4 → 5.12.8)

#### ⚠️ 깨질 수 있는 변경

- **헤더 스키마: `propertyNames`의 `enum`/`const` 값을 이제 소문자화**: 이전에는 `schema.headers`의 `propertyNames` 안 `enum`/`const` 값이 대소문자 그대로 남았습니다. 그래서 정식 표기(예: `X-Api-Key`)로 쓴 거부 목록이 소문자인 실제 헤더 이름과 맞지 않았습니다(GHSA-389g-gv7q-r4x8). 이제 `propertyNames` 하위 스키마 안의 문자열 값만 소문자로 바꾸므로, 그동안 통과하던 요청이 거부될 수 있습니다. `propertyNames`에 `$ref`를 쓰면 정규화가 닿지 않는다는 `FSTSEC003` 경고가 나옵니다. lib/validation.js는 12개 hunk 중 1개만 보입니다. _(동작 변경, 보이는 사용처에는 해당 없음)_ 근거: `lib/validation.js:71-82` (일부만 봄), `docs/Reference/Validation-and-Serialization.md:168-177` (일부만 봄), `test/schema-validation.test.js:1922-1933` (일부만 봄), `lib/warnings.js:8-12` (일부만 봄), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [GHSA-389g-gv7q-r4x8](https://osv.dev/vulnerability/GHSA-389g-gv7q-r4x8), `src/server.ts:9`
- **에러 상태 코드: 400\~599 밖의 값은 이제 500으로 대체**: 이전에는 에러의 `statusCode`(없으면 `status`)가 400 이상이면 그대로 써서 600 같은 값도 응답 코드가 됐습니다. 이제 `statusCode`, 그다음 `status` 순으로 400\~599 안의 값만 쓰고, 둘 다 범위 밖이면 500을 씁니다. 따라서 `statusCode`가 범위 밖이고 `status`가 범위 안이면 `status`가 쓰입니다. 응답 코드가 아직 정해지지 않았거나 200인 상태에서 에러를 처리할 때 적용됩니다. _(동작 변경)_ 근거: `lib/error-status.js:7-14`, `test/reply-error.test.js:246-262` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **타입: `addresses()` 반환 타입에 문자열(소켓 경로)이 추가됨**: `FastifyInstance.addresses()`의 반환 타입이 `AddressInfo[]`에서 `Array<AddressInfo | string>`으로 바뀌었습니다. 결과를 바로 `AddressInfo`로 쓰던 TypeScript 코드는 타입 검사에서 실패할 수 있습니다. 라우트 단축 메서드 훅의 `this` 타입이 복원됐고 `RouteShorthandOptions`에 `logSerializers`가 추가됐습니다(types/route.d.ts). FastifyPluginAsync, default은 선언 문자열은 같고 참조 타입 변경으로 바뀐 것으로 표시됐으며, types/instance.d.ts는 4개 hunk 중 1개만 보입니다. _(동작 변경, 우리 코드가 쓰는 API)_ 근거: `types/instance.d.ts:131-135` (일부만 봄), `types/route.d.ts:47-73`, `test/types/route.tst.ts:59-71` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `fastify: FastifyPluginAsync changed`, `fastify: default changed`, `src/plugins/auth.ts:1`, `src/server.ts:1`

#### 새 기능

- **`routerOptions.compile`: find-my-way 컴파일 모드를 켜는 새 옵션**: `routerOptions.compile`(boolean)을 주면 find-my-way의 컴파일 모드를 씁니다(fastify.d.ts 타입, test/router-compile.test.js 테스트). 이를 위해 라우팅 함수가 `router.lookup.bind(router)`에서, 호출할 때마다 `router.lookup`을 찾는 화살표 함수로 바뀌었습니다. 이 부분은 옵션과 상관없이 모든 사용자에게 적용됩니다(lib/route.js). 기본값은 보여진 diff에서 확인하지 못했습니다. _(보이는 사용처에는 해당 없음)_ 근거: `fastify.d.ts:98-102`, `lib/route.js:113-120` (일부만 봄), `test/router-compile.test.js:1-14` (일부만 봄), `docs/Reference/Server.md:44-48` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/server.ts:5`

#### 버그 수정

- **`http2: true` 트레일러 응답: 처리 안 된 예외 수정, `transfer-encoding` 미사용**: 이전에는 `http2: true` 서버에서 `reply.trailer()`를 쓴 응답이 처리되지 않은 예외를 일으킬 수 있었습니다(GHSA-4mh8-r7rc-xpvc). v5.12.5은 5.12.5에서 이를 고쳤다고 명시합니다. 추가된 테스트(test/http2/plain.test.js)는 HTTP/2 트레일러 응답이 `transfer-encoding`을 쓰지 않는지 검증합니다. 수정 코드 자체는 보여진 diff 구간에 없어 구현 세부는 확인하지 못했습니다. _(우리 코드 해당: `src/server.ts:5`)_ 근거: [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), `test/http2/plain.test.js:69-82` (일부만 봄), [GHSA-4mh8-r7rc-xpvc](https://osv.dev/vulnerability/GHSA-4mh8-r7rc-xpvc), `src/server.ts:5`, `src/server.ts:22`
- **헤더 전송 후 에러: 새 에러 응답 대신 진행 중인 응답을 중단**: v5.12.8의 보안 수정과 회귀 테스트(test/handler-timeout.test.js)에 따른 변경입니다. 이전에는 헤더를 이미 보낸 스트리밍 응답에서 `handlerTimeout`이 만료되면, 에러 응답을 쓰려다 잡히지 않은 `ERR_HTTP_HEADERS_SENT`로 서버가 죽을 수 있었습니다. 이제 기본 에러 처리 경로에서 `reply.raw.headersSent` 또는 `reply.raw.destroyed`가 참이면 새 응답을 쓰지 않고 진행 중인 응답을 중단합니다. lib/error-handler.js hunk가 잘려 중단 방식의 세부는 보이지 않습니다. 근거: `lib/error-handler.js:34-39` (일부만 봄), `test/handler-timeout.test.js:203-209` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **스트림 응답 트레일러: 스트림이 실제로 끝난 뒤 전송**: v5.12.8는 스트림 페이로드의 트레일러를 스트림이 실제로 끝난 뒤 보내도록 고쳤다고 적고 있습니다. 이전 동작(끝나기 전에 전송될 수 있었음)은 노트 제목으로만 알 수 있습니다. test/reply-trailers.test.js는 테스트 헬퍼 부분만 보여 구현은 확인하지 못했습니다. `reply.trailer()`와 스트림 응답을 함께 쓸 때만 해당합니다. 근거: [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `test/reply-trailers.test.js:5-14` (일부만 봄), `src/server.ts:22`
- **커스텀 콘텐츠 타입 파서: 동기적으로 던진 예외를 이제 가둠**: v5.12.8는 커스텀 콘텐츠 타입 파서가 동기적으로 던진 예외를 가두도록 고쳤다고 적고 있습니다. 보여진 lib/content-type-parser.js 구간(7개 hunk 중 2개)에는 이 처리 코드가 없습니다. 그래서 이전에 어떻게 실패했고 이제 어떤 응답이 나가는지는 노트로만 알 수 있습니다. `addContentTypeParser`로 등록한 파서에만 해당합니다. _(보이는 사용처에는 해당 없음)_ 근거: [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `lib/content-type-parser.js:141-214` (일부만 봄), `src/plugins/auth.ts:1`, `src/server.ts:1`
- **`reply.mediaType`: 이제 원본 응답에 설정된 `content-type`도 반영**: 이전에는 Fastify 내부 헤더 저장소(`kReplyHeaders`)의 `content-type`만 읽었습니다. 그래서 `reply.raw.setHeader()`로 설정한 값이 반영되지 않았습니다. 이제 `this.getHeader('content-type')`로 읽으며, test/reply-media-type.test.js 테스트는 `reply.raw.setHeader()`로 설정한 값이 `reply.mediaType`에 나타나는지 검증합니다. `reply.mediaType`을 읽는 코드에만 해당합니다. _(보이는 사용처에는 해당 없음)_ 근거: `lib/reply.js:96-100` (일부만 봄), `test/reply-media-type.test.js:130-140` (일부만 봄), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), `src/plugins/auth.ts:7`, `src/plugins/auth.ts:8`, `src/server.ts:22`
- **`QUERY` 요청: 본문이 비어도 더 이상 에러를 내지 않음**: v5.12.6에 따르면 이전에는 `QUERY` 메서드 요청의 본문이 비어 있으면 에러가 났습니다. 이제 `FST_ERR_ROUTE_MISSING_CONTENT`를 던지지 않으며, 이 에러 코드는 v6까지 export로만 남습니다(lib/errors.js). `QUERY` 라우트에만 해당합니다. _(보이는 사용처에는 해당 없음)_ 근거: `lib/handle-request.js:7-11` (일부만 봄), `lib/errors.js:461-465`, [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), `src/server.ts:9`

#### 내부 변경

- **`find-my-way` 의존 범위: `^9.6.0`에서 `^9.10.0`으로 상향**: 라우터 의존성의 하한이 올라가 설치 시 9.10.0 이상이 쓰입니다. 모든 라우트 매칭에 쓰이는 패키지지만, 그 버전 사이의 변경 내용은 증거에 없습니다. 새 `routerOptions.compile` 옵션 때문에 올린 것으로 보이나 이는 추정입니다. 근거: `package.json dependencies.find-my-way`
- **본문 파싱과 검증 내부: content-type 캐시 FIFO화, 중복 읽기 제거**: 파싱된 content-type 캐시가 LRU에서 FIFO로 바뀌었습니다(lib/content-type.js). 파서 완료 콜백은 `AsyncResource.bind()` 대신 `runInAsyncScope()`로 요청의 비동기 컨텍스트를 이어 갑니다(lib/content-type-parser.js, test/content-type-parser-async-context.test.js). 문자열 본문은 청크마다가 아니라 한 번에 디코딩하고(v5.12.6, test/content-parser.test.js), 검증 때 요청의 각 부분을 한 번만 읽습니다(v5.12.5, test/internals/validation.test.js). 모든 사용자에게 같은 성능 변경입니다. 근거: `lib/content-type.js:62-68` (일부만 봄), `lib/content-type-parser.js:141-214` (일부만 봄), `test/content-type-parser-async-context.test.js:1-10` (일부만 봄), `test/content-parser.test.js:769-779` (일부만 봄), `test/internals/validation.test.js:11-20` (일부만 봄), [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6)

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
- 대상 버전 배포 후 24일
- **범위 안 릴리즈 노트**: [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [v5.12.7](https://github.com/fastify/fastify/releases/tag/v5.12.7), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **관련 이슈 후보**
  - [#​7268 os.networkInterfaces() can throw and crash the process when listening on 0.0.0.0](https://github.com/fastify/fastify/issues/7268) (open)
  - [#​7231 Router-level errors (FST\_ERR\_MAX\_PARAM\_LENGTH, FST\_ERR\_BAD\_URL) bypass hooks, setErrorHandler and request logging](https://github.com/fastify/fastify/issues/7231) (open)
  - [#​7258 Using $ref in response work really strange/not at all](https://github.com/fastify/fastify/issues/7258) (open)
  - [#​7208 Explicit HEAD routes on \`/\` under a prefix ignore \`prefixTrailingSlash\`](https://github.com/fastify/fastify/issues/7208) (closed)
- diff 발췌 59,973자 수집, 생략 8개 파일, LLM에는 43개 파일 전달 (프롬프트 예산)

### LLM 해석

#### 알려진 이슈

- [#​7268 os.networkInterfaces() can throw and crash the process when listening on 0.0.0.0](https://github.com/fastify/fastify/issues/7268): `0.0.0.0`에 바인딩할 때 주소 로깅 중 `os.networkInterfaces()` 예외로 프로세스가 죽을 수 있다는 미해결 보고입니다(후보이며 확인된 결함 아님). src/server.ts:27은 `port`만 넘기므로, 배포 환경에서 `0.0.0.0`로 바인딩하는 경우에만 해당될 수 있습니다.
- [#​7231 Router-level errors (FST\_ERR\_MAX\_PARAM\_LENGTH, FST\_ERR\_BAD\_URL) bypass hooks, setErrorHandler and request logging](https://github.com/fastify/fastify/issues/7231): 라우터 단계 에러(`FST_ERR_MAX_PARAM_LENGTH`, `FST_ERR_BAD_URL`)가 훅, `setErrorHandler`, 요청 로그를 거치지 않는다는 미해결 보고입니다. src/server.ts:9의 `:id` 라우트와 src/server.ts:5의 `logger: true`에서 이런 요청이 로그에 남지 않을 수 있습니다. 다만 본문상 5.9.0부터 5.12.6에도 있던 문제라 이번 업그레이드로 새로 생긴 것은 아닙니다.

#### 우리 코드 영향

- `src/server.ts:22`: GHSA-4mh8-r7rc-xpvc의 HTTP/2 트레일러 예외가 수정된 경로입니다. 트레일러 전송 방식이 바뀌었고, 이 라우트가 스트림을 반환한다면 트레일러가 스트림 종료 후 나갑니다.
- `src/server.ts:5`: `http2: true`이므로 GHSA-4mh8-r7rc-xpvc 수정과 test/http2/plain.test.js의 `transfer-encoding` 변경 조건에 해당합니다. `routerOptions`를 넘기지 않아 새 `compile` 옵션과는 무관합니다.
- `src/server.ts:9`: `schema.headers`에 `type`, `properties`, `required`만 있고 `propertyNames`가 없어 GHSA-389g-gv7q-r4x8 변경은 해당하지 않습니다. 핸들러가 범위 밖 `statusCode`를 가진 에러를 던지면 이제 500으로 응답됩니다.
- `src/plugins/auth.ts:1`: `FastifyPluginAsync`가 참조 타입 변경으로 바뀐 것으로 표시돼(FastifyPluginAsync) 플러그인 인자 `app`의 타입 검사 결과가 달라질 수 있습니다.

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

<sub>bumplens, model: claude, package-lock.json, 5359fa8..88024ae, 분석 2026-11-27 08:50 UTC</sub>
