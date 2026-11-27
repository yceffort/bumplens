<!-- markdownlint-disable MD024 MD033 MD041 -->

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

export const auth: FastifyPluginAsync = async (app) => {
  app.decorateRequest('user', null)
  app.addHook('onRequest', async (request, reply) => {
    if (!request.headers['x-api-key']) return reply.code(401).send({error: 'missing key'})
  })
}
```

패키지 상세의 첫 절 "무엇이 바뀌었나"가 취약점 수정을 포함해 5.12.4와 5.12.8 사이의 동작 변화를 근거와 함께 보여 줍니다.

아래는 bumplens가 PR 댓글로 남기는 내용 그대로입니다.

---

<!-- bumplens -->
## bumplens 의존성 변경 분석

> [!WARNING]
> **사람이 검토할 항목이 있는 변경이 있습니다.** 분석 1개: 🟡 검토 필요 1.
>
> - `fastify` 5.12.4 → 5.12.8, 🟡 검토 필요: 사용 중인 `FastifyPluginAsync` 선언 변경 외 1건 (결정론적 규칙). 보안 변화: 해소 2, 신규 0, 남음 0. 주요 변경: HTTP/2 트레일러 응답 DoS 수정과 헤더 스키마 propertyNames 소문자화 보안 수정에 더해, 에러 statusCode를 400에서 599 사이로 제한하고 본문 없는 QUERY 요청의 400 거절을 없….
>
> 판정 방식과 용어는 맨 아래 "이 리포트 읽는 법"에 있습니다.

| 패키지 | 버전 | 구분 | 주요 변경 | 판정 | 사유 | 근거 수집 |
|---|---|---|---|---|---|---|
| `fastify` | 5.12.4 → 5.12.8 | 직접, patch | HTTP/2 트레일러 응답 DoS 수정과 헤더 스키마 propertyNames 소문자화 보안 수정에 더해, 에러 statusCode를 400에서 599 사이로 제한하고 본문 없는 QUERY 요청의 400 거절을 없… | 🟡 검토 필요 | 쓰는 `FastifyPluginAsync` 선언 변경 외 1건 | release 일부만 |

<details><summary><b>fastify</b> 5.12.4 → 5.12.8: 🟡 검토 필요, 쓰는 <code>FastifyPluginAsync</code> 선언 변경 외 1건</summary>

### 무엇이 바뀌었나 (5.12.4 → 5.12.8)

**한 줄 요약**: HTTP/2 트레일러 응답 DoS 수정과 헤더 스키마 propertyNames 소문자화 보안 수정에 더해, 에러 statusCode를 400에서 599 사이로 제한하고 본문 없는 QUERY 요청의 400 거절을 없애는 동작 변경과 addresses() 반환 타입 변경이 포함됩니다.

#### ⚠️ 깨질 수 있는 변경

- 이전에는 에러의 statusCode(없으면 status)가 400 이상이면 그 값을 그대로 응답 코드로 썼으므로 600 이상도 그대로 나갔습니다. 이제는 statusCode가 400에서 599 사이일 때만 쓰고, 아니면 status를 같은 범위로 검사하며, 둘 다 범위 밖이면 500을 보냅니다. reply 상태 코드가 설정되지 않았거나 200인 상태에서 에러를 처리할 때 적용되고, statusCode가 범위 밖인 에러는 이전과 다른 코드로 응답할 수 있습니다. _(동작 변경)_ 근거: `lib/error-status.js:6-15`, [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- 이전에는 헤더 스키마의 propertyNames 안 enum, const 값이 원래 대소문자 그대로 소문자화된 요청 헤더 이름과 비교되어, 대소문자를 섞은 거부 목록이 우회될 수 있었습니다(GHSA-389g-gv7q-r4x8). 이제는 propertyNames 안의 enum, const 문자열만 소문자로 바꾸고, 정규화되지 않는 $ref가 propertyNames 안에 있으면 FSTSEC003 보안 경고를 냅니다. 라우트 headers 스키마에 propertyNames를 쓰는 경우에 적용되며, 대문자가 섞인 허용 목록은 검증 결과가 달라질 수 있습니다(diff는 10개 hunk 중 2개만 보임). _(동작 변경)_ 근거: `lib/validation.js:13-83` (일부만 봄), `lib/warnings.js:7-100`, [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [GHSA-389g-gv7q-r4x8](https://osv.dev/vulnerability/GHSA-389g-gv7q-r4x8)
- 이전에는 HTTP QUERY 요청이 본문 없이 들어오면 RFC 10008을 근거로 400 FST\_ERR\_ROUTE\_MISSING\_CONTENT로 거절했습니다. 이제는 이 검사가 제거되어 본문 없는 요청도 핸들러로 넘어가며, 이 에러 코드는 v6까지 export만 유지되고 더 이상 던져지지 않습니다. QUERY 라우트를 정의했고 빈 본문 거절에 기대던 경우 동작이 달라집니다. _(동작 변경)_ 근거: `lib/handle-request.js:6-64` (일부만 봄), `lib/errors.js:460-466`, [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6)
- 이전에는 FastifyInstance.addresses()의 반환 타입이 AddressInfo\[\]였으나, 이제는 소켓 경로 문자열을 포함하는 Array&lt;AddressInfo \| string&gt;입니다. 런타임이 아닌 TypeScript 타입 변경이며, addresses() 결과에서 port나 address를 타입 좁히기 없이 읽는 코드는 타입 검사에서 실패할 수 있습니다. _(동작 변경)_ 근거: `types/instance.d.ts:130-136` (일부만 봄), `fastify: FastifyInstance changed`, [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)

#### 새 기능

- routerOptions.compile 옵션이 추가되어 true이면 preReady 시점에 라우터와 404 라우터를 find-my-way compiler 모드로 컴파일하고, 이후 라우트 변경은 find-my-way가 지연 재컴파일한다는 주석이 있습니다. 이를 위해 find-my-way 범위가 ^9.6.0에서 ^9.10.0으로 올랐고 내부 routing은 bind된 lookup 대신 매번 router.lookup을 부르는 함수로 바뀌었습니다. 컴파일은 옵션을 켤 때만 일어나지만 의존성 상향과 routing 변경은 모든 사용자에게 적용됩니다. 근거: `lib/route.js:6-121` (일부만 봄), `fastify.js:1-411` (일부만 봄), `fastify.d.ts:97-103`, `docs/Reference/Server.md:43-49` (일부만 봄), `package.json dependencies.find-my-way`, `fastify: FastifyRouterOptions changed`, [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- 릴리스 노트상 onClose 훅에 disposable 객체를 넘길 수 있게 되었고, diff에는 Symbol.asyncDispose와 Symbol.dispose를 호출한 뒤 done으로 연결하는 래퍼 함수가 추가된 부분이 보입니다. 이 래퍼를 onClose에 연결하는 코드는 잘린 hunk에 있어 보이지 않으며, 기존 onClose 사용 방식을 바꾼다는 근거는 보이는 diff에 없습니다. 근거: `fastify.js:1-411` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)

#### 버그 수정

- 이전에는 reply.trailer()로 트레일러를 등록하면 HTTP 버전과 무관하게 Transfer-Encoding: chunked 헤더를 붙였습니다. 이제는 HTTP/1 응답에만 붙이고 HTTP/2에서는 Trailer 헤더만 설정하며(HTTP/2는 이 헤더를 금지한다는 주석), 릴리스 노트에는 스트림 트레일러를 스트림이 실제로 끝난 뒤 보내도록 고쳤다는 항목도 있습니다. http2 서버에서 트레일러를 쓰는 응답에 적용되며 GHSA-4mh8-r7rc-xpvc가 다루는 HTTP/2 트레일러 응답 경로입니다. 근거: `lib/reply.js:95-620` (일부만 봄), [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), [GHSA-4mh8-r7rc-xpvc](https://osv.dev/vulnerability/GHSA-4mh8-r7rc-xpvc)
- 이전에는 에러가 fallback 에러 핸들러까지 넘어왔을 때 이미 헤더를 보낸 응답(예: 헤더 전송 후 타임아웃된 스트림)에 writeHead를 시도해 처리되지 않은 ERR\_HTTP\_HEADERS\_SENT로 프로세스가 종료될 수 있었다고 주석이 설명합니다. 이제는 headersSent나 destroyed 상태이거나 writeHead가 ERR\_HTTP\_HEADERS\_SENT를 던지면 reply.raw.destroy(error)로 응답을 중단합니다. 응답 전송이 시작된 뒤 에러가 난 경우에 적용되며 diff는 2개 hunk 중 1개만 보입니다. 근거: `lib/error-handler.js:33-56` (일부만 봄)
- 이전에는 커스텀 content type parser 함수가 동기적으로 예외를 던지면 ContentTypeParser.run 밖으로 그대로 전파되었습니다. 이제는 try/catch로 잡아 done(error)로 넘기므로 일반 요청 에러 경로로 처리됩니다. asString, asBuffer를 쓰지 않는 커스텀 파서에 적용되며, done 콜백은 AsyncResource.bind 대신 runInAsyncScope로 바뀌었습니다(요청 async context는 유지된다는 주석). 근거: `lib/content-type-parser.js:140-234` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- 이전에는 reply.header('set-cookie', 배열)이 호출자의 배열을 그대로 저장해, 이후 set-cookie 추가가 그 배열(모듈 상수 등)을 요청마다 키울 수 있었으나 이제는 복사해 저장합니다. 또 reply.mediaType이 내부 헤더 객체 대신 getHeader('content-type')로 값을 읽으며, 릴리스 노트는 raw 응답 헤더에서도 찾도록 고친 것이라고 설명합니다. 근거: `lib/reply.js:95-620` (일부만 봄), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6)
- 라우트 shorthand 옵션의 훅 타입(RouteShorthandHook)이 원래 훅의 this 타입을 보존하도록 바뀌었고, RouteShorthandOptions에 logSerializers 타입이 추가되었습니다. 릴리스 노트에는 라우트 조회 메서드 타입을 제한했다는 항목(5.12.6)도 있으나 해당 diff가 보이지 않아, 기존 호출이 타입 오류를 낼 수 있는지는 확인되지 않습니다. 모두 TypeScript 타입에만 해당합니다. 근거: `types/route.d.ts:46-74`, `fastify: RouteOptions changed`, `fastify: RouteShorthandOptions changed`, [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)

#### 내부 변경

- Content-Type 파싱 캐시가 LRU에서 FIFO로 바뀌었고, 커스텀 파서 조회 결과를 캐시에 넣으며, request.port 정규식을 모듈 수준으로 올렸습니다. getDecorator는 인스턴스 getter를 두 번이 아니라 한 번만 평가하도록 고쳐졌습니다. 릴리스 노트상 검증 시 요청 부분 중복 읽기 제거, 문자열 본문 한 번에 디코딩, 요청 child logger 레벨 재설정 생략 같은 성능 변경도 포함됩니다. 근거: `lib/content-type.js:1-88`, `lib/decorate.js:38-49`, `lib/request.js:20-267`, `lib/content-type-parser.js:140-234` (일부만 봄), [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)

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
  - [#7268 os.networkInterfaces() can throw and crash the process when listening on 0.0.0.0](https://github.com/fastify/fastify/issues/7268) (open)
  - [#7231 Router-level errors (FST\_ERR\_MAX\_PARAM\_LENGTH, FST\_ERR\_BAD\_URL) bypass hooks, setErrorHandler and request logging](https://github.com/fastify/fastify/issues/7231) (open)
  - [#7258 Using $ref in response work really strange/not at all](https://github.com/fastify/fastify/issues/7258) (open)
  - [#7208 Explicit HEAD routes on \`/\` under a prefix ignore \`prefixTrailingSlash\`](https://github.com/fastify/fastify/issues/7208) (closed)
- diff 발췌 59,964자 수집, 생략 4개 파일, LLM에는 21개 파일 전달 (프롬프트 예산)

### LLM 해석

#### 알려진 이슈

- [#7268 os.networkInterfaces() can throw and crash the process when listening on 0.0.0.0](https://github.com/fastify/fastify/issues/7268): 열린 이슈 후보로, 0.0.0.0에 바인딩하면 주소 로그 출력 중 os.networkInterfaces()가 보호 없이 호출되어 일부 플랫폼에서 예외로 프로세스가 죽을 수 있다는 주장입니다. 우리 코드의 listen 호출은 사용처 증거에 없으므로 0.0.0.0 바인딩 여부를 확인할 대상이며, 이번 범위에서 새로 생긴 문제인지는 증거로 알 수 없습니다.
- [#7231 Router-level errors (FST\_ERR\_MAX\_PARAM\_LENGTH, FST\_ERR\_BAD\_URL) bypass hooks, setErrorHandler and request logging](https://github.com/fastify/fastify/issues/7231): 본문에 5.12.8뿐 아니라 5.9.0부터 5.12.6에도 해당한다고 적혀 있어, 현재 버전 5.12.4에도 이미 있던 동작으로 보이는 후보입니다. FST\_ERR\_MAX\_PARAM\_LENGTH, FST\_ERR\_BAD\_URL 같은 라우터 수준 에러가 훅, setErrorHandler, 요청 로깅을 거치지 않는다는 내용이라, 주장대로라면 auth 플러그인의 onRequest 훅도 이런 요청에서는 실행되지 않습니다.
- [#7258 Using $ref in response work really strange/not at all](https://github.com/fastify/fastify/issues/7258): 5.12.8에서 응답 스키마의 $ref가 제대로 동작하지 않는다는 열린 이슈 후보입니다. 사용처 증거에 응답 스키마가 없어 관련 여부는 확인할 수 없으며, 응답 스키마에서 $ref를 쓴다면 확인이 필요합니다.
- [#7208 Explicit HEAD routes on \`/\` under a prefix ignore \`prefixTrailingSlash\`](https://github.com/fastify/fastify/issues/7208): 닫힌 이슈로, prefix 아래 '/'에 명시한 HEAD 라우트가 prefixTrailingSlash를 무시한다는 내용입니다. 사용처 증거에 해당 라우트 구성이 없어 영향은 낮아 보입니다.

#### 우리 코드 영향

- `src/plugins/auth.ts:1`: auth 플러그인이 쓰는 FastifyPluginAsync(FastifyPluginAsync)는 선언문 자체가 같고 FastifyInstance, HTTPMethods, preSerializationAsyncHookHandler 같은 참조 타입을 통해서만 바뀌었으며, 보이는 타입 diff(addresses 반환 타입, shorthand 훅 this)는 decorateRequest, addHook 사용과 직접 관련이 없습니다. 다만 types/instance.d.ts는 3개 hunk 중 1개만 보이므로 tsc 확인이 필요하고, onRequest 훅이 statusCode가 400에서 599 밖인 에러를 던진다면 응답 코드가 달라집니다(스니펫에서는 훅이 무엇을 던지는지 보이지 않음).
- `src/server.ts:1`: Fastify({logger: true, http2: true})로 HTTP/2 서버를 쓰므로 GHSA-4mh8-r7rc-xpvc 수정과 HTTP/2 트레일러 처리 변경이 실제 경로에 해당하며, 헤더 전송 후 에러 시 응답을 중단하는 변경도 적용됩니다. reply.trailer()나 스트림 응답을 쓰는 라우트가 있으면 HTTP/2에서 Transfer-Encoding 헤더가 붙지 않는 새 동작으로 테스트해야 합니다. default export 타입 변경(default)은 FastifyRouterOptions에 compile 옵션이 추가된 것 등을 통한 변화이며, 기존 옵션 객체가 깨진다는 근거는 보이지 않습니다.

#### 권장 조치

병합 전에 tsc로 타입 검사를 돌려 FastifyInstance 경유 타입 변경과 addresses() 반환 타입 변경이 문제를 일으키지 않는지 확인하고, auth 플러그인과 에러 핸들러가 던지는 에러의 statusCode/status가 400에서 599 사이인지 점검해 주십시오. HTTP/2 서버에서 트레일러나 스트림 응답을 쓰는 경로가 있으면 해당 테스트를 실행하고, 라우트 headers 스키마에 propertyNames를 쓰는지와 기동 시 FSTSEC003 경고가 뜨는지 확인한 뒤 병합하면 됩니다. 이후 버전 정보가 없어 다른 버전으로 바꿀 후보는 없습니다.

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

<sub>bumplens, model: claude, package-lock.json, 5454c6e..d9a0689, 분석 2026-11-27 02:43 UTC</sub>
