# bumplens

[English](README.md)

bumplens는 npm 의존성 버전을 바꾸는 PR을 검토하는 도구입니다. 바뀐 패키지마다 배포된 두 버전의 tarball을 비교하고, 그 버전 범위에 알려진 이슈를 모으고, 우리 코드가 그 패키지를 어디서 쓰는지 찾은 뒤, PR에 판정(안전, 검토 필요, 위험)을 담은 댓글 하나를 남깁니다.

보안 권고가 나왔을 때 패치 버전을 바로 merge해도 되는지 빨리 판단하려고 만들었습니다. 목표 버전은 고르지 않습니다. 그건 Renovate, Dependabot, 사람이 정합니다.

예시 리포트는 [axios 1.11.0 → 1.12.0](docs/example-report.ko.md)(타입 변경, 새 취약점, 후속 버전 제안이 있는 직접 의존성)과 [express 4.21.1 → 4.21.2](docs/example-report-express.ko.md)(의존 경로 그림이 있는 전이 의존성 path-to-regexp 업데이트)를 참고하세요.

<!-- example:start -->

## 예시: axios 1.16.0 → 1.21.1

pnpm 12 저장소에서 axios를 1.16.0에서 1.21.1로 올린 PR에 bumplens가 남기는 댓글입니다. `src/client.ts`와 `src/retry.ts` 두 파일이 axios를 쓰고, 실제 npm registry, OSV, GitHub를 조회했으며 LLM은 `claude -p --tools "" --strict-mcp-config`를 썼습니다. CLI로 실행해 사용처는 경로로만 나오고, GitHub Action에서는 분석한 커밋의 해당 줄 링크가 됩니다. 패키지 상세는 댓글에서처럼 접혀 있습니다.

<!-- markdownlint-disable MD024 MD033 -->

### bumplens 의존성 변경 분석

> [!WARNING]
> **사람이 검토할 항목이 있는 변경이 있습니다.** 분석 1개: 🟡 검토 필요 1. 분석하지 않은 변경 4개.
>
> - `axios` 1.16.0 → 1.21.1, 🟡 검토 필요: 사용 중인 `AxiosError` 선언 변경 외 3건 (결정론적 규칙). 보안 변화: 해소 20, 신규 0, 남음 0. 주요 변경: 1.21.0의 헤더 기본값 인식 규칙 변경, 순환 params 거부와 폼 직렬화 정렬, Node 프록시 터널과 NO\_PROXY 처리 개편, AxiosError 스택과 cause 표현 변경, response.dur….
>
> 판정 방식과 용어는 맨 아래 "이 리포트 읽는 법"에 있습니다.

| 패키지 | 버전 | 구분 | 주요 변경 | 판정 | 사유 | 근거 수집 |
|---|---|---|---|---|---|---|
| `axios` | 1.16.0 → 1.21.1 | 직접, minor | 1.21.0의 헤더 기본값 인식 규칙 변경, 순환 params 거부와 폼 직렬화 정렬, Node 프록시 터널과 NO\_PROXY 처리 개편, AxiosError 스택과 cause 표현 변경, response.dur… | 🟡 검토 필요 | 쓰는 `AxiosError` 선언 변경 외 3건 | 모두 수집됨 |
| `agent-base` | - → 6.0.2 | 전이, 추가 | - | - | - | - |
| `debug` | - → 4.4.3 | 전이, 추가 | - | - | - | - |
| `https-proxy-agent` | - → 5.0.1 | 전이, 추가 | - | - | - | - |
| `ms` | - → 2.1.3 | 전이, 추가 | - | - | - | - |

<details><summary><b>axios</b> 1.16.0 → 1.21.1: 🟡 검토 필요, 쓰는 <code>AxiosError</code> 선언 변경 외 3건</summary>

#### 무엇이 바뀌었나 (1.16.0 → 1.21.1)

**한 줄 요약**: 1.21.0의 헤더 기본값 인식 규칙 변경, 순환 params 거부와 폼 직렬화 정렬, Node 프록시 터널과 NO\_PROXY 처리 개편, AxiosError 스택과 cause 표현 변경, response.duration 추가가 핵심이며, 보이는 사용처에서 직접 깨지는 지점은 확인되지 않았습니다.

##### ⚠️ 깨질 수 있는 변경

