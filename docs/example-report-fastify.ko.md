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
> - `fastify` 5.12.4 → 5.12.8, 🟡 검토 필요: 사용 중인 `FastifyPluginAsync` 선언 변경 외 1건 (결정론적 규칙). 보안 변화: 해소 2, 신규 0, 남음 0. 주요 변경: 헤더 스키마 `propertyNames` 소문자화, HTTP/2 트레일러 크래시 수정, 에러 상태코드 400\~599로 제한.
>
> 판정 방식과 용어는 맨 아래 "이 리포트 읽는 법"에 있습니다.

| 패키지 | 버전 | 구분 | 주요 변경 | 판정 | 사유 | 근거 수집 |
|---|---|---|---|---|---|---|
| `fastify` | 5.12.4 → 5.12.8 | 직접, patch | 헤더 스키마 `propertyNames` 소문자화, HTTP/2 트레일러 크래시 수정, 에러 상태코드 400\~599로 제한 | 🟡 검토 필요 | 쓰는 `FastifyPluginAsync` 선언 변경 외 1건 | release 일부만 |

### `fastify` 5.12.4 → 5.12.8

**판단**: 🟡 검토 필요. HTTP/2 로 `server-timing` 트레일러가 정상 수신되고 타입체크가 통과하면 그대로 병합해도 됩니다. 에러 객체의 `statusCode` 범위도 함께 확인해 주십시오.

#### 올리기 전에 확인할 것

