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
> **사람이 검토할 항목이 있는 변경이 있습니다.** 분석 1개.
>
> - `fastify` 5.12.4 → 5.12.8 (직접, patch), 🟡 검토 필요: 사용 중인 `FastifyPluginAsync` 선언 변경 외 1건 (결정론적 규칙). 보안 변화: 해소 2, 신규 0, 남음 0. 주요 변경: 에러 `statusCode` 400\~599 제한, HTTP/2 trailer 응답 예외 수정, `propertyNames` 헤더명 소문자화. 근거 수집: release 일부만.
>
> 판정 방식과 용어는 맨 아래 "이 리포트 읽는 법"에 있습니다.

### `fastify` 5.12.4 → 5.12.8

**판단**: 🟡 검토 필요. 타입 체크와 HTTP/2 trailer 응답 확인이 통과하면 병합해도 됩니다. `http2: true`와 `reply.trailer` 조합에 해당하는 미처리 예외 수정이 들어 있어 미룰 이유는 적습니다.

#### 올리기 전에 확인할 것

1. **HTTP/2 응답에서 `server-timing` trailer 수신 확인**: `src/server.ts:5`가 `http2: true`로 서버를 만들고 `src/server.ts:22`가 `reply.trailer('server-timing', ...)`를 호출합니다. trailer 전송 경로가 5.12.5(HTTP/2 예외 수정)와 5.12.8(스트림 종료 후 전송)에서 바뀌었으므로 trailer가 빠지거나 응답이 끊기면 이 라우트가 깨집니다. `node:http2`의 `http2.connect`로 해당 라우트를 호출해 본문과 `trailers` 이벤트의 `server-timing` 값을 확인하십시오. 근거: `src/server.ts:5`, `src/server.ts:22`, [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `test/http2/plain.test.js:69-82` (일부만 봄), `test/reply-trailers.test.js:5-14` (일부만 봄), [GHSA-4mh8-r7rc-xpvc](https://osv.dev/vulnerability/GHSA-4mh8-r7rc-xpvc)
2. **타입 체크(`tsc --noEmit`) 통과 확인**: `src/plugins/auth.ts:5`의 `FastifyPluginAsync`와 `src/server.ts:5`의 기본 export는 `FastifyInstance`를 거쳐 타입이 바뀐 것으로 집계됩니다. 발췌에 보이는 타입 변경(`addresses()` 반환형, shorthand 훅 `this`, `compile` 옵션)은 `src/plugins/auth.ts:6`\~`src/server.ts:27` 호출과 겹치지 않지만 타입 diff는 일부만 보입니다. 프로젝트의 타입 체크 명령(예: `tsc --noEmit`)을 실행해 오류가 없는지 확인하십시오. 근거: `src/plugins/auth.ts:5`, `src/server.ts:5`, `fastify: FastifyPluginAsync changed`, `fastify: default changed`, `types/instance.d.ts:131-135` (일부만 봄), `types/route.d.ts:47-52` (일부만 봄), `fastify.d.ts:98-102`
3. **400\~599 밖의 에러 `statusCode`를 쓰는지 검색**: `src/server.ts:9` 라우트 핸들러나 `src/plugins/auth.ts:7` 훅에서 던져지는 에러(외부 라이브러리 에러 포함)의 `statusCode` 또는 `status`가 400\~599 밖이면 이전과 다른 상태 코드(대개 500)로 응답합니다. 스캔은 throw되는 에러 객체를 보지 못합니다. 코드에서 `statusCode`와 `.status` 대입을 검색하고, 에러 경로 테스트를 실행해 기대 상태 코드가 유지되는지 확인하십시오. 근거: `lib/error-status.js:7-14`, `test/reply-error.test.js:246-262` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/plugins/auth.ts:7`, `src/server.ts:9`

#### 무엇이 바뀌었나

- **⚠️ 깨질 수 있는 변경**
  - 에러 응답: `statusCode`가 400\~599 밖이면 500으로 대체
  - `headers` 스키마: `propertyNames`의 `enum`/`const` 헤더명 소문자화 _(보이는 사용처에는 해당 없음)_
  - `reply.mediaType`: `reply.raw.setHeader`로 넣은 content-type도 반영
  - 타입: `addresses()` 반환형이 `Array<AddressInfo | string>`으로 확대 _(보이는 사용처에는 해당 없음)_
- **새 기능**
  - 신규 옵트인: `routerOptions.compile`, `onClose` 훅의 disposable 지원 _(보이는 사용처에는 해당 없음)_
- **버그 수정**
  - `http2: true`일 때: `reply.trailer` 응답의 미처리 예외 수정 _(우리 코드 해당: `src/server.ts:5`)_
  - 헤더 전송 후 에러: 에러 응답 대신 진행 중인 응답을 중단
  - 스트림 페이로드: trailer를 스트림이 실제로 끝난 뒤에 전송
  - 타입: route shorthand 훅의 `this` 복원, `logSerializers` 추가 _(우리 코드가 쓰는 API)_
  - 본문 처리: 커스텀 파서의 동기 throw 격리, 빈 본문 `QUERY` 오류 제거 _(보이는 사용처에는 해당 없음)_
- **내부 변경**
  - 의존성: `find-my-way` 범위 `^9.6.0`에서 `^9.10.0`으로 상향
  - 내부 성능 개선: 본문 문자열 디코딩, content-type 캐시, 검증 읽기 횟수

<details><summary><b>fastify</b> 5.12.4 → 5.12.8: 🟡 검토 필요, 쓰는 <code>FastifyPluginAsync</code> 선언 변경 외 1건</summary>

### 변경 상세 (5.12.4 → 5.12.8)

#### ⚠️ 깨질 수 있는 변경

- **에러 응답: `statusCode`가 400\~599 밖이면 500으로 대체**: 이전에는 `err.statusCode || err.status` 값이 400 이상이면 그대로 응답 상태로 써서 600 같은 값도 통과했습니다. 이제 `err.statusCode`가 400\~599일 때만 쓰고, 아니면 `err.status`가 400\~599인지 본 뒤 둘 다 아니면 500으로 응답합니다. `err.statusCode`가 범위 밖이고 `err.status`가 범위 안이면 이전 결과 대신 `err.status`가 쓰입니다. 응답 상태를 지정하지 않았거나 200인 채로 에러가 처리될 때 적용됩니다. _(동작 변경)_ 근거: `lib/error-status.js:7-14`, `test/reply-error.test.js:246-262` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **`headers` 스키마: `propertyNames`의 `enum`/`const` 헤더명 소문자화**: 이전에는 `headers` 스키마의 `propertyNames` 안에 있는 `enum`/`const` 문자열이 원래 대소문자 그대로 컴파일되어, Node.js가 소문자로 넘기는 헤더명과 일치하지 않았습니다. 이제 `propertyNames` 하위의 `enum`/`const` 문자열 값만 소문자로 바꿔 컴파일하므로 같은 요청의 검증 결과가 달라질 수 있습니다. 테스트 제목에 따르면 `propertyNames` 안에 `$ref`를 쓰면 정규화가 닿지 않아 새 경고 `FSTSEC003`이 발생합니다. _(버그 수정, 보이는 사용처에는 해당 없음)_ 근거: `lib/validation.js:71-82` (일부만 봄), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), `docs/Reference/Validation-and-Serialization.md:168-177` (일부만 봄), `test/schema-validation.test.js:1922-1933` (일부만 봄), `lib/warnings.js:8-12` (일부만 봄), [GHSA-389g-gv7q-r4x8](https://osv.dev/vulnerability/GHSA-389g-gv7q-r4x8), `src/server.ts:9`
- **`reply.mediaType`: `reply.raw.setHeader`로 넣은 content-type도 반영**: 이전에는 `reply.mediaType`이 Fastify 내부 reply 헤더 저장소의 `content-type`만 읽어서 `reply.raw.setHeader`로 직접 설정한 값은 반영되지 않았습니다. 이제 `this.getHeader('content-type')`으로 읽으므로 raw 응답에 설정한 `content-type`의 미디어 타입이 반환됩니다. raw 응답에 직접 헤더를 설정한 뒤 `reply.mediaType`을 읽는 경우에만 반환값이 달라집니다. _(버그 수정)_ 근거: `lib/reply.js:96-100` (일부만 봄), `test/reply-media-type.test.js:130-140` (일부만 봄), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6)
- **타입: `addresses()` 반환형이 `Array<AddressInfo | string>`으로 확대**: 이전에는 `addresses()`가 `AddressInfo[]`를 반환한다고 선언되어 있었고, 이제는 소켓 경로 문자열을 포함하는 `Array<AddressInfo | string>`입니다. 반환 요소에서 `.port`나 `.address`를 바로 읽던 TypeScript 코드는 타입을 좁히지 않으면 컴파일되지 않습니다. 런타임 동작 변화는 발췌에서 확인되지 않습니다. _(버그 수정, 보이는 사용처에는 해당 없음)_ 근거: `types/instance.d.ts:131-135` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/plugins/auth.ts:6`, `src/plugins/auth.ts:7`, `src/server.ts:7`, `src/server.ts:9`, `src/server.ts:27`

#### 새 기능

- **신규 옵트인: `routerOptions.compile`, `onClose` 훅의 disposable 지원**: `routerOptions.compile`(boolean)이 추가되어 `find-my-way`의 컴파일러 모드를 켤 수 있고, `addHook('onClose', ...)`에 `Symbol.asyncDispose` 또는 `Symbol.dispose`를 구현한 객체를 등록하면 서버 종료 시 해당 dispose 메서드가 호출됩니다. 둘 다 명시적으로 써야만 동작합니다. 초기 옵션 검증 스키마(생성 코드)도 바뀌었지만 발췌가 잘려 변경 내용은 보이지 않습니다. _(보이는 사용처에는 해당 없음)_ 근거: [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `fastify.d.ts:98-102`, `docs/Reference/Server.md:44-48` (일부만 봄), `docs/Reference/Hooks.md:481-490` (일부만 봄), `test/router-compile.test.js:1-14` (일부만 봄), `test/close-disposable.test.js:1-23` (일부만 봄), `lib/config-validator.js:4-5` (일부만 봄), `src/server.ts:5`, `src/plugins/auth.ts:7`

#### 버그 수정

- **`http2: true`일 때: `reply.trailer` 응답의 미처리 예외 수정**: 이전에는 HTTP/2 서버에서 trailer가 붙은 응답을 보낼 때 처리되지 않은 예외가 발생해 서비스 거부로 이어질 수 있었습니다. 5.12.5 릴리스 노트가 이 수정을 명시하고, 추가된 테스트는 HTTP/2 trailer 응답이 `transfer-encoding`을 쓰지 않는지 검증합니다. 구현 diff는 발췌에서 잘려 있어 세부는 확인하지 못했습니다. _(우리 코드 해당: `src/server.ts:5`)_ 근거: [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), `test/http2/plain.test.js:69-82` (일부만 봄), [GHSA-4mh8-r7rc-xpvc](https://osv.dev/vulnerability/GHSA-4mh8-r7rc-xpvc), `src/server.ts:5`, `src/server.ts:22`
- **헤더 전송 후 에러: 에러 응답 대신 진행 중인 응답을 중단**: 테스트 주석에 따르면 이전에는 헤더를 이미 보낸 스트리밍 응답에서 `handlerTimeout`이 만료되면 에러 응답을 다시 쓰려다 잡히지 않는 `ERR_HTTP_HEADERS_SENT`가 발생해 서버가 죽을 수 있었습니다(GHSA-3qgw-9275-xf8w). 이제 기본 에러 핸들러 경로에서 `reply.raw.headersSent` 또는 `reply.raw.destroyed`가 `true`이면 새 에러 응답을 쓰지 않고 진행 중인 응답을 중단합니다. hunk가 잘려 있어 중단 방식의 세부는 확인하지 못했습니다. 근거: `lib/error-handler.js:34-39` (일부만 봄), `test/handler-timeout.test.js:203-209` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/server.ts:5`
- **스트림 페이로드: trailer를 스트림이 실제로 끝난 뒤에 전송**: 5.12.8 릴리스 노트에 따르면 스트림을 응답 본문으로 보낼 때 trailer를 스트림이 실제로 종료된 뒤에 전송하도록 고쳤습니다. 이전에 언제 전송했는지는 노트와 발췌 diff에 나오지 않고, 관련 테스트 파일이 변경된 것만 확인됩니다. `reply.trailer`를 스트림 페이로드와 함께 쓸 때만 해당하며, trailer 함수 호출 시점에 의존하는 코드가 영향을 받는지는 근거로 확정할 수 없습니다. 근거: [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `test/reply-trailers.test.js:5-14` (일부만 봄), `src/server.ts:22`
- **타입: route shorthand 훅의 `this` 복원, `logSerializers` 추가**: route shorthand 옵션의 훅 타입 `RouteShorthandHook`이 원래 훅의 `this` 타입을 유지하도록 바뀌어, `function`으로 쓴 훅 안에서 `this`가 `FastifyInstance`로 추론됩니다. 릴리스 노트는 `RouteShorthandOptions`에 `logSerializers` 추가와 route 조회 메서드의 타입 제한(5.12.6)도 언급하지만 해당 diff는 발췌에 없습니다. `FastifyPluginAsync`와 기본 export가 `FastifyInstance`를 거쳐 바뀐 것으로 집계되므로, 좁혀진 타입에 걸리는 코드가 있는지는 타입 체크로만 확정됩니다. _(우리 코드가 쓰는 API)_ 근거: `types/route.d.ts:47-52` (일부만 봄), `test/types/route.tst.ts:59-71` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), `fastify: FastifyPluginAsync changed`, `fastify: default changed`
- **본문 처리: 커스텀 파서의 동기 throw 격리, 빈 본문 `QUERY` 오류 제거**: 5.12.8 릴리스 노트에 따르면 커스텀 content type 파서가 동기적으로 throw한 예외를 Fastify가 가두도록 수정했습니다(해당 diff는 발췌에 없음). 또 HTTP `QUERY` 요청의 본문이 비어 있을 때 내던 오류가 제거되어 `FST_ERR_ROUTE_MISSING_CONTENT`는 더 이상 발생하지 않고 v6까지 export만 유지됩니다. 각각 `addContentTypeParser`로 파서를 등록했거나 `QUERY` 라우트를 둔 경우에만 해당합니다. _(보이는 사용처에는 해당 없음)_ 근거: [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), `lib/handle-request.js:7-11` (일부만 봄), `lib/errors.js:461-465`, `docs/Reference/Routes.md:33-37` (일부만 봄), `src/plugins/auth.ts:6`, `src/plugins/auth.ts:7`, `src/server.ts:7`, `src/server.ts:9`, `src/server.ts:27`

#### 내부 변경

- **의존성: `find-my-way` 범위 `^9.6.0`에서 `^9.10.0`으로 상향**: 라우터 의존성 `find-my-way`의 요구 범위가 `^9.6.0`에서 `^9.10.0`으로 올라갔습니다. 내부적으로 `router.lookup`을 바인딩해 두던 방식이 호출 시점에 조회하는 래퍼로 바뀌었고, 주석은 `router.compile()`이 `router.lookup`을 교체하기 때문이라고 설명합니다. `find-my-way` 자체의 9.6에서 9.10 사이 변경 내용은 이 근거에 들어 있지 않습니다. 근거: `package.json dependencies.find-my-way`, `lib/route.js:113-120` (일부만 봄)
- **내부 성능 개선: 본문 문자열 디코딩, content-type 캐시, 검증 읽기 횟수**: 릴리스 노트에 따르면 문자열 본문을 청크마다가 아니라 한 번에 디코딩하며, 청크 경계에 걸친 멀티바이트 문자가 보존되는지 보는 테스트가 추가되었습니다. 파싱된 content-type 캐시는 LRU에서 FIFO로 바뀌었고, 커스텀 파서 조회 결과를 캐시하며, 파서 콜백은 `AsyncResource.bind()` 대신 `runInAsyncScope`로 요청의 async context를 유지합니다. 검증 시 요청 파트 중복 읽기 제거, 요청 child logger의 level 재설정 생략, 포트 정규식의 모듈 레벨 이동도 포함됩니다. 근거: [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `lib/content-type-parser.js:141-214` (일부만 봄), `lib/content-type.js:62-68` (일부만 봄), `lib/request.js:21-26` (일부만 봄), `test/content-parser.test.js:769-779` (일부만 봄), `test/content-type-parser-async-context.test.js:1-10` (일부만 봄), `test/internals/validation.test.js:11-20` (일부만 봄)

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
| 📦 변경 내용 | 설치 스크립트 추가나 변경 없음 (나머지는 LLM 해석 참고) | 파일 54개 변경 (추가 3, 삭제 0), 코드 14, 번들 1, 타입 3, 문서 11, 테스트 24, API `fastify` 58개 변경, package.json 1건, diff 발췌 59,973자 수집 (파일 44개), LLM에 diff 발췌 43개 전달 (일부만 38개), LLM 변경 요약 12개 |
| 🛡️ 알려진 이슈 | 없음 | OSV ID 2개 (상세 2개 조회), 해소 2, upstream 이슈 후보 4개 (확정 아님), 범위 안 릴리즈 노트 4개, release 일부만, deprecated 아님 |
| 🎯 우리 코드 | 🟡 쓰는 `FastifyPluginAsync` 선언 변경, 🟡 쓰는 `default` 선언 변경 | 참조 지점 2개 (파일 2개), 바뀐 선언을 쓰는 지점 2개 |

### 규칙으로 찾은 확인 항목

- 쓰는 export 2개의 타입 선언이 바뀌었습니다. 타입 검사를 실행하고, 바뀐 부분을 쓰는 코드의 동작을 확인하세요.
  - `FastifyPluginAsync` 선언은 같고 참조하는 타입(FastifyInstance, HTTPMethods, preSerializationAsyncHookHandler)이 바뀌었습니다: `FastifyInstance` (`…listeningOrigin: string; addresses(): AddressInfo[]; withTypeProvider<Provider extends FastifyTypeP…` → `…listeningOrigin: string; addresses(): Array<AddressInfo | string>; withTypeProvider<Provider extend…`). 쓰는 곳: `src/plugins/auth.ts:1`.
  - `default` 선언은 같고 참조하는 타입(FastifyInstance, fastify, fastify.FastifyRouterOptions)이 바뀌었습니다: `FastifyInstance` (`…listeningOrigin: string; addresses(): AddressInfo[]; withTypeProvider<Provider extends FastifyTypeP…` → `…listeningOrigin: string; addresses(): Array<AddressInfo | string>; withTypeProvider<Provider extend…`), `fastify` (`…'onMaxParamLength' | 'querystringParser'> & { defaultRoute?: (req: RawRequestDefaultExpression<RawS…` → `…'onMaxParamLength' | 'querystringParser'> & { compile?: boolean; defaultRoute?: (req: RawRequestDef…`), `fastify.FastifyRouterOptions` (`…'onMaxParamLength' | 'querystringParser'> & { defaultRoute?: (req: RawRequestDefaultExpression<RawS…` → `…'onMaxParamLength' | 'querystringParser'> & { compile?: boolean; defaultRoute?: (req: RawRequestDef…`). 쓰는 곳: `src/server.ts:1`.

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

- **공개 API 변화** (`fastify`)
  - ⚠️ `FastifyPluginAsync` 변경 (참조 타입: FastifyInstance, HTTPMethods, preSerializationAsyncHookHandler)
  - ⚠️ `default` 변경 (참조 타입: FastifyInstance, fastify, fastify.FastifyRouterOptions)
  - `AddContentTypeParser` 변경 (참조 타입: FastifyInstance)
  - `FastifyBodyParser` 변경 (참조 타입: FastifyInstance)
  - `FastifyContentTypeParser` 변경 (참조 타입: FastifyInstance)
  - `FastifyHttp2Options` 변경 (참조 타입: FastifyInstance, fastify.FastifyRouterOptions)
  - `FastifyHttp2SecureOptions` 변경 (참조 타입: FastifyInstance, fastify.FastifyRouterOptions)
  - `FastifyHttpOptions` 변경 (참조 타입: FastifyInstance, fastify.FastifyRouterOptions)
  - `FastifyHttpsOptions` 변경 (참조 타입: FastifyInstance, fastify.FastifyRouterOptions)
  - `FastifyInstance` 변경 \[addHook 변경, addresses 변경, findRoute 변경, hasRoute 변경\]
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
- 대상 버전 배포 후 26일
- **범위 안 릴리즈 노트**: [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [v5.12.7](https://github.com/fastify/fastify/releases/tag/v5.12.7), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **관련 이슈 후보**
  - [#​7231 Router-level errors (FST\_ERR\_MAX\_PARAM\_LENGTH, FST\_ERR\_BAD\_URL) bypass hooks, setErrorHandler and request logging](https://github.com/fastify/fastify/issues/7231) (open)
  - [#​7258 Using $ref in response work really strange/not at all](https://github.com/fastify/fastify/issues/7258) (open)
  - [#​7268 os.networkInterfaces() can throw and crash the process when listening on 0.0.0.0](https://github.com/fastify/fastify/issues/7268) (closed)
  - [#​7208 Explicit HEAD routes on \`/\` under a prefix ignore \`prefixTrailingSlash\`](https://github.com/fastify/fastify/issues/7208) (closed)
- diff 발췌 59,973자 수집, 생략 8개 파일, LLM에는 43개 파일 전달 (프롬프트 예산)

### LLM 해석

#### 알려진 이슈

- [#​7231 Router-level errors (FST\_ERR\_MAX\_PARAM\_LENGTH, FST\_ERR\_BAD\_URL) bypass hooks, setErrorHandler and request logging](https://github.com/fastify/fastify/issues/7231): 확정되지 않은 후보 이슈(open)입니다. 라우터 단계 오류(`FST_ERR_MAX_PARAM_LENGTH`, `FST_ERR_BAD_URL`)가 훅, `setErrorHandler`, 요청 로깅을 거치지 않는다는 보고이며, `src/plugins/auth.ts:7`의 `onRequest` 인증 훅과 `src/server.ts:5`의 `logger: true`가 이런 요청에서는 실행되지 않을 수 있습니다. 본문에 5.9.0\~5.12.6도 해당한다고 적혀 있어 현재 버전(5.12.4)에도 있던 동작으로 보이며, 본문이 잘려 있어 이 부분은 추정입니다.

#### 우리 코드 영향

- `src/server.ts:22`: HTTP/2에서 `reply.trailer`를 쓰는 응답입니다. 5.12.4에서는 미처리 예외(GHSA-4mh8-r7rc-xpvc) 대상이었고 이번 버전에서 수정됩니다. trailer 전송 경로가 두 번 바뀌었으므로 `server-timing` trailer가 그대로 전달되는지 확인이 필요하며, 페이로드가 스트림이면 전송 시점도 달라집니다.
- `src/server.ts:5`: `http2: true`가 trailer 예외 수정의 적용 조건입니다. `handlerTimeout`과 `routerOptions`는 넘기지 않으므로 `routerOptions.compile`은 해당하지 않습니다. 기본 export의 타입이 바뀐 것으로 집계되어 타입 체크 대상입니다.
- `src/plugins/auth.ts:5`: `FastifyPluginAsync`는 선언 문자열은 같지만 `FastifyInstance` 경유 타입이 바뀐 것으로 집계됩니다. 타입 체크로 확인하면 됩니다.
- `src/server.ts:9`: 최상위 `schema.headers`가 `type`, `properties`, `required`만 쓰고 `propertyNames`가 없어 헤더명 소문자화 변경은 해당하지 않습니다. 이 라우트에서 던진 에러의 `statusCode`가 400\~599 밖이면 500으로 응답합니다.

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

<sub>bumplens, model: claude, package-lock.json, 1f578da..c63c255, 분석 2026-11-29 04:10 UTC</sub>