- 이전에는 커스텀 클래스 인스턴스도 공통 헤더 기본값이나 메서드별 헤더 기본값으로 취급될 수 있었습니다. 1.21.0부터는 plain object, null-prototype 맵, 호환되는 AxiosHeaders 인스턴스만 기본값으로 인식하고, \`Link\` 같은 리터럴 헤더는 그대로 보존합니다. 이 내용은 노트가 명시한 것이며, diff에서는 defaults와 Axios 코어에 \`methodList\` import가 추가된 것만 보이고 나머지는 잘려 있습니다. 메서드 이름과 겹치는 헤더 키 처리가 바뀐 것으로 추정되나 확인되지 않았습니다. defaults.headers에 커스텀 클래스 인스턴스를 넣는 경우에 해당하며, 이 경우 plain 맵으로 바꿔야 한다고 노트는 적고 있습니다. _(동작 변경)_ 근거: CHANGELOG.md 1.21.0, [v1.21.0](https://github.com/axios/axios/releases/tag/v1.21.0), `lib/defaults/index.js:7-13` (일부만 봄), `lib/core/Axios.js:6-11` (일부만 봄)
- 1.21.0 노트에 따르면 어댑터 간 인코딩 바이트 계산, multipart 업로드, 프록시 라우팅, same-origin 판정, params 병합, 폼 직렬화를 통일했습니다. 순환 참조가 있는 params는 이제 \`ERR\_BAD\_OPTION\_VALUE\`로 reject되고, 희소(sparse) 배열이나 인덱스가 아닌 숫자 키 폼 필드는 키 형태로 직렬화됩니다(노트 원문이 잘려 정확한 출력 형태는 미확인). diff에서는 mergeConfig의 \`assertParamsAcyclic\` import, fetch 어댑터의 신규 \`createMultipartBody\` 사용, CRLF 정규화와 필드명 이스케이프(\`\\r\`, \`\\n\`, \`"\`)를 하는 신규 \`formDataToBlob\`이 보입니다. params에 순환 객체를 넘기거나, 희소 배열이나 숫자 키 객체를 폼으로 직렬화하거나, fetch 어댑터로 multipart를 보낼 때 해당합니다. _(동작 변경)_ 근거: CHANGELOG.md 1.21.0, `lib/core/mergeConfig.js:2-10` (일부만 봄), `lib/core/createMultipartBody.js:1-7` (일부만 봄), `lib/adapters/fetch.js:3-9` (일부만 봄), `lib/helpers/formDataToBlob.js:1-10` (일부만 봄)

##### 동작 변경

- Node http 어댑터에 \`https-proxy-agent\` import가 추가됐고(27개 hunk 중 1개만 표시되어 사용 방식은 미확인), 의존성으로 \`https-proxy-agent ^5.0.1\`이 새로 들어왔습니다. 노트에 따르면 HTTPS CONNECT 터널은 이제 명시적 \`httpsAgent\`가 있으면 그 TLS 옵션을, 없으면 \`https.globalAgent\`의 TLS 옵션을 origin에 적용하므로 프로세스 전역 커스텀 CA가 터널에도 적용됩니다. NO\_PROXY 판정에서는 루프백 호스트 목록에 \`0.0.0.0\`이 추가되고, \`domainToASCII\` 변환과 끝 점 제거가 들어갔습니다. 또한 CIDR 형식 NO\_PROXY 항목이 무시되던 문제가 해결 목록에 있습니다. Node에서 proxy 옵션이나 HTTP(S)\_PROXY, NO\_PROXY 환경변수를 쓸 때만 해당하며, 이 경우 일부 요청의 프록시 경유 여부와 터널 TLS 검증 결과가 이전과 달라질 수 있습니다. 근거: `package.json dependencies.https-proxy-agent`, `lib/adapters/http.js:3-9` (일부만 봄), CHANGELOG.md 1.21.0, `lib/helpers/shouldBypassProxy.js:1-14` (일부만 봄), [GHSA-44g4-m2mj-wpvx](https://osv.dev/vulnerability/GHSA-44g4-m2mj-wpvx)
- 1.21.0 노트에 따르면 짧게 재구성된 요청 스택을 보존하고, 감싼 원본 에러 스택을 \`error.stack\`의 \`Caused by:\` 아래에 덧붙입니다. 1.18.1 노트는 순환 참조 문제를 막기 위해 \`AxiosError#cause\`를 non-enumerable로 바꿨다고 적습니다(본문 잘림). diff에서는 \`REDACTED\` 상수가 export로 바뀐 것만 보이며, 2개 hunk 중 1개만 표시됩니다. 타입 분석상 import와 require 양쪽에서 AxiosError의 config, constructor, from, response 멤버 선언이 바뀌었으나 구체적 차이는 증거에 없습니다. \`error.stack\` 문자열을 파싱하는 코드, 스프레드나 Object.keys로 cause를 꺼내는 코드, AxiosError를 직접 생성하거나 확장하는 TS 코드에서 차이가 날 수 있습니다. _(우리 코드가 쓰는 API)_ 근거: CHANGELOG.md 1.21.0, [v1.18.1](https://github.com/axios/axios/releases/tag/v1.18.1), `lib/core/AxiosError.js:3-9` (일부만 봄), `axios: AxiosError changed`
- 이전에는 \`formDataToJSON\`에 중첩 깊이 제한이 없어 과도한 재귀가 가능했습니다. 이제 이 함수는 \`toFormData\`의 \`DEFAULT\_FORM\_DATA\_MAX\_DEPTH\`를 넘는 깊이에서 AxiosError를 throw합니다(7개 hunk 중 1개만 표시되며 한도 값은 diff에 없음). 1.16.1 노트는 같은 함수의 프로토타입 오염 방어 강화도 적고 있습니다. FormData를 JSON으로 변환할 때 매우 깊게 중첩된 필드명을 쓰는 경우에만 해당합니다. 근거: `lib/helpers/formDataToJSON.js:1-11` (일부만 봄), [GHSA-42h9-826w-cgv3](https://osv.dev/vulnerability/GHSA-42h9-826w-cgv3), [v1.16.1](https://github.com/axios/axios/releases/tag/v1.16.1)

##### 새 기능

- \`transitional\` 기본값에 \`advertiseZstdAcceptEncoding: false\`, \`validateStatusUndefinedResolves: true\`, \`encodeBasicAuthUsername: false\` 세 키가 추가됐습니다(diff 전체 표시). 이름으로 보아 각각 1.17.0의 Node HTTP zstd 해제 지원, 1.18.0의 validateStatus 설정 의미 개선, 1.21.0의 XHR와 Fetch용 유니코드 Basic 인증 사용자명 지원과 연결된 것으로 보입니다. CHANGELOG.md 1.21.0는 기본값 false가 기존 인증 동작을 유지한다고 명시합니다. 나머지 두 플래그의 기본값이 기존 동작을 유지하는지는 키 이름에서 추정한 것일 뿐 diff로 확인되지는 않습니다. 새 동작은 해당 옵션을 바꿀 때 적용됩니다. 근거: `lib/defaults/transitional.js:5-11`, CHANGELOG.md 1.21.0, [v1.17.0](https://github.com/axios/axios/releases/tag/v1.17.0), [v1.18.0](https://github.com/axios/axios/releases/tag/v1.18.0)
- 1.21.0부터 응답에 밀리초 단위 \`response.duration\`이 추가되며, \`error.response\`가 있을 때도 포함됩니다. 측정 범위는 어댑터 실행이고 인터셉터와 transform은 제외되며, 스트림 응답은 스트림이 사용 가능해진 시점에 측정을 멈춥니다. 노트는 기존 \`duration\` 값을 axios가 덮어쓴다고 적지만 원문이 잘려 누가 넣은 값인지는 확인되지 않습니다. 1.21.1은 이 타이머 때문에 Next.js 프리렌더링이 실패하던 문제를 고쳤습니다. 응답 객체에 \`duration\`을 직접 넣던 코드만 영향을 받습니다. _(릴리즈 노트 기준)_ 근거: CHANGELOG.md 1.21.0, [v1.21.1](https://github.com/axios/axios/releases/tag/v1.21.1)

##### 버그 수정

- 타입 선언에서 \`create\`, \`default\`, \`isCancel\` export가 바뀌었고, AxiosRequestConfig, AxiosResponse, AxiosHeaders, TransitionalOptions 등 다수 타입을 경유합니다. 구체적 시그니처 차이는 증거에 없습니다. 1.21.0은 응답 제네릭이 풀리지 않은 상태로 선언을 emit할 때 나던 \`TS2527\`을 response-default 마커 타입 공개로 해결했고(ESM, CommonJS 모두), 1.21.1은 \`getAdapter\` 타이핑을 수정했습니다. 1.20.0 노트는 Breaking Changes &amp; Deprecations 섹션에 RFC 9110 상태 코드 별칭(ContentTooLarge(413) 등) 추가를 적고 있습니다. 다만 원문이 잘려 기존 이름이 폐기됐는지는 확인되지 않습니다. 이 항목은 TypeScript 컴파일 시점과 HttpStatusCode 사용 시에 해당합니다. _(우리 코드가 쓰는 API)_ 근거: `axios: create changed`, `axios: default changed`, `axios: isCancel changed`, CHANGELOG.md 1.21.0, [v1.21.1](https://github.com/axios/axios/releases/tag/v1.21.1), [v1.20.0](https://github.com/axios/axios/releases/tag/v1.20.0)
- HTTP/2 세션 관리가 Node 전용 신규 \`Http2Sessions\` 헬퍼로 분리됐습니다(diff 잘림). 노트에 따르면 GOAWAY 직후에는 세션을 재사용하지 않고, drain 중인 세션은 프로세스 종료를 늦추는 idle 타이머를 걸지 않습니다. 해결된 취약점 목록에는 HTTP/2 어댑터의 DNS lookup 및 프록시 제어 우회와 세션 초기화 시 처리되지 않은 'error' 이벤트가 있습니다. Node에서 HTTP/2 전송을 사용할 때만 해당합니다. 근거: `lib/helpers/Http2Sessions.js:1-8` (일부만 봄), CHANGELOG.md 1.21.0, [GHSA-3pq3-5fj3-cg6v](https://osv.dev/vulnerability/GHSA-3pq3-5fj3-cg6v), [GHSA-542g-h47m-68v8](https://osv.dev/vulnerability/GHSA-542g-h47m-68v8)
- Fetch 어댑터는 암묵적 \`cache: 'default'\`를 거부하는 Cloudflare Workers 같은 런타임에서 요청이 다시 동작하도록 고쳤고, 명시적으로 지정한 설정은 유지합니다. 또한 런타임 래퍼가 원인 에러를 바꿔도 응답 크기 실패가 \`ERR\_BAD\_RESPONSE\`와 요청 컨텍스트를 유지합니다. XHR 어댑터는 지원 환경에서 XSRF 토큰을 비동기 Cookie Store로 읽고, 완료, 실패, 타임아웃, 취소 시 업로드와 다운로드 진행 리스너를 제거합니다. 취소와 타임아웃 신호를 합치는 \`composeSignals\` 본문도 다시 작성됐으나 diff가 잘려 동작 차이는 확인되지 않습니다. 브라우저 환경이나 fetch 어댑터를 쓰는 런타임에서 해당합니다. 근거: CHANGELOG.md 1.21.0, `lib/adapters/xhr.js:3-7` (일부만 봄), `lib/helpers/composeSignals.js:3-5` (일부만 봄)
- \`\_\_proto\_\_\`라는 이름의 헤더를 AxiosHeaders 인스턴스의 프로토타입을 바꾸지 않고 보존합니다. \`has()\`, \`delete()\`, \`clear()\`에 넘기는 함수 매처는 이제 headers 인스턴스를 \`this\`로 받습니다. 헤더 값 정화는 기존 정규식 상수 대신 \`sanitizeHeaderValue\` 헬퍼로 옮겨진 것으로 보입니다(10개 hunk 중 1개만 표시). URL 스킴과 data URL의 Base64 표기를 대소문자 구분 없이 받고, 퍼센트 인코딩된 Base64 data URL 디코딩을 고쳤습니다. 숫자 문자열 형태의 인터셉터 ID로 인터셉터를 제거하는 동작도 registry 압축 이후까지 포함해 복구됐습니다. 각 기능을 쓸 때만 해당합니다. 근거: CHANGELOG.md 1.21.0, `lib/core/AxiosHeaders.js:2-12` (일부만 봄), `lib/helpers/estimateDataURLDecodedBytes.js:1` (일부만 봄), `lib/core/InterceptorManager.js:2-13` (일부만 봄)

##### 내부 변경

- \`follow-redirects\` 범위가 ^1.16.0에서 ^1.16.2로 올라갔고, 1.21.1 노트는 이를 공개된 CVE 대응이라고 적습니다. \`form-data\`는 ^4.0.5에서 ^4.0.6으로 올라갔으며, 1.19.0 노트는 이를 보안 하한 상향이라고 적습니다. 락파일을 갱신하면 두 패키지도 함께 바뀝니다. 근거: `package.json dependencies.follow-redirects`, `package.json dependencies.form-data`, [v1.21.1](https://github.com/axios/axios/releases/tag/v1.21.1), [v1.19.0](https://github.com/axios/axios/releases/tag/v1.19.0)

<details><summary>변경 근거 (CHANGELOG, 릴리즈 노트, 바뀐 파일, package.json)</summary>

- **`CHANGELOG.md`의 1.21.0, 1.19.0, 1.18.0, 1.17.0, 1.16.1 항목**
  - 1.21.0 ⚠️ Breaking Changes &amp; Deprecations: Header Defaults: Only plain objects, null-prototype maps, and compatible \`AxiosHeaders\` instances are treated as common or method-specific defaults; literal headers such as \`Link\` are now preserved. Applications using custom class instances as defaults must convert them to plain maps, for example \`…
  - 1.21.0 🚀 New Features: Response Timing: Added \`response.duration\`, in milliseconds, including on \`error.response\` when present. Timing measures adapter execution and excludes interceptors and transforms; streamed responses stop timing when the stream becomes available. Axios replaces any existing \`duration\` value supplie…
  - 1.21.0 🚀 New Features: UTF-8 Basic Authentication: Added \`transitional.encodeBasicAuthUsername: true\` to support Unicode usernames in XHR and Fetch requests. The option defaults to \`false\`, preserving existing authentication behavior; applications opting in should supply the original Unicode username and remove manual pr…
  - 1.21.0 🐛 Bug Fixes: Fetch Compatibility: Restored requests in runtimes such as Cloudflare Workers that reject the implicit \`cache: 'default'\`, while preserving explicit caller settings. Response-size failures now retain their original \`ERR\_BAD\_RESPONSE\` and request context when runtime wrappers replace the underlying …
  - 1.21.0 🐛 Bug Fixes: Runtime Consistency: Aligned encoded-byte size accounting, multipart uploads, proxy routing, same-origin resolution, parameter merging, and form serialization across adapters. Circular parameters now reject with \`ERR\_BAD\_OPTION\_VALUE\`, and sparse or non-index numeric form fields serialize as keyed …
  - 1.21.0 🐛 Bug Fixes: Header Handling: Preserved headers named \`\_\_proto\_\_\` using safe casing without changing the \`AxiosHeaders\` instance prototype. Function matchers in \`has()\`, \`delete()\`, and \`clear()\` now receive the headers instance as \`this\`, matching their declared contract. (#11134, #11216)
  - 1.21.0 🐛 Bug Fixes: URL and Data URL Parsing: Accepted case-insensitive supported URL schemes and Base64 markers, and corrected decoding of percent-encoded Base64 data URLs. Node data URL allocation estimates remain aligned with decoding so configured size limits apply before allocation. (#11138, #11163, #11294)
  - 1.21.0 🐛 Bug Fixes: Error Diagnostics: Preserved short reconstructed request stacks and appended wrapped error stacks under \`Caused by:\` so tooling that reads only \`error.stack\` retains the original failure context. (#11132, #11142)
  - 1.21.0 🐛 Bug Fixes: Interceptor Removal: Restored removal through canonical numeric-string interceptor IDs, including after registry compaction. (#11139)
  - 1.21.0 🐛 Bug Fixes: Proxy TLS: HTTPS CONNECT tunnels now apply current origin TLS options from an explicit \`httpsAgent\`, or from \`https.globalAgent\` when no explicit agent is supplied. This preserves process-wide custom CA settings through proxy tunnels. (#11178)
  - 1.21.0 🐛 Bug Fixes: XHR Lifecycle: Used asynchronous Cookie Store reads for XSRF tokens where supported, preserving cookie fallback, timeout accounting, and cancellation. Upload and download progress listeners are now removed on completion, failure, timeout, and cancellation. (#11166, #11225)
  - 1.21.0 🐛 Bug Fixes: HTTP/2 Sessions: Stopped reusing sessions immediately after GOAWAY and prevented draining sessions from scheduling idle timers that could delay process exit. (#11210)
  - 1.21.0 🐛 Bug Fixes: TypeScript Declarations: Exposed the response-default marker as a public type to resolve \`TS2527\` when consumers emit declarations involving unresolved response generics, covering both ESM and CommonJS. (#11125)
  - 1.21.0 🔧 Maintenance &amp; Chores: Configuration Performance: Reduced request configuration merge overhead, particularly for requests with many headers, while preserving merge semantics and prototype-pollution guards. (#11208)
  - 1.21.0 🔧 Maintenance &amp; Chores: Same-Origin Checks: Removed obsolete Internet Explorer detection without changing origin decisions in supported environments. (#11174)
  - … 외 63개
- **범위 안 릴리즈 노트**: [v1.16.1](https://github.com/axios/axios/releases/tag/v1.16.1), [v1.17.0](https://github.com/axios/axios/releases/tag/v1.17.0), [v1.18.0](https://github.com/axios/axios/releases/tag/v1.18.0), [v1.18.1](https://github.com/axios/axios/releases/tag/v1.18.1), [v1.19.0](https://github.com/axios/axios/releases/tag/v1.19.0), [v1.20.0](https://github.com/axios/axios/releases/tag/v1.20.0), [v1.21.0](https://github.com/axios/axios/releases/tag/v1.21.0) (본문 일부 잘림), [v1.21.1](https://github.com/axios/axios/releases/tag/v1.21.1)
- **바뀐 코드 파일**
  - `lib/adapters/http.js` (수정, 787줄)
  - `lib/adapters/fetch.js` (수정, 406줄)
  - `lib/helpers/shouldBypassProxy.js` (수정, 348줄)
  - `lib/utils.js` (수정, 310줄)
  - `lib/core/mergeConfig.js` (수정, 265줄)
  - `lib/helpers/estimateDataURLDecodedBytes.js` (수정, 191줄)
  - `lib/adapters/xhr.js` (수정, 186줄)
  - `lib/core/AxiosHeaders.js` (수정, 151줄)
  - `lib/core/Axios.js` (수정, 142줄)
  - `lib/core/InterceptorManager.js` (수정, 126줄)
  - … +34
- 그 밖에 바뀐 파일: 타입 2, 번들 6, 문서 1, 기타 6
- **package.json 변화**
  - `dependencies.follow-redirects`: `"^1.16.0"` → `"^1.16.2"`
  - `dependencies.form-data`: `"^4.0.5"` → `"^4.0.6"`
  - `dependencies.https-proxy-agent`: - → `"^5.0.1"`

</details>
| 축 | 판정 근거 | 수집한 범위 |
|---|---|---|
| 📦 변경 내용 | 판정에 직접 쓰지 않음 (LLM 해석 참고) | 파일 61개 변경 (추가 9, 삭제 4), 코드 44, 번들 6, 타입 2, 문서 1, 기타 6, API `axios` import 조건 44개 변경, API `axios` require 조건 38개 변경, package.json 3건, diff 발췌 59,963자 수집 (파일 47개), LLM에 diff 발췌 19개 전달 (일부만 18개), LLM 변경 요약 12개 |
| 🛡️ 알려진 이슈 | 없음 | OSV ID 20개 (상세 10개 조회), 해소 20, upstream 이슈 후보 10개 (확정 아님), 범위 안 릴리즈 노트 8개, deprecated 아님 |
| 🎯 우리 코드 | 🟡 쓰는 `AxiosError` 선언 변경, 🟡 쓰는 `create` 선언 변경, 🟡 쓰는 `default` 선언 변경, 외 1건 | 참조 지점 2개 (파일 2개), 바뀐 선언을 쓰는 지점 2개 |

#### 확인할 것

- `AxiosError` 선언이 바뀌었습니다 (import): `…class AxiosError<T = unknown, D = any> extends Error` → `…class AxiosError<T = unknown, D = any, P = any> extends Error`, `config` 변경 (`config?: InternalAxiosRequestConfig<D>;` → `config?: InternalAxiosRequestConfig<D, P>;`), `constructor` 변경 (`…config?: InternalAxiosRequestConfig<D>, request?: any, response?: AxiosResponse<T, D>);` → `…config?: InternalAxiosRequestConfig<D, P>, request?: any, response?: AxiosResponse<T, D, {}, P>);`), `from` 변경 (`static from<T = unknown, D = any>(error: Error \| unknown, code?: string, config?: InternalAxiosRequ…` → `static from<T = unknown, D = any, P = any>(error: Error \| unknown, code?: string, config?: Internal…`), 외 1건. 쓰는 곳: `src/client.ts:1`, `src/retry.ts:1`. 타입 검사와 이 경로의 동작을 확인하세요.
- `isCancel` 선언이 바뀌었습니다 (import): `export function isCancel<T = any>(value: any): value is CanceledError<T>;` → `export function isCancel<T = any, D = any, P = any>(value: any): value is CanceledError<T, D, P>;`. 쓰는 곳: `src/retry.ts:1`. 타입 검사와 이 경로의 동작을 확인하세요.
- `AxiosError` 선언이 바뀌었습니다 (require): `type AxiosError<T = unknown, D = any> = InternalAxiosError<T, D>;` → `type AxiosError<T = unknown, D = any, P = any> = InternalAxiosError<T, D, P>;`. 쓰는 곳: `src/client.ts:1`, `src/retry.ts:1`. 타입 검사와 이 경로의 동작을 확인하세요.
- `default` 선언이 바뀌었습니다 (require): `declare namespace axios { type AxiosError<T = unknown, D = any> = InternalAxiosError<T, D>; interfa…` → `declare namespace axios { interface AxiosResponseDefault { readonly [axiosResponseDefault]: true; }…`. 쓰는 곳: `src/client.ts:1`. 타입 검사와 이 경로의 동작을 확인하세요.
- `create` 선언은 같고 참조하는 타입(Axios, AxiosDefaults, AxiosHeaderParameters 외 24건)이 바뀌었습니다 (import). 쓰는 곳: `src/client.ts:1`. 그 타입을 쓰는 부분을 확인하세요.
- `default` 선언은 같고 참조하는 타입(Axios, AxiosDefaults, AxiosError 외 25건)이 바뀌었습니다 (import). 쓰는 곳: `src/client.ts:1`. 그 타입을 쓰는 부분을 확인하세요.

#### 바뀐 선언과 import 관계

```mermaid
flowchart LR
  subgraph ours["우리 코드"]
    n1["src/client.ts"]
    n2["src/retry.ts"]
  end
  subgraph pkg["axios 1.16.0 → 1.21.1"]
    n3["AxiosError [import] (변경)"]:::changed
    n4["AxiosError [require] (변경)"]:::changed
    n5["default [require] (변경)"]:::changed
    n6["isCancel (변경)"]:::changed
    n7["create (참조 타입 변경)"]:::via
    n8["default [import] (참조 타입 변경)"]:::via
  end
  n1 --> n3
  n1 --> n4
  n1 --> n5
  n1 --> n7
  n1 --> n8
  n2 --> n3
  n2 --> n6
  n2 --> n4
  classDef importer fill:#f6f8fa,stroke:#57606a,color:#24292f
  classDef target fill:#fff8c5,stroke:#9a6700,color:#4d2d00
  classDef removed fill:#ffebe9,stroke:#cf222e,color:#82071e
  classDef changed fill:#fff8c5,stroke:#9a6700,color:#4d2d00
  classDef via fill:#ddf4ff,stroke:#0969da,color:#0a3069
```

- `src/client.ts`: `AxiosError [import]` 변경, `AxiosError [require]` 변경, `default [require]` 변경, `create` 참조 타입 변경, `default [import]` 참조 타입 변경
- `src/retry.ts`: `AxiosError [import]` 변경, `AxiosError [require]` 변경, `isCancel` 변경

#### 판정 근거

- 사용 중인 `AxiosError` 선언 변경
- 사용 중인 `create` 선언 변경
- 사용 중인 `default` 선언 변경
- 사용 중인 `isCancel` 선언 변경

#### 수집된 사실

**근거 수집**: 배포물 수집됨, 파일 diff 수집됨, API 수집됨, 사용처 수집됨, 취약점 수집됨, registry 수집됨, release 수집됨, 이슈 수집됨

- **공개 API 변화** (`axios`, import, bundled)
  - ⚠️ `AxiosError` changed \[config changed, constructor changed, from changed, response changed\]
  - ⚠️ `create` changed (via Axios, AxiosDefaults, AxiosHeaderParameters, AxiosHeaderParser, AxiosHeaders, AxiosHeaders.parseParameters, AxiosInstance, AxiosInterceptorManager, AxiosRequestConfig, AxiosRequestConfig.P, AxiosResponse, AxiosResponse.H, AxiosResponse.T, AxiosResponseDefault, AxiosResponseHeaders, AxiosResponseResult, CancelToken, CreateAxiosDefaults, CreateAxiosDefaults.P, CustomParamsSerializer, HttpStatusCode, InternalAxiosRequestConfig, P, ParamsSerializerOptions, R, RawAxiosResponseHeaders, TransitionalOptions)
  - ⚠️ `default` changed (via Axios, AxiosDefaults, AxiosError, AxiosError.P, AxiosHeaderParameters, AxiosHeaders, AxiosHeaders.parseParameters, AxiosInstance, AxiosRequestConfig, AxiosResponse, AxiosResponseDefault, AxiosResponseResult, AxiosStatic, Cancel, CancelStatic, CancelToken, CanceledError, CanceledError.D, CanceledError.P, ContentType, CreateAxiosDefaults, HttpStatusCode, InternalAxiosRequestConfig, P, getAdapter, isAxiosError, isCancel, mergeConfig)
  - ⚠️ `isCancel` changed
  - `Axios` changed \[delete changed, get changed, head changed, options changed, patch changed, patchForm changed, post changed, postForm changed, put changed, putForm changed, query changed, request changed\]
  - `AxiosAdapter` changed (via AxiosHeaders, AxiosPromise, AxiosRequestConfig, AxiosRequestConfig.P, AxiosResponse, AxiosResponse.P, CancelToken, CustomParamsSerializer, D, HttpStatusCode, InternalAxiosRequestConfig, InternalAxiosRequestConfig.P, P, ParamsSerializerOptions, TransitionalOptions)
  - `AxiosDefaults` changed
  - `AxiosHeaderParameters` added
  - `AxiosHeaderValue` changed (via AxiosHeaderParameters, AxiosHeaders, AxiosHeaders.parseParameters)
  - `AxiosHeaders` changed \[get changed, parseParameters added, set changed, toJSON changed, toString added\]
  - … +34
- **공개 API 변화** (`axios`, require, bundled)
  - ⚠️ `AxiosError` changed
  - ⚠️ `default` changed
  - `AxiosAdapter` changed (via AxiosHeaders, D, HttpStatusCode, P, axios.AxiosPromise, axios.AxiosRequestConfig, axios.AxiosRequestConfig.P, axios.AxiosResponse, axios.AxiosResponse.P, axios.CancelToken, axios.CustomParamsSerializer, axios.InternalAxiosRequestConfig, axios.InternalAxiosRequestConfig.P, axios.ParamsSerializerOptions, axios.TransitionalOptions)
  - `AxiosAdapterConfig` changed (via D, P, axios.AxiosPromise, axios.AxiosRequestConfig, axios.AxiosResponse, axios.InternalAxiosRequestConfig, axios.InternalAxiosRequestConfig.P)
  - `AxiosDefaults` changed
  - `AxiosHeaderParameters` added
  - `AxiosHeaderValue` changed (via AxiosHeaders, AxiosHeaders.parseParameters, axios.AxiosHeaderParameters)
  - `AxiosInstance` changed \[() changed\]
  - `AxiosInterceptorHandler` changed (via AxiosHeaders, HttpStatusCode, axios.AxiosRequestConfig, axios.AxiosRequestConfig.P, axios.CancelToken, axios.CustomParamsSerializer, axios.InternalAxiosRequestConfig, axios.InternalAxiosRequestConfig.P, axios.ParamsSerializerOptions, axios.TransitionalOptions)
  - `AxiosInterceptorManager` changed (via AxiosHeaders, axios.AxiosRequestConfig, axios.AxiosResponse, axios.AxiosResponse.P, axios.InternalAxiosRequestConfig, axios.InternalAxiosRequestConfig.P)
  - … +28
- **참조 지점 2개**
  - `src/client.ts:1` `axios`
  - `src/retry.ts:1` `axios`
- **취약점 심각도**

  | 구분 | CRITICAL | HIGH | MODERATE | LOW | 미확인 |
  |---|---|---|---|---|---|
  | 해소 | 0 | 3 | 7 | 0 | 10 |

  OSV ID 기준입니다. 상세는 20개 중 10개만 조회해 나머지는 심각도 미확인입니다.

- **이번 변경으로 벗어나는 취약점**
  - [GHSA-3pq3-5fj3-cg6v](https://osv.dev/vulnerability/GHSA-3pq3-5fj3-cg6v) (HIGH): Axios: HTTP/2 adapter bypasses configured DNS lookup and proxy controls
  - [GHSA-42h9-826w-cgv3](https://osv.dev/vulnerability/GHSA-42h9-826w-cgv3) (MODERATE): Axios: Excessive recursion in formDataToJSON can cause denial of service
  - [GHSA-44g4-m2mj-wpvx](https://osv.dev/vulnerability/GHSA-44g4-m2mj-wpvx) (MODERATE): Axios: CIDR-form NO\_PROXY entries are ignored, causing proxy exclusion bypass for internal IP ranges
  - [GHSA-4hqw-qxg8-jxx2](https://osv.dev/vulnerability/GHSA-4hqw-qxg8-jxx2) (MODERATE): Axios: Fetch Adapter Header Injection via Inherited FormData getHeaders
  - [GHSA-542g-h47m-68v8](https://osv.dev/vulnerability/GHSA-542g-h47m-68v8) (HIGH): Axios: Denial of Service via Unhandled 'error' Event in HTTP/2 ClientHttp2Session Initialization
  - [GHSA-7q8q-rj6j-mhjq](https://osv.dev/vulnerability/GHSA-7q8q-rj6j-mhjq) (MODERATE): Axios: Nested axios option objects can consume polluted prototype values
  - [GHSA-9fr6-4gfg-395g](https://osv.dev/vulnerability/GHSA-9fr6-4gfg-395g) (MODERATE): Axios: Prototype-Pollution Gadget in the Default Instance Allows Inherited Object.prototype.method to Override HTTP Method
  - [GHSA-f4gw-2p7v-4548](https://osv.dev/vulnerability/GHSA-f4gw-2p7v-4548) (MODERATE): Axios: NO\_PROXY bypass for 0.0.0.0 local addresses in axios
  - [GHSA-gcfj-64vw-6mp9](https://osv.dev/vulnerability/GHSA-gcfj-64vw-6mp9) (HIGH): Axios Node HTTP adapter can use an inherited proxy after interceptor config cloning
  - [GHSA-hcpx-6fm6-wx23](https://osv.dev/vulnerability/GHSA-hcpx-6fm6-wx23) (MODERATE): Axios form serializer maxDepth bypass via {} metatoken
  - … +10
- 대상 버전 배포 후 17일
- **범위 안 릴리즈 노트**: [v1.16.1](https://github.com/axios/axios/releases/tag/v1.16.1), [v1.17.0](https://github.com/axios/axios/releases/tag/v1.17.0), [v1.18.0](https://github.com/axios/axios/releases/tag/v1.18.0), [v1.18.1](https://github.com/axios/axios/releases/tag/v1.18.1), [v1.19.0](https://github.com/axios/axios/releases/tag/v1.19.0), [v1.20.0](https://github.com/axios/axios/releases/tag/v1.20.0), [v1.21.0](https://github.com/axios/axios/releases/tag/v1.21.0), [v1.21.1](https://github.com/axios/axios/releases/tag/v1.21.1)
- **관련 이슈 후보**
  - [#11495 AxiosHeaders#toString() joins multi-value headers on one line, merging Set-Cookie values](https://github.com/axios/axios/issues/11495) (open)
  - [#11493 Fetch adapter sends credentials: 'omit' for withCredentials: false, dropping same-origin cookies](https://github.com/axios/axios/issues/11493) (open)
  - [#11505 Fetch adapter times out after 1 ms when timeout exceeds 2^31-1 ms](https://github.com/axios/axios/issues/11505) (open)
  - [#11450 maxRate transfers stall when the system clock moves backwards](https://github.com/axios/axios/issues/11450) (open)
  - [#11460 Node HTTP multipart serializer does not normalize line endings in field names](https://github.com/axios/axios/issues/11460) (open)
  - [#11494 Default transformRequest matches Content-Type media types case-sensitively](https://github.com/axios/axios/issues/11494) (open)
  - [#11446 fetch adapter: stream responses without a body leave the abort listener and timeout timer behind](https://github.com/axios/axios/issues/11446) (open)
  - [#11448 http adapter: a form-data request canceled while its length is computed is still sent](https://github.com/axios/axios/issues/11448) (open)
  - [#11463 In-flight HTTP upload cancellation leaves an adapter-created Blob reader open](https://github.com/axios/axios/issues/11463) (open)
  - [#11440 http adapter: req.setTimeout(0) via follow-redirects leaves a socket destroy listener that breaks other clients sharing http.globalAgent (socket hang up)](https://github.com/axios/axios/issues/11440) (open)
- diff 발췌 59,963자 수집, 생략 0개 파일, LLM에는 19개 파일 전달 (프롬프트 예산)

#### LLM 해석

##### 알려진 이슈

- [#11495 AxiosHeaders#toString() joins multi-value headers on one line, merging Set-Cookie values](https://github.com/axios/axios/issues/11495): 열린 이슈이며 본문과 댓글이 없어 미확인 후보입니다. 보이는 사용처(src/client.ts:1, src/retry.ts:1)에는 AxiosHeaders#toString 호출이 없어 관련성은 낮아 보입니다.
- [#11493 Fetch adapter sends credentials: 'omit' for withCredentials: false, dropping same-origin cookies](https://github.com/axios/axios/issues/11493): fetch 어댑터에서 withCredentials: false일 때 같은 출처 쿠키가 빠진다는 미확인 후보입니다. 우리 인스턴스가 브라우저에서 fetch 어댑터로 동작한다면 인증 흐름에 영향이 있을 수 있으나, 어댑터 설정은 증거에 없습니다.
- [#11505 Fetch adapter times out after 1 ms when timeout exceeds 2^31-1 ms](https://github.com/axios/axios/issues/11505): timeout이 2^31-1 ms를 넘으면 1 ms 만에 타임아웃된다는 미확인 후보입니다. 매우 큰 timeout을 fetch 어댑터와 함께 쓸 때만 src/retry.ts:1 재시도 로직에 영향을 줄 수 있습니다.
- [#11450 maxRate transfers stall when the system clock moves backwards](https://github.com/axios/axios/issues/11450): maxRate를 쓸 때만 해당하는 미확인 후보이며, 보이는 사용처에는 maxRate 설정이 없습니다.
- [#11460 Node HTTP multipart serializer does not normalize line endings in field names](https://github.com/axios/axios/issues/11460): Node HTTP multipart 필드명의 줄바꿈 정규화에 관한 미확인 후보이며, 보이는 사용처에는 multipart 전송이 없습니다.

##### 우리 코드 영향

- `src/client.ts:1`: 보이는 줄(3, 5, 9)에서는 \`axios.create\`에 \`baseURL\`만 넘기고 헤더 기본값을 설정하지 않으므로 CHANGELOG.md 1.21.0 변경은 해당하지 않는 것으로 보입니다. 다만 파일의 나머지 부분은 증거에 없습니다. \`error instanceof AxiosError\` 판정이 바뀐다는 근거는 없으며, 바뀐 것은 AxiosError와 create 타입 선언(AxiosError, create)이므로 tsc로 확인이 필요합니다. Node에서 HTTPS\_PROXY가 설정된 환경이라면 api.example.com 요청의 프록시 터널 구현과 TLS 옵션 적용(dependencies.https-proxy-agent, CHANGELOG.md 1.21.0)이 달라질 수 있습니다.
- `src/retry.ts:1`: 재시도 판단이 \`isCancel(error)\`와 \`error.response.status &lt; 500\`에 의존합니다. 1.18.0이 validateStatus 의미를 바꿨다는 노트(v1.18.0, 잘림)와 \`validateStatusUndefinedResolves: true\` 기본값 추가(lib/defaults/transitional.js)가 있습니다. 이 플래그는 이름상 validateStatus가 undefined일 때의 동작으로 보이고 보이는 코드에는 validateStatus 설정이 없어 영향 가능성은 낮지만, 확정할 근거는 없습니다. 취소와 타임아웃 경로의 \`composeSignals\`가 재작성됐고(lib/helpers/composeSignals.js, 잘림) \`isCancel\` 타입도 바뀌었으므로(isCancel), 취소 시 isCancel이 여전히 true인지 테스트로 확인하는 것이 좋습니다. \`error.response.duration\` 추가(CHANGELOG.md 1.21.0)는 이 코드에 영향이 없습니다.

##### 권장 조치

남은 취약점과 새로 생긴 취약점이 모두 0건이므로 업그레이드는 진행하되, 병합 전에 다음을 확인해 주십시오. 1) tsc를 실행해 AxiosError, create, isCancel 타입 변경(AxiosError, create, isCancel)이 컴파일 오류를 내지 않는지 확인합니다. 2) src/retry.ts:1 재시도 경로를 4xx, 5xx, 취소, 타임아웃 케이스로 테스트해 isCancel과 response.status 판정이 그대로인지 확인합니다. 3) 코드베이스의 다른 곳에서 defaults.headers에 클래스 인스턴스를 넣거나 순환 params, 희소 배열 폼 데이터를 보내는지 검색합니다(CHANGELOG.md 1.21.0, CHANGELOG.md 1.21.0). 4) Node 배포 환경에 HTTP(S)\_PROXY나 NO\_PROXY가 설정돼 있다면 스테이징에서 외부 호출 경로와 TLS 동작을 확인합니다(dependencies.https-proxy-agent, CHANGELOG.md 1.21.0, lib/helpers/shouldBypassProxy.js). 1.21.1이 현재 최신이며 이후 버전은 없습니다.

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

<sub>bumplens, model: claude, pnpm-lock.yaml, af33d16..371f231, 분석 2026-11-27 02:03 UTC</sub>

<!-- markdownlint-enable MD024 MD033 -->

<!-- example:end -->

## 판정 방식

사실은 코드로 먼저 모으고, LLM은 그 사실을 해석하는 데만 씁니다.

1. **버전 변경**: base 커밋과 `HEAD`의 `pnpm-lock.yaml`(lockfileVersion 9. pnpm 9부터 12까지가 쓰는 형식이고, pnpm 12가 앞에 붙이는 패키지 매니저 문서는 건너뜁니다)이나 `package-lock.json`(lockfileVersion 2, 3)을 읽습니다. direct 변경은 importer 단위로, transitive 변경은 lockfile의 부모 연결로 짝짓습니다.
2. **무엇이 바뀌었나**: 두 버전을 `npm pack`으로 받아 `package.json`(dependencies, peer, engines, exports, 설치 스크립트), 바뀐 파일, 공개 타입(`import`와 `require` 조건별 `.d.ts`, class와 interface 멤버, export가 참조하는 내부 타입까지)을 비교합니다. 바뀐 파일은 코드, 번들, 타입, 문서, 테스트로 나누고, 코드 diff를 먼저 여러 파일에 고르게 hunk 단위로 담습니다. 번들은 그 밖의 코드가 바뀌지 않았을 때만 읽습니다. 새 버전에 들어 있는 CHANGELOG(`CHANGELOG`, `HISTORY`, `RELEASES`의 Markdown, 텍스트, reStructuredText)에서 범위 안 버전의 항목을 읽고, 범위 안 upstream 릴리즈 노트는 하나당 8,000자까지 남깁니다.
3. **알려진 이슈**: OSV 취약점을 "이번 변경으로 벗어남", "여전히 남음", "새로 생김"으로 나누고, 대상 버전의 `deprecated` 여부, 같은 major의 이후 버전, 범위 안의 upstream GitHub 릴리즈 노트, 대상 버전을 언급한 upstream 이슈(후보로 표시)를 모읍니다. 대상 버전에 취약점이 남아 있으면 같은 major의 이후 안정 버전(최대 30개)을 OSV에 한 번에 조회해, 매칭이 없는 가장 낮은 버전을 바꿀 후보로 제안합니다. npm에 deprecated 표시가 있으면 함께 보여 줍니다. 호환성은 확인하지 않으므로 대상을 바꾼 뒤 다시 분석하세요.
4. **영향도**: git이 추적하는 JS, TS 파일에서 그 패키지의 `import`, `export from`, `require()`, `import()`를 찾고, namespace나 default 바인딩에서 쓰는 멤버까지 모읍니다.
5. **판정**: 결정론적 규칙이 하한을 정합니다. 우리가 쓰는 export가 사라졌거나 취약점이 새로 생기면 `risky`, 우리가 쓰는 export가 바뀌었거나 타입 entry가 사라졌거나 취약점이 남아 있거나 대상 버전이 deprecated면 최소 `review`입니다. 배포물, 파일 diff, API, 사용처, OSV 단계 중 하나라도 실패하면 `safe`를 줄 수 없습니다. 최종 판정은 이 하한보다 낮아지지 않습니다. 하한이 없으면 LLM 판정을 쓰고, 둘 다 없으면 `unknown`입니다.

LLM의 주 임무는 두 버전 사이에 무엇이 바뀌었는지를 이전 동작, 이후 동작, 적용 조건으로 설명하는 것입니다. 동작 변경, 새 기능, 버그 수정, 내부 변경으로 나누고 기존 코드를 깨뜨릴 수 있는 것은 따로 표시합니다. 프롬프트를 줄일 때 diff와 릴리즈 노트는 가장 나중에 줄입니다. 변경마다 diff 발췌, API 변경, `package.json` 변경, CHANGELOG 항목, 범위 안 릴리즈 노트 중 하나를 근거로 인용해야 하고, 근거가 없는 변경과 지어낸 ID, 이후 버전의 릴리즈 노트 인용은 버립니다. 링크와 코드 위치는 bumplens가 직접 만들고, LLM이 쓴 문장은 이스케이프해서 댓글에 넣습니다.

## 댓글 읽는 법

1. **요약 상자**(GitHub 경고 상자): 전체 결과, 판정별 개수, 그리고 안전이 아닌 패키지마다 가장 강한 사유와 그 출처(결정론적 규칙, LLM, 수집 실패), 보안 변화(해소, 신규, 남는 취약점 수).
2. **표**: 패키지마다 주요 변경, 판정, 주된 사유, 수집하지 못한 근거.
3. **패키지별 상세**(접힘): 맨 앞에 **무엇이 바뀌었나**. LLM 변경 목록과 항목마다 근거(파일은 본 줄 범위와 일부만 봤는지, export는 우리 코드가 쓰는지, `package.json` 필드, CHANGELOG 버전, 릴리즈 노트)를 보여 주고, 그 아래 접힌 절에 수집한 근거 자체(범위 안 CHANGELOG 항목, 릴리즈 노트, 크기순으로 바뀐 코드 파일, 종류별 그 밖의 파일 수, `package.json` 변경)를 둡니다. LLM이 없거나, 실패하거나, 근거 검증을 통과한 변경이 없으면 수집한 근거를 대신 보여 줍니다. 빈 목록은 변경이 없다는 뜻이 아닙니다. 그다음 세 축(변경 내용, 알려진 이슈, 우리 코드)에서 판정 근거와 수집한 범위를 나눈 표, 그리고 **확인할 것**. 바뀐 사용 중 export의 전후 선언, 그 export를 쓰는 곳의 링크(Action에서는 분석한 커밋의 고정 링크), 새로 생기거나 남는 취약점과 심각도 분포, deprecated, 수집 실패를 보여 줍니다. 목록보다 그림이 나을 때만 Mermaid 다이어그램이 붙습니다. 전이 의존성이면 우리 importer부터 그 패키지까지의 lockfile 경로(텍스트로도 항상 씀)를, 직접 의존성이면 바뀐 export를 우리 파일 중 어디서 import하는지(파일 2개 이상일 때만)를 그립니다. 그 뒤에 수집된 사실과 LLM 해석이 이어집니다.
4. **이 리포트 읽는 법**(접힘, 맨 아래): 판정 단계의 뜻, 하한과 LLM의 결합 방식, "수집됨", "참조 지점", "이슈 후보"가 뜻하는 것과 뜻하지 않는 것.

다이어그램은 github.com(Mermaid 12.3.0)이 그리는 flowchart 문법만 씁니다. 사내 GHES에서 코드로 보이면 `diagrams: false`로 끄세요. 댓글이 예산을 넘으면 요약 상자와 표는 남기고, 패키지 상세는 무엇이 바뀌었나, 세 축 표, 확인할 것만 남긴 축약형으로 먼저 줄인 뒤에야 생략합니다.

## 지원하는 패키지 매니저

같은 변경(axios 1.16.0 → 1.21.1)을 각 버전으로 lockfile에 담아 bumplens가 같은 결과를 내는지 테스트로 확인합니다(`test/lockfile/matrix.test.ts`).

| 패키지 매니저 | 확인한 버전 | lockfile |
|---|---|---|
| npm | 7.24.2, 8.19.4, 9.9.4, 10.9.11, 11.21.3, 12.2.3 | `package-lock.json` lockfileVersion 2, 3 |
| pnpm | 9.15.9, 10.34.9, 11.29.0, 12.23.0 | `pnpm-lock.yaml` lockfileVersion 9 (pnpm 12가 앞에 붙이는 패키지 매니저 문서 포함) |

npm 6 이하(lockfileVersion 1), pnpm 8 이하(lockfileVersion 6 이하), yarn, bun은 지원하지 않습니다.

## LLM 연동

둘 중 하나를 고릅니다.

- **OpenAI 호환 HTTP**(LiteLLM, OpenAI, vLLM, Ollama 등): `--llm-base-url`, `--llm-model`, `BUMPLENS_LLM_API_KEY`. `POST <base-url>/chat/completions`를 호출합니다.
- **명령 실행**: `--llm-command "<명령>"`이 stdin으로 프롬프트를 받아 stdout으로 답을 냅니다. 비어 있는 임시 폴더에서 실행됩니다. 다만 에이전트 CLI는 자기 도구와 네트워크를 쓸 수 있고 bumplens는 이를 막지 못합니다. 그래서 `claude -p --tools "" --strict-mcp-config`처럼 도구를 끄고 쓰세요.

둘 다 없어도 동작하며, 결정론적 판정만 냅니다.

LLM에는 수집한 근거가 그대로 넘어갑니다. 사용처 주변의 우리 코드 발췌도 들어가므로, 그 코드를 맡겨도 되는 엔드포인트를 쓰세요.

## CLI

Node 24 이상과 `git`, `npm`, `tar`가 필요합니다.

```sh
node dist/cli.js analyze --base origin/main \
  --llm-base-url https://litellm.example.com/v1 --llm-model gpt-5

node dist/cli.js pkg axios 1.11.0 1.12.0 --format json --out report.json
```

`analyze`는 `--base`의 lockfile과 체크아웃된 `HEAD`를 비교합니다. `pkg`는 lockfile 없이 패키지 하나를 분석합니다.

| 옵션 | 기본값 | 설명 |
|---|---|---|
| `--base <ref>` | | 기준 커밋 (`analyze` 전용, 필수) |
| `--lockfile <path>` | 자동 | `pnpm-lock.yaml`, 없으면 `package-lock.json` |
| `--cwd <dir>` | `.` | 저장소 폴더 |
| `--format md\|json` | `md` | 출력 형식 |
| `--out <file>` | stdout | 결과를 파일로 저장 |
| `--language ko\|en` | `ko` | 리포트 언어 |
| `--max-packages <n>` | `20` | 분석할 최대 개수, 나머지는 표에만 표시 |
| `--llm-base-url`, `--llm-model` | | OpenAI 호환 엔드포인트 |
| `--llm-command <cmd>` | | 명령 실행 방식 |
| `--no-osv`, `--no-github` | | OSV나 upstream GitHub 조회 생략 |
| `--no-diagrams` | | 마크다운 리포트에서 Mermaid 다이어그램 생략 |

환경 변수: `BUMPLENS_LLM_API_KEY`, `BUMPLENS_LLM_BASE_URL`, `BUMPLENS_LLM_MODEL`, `BUMPLENS_LLM_COMMAND`, `BUMPLENS_UPSTREAM_GITHUB_TOKEN`(api.github.com용. 토큰 없는 이슈 검색은 분당 10회로 제한됩니다). 비밀값은 명령줄 인자로 받지 않습니다.

## GitHub Action

```yaml
name: bumplens
on:
  pull_request:

permissions:
  contents: read
  pull-requests: write

concurrency:
  group: bumplens-${{ github.event.pull_request.number }}
  cancel-in-progress: true

jobs:
  bumplens:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
        with:
          fetch-depth: 0
      - uses: actions/setup-node@v5
        with:
          node-version: 24
      - uses: yceffort/bumplens@v0
        with:
          llm-base-url: ${{ vars.LITELLM_URL }}
          llm-api-key: ${{ secrets.LITELLM_KEY }}
          llm-model: gpt-5
```

입력: `github-token`, `upstream-github-token`, `llm-base-url`, `llm-api-key`, `llm-model`, `llm-command`, `language`, `max-packages`, `lockfile`, `working-directory`, `osv`, `upstream-github`, `diagrams`, `npm-registry`. 출력: `report-path`(전체 JSON 결과 경로. `actions/upload-artifact`와 함께 쓰면 좋습니다).

- **GitHub Enterprise Server**: GitHub Connect는 github.com의 공개 Action만 GHES로 가져오고, 이 저장소는 private입니다. 태그까지 포함해 사내 GHES로 미러링(인증된 `git push --mirror`. `actions-sync`는 공개 저장소만 받아 쓸 수 없습니다)한 뒤 `<사내 org>/bumplens@v0`로 쓰세요. 미러 저장소의 Settings > Actions에서 Access를 조직의 다른 저장소가 쓸 수 있도록 열어야 다른 저장소의 workflow가 이 Action을 내려받을 수 있습니다. `dist/`가 커밋돼 있어 그 밖의 준비는 필요 없습니다. 댓글은 `GITHUB_API_URL`로 `github-token`을 써서 달고, upstream 조회는 api.github.com으로 `upstream-github-token`을 써서 합니다. GHES 토큰은 github.com에서 쓸 수 없기 때문입니다. `node24` 런타임 때문에 runner는 2.327.1 이상이어야 하고, npm registry, api.osv.dev, api.github.com에 접근할 수 있어야 합니다.
- **Dependabot**: Dependabot이 띄운 workflow는 Dependabot 시크릿만 읽습니다. LLM 키를 Dependabot 시크릿에도 넣고, `permissions`에 `pull-requests: write`를 유지하세요.
- **fork PR**: 시크릿과 쓰기 토큰이 없어서 분석하지 않고 건너뜁니다.
- **npm registry**: npm은 비어 있는 폴더에서 실행되므로 PR이 바꾼 `.npmrc`는 읽지 않습니다. registry는 runner에서 설정하거나(예: `actions/setup-node`의 `registry-url`) `npm-registry` 입력으로 지정하세요.

댓글은 실행할 때마다 같은 댓글을 고칩니다. bot이 쓴 댓글 중 `<!-- bumplens -->`로 시작하는 것만 고치고, 실행 도중 PR head가 바뀌면 게시하지 않습니다.

## 한계

- yarn, bun, npm lockfile v1, pnpm lockfile v8 이하는 지원하지 않습니다. git, file, URL 의존성은 "건너뜀"으로 표시합니다.
- pnpm `patchedDependencies`는 반영하지 않습니다.
- 전이 의존성의 의존 경로는 lockfile의 `name@version` 단위로 계산합니다. 같은 버전이 여러 위치에 따로 설치되어 하위 의존성이 다르면(npm의 중첩 설치, pnpm의 peer 조합) 실제로는 없는 경로가 보일 수 있습니다.
- pnpm named registry 패키지(`foo@work:1.0.0`)는 "건너뜀"으로 표시합니다. npm CLI를 그 registry로 안전하게 향하게 할 방법이 없기 때문입니다.
- 타입을 함께 배포하지 않는 패키지는 API diff가 없고, LLM은 파일 diff에 기댑니다.
- 이슈 검색 결과는 후보입니다. 버전이 언급됐다고 그 버전의 결함이라는 뜻은 아닙니다.
- 댓글은 60,000자, 표는 100행까지입니다. GitHub 댓글 한도는 65,536자이고, 사내 GHES의 한도는 확인하지 못했습니다.

## 개발

pnpm 12(`packageManager`)를 쓰고 기본 정책을 그대로 둡니다. 버전을 고를 때 범위 안에 배포된 지 하루가 지난 버전이 있으면 그것을 고릅니다. 없으면(하루가 안 된 버전을 정확히 지정한 경우 포함) pnpm이 하루 미만 버전을 `pnpm-workspace.yaml`의 `minimumReleaseAgeExclude`에 예외로 적고 받아들이므로, 그런 변경은 리뷰에서 확인하세요. 이미 있는 lockfile을 설치할 때(`--frozen-lockfile`, CI)는 예외에 없는 하루 미만 버전을 거부합니다. esbuild의 설치 스크립트는 실행하지 않습니다(`allowBuilds`).

```sh
pnpm install
pnpm check   # typecheck, oxlint, oxfmt, rust-markdownlint, vitest
pnpm build   # dist/cli.js, dist/action.js
pnpm smoke   # node_modules 없이 dist/cli.js를 실제 npm registry에 대고 실행
BUMPLENS_E2E=1 pnpm test   # axios 실제 패키지 E2E 포함
```

릴리즈: `package.json`의 `version`을 올리는 PR을 merge하면 됩니다. release workflow가 `v<version>` 태그와 자동 생성 노트가 붙은 GitHub Release를 만들고, `v<major>`, `v<major>.<minor>` 태그를 옮깁니다.

## 라이선스

[MIT](LICENSE)
