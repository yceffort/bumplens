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

패키지 상세의 첫 절 "무엇이 바뀌었나"가 취약점 수정을 포함해 5.12.4와 5.12.8 사이의 동작 변화를 근거와 함께 보여 줍니다.

아래는 bumplens가 PR 댓글로 남기는 내용 그대로입니다.

---

<!-- bumplens -->
## bumplens 의존성 변경 분석

> [!WARNING]
> **사람이 검토할 항목이 있는 변경이 있습니다.** 분석 1개: 🟡 검토 필요 1.
>
> - `fastify` 5.12.4 → 5.12.8, 🟡 검토 필요: 사용 중인 `FastifyPluginAsync` 선언 변경 외 1건 (결정론적 규칙). 보안 변화: 해소 2, 신규 0, 남음 0. 주요 변경: 에러 statusCode를 400 이상 599 이하로 제한해 범위 밖이면 500으로 응답하도록 바뀌었고, HTTP/2 trailer 응답과 헤더 전송 후 에러 처리가 고쳐졌으며, headers 스키마 propert….
>
> 판정 방식과 용어는 맨 아래 "이 리포트 읽는 법"에 있습니다.

| 패키지 | 버전 | 구분 | 주요 변경 | 판정 | 사유 | 근거 수집 |
|---|---|---|---|---|---|---|
| `fastify` | 5.12.4 → 5.12.8 | 직접, patch | 에러 statusCode를 400 이상 599 이하로 제한해 범위 밖이면 500으로 응답하도록 바뀌었고, HTTP/2 trailer 응답과 헤더 전송 후 에러 처리가 고쳐졌으며, headers 스키마 propert… | 🟡 검토 필요 | 쓰는 `FastifyPluginAsync` 선언 변경 외 1건 | release 일부만 |

<details><summary><b>fastify</b> 5.12.4 → 5.12.8: 🟡 검토 필요, 쓰는 <code>FastifyPluginAsync</code> 선언 변경 외 1건</summary>

### 무엇이 바뀌었나 (5.12.4 → 5.12.8)

**한 줄 요약**: 에러 statusCode를 400 이상 599 이하로 제한해 범위 밖이면 500으로 응답하도록 바뀌었고, HTTP/2 trailer 응답과 헤더 전송 후 에러 처리가 고쳐졌으며, headers 스키마 propertyNames의 대소문자 정규화와 빈 본문 QUERY 요청 허용이 들어왔습니다.

#### ⚠️ 깨질 수 있는 변경

