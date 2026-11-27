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

표의 주요 변경과 그 아래 펼쳐 둔 "무엇이 바뀌었나" 목록이 취약점 수정을 포함해 5.12.4와 5.12.8 사이의 동작 변화를 보여 줍니다. 변경마다 근거는 접힌 패키지 상세의 "변경 상세"에 있습니다.

아래는 bumplens가 PR 댓글로 남기는 내용 그대로입니다.

---

<!-- bumplens -->
## bumplens 의존성 변경 분석

> [!WARNING]
> **사람이 검토할 항목이 있는 변경이 있습니다.** 분석 1개: 🟡 검토 필요 1.
>
> - `fastify` 5.12.4 → 5.12.8, 🟡 검토 필요: 사용 중인 `FastifyPluginAsync` 선언 변경 외 1건 (결정론적 규칙). 보안 변화: 해소 2, 신규 0, 남음 0. 주요 변경: HTTP/2 trailer에 chunked 미설정, propertyNames enum 소문자화, 에러 status 400-599 제한.
>
> 판정 방식과 용어는 맨 아래 "이 리포트 읽는 법"에 있습니다.

| 패키지 | 버전 | 구분 | 주요 변경 | 판정 | 사유 | 근거 수집 |
|---|---|---|---|---|---|---|
| `fastify` | 5.12.4 → 5.12.8 | 직접, patch | HTTP/2 trailer에 chunked 미설정, propertyNames enum 소문자화, 에러 status 400-599 제한 | 🟡 검토 필요 | 쓰는 `FastifyPluginAsync` 선언 변경 외 1건 | release 일부만 |

### `fastify` 5.12.4 → 5.12.8: 무엇이 바뀌었나

- **⚠️ 깨질 수 있는 변경**
  - headers 스키마: propertyNames의 enum/const를 소문자화
  - 에러 statusCode: 400-599 밖이면 500으로 대체
  - HTTP QUERY: 빈 body여도 400을 반환하지 않음
  - 타입: addresses()가 string도 반환, 훅 this 복원
- **새 기능**
  - routerOptions.compile: find-my-way 컴파일 모드 추가
  - onClose: disposable 객체 지원 추가
- **버그 수정**
  - HTTP/2 trailer: Transfer-Encoding 헤더를 붙이지 않음
  - 에러 처리: 헤더 전송 후 오류 시 응답을 destroy
  - 커스텀 content type parser: 동기 throw를 에러로 처리
  - reply.header: set-cookie 배열을 복사해 저장
  - reply.mediaType: getHeader로 content-type 조회
- **내부 변경**
  - 내부: content-type 캐시 FIFO 전환 등 성능 개선

<details><summary><b>fastify</b> 5.12.4 → 5.12.8: 🟡 검토 필요, 쓰는 <code>FastifyPluginAsync</code> 선언 변경 외 1건</summary>

### 변경 상세 (5.12.4 → 5.12.8)

#### ⚠️ 깨질 수 있는 변경