1. **HTTP/2 에서 `server-timing` 트레일러 응답 확인**: src/server.ts:22 의 `reply.trailer('server-timing', ...)` 는 src/server.ts:5 의 `http2: true` 서버에서 실행되므로 트레일러 처리 수정이 그대로 적용됩니다. 트레일러가 빠지거나 응답이 끊기면 타이밍 수집이 깨집니다. src/server.ts:22 라우트에 `node:http2` 클라이언트로 요청해서 `trailers` 이벤트 수신과 프로세스 유지를 확인해 주십시오. 페이로드가 스트림이면 트레일러 전송 시점이 바뀐 것도 함께 확인해 주십시오. 근거: `src/server.ts:22`, `src/server.ts:5`, [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), `test/http2/plain.test.js:69-82` (일부만 봄), `test/reply-trailers.test.js:5-14` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
2. **`tsc --noEmit` 로 타입 변경 영향 확인**: src/plugins/auth.ts:1 은 `FastifyPluginAsync` 를, src/server.ts:1 는 기본 export 를 쓰는데, 둘 다 `FastifyInstance` 같은 참조 타입을 통해 정의가 바뀐 것으로 잡혔습니다. `addresses()` 와 라우트 옵션 훅의 타입 변경은 diff 에 보입니다. 릴리스 노트의 라우트 조회 메서드 타입 제한은 diff 가 없습니다. 프로젝트 타입체크를 실행해서 새 에러가 없는지 확인해 주십시오. 근거: `src/plugins/auth.ts:1`, `src/server.ts:1`, `fastify: FastifyPluginAsync changed`, `fastify: default changed`, `types/instance.d.ts:131-135` (일부만 봄), `types/route.d.ts:47-73`, [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6)
3. **에러 객체 `statusCode` 가 400\~599 안인지 확인**: src/server.ts:9 핸들러나 src/plugins/auth.ts:7 훅에서 던지거나 reject 하는 에러에 400 미만이나 599 초과 `statusCode`/`status` 를 넣는다면, 이제 응답 코드가 500 으로 바뀌어 클라이언트와 모니터링 결과가 달라집니다. src/plugins/auth.ts:8 의 `reply.code(401)` 는 에러 경로가 아니라서 영향이 없습니다. 사용처 스캔은 에러 생성 코드를 잡지 않으므로, 저장소 전체를 `statusCode` 와 `status` 로 검색해 확인해 주십시오. 근거: `lib/error-status.js:7-14`, `test/reply-error.test.js:246-262` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/plugins/auth.ts:7`, `src/plugins/auth.ts:8`, `src/server.ts:9`

#### 무엇이 바뀌었나

- **⚠️ 깨질 수 있는 변경**
  - headers 스키마 `propertyNames`: `enum`/`const` 값을 소문자로 정규화 _(보이는 사용처에는 해당 없음)_
  - 에러 상태코드: 400\~599 밖의 `statusCode`/`status`는 500으로
  - 타입: `addresses()` 반환이 `Array<AddressInfo | string>` 로 변경 _(보이는 사용처에는 해당 없음)_
- **동작 변경**
  - headers 스키마: `propertyNames` 안 `$ref` 에 `FSTSEC003` 경고 _(보이는 사용처에는 해당 없음)_
- **새 기능**
  - `routerOptions.compile`: find-my-way 컴파일러 모드 옵션 추가 _(보이는 사용처에는 해당 없음)_
- **버그 수정**
  - HTTP/2 에서 `reply.trailer`: 처리되지 않은 예외로 죽던 문제 수정 _(우리 코드 해당: `src/server.ts:5`)_
  - 스트림 응답의 트레일러: 스트림이 실제로 끝난 뒤에 전송
  - 헤더 전송 후 에러: 새 에러 응답 대신 진행 중 응답을 중단
  - `reply.mediaType`: `reply.raw.setHeader` 로 넣은 값도 반영 _(보이는 사용처에는 해당 없음)_
  - 타입: 라우트 옵션 훅에 `this` 타입, `logSerializers` 허용 _(보이는 사용처에는 해당 없음)_
- **내부 변경**
  - 의존성: `find-my-way` 범위가 `^9.6.0` 에서 `^9.10.0` 으로
  - 본문 파싱 내부: content-type 캐시 FIFO 화, 문자열 본문 1회 디코딩

<details><summary><b>fastify</b> 5.12.4 → 5.12.8: 🟡 검토 필요, 쓰는 <code>FastifyPluginAsync</code> 선언 변경 외 1건</summary>

### 변경 상세 (5.12.4 → 5.12.8)

#### ⚠️ 깨질 수 있는 변경

- **headers 스키마 `propertyNames`: `enum`/`const` 값을 소문자로 정규화**: 이전에는 `headers` 스키마의 `propertyNames` 안 `enum`/`const` 값을 소문자로 바꾸지 않았습니다. 그래서 `X-Api-Key` 처럼 정규 표기로 쓴 거부 목록이 소문자로 들어오는 실제 헤더 이름과 맞지 않았고, 검증을 우회할 수 있었습니다. 이제 `propertyNames` 하위 스키마의 문자열 값도 컴파일 전에 소문자로 바꿉니다. 이런 스키마를 쓰는 라우트에서는 이전에 통과하던 요청이 거부될 수 있고, 허용 목록이라면 결과가 반대로 바뀔 수 있습니다. _(동작 변경, 보이는 사용처에는 해당 없음)_ 근거: `lib/validation.js:71-82` (일부만 봄), `docs/Reference/Validation-and-Serialization.md:168-177` (일부만 봄), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [GHSA-389g-gv7q-r4x8](https://osv.dev/vulnerability/GHSA-389g-gv7q-r4x8), `src/server.ts:9`
- **에러 상태코드: 400\~599 밖의 `statusCode`/`status`는 500으로**: 이전에는 `err.statusCode || err.status` 값이 400 이상이면 그대로 응답 코드로 썼습니다. 그래서 600 같은 값도 통과했고, `statusCode` 가 400 미만 값이면 `status` 를 보지 않고 500 이 됐습니다. 이제는 `statusCode` 가 400\~599 이면 그 값을 쓰고, 아니면 `status` 가 400\~599 일 때 그 값을, 둘 다 아니면 500 을 씁니다. 응답 코드를 직접 정하지 않았거나 200 인 상태에서 에러를 처리할 때 적용됩니다. _(동작 변경)_ 근거: `lib/error-status.js:7-14`, `test/reply-error.test.js:246-262` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **타입: `addresses()` 반환이 `Array<AddressInfo | string>` 로 변경**: 이전 타입은 `AddressInfo[]` 였으므로 `addresses()[0].port` 같은 코드가 그대로 컴파일됐습니다. 이제 소켓 경로 문자열이 섞일 수 있어서, 요소 타입을 좁히지 않고 `port` 나 `address` 에 접근하는 TypeScript 코드는 컴파일 에러가 납니다. 런타임 동작은 그대로이고 타입 정의만 바뀝니다. _(동작 변경, 보이는 사용처에는 해당 없음)_ 근거: `types/instance.d.ts:131-135` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/plugins/auth.ts:1`, `src/server.ts:1`

#### 동작 변경

