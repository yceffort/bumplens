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
> - `fastify` 5.12.4 → 5.12.8, 🟡 검토 필요: 사용 중인 `FastifyPluginAsync` 선언 변경 외 1건 (결정론적 규칙). 보안 변화: 해소 2, 신규 0, 남음 0. 주요 변경: HTTP/2 트레일러 미처리 예외 수정, 헤더 propertyNames enum/const 소문자화, 오류 상태코드 400\~599 제한.
>
> 판정 방식과 용어는 맨 아래 "이 리포트 읽는 법"에 있습니다.

| 패키지 | 버전 | 구분 | 주요 변경 | 판정 | 사유 | 근거 수집 |
|---|---|---|---|---|---|---|
| `fastify` | 5.12.4 → 5.12.8 | 직접, patch | HTTP/2 트레일러 미처리 예외 수정, 헤더 propertyNames enum/const 소문자화, 오류 상태코드 400\~599 제한 | 🟡 검토 필요 | 쓰는 `FastifyPluginAsync` 선언 변경 외 1건 | release 일부만 |

### `fastify` 5.12.4 → 5.12.8

**판단**: 🟡 검토 필요. 실제 HTTP/2 연결에서 src/server.ts:22 트레일러가 정상 전송되고 `tsc --noEmit`이 통과하면 그대로 병합해도 됩니다. 취약점 2건이 해소되는 업그레이드입니다.

#### 올리기 전에 확인할 것