- 이전에는 에러의 statusCode(없으면 status)가 400 이상이기만 하면 그 값을 응답 코드로 썼기 때문에 600 같은 범위 밖 값도 그대로 나갔습니다. 이제 statusCode, status 순으로 400 이상 599 이하인 값만 쓰고, 둘 다 범위 밖이면 500으로 응답합니다. 응답에 상태 코드가 아직 지정되지 않았거나 200일 때 에러가 처리되는 모든 경로에 적용됩니다. _(동작 변경)_ 근거: `lib/error-status.js:6-15`, [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- 이전에는 라우트 headers 스키마의 propertyNames 안에 있는 enum, const 값을 소문자로 바꾸지 않아, 소문자화된 요청 헤더 이름과 대소문자가 다르면 허용 목록이나 차단 목록이 적용되지 않았습니다. 이제 propertyNames 안의 enum, const 문자열만 소문자로 정규화하고, propertyNames 안의 $ref는 정규화되지 않으므로 FSTSEC003 경고를 냅니다. headers 스키마에 propertyNames를 쓰는 라우트에서만 검증 결과가 달라질 수 있습니다. _(동작 변경)_ 근거: `lib/validation.js:13-83` (일부만 봄), `lib/warnings.js:7-100`, [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [GHSA-389g-gv7q-r4x8](https://osv.dev/vulnerability/GHSA-389g-gv7q-r4x8)
- 이전에는 본문 없는 요청을 400과 FST\_ERR\_ROUTE\_MISSING\_CONTENT로 거절하는 검사가 있었고, 릴리스 노트에 따르면 HTTP QUERY 메서드 대상입니다. 이제 그 검사가 제거되어 본문 없는 QUERY 요청도 핸들러까지 전달되며, 해당 에러 코드는 v6까지 export만 유지되고 더 이상 던져지지 않습니다. QUERY 라우트를 정의한 경우에만 해당합니다. _(동작 변경)_ 근거: `lib/handle-request.js:6-64` (일부만 봄), `lib/errors.js:460-466`, [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6)
- 타입 정의에서 FastifyInstance.addresses()의 반환형이 AddressInfo\[\]에서 Array&lt;AddressInfo \| string&gt;으로 넓어져, 원소의 port 등을 바로 읽는 TypeScript 코드는 타입 검사에 실패할 수 있습니다. 라우트 shorthand 훅 타입은 this 컨텍스트를 유지하도록 바뀌었고 RouteShorthandOptions에 logSerializers, FastifyRouterOptions에 compile이 추가되었습니다. 런타임에는 영향이 없고, 노트에 적힌 라우트 조회 메서드 타입 제한은 보이는 diff에 없습니다. _(동작 변경)_ 근거: `types/instance.d.ts:130-136` (일부만 봄), `types/route.d.ts:46-74`, `fastify.d.ts:97-103`, [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)

#### 새 기능

- routerOptions.compile 옵션이 추가되어 true로 주면 preReady 시점에 find-my-way 컴파일 모드로 라우트와 404 라우터를 컴파일합니다. 기본값에서는 컴파일하지 않지만 라우팅 함수가 bind된 lookup에서 매 호출 router.lookup을 부르는 화살표 함수로 바뀌었고, find-my-way 의존 범위가 ^9.6.0에서 ^9.10.0으로 올라가 옵션 사용 여부와 무관하게 새 find-my-way가 설치됩니다. 근거: `fastify.js:1-411` (일부만 봄), `lib/route.js:6-121` (일부만 봄), `fastify.d.ts:97-103`, `package.json dependencies.find-my-way`, [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- onClose 훅에 Symbol.asyncDispose 또는 Symbol.dispose를 가진 객체를 넘길 수 있도록, 이를 done 콜백 형태의 훅으로 감싸는 함수가 추가되었습니다. 기존 함수형 onClose 훅 동작은 그대로입니다. 이 함수들을 onClose에 연결하는 부분은 fastify.js의 보이지 않은 hunk에 있어 연결 방식은 릴리스 노트 기준입니다. 근거: `fastify.js:1-411` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)

#### 버그 수정

- 이전에는 trailer가 등록된 응답이면 HTTP/2 응답에도 Transfer-Encoding: chunked 헤더를 붙였는데, HTTP/2는 이 헤더를 금지합니다. 이제 HTTP/1 응답에만 붙이고 HTTP/2는 자체 trailer 처리에 맡기며, GHSA-4mh8-r7rc-xpvc가 다루는 HTTP/2 trailer 응답 경로의 변경입니다. 릴리스 노트는 스트림 trailer를 스트림이 실제로 끝난 뒤 보내도록 고쳤다고 명시하지만, reply.js는 7개 hunk 중 3개만 보여 그 부분은 diff로 확인되지 않습니다. 근거: `lib/reply.js:95-620` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8), [GHSA-4mh8-r7rc-xpvc](https://osv.dev/vulnerability/GHSA-4mh8-r7rc-xpvc)
- 이전에는 fallback 에러 핸들러가 응답 헤더가 이미 전송된 뒤에도 writeHead를 호출해, 코드 주석 기준으로 잡히지 않는 ERR\_HTTP\_HEADERS\_SENT로 프로세스가 종료될 수 있었습니다. 이제 headersSent나 destroyed 상태이거나 writeHead가 ERR\_HTTP\_HEADERS\_SENT로 실패하면 새 에러 응답 대신 raw 응답을 destroy해 연결을 끊습니다. 스트림 전송 중 타임아웃처럼 헤더가 나간 뒤 에러가 날 때 적용되며, 2개 hunk 중 1개만 보여 나머지 재시도 로직은 확인하지 못했습니다. 근거: `lib/error-handler.js:33-56` (일부만 봄)
- 이전에는 커스텀 content type parser 함수가 동기적으로 throw하면 try로 감싸지 않아 예외가 parser 실행 함수 밖으로 그대로 전파되었습니다. 이제 예외를 잡아 done(error)로 넘기므로 일반 에러 응답 경로를 탑니다. asString, asBuffer가 아닌 함수형 커스텀 파서에만 해당하며, 같은 파일의 캐시와 async context 보존 방식 변경은 7개 hunk 중 3개만 보입니다. 근거: `lib/content-type-parser.js:140-234` (일부만 봄), [v5.12.8](https://github.com/fastify/fastify/releases/tag/v5.12.8)
- 이전에는 reply.header('set-cookie', 배열)로 넘긴 배열을 그대로 저장해, 이후 같은 헤더를 추가하면 호출자의 배열에 값이 push되어 모듈 상수 배열이 요청마다 커질 수 있었습니다. 이제 배열을 복사해 저장합니다. set-cookie에 배열을 넘기는 경우에만 적용됩니다. 근거: `lib/reply.js:95-620` (일부만 봄), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6)
- 이전에는 reply.mediaType이 Fastify 내부 헤더 저장소의 content-type만 읽었습니다. 이제 reply.getHeader('content-type')를 거치며, 릴리스 노트에 따르면 raw 응답에 직접 설정한 헤더까지 반영합니다. content-type을 reply.raw에 직접 지정하고 reply.mediaType을 읽는 경우에만 결과가 달라집니다. 근거: `lib/reply.js:95-620` (일부만 봄), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6)

#### 내부 변경

- Content-Type 파싱 캐시가 LRU에서 FIFO(100개)로 바뀌었고, request.port 정규식이 모듈 수준으로 옮겨졌으며, 인스턴스 getDecorator는 getter를 한 번만 평가합니다. 릴리스 노트는 content-type parser 오버헤드 감소, 문자열 본문 1회 디코딩, 요청 자식 로거 레벨 재설정 생략 같은 성능 변경도 명시합니다. 관찰 가능한 동작 차이는 부수효과가 있는 getter 데코레이터에서만 생깁니다. 근거: `lib/content-type.js:1-88`, `lib/decorate.js:38-49`, `lib/request.js:20-267`, [v5.12.5](https://github.com/fastify/fastify/releases/tag/v5.12.5), [v5.12.6](https://github.com/fastify/fastify/releases/tag/v5.12.6)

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

- [#7268 os.networkInterfaces() can throw and crash the process when listening on 0.0.0.0](https://github.com/fastify/fastify/issues/7268): 0.0.0.0에 바인딩하면 주소 로깅 함수(logServerAddress)에서 보호 없이 호출되는 os.networkInterfaces()가 throw해 프로세스가 죽을 수 있다는 열린 이슈입니다. 우리는 logger: true를 쓰므로 0.0.0.0으로 listen한다면 해당될 가능성이 있다고 추측하지만, 이 범위에서 새로 생긴 문제인지는 증거에 없고 확인되지 않은 후보입니다.
- [#7231 Router-level errors (FST\_ERR\_MAX\_PARAM\_LENGTH, FST\_ERR\_BAD\_URL) bypass hooks, setErrorHandler and request logging](https://github.com/fastify/fastify/issues/7231): 라우터 수준 에러(FST\_ERR\_MAX\_PARAM\_LENGTH, FST\_ERR\_BAD\_URL)가 훅, setErrorHandler, 요청 로깅을 건너뛴다는 열린 이슈로, 5.9.0부터 5.12.8까지 보고되어 이번 업그레이드로 생기거나 고쳐지는 문제는 아닙니다. src/plugins/auth.ts:1의 onRequest 훅이 이런 요청에서 실행되지 않는다는 점만 알고 계시면 됩니다.
- [#7258 Using $ref in response work really strange/not at all](https://github.com/fastify/fastify/issues/7258): 5.12.8에서 응답 스키마의 $ref가 제대로 동작하지 않는다는 열린 이슈입니다. 보이는 사용처에는 응답 스키마가 없지만, 다른 라우트에서 $ref를 쓰는 응답 스키마가 있다면 확인이 필요합니다.

#### 우리 코드 영향

- `src/plugins/auth.ts:1`: FastifyPluginAsync의 시그니처 텍스트는 그대로이고 FastifyInstance, HTTPMethods, 훅 타입을 거쳐 변경으로 잡혔습니다. 보이는 decorateRequest와 onRequest 훅 코드는 변경된 런타임 경로와 겹치지 않으며, 플러그인 안에서 app.addresses() 결과를 AddressInfo로 다루는 곳이 있다면 타입 검사가 실패할 수 있습니다(types/instance.d.ts).
- `src/server.ts:1`: http2: true이므로 HTTP/2 trailer 처리 변경(lib/reply.js, GHSA-4mh8-r7rc-xpvc)과 헤더 전송 후 에러 시 연결 종료(lib/error-handler.js)가 이 서버에 그대로 적용됩니다. 에러 응답 코드 제한(lib/error-status.js)도 모든 라우트에 적용되어 400 이상 599 이하가 아닌 statusCode를 던지는 코드가 있으면 응답이 500으로 바뀝니다. FastifyRouterOptions에 추가된 compile 타입은 옵션을 주지 않으므로 영향이 없습니다.

#### 권장 조치

업그레이드를 진행하되 머지 전에 세 가지를 확인하시기 바랍니다. 첫째, TypeScript 타입 검사를 실행해 addresses() 반환형 확장 등 타입 변경으로 깨지는 곳이 없는지 확인하십시오. 둘째, 코드에서 400 이상 599 이하가 아닌 statusCode나 status를 가진 에러를 던지는 곳이 있는지 검색하십시오(이제 500으로 응답합니다). 셋째, http2: true 서버에서 reply.trailer나 스트림 응답을 쓰는 라우트가 있다면 동작을 직접 확인하십시오. 참고로 v5.12.8 노트에는 GHSA-389g-gv7q-r4x8, GHSA-4mh8-r7rc-xpvc 외의 보안 권고(GHSA-3qgw-9275-xf8w) 수정도 명시되어 있고, 5.12.8보다 새 버전은 증거에 없습니다.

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

<sub>bumplens, model: claude, package-lock.json, 5359fa8..88024ae, 분석 2026-11-27 02:56 UTC</sub>