- **headers 스키마: propertyNames의 enum/const를 소문자화**: 이전에는 headers 스키마의 `propertyNames` 안 `enum`/`const` 값이 원래 대소문자로 남아, 소문자화된 요청 헤더명과 맞지 않아 대소문자가 섞인 deny-list/allow-list가 적용되지 않을 수 있었습니다(GHSA-389g-gv7q-r4x8). 이제 `propertyNames`와 그 하위 스키마 안의 `enum`/`const` 문자열만 소문자화한다고 코드 주석이 설명합니다(구현 hunk는 일부만 보임). `propertyNames` 안의 `$ref`는 정규화되지 않으며 이를 알리는 `FSTSEC003` 경고가 추가되었습니다. 해당 스키마를 쓰는 라우트는 검증 결과가 달라질 수 있습니다. _(동작 변경)_ 근거: `lib/validation.js:13-83` (일부만 봄), `lib/warnings.js:7-100`, [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [GHSA-389g-gv7q-r4x8](https://osv.dev/vulnerability/GHSA-389g-gv7q-r4x8)
- **에러 statusCode: 400-599 밖이면 500으로 대체**: 이전에는 `err.statusCode || err.status` 값이 400 이상이면 그대로 써서 600 이상도 응답 코드가 되었고, `statusCode`가 400 미만이면 `status`를 보지 않고 500이 되었습니다. 이제 `statusCode`, `status` 순으로 400 이상 599 이하인 값만 쓰고 아니면 500입니다. reply에 status가 지정되지 않았거나 200인 상태에서 에러를 보낼 때 적용됩니다. _(동작 변경)_ 근거: `lib/error-status.js:6-15`, [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **HTTP QUERY: 빈 body여도 400을 반환하지 않음**: 이전에는 Content-Type을 요구하는 메서드 분기(릴리스 노트상 HTTP QUERY)에서 body가 비어 있으면 `FST_ERR_ROUTE_MISSING_CONTENT`로 400을 반환했습니다. 이제 이 검사가 제거되어 빈 body 요청이 400으로 거부되지 않습니다. Content-Type 누락 시 `FST_ERR_ROUTE_MISSING_CONTENT_TYPE` 400은 남아 있고, `FST_ERR_ROUTE_MISSING_CONTENT`는 더 이상 던지지 않지만 v6까지 export는 유지됩니다. _(동작 변경)_ 근거: `lib/handle-request.js:6-64` (일부만 봄), `lib/errors.js:460-466`, [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6)
- **타입: addresses()가 string도 반환, 훅 this 복원**: `FastifyInstance`의 `addresses()` 반환 타입이 `AddressInfo[]`에서 `Array<AddressInfo | string>`로 바뀌어, 결과를 좁히지 않고 `port` 등에 접근하는 TypeScript 코드는 컴파일 오류가 날 수 있습니다. route shorthand 훅 타입은 `this`를 보존하도록 바뀌었고 `RouteShorthandOptions`에 `logSerializers`가 추가되었습니다. 릴리스 노트는 route lookup 메서드 타입 제한도 명시하나 해당 diff는 보이지 않습니다. 런타임 동작과는 무관합니다. _(동작 변경)_ 근거: `types/instance.d.ts:130-136` (일부만 봄), `types/route.d.ts:46-74`, [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), `fastify: FastifyInstance changed`, `fastify: RouteShorthandOptions changed`

#### 새 기능

- **routerOptions.compile: find-my-way 컴파일 모드 추가**: `routerOptions.compile`(`boolean`) 옵션이 추가되어 `true`이면 `preReady` 시점에 라우터와 404 라우터를 `compile()`합니다. 이를 위해 `find-my-way` 범위가 `^9.6.0`에서 `^9.10.0`으로 올라갔고, 라우팅 함수는 `router.lookup.bind(router)` 대신 매번 `router.lookup`을 호출하는 화살표 함수로 바뀌었습니다. 옵션을 지정하지 않으면 컴파일은 실행되지 않으며, find-my-way 자체의 변경 내용은 증거에 없습니다. 근거: `lib/route.js:6-121` (일부만 봄), `fastify.js:1-411` (일부만 봄), `fastify.d.ts:97-103`, `docs/Reference/Server.md:43-49` (일부만 봄), `package.json dependencies.find-my-way`, [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **onClose: disposable 객체 지원 추가**: `Symbol.asyncDispose`/`Symbol.dispose`를 호출해 `done`으로 연결하는 훅 래퍼가 추가되었고, 릴리스 노트는 onClose 훅에 disposable을 넘길 수 있게 되었다고 명시합니다. 등록 경로 hunk는 잘려 있어 정확한 호출 형태는 확인되지 않습니다. 사용하지 않으면 적용되지 않는 추가 기능입니다. 근거: `fastify.js:1-411` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)

#### 버그 수정

- **HTTP/2 trailer: Transfer-Encoding 헤더를 붙이지 않음**: 이전에는 trailer가 등록된 응답이면 프로토콜과 무관하게 `Transfer-Encoding: chunked` 헤더를 설정했습니다. 이제 HTTP/2 응답에서는 이 헤더를 생략하고 `Trailer` 헤더만 설정하며, HTTP/1은 그대로입니다. 릴리스 노트는 5.12.5에서 GHSA-4mh8-r7rc-xpvc(HTTP/2 trailer 응답 DoS) 보안 수정을, 5.12.8에서 스트림 trailer를 스트림이 실제로 끝난 뒤 보내도록 한 수정을 명시합니다. 후자의 diff는 잘려 있어 보이지 않습니다. 근거: `lib/reply.js:95-620` (일부만 봄), [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), [GHSA-4mh8-r7rc-xpvc](https://osv.dev/vulnerability/GHSA-4mh8-r7rc-xpvc)
- **에러 처리: 헤더 전송 후 오류 시 응답을 destroy**: 이전에는 fallback 에러 처리에서 응답 헤더가 이미 전송된 상태(예: 헤더 전송 후 타임아웃된 스트림)여도 `writeHead`를 시도해 uncaught `ERR_HTTP_HEADERS_SENT`로 프로세스가 종료될 수 있었습니다. 이제 `headersSent`나 `destroyed`이면, 또는 `writeHead`가 `ERR_HTTP_HEADERS_SENT`로 실패하면 `reply.raw.destroy(error)`로 응답을 중단합니다. 그 외 `writeHead` 실패 시 문제 헤더 없이 재시도한다는 부분은 hunk가 잘려 확인되지 않습니다. 근거: `lib/error-handler.js:33-56` (일부만 봄)
- **커스텀 content type parser: 동기 throw를 에러로 처리**: 이전에는 커스텀 parser 함수(`asString`/`asBuffer`가 아닌 경우)가 동기적으로 throw하면 예외가 parser 실행 경로 밖으로 전파될 수 있었습니다. 이제 try/catch로 잡아 `done(error)`로 넘기므로 일반 요청 에러 흐름으로 처리됩니다. 함께 `done`은 `AsyncResource.bind` 대신 `runInAsyncScope`로 호출하도록 바뀌었습니다. 근거: `lib/content-type-parser.js:140-234` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- **reply.header: set-cookie 배열을 복사해 저장**: 이전에는 아직 `set-cookie`가 없을 때 `reply.header('set-cookie', 배열)`로 넘긴 배열을 그대로 저장해, 이후 같은 키로 호출하면 호출자의 배열(모듈 상수 등)에 값이 push되어 요청 간에 누적될 수 있었습니다. 이제 `value.slice()`로 복사해 저장합니다. 근거: `lib/reply.js:95-620` (일부만 봄), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6)
- **reply.mediaType: getHeader로 content-type 조회**: 이전에는 `reply.mediaType`이 Fastify 내부 헤더 저장소의 `content-type`만 읽었습니다. 이제 `this.getHeader('content-type')`를 사용하며, 릴리스 노트는 이로써 raw 응답 헤더에 설정된 값도 반영된다고 명시합니다. `reply.raw`에 직접 Content-Type을 설정하는 코드에서 값이 달라질 수 있습니다. 근거: `lib/reply.js:95-620` (일부만 봄), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6)

#### 내부 변경

- **내부: content-type 캐시 FIFO 전환 등 성능 개선**: content-type 공유 캐시가 `LruMap`에서 `FifoMap`(크기 100)으로 바뀌었고, 미디어 타입으로 찾은 커스텀 parser도 캐시에 저장합니다. `request.port`의 정규식을 모듈 수준으로 올렸고, `getDecorator`는 인스턴스 getter를 한 번만 평가합니다. 릴리스 노트는 string body 한 번 디코딩, 요청 child logger 레벨 재설정 회피 같은 성능 변경도 명시하나 해당 diff는 보이지 않습니다. 근거: `lib/content-type.js:1-88`, `lib/content-type-parser.js:140-234` (일부만 봄), `lib/request.js:20-267`, `lib/decorate.js:38-49`, [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)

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
| 📦 변경 내용 | 판정에 직접 쓰지 않음 (LLM 해석 참고) | 파일 54개 변경 (추가 3, 삭제 0), 코드 14, 번들 1, 타입 3, 문서 11, 테스트 24, API `fastify` both 조건 58개 변경, package.json 1건, diff 발췌 59,964자 수집 (파일 48개), LLM에 diff 발췌 21개 전달 (일부만 13개), LLM 변경 요약 12개 |
| 🛡️ 알려진 이슈 | 없음 | OSV ID 2개 (상세 2개 조회), 해소 2, upstream 이슈 후보 4개 (확정 아님), 범위 안 릴리즈 노트 4개, release 일부만, deprecated 아님 |
| 🎯 우리 코드 | 🟡 쓰는 `FastifyPluginAsync` 선언 변경, 🟡 쓰는 `default` 선언 변경 | 참조 지점 2개 (파일 2개), 바뀐 선언을 쓰는 지점 2개 |

### 확인할 것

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
- diff 발췌 59,964자 수집, 생략 4개 파일, LLM에는 21개 파일 전달 (프롬프트 예산)

### LLM 해석

#### 알려진 이슈

- [#​7268 os.networkInterfaces() can throw and crash the process when listening on 0.0.0.0](https://github.com/fastify/fastify/issues/7268): 열린 이슈 후보로, `0.0.0.0`에 listen할 때 주소 로깅 과정의 `os.networkInterfaces()` 호출이 예외를 던져 프로세스가 종료될 수 있다는 보고입니다. 우리 코드의 listen 주소는 증거에 없어 해당 여부를 확인하지 못했고, 어느 버전부터인지도 본문 일부로는 알 수 없습니다. `logger: true`를 쓰므로 주소 로깅 경로를 탈 가능성이 있습니다(추정).
- [#​7231 Router-level errors (FST\_ERR\_MAX\_PARAM\_LENGTH, FST\_ERR\_BAD\_URL) bypass hooks, setErrorHandler and request logging](https://github.com/fastify/fastify/issues/7231): router 수준 에러(`FST_ERR_MAX_PARAM_LENGTH`, `FST_ERR_BAD_URL`)가 hook, `setErrorHandler`, 요청 로깅을 거치지 않는다는 열린 이슈 후보입니다. 본문상 5.9.0부터 5.12.6에도 있던 동작이라 5.12.4에도 해당하며, 이번 업그레이드로 새로 생긴 문제는 아닌 것으로 보입니다.
- [#​7258 Using $ref in response work really strange/not at all](https://github.com/fastify/fastify/issues/7258): 5.12.8에서 response 스키마의 `$ref`가 기대대로 동작하지 않는다는 열린 이슈 후보입니다. 회귀 여부와 재현 조건은 본문 일부로 판단할 수 없고, 우리 코드가 response 스키마에 `$ref`를 쓰는지도 증거에 없습니다.
- [#​7208 Explicit HEAD routes on \`/\` under a prefix ignore \`prefixTrailingSlash\`](https://github.com/fastify/fastify/issues/7208): prefix 아래 `/`의 명시적 HEAD 라우트가 `prefixTrailingSlash`를 무시한다는 이슈로 이미 닫혔습니다. 수정 버전은 증거에 없으며 우리 사용처와의 관련도 확인되지 않습니다.

#### 우리 코드 영향

- `src/server.ts:1`: `http2: true`로 서버를 만들므로 HTTP/2 trailer 변경(lib/reply.js)과 GHSA-4mh8-r7rc-xpvc 수정이 직접 적용됩니다. `reply.trailer()`나 스트림 응답을 쓰는 라우트가 있다면 HTTP/2 응답에서 `Transfer-Encoding` 헤더가 빠지고 스트림 trailer 전송 시점이 바뀝니다(v5.12.8). 기본 export 타입 변경(default)은 `FastifyRouterOptions`에 선택적 `compile`이 추가된 것 등이라 이 호출의 옵션 객체에는 영향이 없습니다.
- `src/plugins/auth.ts:1`: `FastifyPluginAsync` 선언 텍스트는 동일하고 변경은 참조하는 `FastifyInstance` 등을 통한 것입니다(FastifyPluginAsync). 보이는 스니펫의 `decorateRequest`, `addHook('onRequest')`는 증거상 변경 대상이 아니며, 플러그인에서 `app.addresses()` 결과를 좁히지 않고 쓰지 않는 한 타입 오류 가능성은 낮습니다. 스니펫 이후 코드는 보이지 않으므로 타입체크로 확인이 필요합니다.

#### 권장 조치

GHSA-389g-gv7q-r4x8, GHSA-4mh8-r7rc-xpvc를 해소하는 패치이고 레지스트리상 더 나중 버전이 없으므로 5.12.8로 올리는 것이 맞습니다. 머지 전에 다음을 확인하십시오. (1) HTTP/2 서버에서 `reply.trailer()`나 스트림 응답을 쓰는 라우트가 있으면 HTTP/2 클라이언트로 응답과 trailer 수신을 테스트, (2) headers 스키마의 `propertyNames`에 대문자 헤더명이나 `$ref`가 있는지 검색하고 기동 시 `FSTSEC003` 경고 여부 확인, (3) `statusCode`/`status`가 400 이상 599 이하 범위 밖인 에러를 던지는 곳 확인, (4) `tsc` 타입체크 실행. v5.12.8는 V 목록에 없는 추가 보안 권고 수정도 포함한다고 명시합니다.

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

<sub>bumplens, model: claude, package-lock.json, 5359fa8..88024ae, 분석 2026-11-27 03:18 UTC</sub>