1. **HTTP/2로 `server-timing` 트레일러가 오는지 확인**: src/server.ts:5이 `http2: true`이고 src/server.ts:22가 `reply.trailer`를 쓰므로 바뀐 HTTP/2 트레일러 처리를 그대로 탑니다. 수정 hunk가 diff에 보이지 않아 트레일러 누락이나 순서 변화가 없는지는 실행으로만 확인할 수 있습니다. `inject()`가 아니라 `listen` 후 `http2.connect`로 src/server.ts:22가 있는 라우트를 호출해 `trailers` 이벤트에 `server-timing`이 오고 `transfer-encoding`이 없는지 테스트하십시오. 스트림 페이로드라면 본문이 끝까지 오는지도 보십시오. 근거: `src/server.ts:5`, `src/server.ts:22`, `test/http2/plain.test.js:69-82` (일부만 봄), [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `test/reply-trailers.test.js:5-14` (일부만 봄)
2. **`tsc --noEmit`로 플러그인과 서버 코드 타입 확인**: FastifyPluginAsync, default은 시그니처 문자열은 같지만 참조하는 `FastifyInstance`, `HTTPMethods`, `FastifyRouterOptions` 쪽 타입이 바뀌었습니다. 보이는 변경(`addresses()` 반환형, shorthand 훅의 `this`)은 우리 호출과 무관하지만 인스턴스 타입 diff는 일부만 보입니다. src/plugins/auth.ts:1 플러그인과 src/server.ts:1 서버 파일에 `tsc --noEmit`을 돌려 새 타입 오류가 없는지 확인하십시오. 근거: `fastify: FastifyPluginAsync changed`, `fastify: default changed`, `types/instance.d.ts:131-135` (일부만 봄), `types/route.d.ts:47-73`, `src/plugins/auth.ts:1`, `src/server.ts:1`
3. **throw하는 오류의 `statusCode`가 400\~599인지 확인**: 사용처 스캔은 throw 문을 보지 않으므로 src/plugins/auth.ts:7 훅이나 src/server.ts:9 핸들러가 `statusCode`나 `status`를 붙인 오류를 던지는지는 증거에 없습니다. 그런 오류가 있으면 400\~599 밖의 값은 이제 500이 되고, `statusCode`가 범위 밖이면 `status`가 쓰입니다. 코드 전체에서 `statusCode`와 `.status =` 할당을 검색해 범위 밖 값이나 둘을 함께 쓰는 곳이 있는지 확인하십시오. 근거: `lib/error-status.js:7-14`, [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/plugins/auth.ts:7`, `src/server.ts:9`

#### 무엇이 바뀌었나

- **⚠️ 깨질 수 있는 변경**
  - 오류 상태코드: `statusCode`/`status`를 400\~599만 인정, 그 외 500
  - 헤더 스키마 `propertyNames`: `enum`/`const` 값을 소문자로 정규화 _(보이는 사용처에는 해당 없음)_
  - 타입: `addresses()` 반환형에 소켓 경로 `string` 추가 _(우리 코드가 쓰는 API)_
  - `reply.mediaType`: `raw.setHeader`로 넣은 content-type도 반영 _(보이는 사용처에는 해당 없음)_
  - HTTP `QUERY` 요청: 본문이 비어도 더 이상 오류 아님 _(보이는 사용처에는 해당 없음)_
  - `reply.header`의 `set-cookie` 배열: 저장 대신 복사 _(보이는 사용처에는 해당 없음, 릴리즈 노트 기준)_
- **새 기능**
  - 새 기능: `routerOptions.compile` 옵션과 `onClose` disposable 훅 _(보이는 사용처에는 해당 없음)_
- **버그 수정**
  - `http2` 사용 시 `reply.trailer`: 미처리 예외 제거, `transfer-encoding` 미설정 _(우리 코드 해당: `src/server.ts:5`)_
  - 스트림 응답의 트레일러: 스트림이 실제로 끝난 뒤 전송
  - 헤더 전송 후 오류(예: `handlerTimeout` 스트림): 응답 중단으로 크래시 방지
  - 커스텀 content type parser: 동기 throw를 포착하도록 수정 _(보이는 사용처에는 해당 없음, 릴리즈 노트 기준)_
- **내부 변경**
  - 내부: find-my-way `^9.10.0` 요구와 파싱, 검증 경로 성능 개선

<details><summary><b>fastify</b> 5.12.4 → 5.12.8: 🟡 검토 필요, 쓰는 <code>FastifyPluginAsync</code> 선언 변경 외 1건</summary>

### 변경 상세 (5.12.4 → 5.12.8)

#### ⚠️ 깨질 수 있는 변경

- **오류 상태코드: `statusCode`/`status`를 400\~599만 인정, 그 외 500**: 이전에는 오류의 `statusCode || status` 값이 400 이상이면 그대로 써서 600 같은 값도 넘어갔고, `statusCode`가 400 미만의 참값이면 `status`를 보지 않고 500이 됐습니다. 이제 `statusCode`가 400\~599면 그것을, 아니면 `status`가 400\~599면 그것을, 둘 다 아니면 500을 씁니다. 응답 상태코드가 아직 설정되지 않았거나 200인 상태에서 오류로 응답할 때 적용됩니다. _(동작 변경)_ 근거: `lib/error-status.js:7-14`, `test/reply-error.test.js:246-262` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **헤더 스키마 `propertyNames`: `enum`/`const` 값을 소문자로 정규화**: 이전에는 `headers` 스키마의 `propertyNames` 안 `enum`/`const` 값이 대소문자 그대로 컴파일되어, 소문자로 들어오는 실제 헤더 이름과 맞지 않아 거부 목록이 우회될 수 있었습니다. 이제 `propertyNames` 안에서만 이 값들을 소문자로 바꾸고, 그 안에 `$ref`가 있어 정규화가 닿지 않으면 `FSTSEC003` 경고를 냅니다. 대소문자를 섞어 적은 거부 목록이 이제 실제로 요청을 거부합니다. _(동작 변경, 보이는 사용처에는 해당 없음)_ 근거: `lib/validation.js:71-82` (일부만 봄), `docs/Reference/Validation-and-Serialization.md:168-177` (일부만 봄), `test/schema-validation.test.js:1922-1933` (일부만 봄), `lib/warnings.js:8-12` (일부만 봄), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [GHSA-389g-gv7q-r4x8](https://osv.dev/vulnerability/GHSA-389g-gv7q-r4x8), `src/server.ts:9`
- **타입: `addresses()` 반환형에 소켓 경로 `string` 추가**: `FastifyInstance.addresses()` 반환형이 `AddressInfo[]`에서 `Array<AddressInfo | string>`으로 바뀌어, 결과의 `port` 등을 바로 읽던 TypeScript 코드는 타입 오류가 날 수 있습니다. 라우트 shorthand 옵션의 훅은 이제 `this` 타입을 유지하고 `RouteShorthandOptions`에 `logSerializers`가 추가됐으며, 릴리즈 노트는 라우트 조회 메서드 타입 제한도 밝힙니다. 인스턴스 타입 diff는 일부 hunk만 보입니다. _(동작 변경, 우리 코드가 쓰는 API)_ 근거: `types/instance.d.ts:131-135` (일부만 봄), `types/route.d.ts:47-73`, `test/types/route.tst.ts:59-71` (일부만 봄), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `fastify: FastifyPluginAsync changed`, `fastify: default changed`
- **`reply.mediaType`: `raw.setHeader`로 넣은 content-type도 반영**: 이전에는 `reply.mediaType`이 Fastify가 관리하는 응답 헤더만 읽어 `reply.raw.setHeader('content-type', ...)`로 설정한 값을 보지 못했습니다. 이제 `reply.getHeader('content-type')`를 거쳐 raw 응답 헤더까지 읽습니다. `mediaType`을 읽는 코드에만 해당합니다. _(버그 수정, 보이는 사용처에는 해당 없음)_ 근거: `lib/reply.js:96-100` (일부만 봄), `test/reply-media-type.test.js:130-140` (일부만 봄), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), `src/plugins/auth.ts:8`, `src/server.ts:22`
- **HTTP `QUERY` 요청: 본문이 비어도 더 이상 오류 아님**: 5.12.6 릴리즈 노트에 따르면 이전에는 `QUERY` 메서드 요청의 본문이 비어 있으면 오류가 났고, 이제는 오류로 처리하지 않습니다. `FST_ERR_ROUTE_MISSING_CONTENT`는 더 이상 던져지지 않으며 v6까지 export만 유지됩니다. `QUERY` 라우트를 둔 경우에만 해당합니다. _(동작 변경, 보이는 사용처에는 해당 없음)_ 근거: [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), `lib/handle-request.js:7-11` (일부만 봄), `lib/errors.js:461-465`, `docs/Reference/Routes.md:33-37` (일부만 봄), `src/server.ts:9`
- **`reply.header`의 `set-cookie` 배열: 저장 대신 복사**: 5.12.6 릴리즈 노트에 따르면 이전에는 `reply.header('set-cookie', array)`에 넘긴 배열을 그대로 저장해 호출 뒤 그 배열을 바꾸면 응답 헤더에도 반영됐고, 이제는 복사본을 저장합니다. 해당 hunk는 diff에 보이지 않습니다. 넘긴 배열을 나중에 수정하던 코드에만 해당합니다. _(버그 수정, 보이는 사용처에는 해당 없음, 릴리즈 노트 기준)_ 근거: [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), `src/plugins/auth.ts:8`, `src/server.ts:22`

#### 새 기능

- **새 기능: `routerOptions.compile` 옵션과 `onClose` disposable 훅**: `routerOptions.compile: true`를 주면 find-my-way의 compiler 모드를 쓰며, 이를 위해 라우팅 함수가 bind된 `router.lookup` 대신 매번 `router.lookup`을 호출하도록 바뀌었습니다. `addHook('onClose', resource)`에 `Symbol.asyncDispose`나 `Symbol.dispose`를 구현한 객체를 넘기면 서버 종료 시 그 메서드를 호출합니다. 옵션을 켜거나 그런 객체를 등록할 때만 동작합니다. _(보이는 사용처에는 해당 없음)_ 근거: `fastify.d.ts:98-102`, `lib/route.js:113-120` (일부만 봄), `docs/Reference/Server.md:44-48` (일부만 봄), `test/router-compile.test.js:1-14` (일부만 봄), `docs/Reference/Hooks.md:481-490` (일부만 봄), `test/close-disposable.test.js:1-23` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/server.ts:5`, `src/plugins/auth.ts:7`

#### 버그 수정

- **`http2` 사용 시 `reply.trailer`: 미처리 예외 제거, `transfer-encoding` 미설정**: 이전에는 `http2: true` 서버에서 트레일러가 있는 응답이 처리되지 않은 예외를 일으켜 서비스 거부로 이어질 수 있었습니다(5.12.5 릴리즈 노트 기준). 추가된 테스트는 HTTP/2에서 `reply.trailer`를 쓴 응답에 `transfer-encoding` 헤더가 붙지 않음을 검증합니다. 수정 코드가 담긴 hunk는 diff에 보이지 않아 정확한 변경 지점은 확인하지 못했습니다. _(우리 코드 해당: `src/server.ts:5`)_ 근거: `test/http2/plain.test.js:69-82` (일부만 봄), [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [GHSA-4mh8-r7rc-xpvc](https://osv.dev/vulnerability/GHSA-4mh8-r7rc-xpvc), `src/server.ts:5`, `src/server.ts:22`
- **스트림 응답의 트레일러: 스트림이 실제로 끝난 뒤 전송**: 5.12.8 릴리즈 노트에 따르면 이전에는 스트림 페이로드에 붙인 트레일러가 스트림이 실제로 끝나기 전에 전송될 수 있었고, 이제 스트림 종료 뒤에 전송됩니다. 해당 reply hunk는 보이지 않고 추가된 테스트도 실제 HTTP 연결로 트레일러를 받는 헬퍼 부분만 보여, 세부 동작은 diff로 확인하지 못했습니다. 스트림을 반환하는 라우트에서 `reply.trailer`를 쓸 때만 해당합니다. 근거: [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `test/reply-trailers.test.js:5-14` (일부만 봄), `src/server.ts:22`
- **헤더 전송 후 오류(예: `handlerTimeout` 스트림): 응답 중단으로 크래시 방지**: 회귀 테스트 주석에 따르면 이전에는 헤더를 이미 보낸 스트림 응답이 `handlerTimeout`에 걸리면 오류 응답을 새로 쓰려다 잡히지 않은 `ERR_HTTP_HEADERS_SENT`로 서버가 죽을 수 있었습니다. 이제 fallback 오류 처리에서 `reply.raw.headersSent`나 `destroyed`가 참이면 새 응답 대신 진행 중인 응답을 중단합니다. 5.12.8 릴리즈 노트는 이를 GHSA-3qgw-9275-xf8w 수정으로 밝히며, hunk가 잘려 중단 방식의 세부는 보이지 않습니다. 근거: `lib/error-handler.js:34-39` (일부만 봄), `test/handler-timeout.test.js:203-209` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **커스텀 content type parser: 동기 throw를 포착하도록 수정**: 5.12.8 릴리즈 노트는 커스텀 content type parser가 동기적으로 throw한 예외를 Fastify가 포착하도록 고쳤다고 밝힙니다. 해당 hunk가 보이지 않아 이전에 예외가 어떻게 전파됐는지와 지금 어떤 응답이 되는지는 diff로 확인하지 못했습니다. `addContentTypeParser`로 파서를 등록한 경우에만 해당합니다. _(보이는 사용처에는 해당 없음, 릴리즈 노트 기준)_ 근거: [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/plugins/auth.ts:1`, `src/server.ts:1`

#### 내부 변경

- **내부: find-my-way `^9.10.0` 요구와 파싱, 검증 경로 성능 개선**: 의존성 `find-my-way` 범위가 `^9.6.0`에서 `^9.10.0`으로 올라갔습니다. content-type 캐시를 LRU에서 FIFO로 바꾸고 커스텀 파서 조회 결과도 캐시하며, 릴리즈 노트 기준으로 문자열 본문을 청크마다가 아니라 한 번에 디코딩하고, 검증 시 요청 부분을 한 번만 읽고, 요청 child logger 레벨을 다시 설정하지 않도록 했습니다. 모든 사용자에게 같게 적용됩니다. 근거: `package.json dependencies.find-my-way`, `lib/content-type-parser.js:141-214` (일부만 봄), `lib/content-type.js:62-68` (일부만 봄), `test/content-parser.test.js:769-779` (일부만 봄), `test/internals/validation.test.js:11-20` (일부만 봄), `test/custom-parser.4.test.js:7-15` (일부만 봄), [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6)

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

- [#​7268 os.networkInterfaces() can throw and crash the process when listening on 0.0.0.0](https://github.com/fastify/fastify/issues/7268): `0.0.0.0`에 바인드할 때 `os.networkInterfaces()` 예외로 프로세스가 죽을 수 있다는 미확인 후보입니다. src/server.ts:27은 `host` 없이 `port`만 넘기므로 코드 기준으로는 해당하지 않지만, 배포 시 `0.0.0.0`으로 바인드하도록 바꿀 계획이 있으면 고려하십시오.
- [#​7231 Router-level errors (FST\_ERR\_MAX\_PARAM\_LENGTH, FST\_ERR\_BAD\_URL) bypass hooks, setErrorHandler and request logging](https://github.com/fastify/fastify/issues/7231): 라우터 단계 오류가 훅과 `setErrorHandler`, 요청 로그를 우회한다는 미확인 후보이며, 본문 일부상 5.9.0부터 있던 동작이라 이번 업그레이드로 새로 생기는 문제는 아닙니다. src/server.ts:9의 `:id`가 `maxParamLength`(기본 100)를 넘는 요청은 src/plugins/auth.ts:7 훅과 src/server.ts:5 로거를 거치지 않을 수 있습니다.

#### 우리 코드 영향

- `src/server.ts:22`: src/server.ts:5의 HTTP/2 서버에서 src/server.ts:22 트레일러 응답은 GHSA-4mh8-r7rc-xpvc에 해당하던 경로이며 이번에 수정됩니다. 응답 처리 코드가 바뀌었고 hunk가 보이지 않으므로 트레일러 전송을 실제 HTTP/2 연결로 확인해야 하며, 페이로드가 스트림이면 트레일러가 스트림 종료 뒤로 옮겨집니다.
- `src/plugins/auth.ts:1`: `FastifyPluginAsync`가 참조하는 `FastifyInstance` 타입이 바뀌었습니다. 보이는 변경은 src/plugins/auth.ts:6, src/plugins/auth.ts:7, src/plugins/auth.ts:8 호출과 무관하지만 타입 diff가 잘려 있어 타입 검사로 확인해야 합니다.
- `src/server.ts:9`: `headers` 스키마에 `propertyNames`가 없어 GHSA-389g-gv7q-r4x8 수정에 따른 거부 동작 변화는 닿지 않습니다. 이 라우트에서 던지는 오류가 있다면 상태코드 400\~599 제한이 적용됩니다.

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

<sub>bumplens, model: claude, package-lock.json, 5359fa8..88024ae, 분석 2026-11-27 07:41 UTC</sub>