- **headers 스키마: `propertyNames` 안 `$ref` 에 `FSTSEC003` 경고**: 이전에는 `headers` 스키마의 `propertyNames` 안에 `$ref` 가 있어도 경고가 없었습니다. 이제 대소문자 정규화가 `$ref` 대상까지 닿지 않는다는 의미로 `FSTSEC003` 경고를 냅니다. 새 경고이며, 발췌에서는 경고 코드 추가와 테스트만 확인됩니다. _(보이는 사용처에는 해당 없음)_ 근거: `lib/warnings.js:8-12` (일부만 봄), `docs/Reference/Warnings.md:12-16` (일부만 봄), `test/schema-validation.test.js:1922-1933` (일부만 봄), `src/server.ts:9`

#### 새 기능

- **`routerOptions.compile`: find-my-way 컴파일러 모드 옵션 추가**: 새 옵션 `routerOptions.compile` 을 켜면 find-my-way 의 compiler 모드가 `router.lookup` 을 교체합니다. 이를 위해 라우팅 함수가 바뀌었습니다. 이전에는 `router.lookup` 을 bind 한 함수였고, 이제는 호출할 때마다 `router.lookup` 을 다시 읽는 화살표 함수입니다. 새로 추가된 옵션입니다. _(보이는 사용처에는 해당 없음)_ 근거: `fastify.d.ts:98-102`, `lib/route.js:113-120` (일부만 봄), `docs/Reference/Server.md:44-48` (일부만 봄), `test/router-compile.test.js:1-14` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/server.ts:5`

#### 버그 수정

- **HTTP/2 에서 `reply.trailer`: 처리되지 않은 예외로 죽던 문제 수정**: 이전에는 HTTP/2 서버에서 트레일러를 붙인 응답이 처리되지 않은 예외를 일으킬 수 있었고, 이것이 서비스 거부로 이어질 수 있었습니다. 릴리스 노트는 5.12.5 에서 이를 고쳤다고 밝힙니다. 추가된 테스트는 `http2: true` 일 때 트레일러 응답에 `transfer-encoding` 헤더를 쓰지 않는지 확인합니다. 수정 코드 자체는 발췌에 보이지 않습니다. _(우리 코드 해당: `src/server.ts:5`)_ 근거: [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), `test/http2/plain.test.js:69-82` (일부만 봄), [GHSA-4mh8-r7rc-xpvc](https://osv.dev/vulnerability/GHSA-4mh8-r7rc-xpvc), `src/server.ts:5`, `src/server.ts:22`
- **스트림 응답의 트레일러: 스트림이 실제로 끝난 뒤에 전송**: 릴리스 노트에 따르면 5.12.8 부터 스트림 페이로드에 붙인 트레일러를 스트림이 실제로 끝난 뒤에 보냅니다. 이전에는 그 전에 보냈다는 뜻입니다. `reply.trailer` 로 등록한 함수가 실행되는 시점이 바뀔 수 있습니다. 해당 수정 hunk 는 발췌에 없어서 정확한 순서는 확인할 수 없습니다. 근거: [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `test/reply-trailers.test.js:5-14` (일부만 봄), `src/server.ts:22`
- **헤더 전송 후 에러: 새 에러 응답 대신 진행 중 응답을 중단**: 이전에는 헤더가 이미 나간 응답에서 에러가 나면 기본 에러 처리 경로가 새 응답을 쓰려 했습니다. 헤더를 보낸 뒤 `handlerTimeout` 이 만료된 스트림이 그 예이며, 이때 잡히지 않는 `ERR_HTTP_HEADERS_SENT` 로 서버가 죽을 수 있었습니다. 이제 `reply.raw.headersSent` 나 `destroyed` 가 참이면 진행 중인 응답을 중단합니다. 5.12.8 의 보안 수정이며, 발췌가 잘려 있어 중단 방식의 세부는 확인할 수 없습니다. 근거: `lib/error-handler.js:34-39` (일부만 봄), `test/handler-timeout.test.js:203-209` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **`reply.mediaType`: `reply.raw.setHeader` 로 넣은 값도 반영**: 이전에는 Fastify 내부 헤더 맵의 `content-type` 만 읽었습니다. 그래서 `reply.raw.setHeader` 로 직접 설정한 값은 `mediaType` 에 반영되지 않았습니다. 이제 `reply.getHeader('content-type')` 로 읽기 때문에 raw 응답 헤더도 반영합니다. raw 헤더로 `content-type` 을 정하고 `mediaType` 을 읽는 코드에서만 결과가 달라집니다. _(보이는 사용처에는 해당 없음)_ 근거: `lib/reply.js:96-100` (일부만 봄), `test/reply-media-type.test.js:130-140` (일부만 봄), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), `src/plugins/auth.ts:1`, `src/server.ts:1`
- **타입: 라우트 옵션 훅에 `this` 타입, `logSerializers` 허용**: 이전 `RouteShorthandHook` 타입은 `this` 를 선언하지 않았습니다. 그래서 라우트 옵션의 `onRequest` 같은 훅을 `function` 으로 쓰면 `this` 가 `FastifyInstance` 로 잡히지 않았습니다. 이제 원래 훅 타입의 `this` 를 그대로 넘깁니다. `RouteShorthandOptions` 에는 `logSerializers` 가 추가됐습니다. 타입 정의만 바뀝니다. _(보이는 사용처에는 해당 없음)_ 근거: `types/route.d.ts:47-73`, `test/types/route.tst.ts:59-71` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `src/server.ts:9`

#### 내부 변경

- **의존성: `find-my-way` 범위가 `^9.6.0` 에서 `^9.10.0` 으로**: `find-my-way` 의 최소 버전이 9.6.0 에서 9.10.0 으로 올라갑니다. 설치하면 라우터 패키지가 9.10.0 이상으로 해석됩니다. 추정이지만 `routerOptions.compile` 이 쓰는 compiler 모드를 위한 변경으로 보입니다. 모든 사용자에게 같게 적용됩니다. 근거: `package.json dependencies.find-my-way`, [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **본문 파싱 내부: content-type 캐시 FIFO 화, 문자열 본문 1회 디코딩**: 파싱된 content-type 캐시가 LRU 에서 FIFO(100개)로 바뀌고, 사용자 정의 파서 조회 결과도 캐시합니다. 파서 콜백은 `AsyncResource.bind` 대신 `runInAsyncScope` 로 요청의 async 컨텍스트에서 실행됩니다. 문자열 본문은 청크마다가 아니라 한 번만 디코딩합니다. 릴리스 노트는 이를 성능 개선으로 설명하며, 본문이 있는 모든 요청에 적용됩니다. 근거: `lib/content-type-parser.js:141-214` (일부만 봄), `lib/content-type.js:62-68` (일부만 봄), `test/content-parser.test.js:769-779` (일부만 봄), `test/content-type-parser-async-context.test.js:1-10` (일부만 봄), [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6)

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

- [#​7268 os.networkInterfaces() can throw and crash the process when listening on 0.0.0.0](https://github.com/fastify/fastify/issues/7268): `0.0.0.0` 에 바인드하면 `os.networkInterfaces()` 예외로 프로세스가 죽을 수 있다는 열린 이슈입니다. 확정된 결함은 아닙니다. src/server.ts:27 의 `listen` 은 `host` 를 넘기지 않지만, 배포 환경에서 `0.0.0.0` 으로 바인드하도록 설정한다면 해당될 수 있습니다.
- [#​7231 Router-level errors (FST\_ERR\_MAX\_PARAM\_LENGTH, FST\_ERR\_BAD\_URL) bypass hooks, setErrorHandler and request logging](https://github.com/fastify/fastify/issues/7231): 라우터 단계 에러(`FST_ERR_MAX_PARAM_LENGTH`, `FST_ERR_BAD_URL`)가 훅과 `setErrorHandler`, 요청 로그를 건너뛴다는 열린 이슈입니다. 본문에 따르면 5.9.0 부터 있던 동작이라 이번 업그레이드로 새로 생긴 문제는 아닙니다. src/server.ts:9 의 `:id` 파라미터 라우트가 이런 에러를 받을 수 있습니다.

#### 우리 코드 영향

- `src/server.ts:22`: `http2: true`(src/server.ts:5) 서버의 트레일러 응답이므로 HTTP/2 트레일러 수정이 적용됩니다. 스트림 페이로드라면 트레일러 전송 시점도 바뀝니다.
- `src/server.ts:9`: `headers` 스키마를 쓰지만 `propertyNames` 가 없어서, 소문자 정규화 변경과 `FSTSEC003` 경고는 해당하지 않습니다.
- `src/plugins/auth.ts:1`: `FastifyPluginAsync` 타입이 참조 타입 변경으로 바뀐 것으로 잡혀서 타입체크가 필요합니다.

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

<sub>bumplens, model: claude, package-lock.json, 5359fa8..88024ae, 분석 2026-11-27 10:15 UTC</sub>
