<!-- markdownlint-disable MD024 MD033 MD038 MD041 -->

# 예시 리포트: axios 1.16.0 → 1.21.1 (최신)

pnpm 12 저장소에서 axios를 1.16.0에서 당시 최신인 1.21.1로 올린 PR에 bumplens가 남기는 댓글입니다. 1.16.0에는 알려진 취약점이 20건 있고 1.21.1에는 없습니다. 실제 npm registry, OSV, GitHub를 조회했고 LLM은 `claude -p --tools "" --strict-mcp-config`를 썼습니다.

```ts
// src/client.ts
import axios, {AxiosError} from 'axios'

export const api = axios.create({baseURL: 'https://api.example.com'})

export async function load(path: string) {
  try {
    return (await api.get(path)).data
  } catch (error) {
    if (error instanceof AxiosError) {
      console.error(JSON.stringify(error))
      throw new Error(`request failed: ${error.cause?.message}`)
    }
    throw error
  }
}

// src/retry.ts
import {AxiosError, isCancel} from 'axios'

export async function withRetry<T>(run: () => Promise<T>, times = 3): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await run()
    } catch (error) {
      if (isCancel(error) || attempt >= times) throw error
      if (error instanceof AxiosError && error.response && error.response.status < 500) throw error
    }
  }
}
```

패키지마다 펼쳐 둔 세 부분이 올려도 되는지를 답합니다. "판단"은 판정과 함께 병합 조건을, "올리기 전에 확인할 것"은 우리 코드의 어느 줄이나 어떤 설정을 어떻게 확인할지를, "무엇이 바뀌었나"는 두 버전 사이의 실제 동작 변화를 보여 줍니다. 변경마다 이전 동작, 이후 동작, 적용 조건과 근거(소스 diff의 파일과 줄 범위, CHANGELOG, 릴리즈 노트, API 변경)는 접힌 패키지 상세의 "변경 상세"에 있습니다. CLI로 실행했기 때문에 사용처는 경로로만 나오고, GitHub Action에서는 분석한 커밋의 해당 줄 링크가 됩니다. 바뀐 export를 두 파일이 쓰므로 import 관계도도 그립니다.

아래는 bumplens가 PR 댓글로 남기는 내용 그대로입니다.

---

<!-- bumplens -->
## bumplens 의존성 변경 분석

> [!WARNING]
> **사람이 검토할 항목이 있는 변경이 있습니다.** 분석 1개: 🟡 검토 필요 1. 분석하지 않은 변경 4개.
>
> - `axios` 1.16.0 → 1.21.1, 🟡 검토 필요: 사용 중인 `AxiosError` 선언 변경 외 3건 (결정론적 규칙). 보안 변화: 해소 20, 신규 0, 남음 0. 주요 변경: 헤더 기본값 일반 객체만 인식, 순환 `params` 거부, `NO_PROXY` CIDR 적용, `response.duration` 추가.
>
> 판정 방식과 용어는 맨 아래 "이 리포트 읽는 법"에 있습니다.

| 패키지 | 버전 | 구분 | 주요 변경 | 판정 | 사유 | 근거 수집 |
|---|---|---|---|---|---|---|
| `axios` | 1.16.0 → 1.21.1 | 직접, minor | 헤더 기본값 일반 객체만 인식, 순환 `params` 거부, `NO_PROXY` CIDR 적용, `response.duration` 추가 | 🟡 검토 필요 | 쓰는 `AxiosError` 선언 변경 외 3건 | 모두 수집됨 |
| `agent-base` | - → 6.0.2 | 전이, 추가 | - | - | - | - |
| `debug` | - → 4.4.3 | 전이, 추가 | - | - | - | - |
| `https-proxy-agent` | - → 5.0.1 | 전이, 추가 | - | - | - | - |
| `ms` | - → 2.1.3 | 전이, 추가 | - | - | - | - |

### `axios` 1.16.0 → 1.21.1

**판단**: 🟡 검토 필요. 타입체크가 통과하고, Node에서 프록시를 쓰는 배포 환경이라면 `api.example.com` 호출 경로가 그대로인지 확인한 뒤 병합하시면 됩니다.

#### 올리기 전에 확인할 것

1. **`tsc --noEmit`로 `AxiosError`, `isCancel` 사용부 타입 확인**: src/client.ts:1과 src/retry.ts:1는 `error instanceof AxiosError`와 `isCancel(error)`(src/retry.ts:8)로 타입을 좁힌 뒤 `error.response.status`에 접근합니다. AxiosError와 isCancel에서 제네릭 `P`가 추가됐습니다. 기본값이 있어 깨질 가능성은 낮다고 추정하지만, 좁혀진 타입이 바뀌면서 컴파일 오류가 나는지 프로젝트 타입체크(예: `tsc --noEmit`)를 실행해 확인하십시오. 근거: `src/client.ts:1`, `src/retry.ts:1`, `src/retry.ts:8`, `axios: AxiosError changed`, `axios: isCancel changed`
2. **배포 환경의 프록시 설정과 `NO_PROXY` 값 확인**: Node에서 프록시가 설정돼 있으면 src/client.ts:3 인스턴스의 `https://api.example.com` 요청 경로가 lib/helpers/shouldBypassProxy.js과 CHANGELOG.md 1.21.0의 변경(CIDR `NO_PROXY`와 `0.0.0.0` 우회, CONNECT 터널 TLS 옵션)으로 달라질 수 있습니다. 배포 환경의 `HTTP_PROXY`, `HTTPS_PROXY`, `NO_PROXY` 값을 읽어 보십시오. 프록시를 쓰고 있다면 스테이징에서 호출이 의도한 경로로 나가는지 확인하십시오. 프록시가 없으면 해당하지 않습니다. 근거: `src/client.ts:3`, `lib/helpers/shouldBypassProxy.js:1-15` (일부만 봄), CHANGELOG.md 1.21.0, `package.json dependencies.https-proxy-agent`, [GHSA-44g4-m2mj-wpvx](https://osv.dev/vulnerability/GHSA-44g4-m2mj-wpvx)
3. **`load()`가 `api.get`에 넘기는 `path` 형태 확인**: src/client.ts:7은 `path`를 그대로 넘기고, 이 값은 `baseURL`과 합쳐집니다. lib/core/buildFullPath.js와 lib/helpers/normalizeURLForProtocolCheck.js은 `//`가 없는 `http:` 형태 검사와 앞 공백, 제어 문자 정규화를 추가했지만, 검사에 걸렸을 때의 처리는 diff가 잘려 확인되지 않습니다. `load()` 호출부에서 `path`가 항상 `/`로 시작하는 상대 경로인지 확인하십시오. 외부 입력이 들어온다면 `http:x` 같은 값으로 단위 테스트를 돌려 보십시오. 근거: `src/client.ts:7`, `lib/core/buildFullPath.js:1-10` (일부만 봄), `lib/helpers/normalizeURLForProtocolCheck.js:1-24`, `lib/helpers/combineURLs.js:10-23`

#### 무엇이 바뀌었나

- **⚠️ 깨질 수 있는 변경**
  - 헤더 기본값: 일반 객체와 호환 `AxiosHeaders`만 기본값으로 인식 _(보이는 사용처에는 해당 없음)_
  - `params` 순환 참조와 100단계 초과 폼 중첩이 이제 오류로 거부됨 _(보이는 사용처에는 해당 없음)_
  - Node 프록시: CIDR `NO_PROXY`와 `0.0.0.0` 우회, CONNECT에 TLS 옵션 적용
  - `baseURL` 결합: 끝 슬래시 전부 제거, 잘못된 `http:` 형식 검사 추가 _(우리 코드 해당: `src/client.ts:3`)_
- **동작 변경**
  - `AxiosError`: `stack`에 `Caused by:` 추가, `cause`는 열거 불가 _(릴리즈 노트 기준)_
  - `AxiosHeaders`: 값 정리 로직 교체, `__proto__` 헤더 보존
- **새 기능**
  - 타입: `AxiosError`, `isCancel`에 기본값 있는 제네릭 `P` 추가 _(우리 코드 해당: `src/client.ts:1`)_
  - 응답: 어댑터 실행 시간 `response.duration`(ms) 추가 _(보이는 사용처에는 해당 없음)_
  - Node에서 zstd 응답 해제 지원, `transitional` 옵트인 옵션 추가
- **버그 수정**
  - fetch 어댑터: 암묵적 `cache: 'default'` 거부 런타임에서 요청 복구
  - HTTP/2 사용 시: GOAWAY 뒤 세션 재사용 중단, 종료 지연 타이머 제거
- **내부 변경**
  - 의존성: `follow-redirects`, `form-data` 하한 상향, `https-proxy-agent` 추가

<details><summary><b>axios</b> 1.16.0 → 1.21.1: 🟡 검토 필요, 쓰는 <code>AxiosError</code> 선언 변경 외 3건</summary>

### 변경 상세 (1.16.0 → 1.21.1)

#### ⚠️ 깨질 수 있는 변경

- **헤더 기본값: 일반 객체와 호환 `AxiosHeaders`만 기본값으로 인식**: 이전에는 사용자 정의 클래스 인스턴스도 공통 또는 메서드별 헤더 기본값으로 처리됐습니다. 이제는 일반 객체, null 프로토타입 객체, 호환되는 `AxiosHeaders` 인스턴스만 그렇게 처리하고, `Link` 같은 문자열 헤더는 그대로 보존합니다. 메서드별 기본값 목록에는 `options`, `purge`, `link`, `unlink`가 추가됐습니다. 헤더 기본값에 클래스 인스턴스를 넣는 코드는 일반 객체로 바꿔야 합니다. _(동작 변경, 보이는 사용처에는 해당 없음)_ 근거: CHANGELOG.md 1.21.0, `lib/core/methodList.js:1-17`, `lib/defaults/index.js:172-176` (일부만 봄), [v1.21.0](https://github.com/axios/axios/releases/tag/v1.21.0), `src/client.ts:3`, `src/client.ts:7`
- **`params` 순환 참조와 100단계 초과 폼 중첩이 이제 오류로 거부됨**: 이전에는 `params`의 순환 참조를 미리 검사하는 코드가 없었습니다(lib/core/assertParamsAcyclic.js은 새 파일). 이제는 `ERR_BAD_OPTION_VALUE`로 거부합니다. `formDataToJSON`은 중첩이 100단계를 넘으면 `ERR_FORM_DATA_DEPTH_EXCEEDED`를 던집니다. 또 changelog에 따르면 희소 배열이나 인덱스가 아닌 숫자 키 폼 필드는 키 형태로 직렬화됩니다(문장 일부 잘림). `params`나 폼 데이터를 넘기는 요청에만 해당합니다. _(동작 변경, 보이는 사용처에는 해당 없음)_ 근거: CHANGELOG.md 1.21.0, `lib/core/assertParamsAcyclic.js:1-16` (일부만 봄), `lib/core/mergeConfig.js:3-12` (일부만 봄), `lib/helpers/formDataToJSON.js:2-18` (일부만 봄), `lib/helpers/toFormData.js:5-13` (일부만 봄), [GHSA-42h9-826w-cgv3](https://osv.dev/vulnerability/GHSA-42h9-826w-cgv3), `src/client.ts:3`, `src/client.ts:7`
- **Node 프록시: CIDR `NO_PROXY`와 `0.0.0.0` 우회, CONNECT에 TLS 옵션 적용**: 이전에는 CIDR 형식 `NO_PROXY` 항목이 무시되어 내부 대역 요청도 프록시를 거쳤고, 루프백 호스트 이름 목록은 `localhost`뿐이었습니다. 이제는 CIDR 항목을 적용하고 `0.0.0.0`도 우회합니다. 호스트 끝의 점 제거와 `domainToASCII`도 추가됐습니다(나머지 diff는 잘림). HTTPS CONNECT 터널은 명시한 `httpsAgent`나 `https.globalAgent`의 TLS 옵션(사용자 CA 등)을 적용하고, `https-proxy-agent`가 의존성에 추가됐습니다. 프록시를 쓰는 Node 환경에만 해당합니다. _(동작 변경)_ 근거: `lib/helpers/shouldBypassProxy.js:1-15` (일부만 봄), CHANGELOG.md 1.21.0, `package.json dependencies.https-proxy-agent`, [v1.19.0](https://github.com/axios/axios/releases/tag/v1.19.0), [GHSA-44g4-m2mj-wpvx](https://osv.dev/vulnerability/GHSA-44g4-m2mj-wpvx)
- **`baseURL` 결합: 끝 슬래시 전부 제거, 잘못된 `http:` 형식 검사 추가**: 이전 `combineURLs`는 `baseURL` 끝의 슬래시를 최대 2개만 지웠습니다. 이제는 모두 지운 뒤 `/` 하나로 이어 붙입니다. `buildFullPath`에는 `//`가 빠진 `http:`, `https:` 형태를 잡는 패턴, 앞쪽 공백과 제어 문자 및 탭, 개행을 제거한 뒤 스킴을 판정하는 정규화, 오류 메시지에 들어갈 URL의 비밀 부분 마스킹이 추가됐습니다. 패턴에 걸렸을 때 예외를 던지는지는 diff가 잘려 확인되지 않습니다. `baseURL`과 요청 경로를 합치는 모든 요청에 해당합니다. _(동작 변경, 우리 코드 해당: `src/client.ts:3`)_ 근거: `lib/helpers/combineURLs.js:10-23`, `lib/core/buildFullPath.js:1-10` (일부만 봄), `lib/helpers/normalizeURLForProtocolCheck.js:1-24`, [v1.18.0](https://github.com/axios/axios/releases/tag/v1.18.0), `src/client.ts:3`, `src/client.ts:7`

#### 동작 변경

- **`AxiosError`: `stack`에 `Caused by:` 추가, `cause`는 열거 불가**: 이전에는 `cause`가 열거 가능한 속성이었고, 감싼 원래 오류의 스택이 `error.stack`에 들어가지 않았습니다. 이제는 원래 오류 스택이 `Caused by:` 아래에 붙고, 짧게 재구성된 요청 스택도 유지됩니다. 1.18.1 릴리스 노트에 따르면 `AxiosError#cause`는 열거 불가로 바뀌어 객체 펼치기나 `Object.keys`에서 보이지 않습니다. 오류를 로그로 남기거나 직렬화하는 코드에서는 출력 형태가 달라집니다. _(릴리즈 노트 기준)_ 근거: CHANGELOG.md 1.21.0, [v1.18.1](https://github.com/axios/axios/releases/tag/v1.18.1), `src/retry.ts:1`
- **`AxiosHeaders`: 값 정리 로직 교체, `__proto__` 헤더 보존**: 이전에는 `INVALID_HEADER_VALUE_CHARS_RE` 정규식으로 허용 범위 밖 문자를 걸러냈습니다. 이제는 새 `sanitizeHeaderValue` 헬퍼를 쓰며, 표시된 부분은 앞뒤 공백과 탭을 잘라냅니다(나머지 규칙은 diff가 잘려 확인 불가). 응답 헤더 파싱은 null 프로토타입 객체를 써서 `__proto__`라는 헤더도 값으로 보존합니다. `has()`, `delete()`, `clear()`의 함수 매처는 헤더 인스턴스를 `this`로 받습니다. 모든 헤더 처리에 해당합니다. 근거: `lib/core/AxiosHeaders.js:3-14` (일부만 봄), `lib/helpers/sanitizeHeaderValue.js:1-28` (일부만 봄), `lib/helpers/parseHeaders.js:40-45` (일부만 봄), CHANGELOG.md 1.21.0

#### 새 기능

- **타입: `AxiosError`, `isCancel`에 기본값 있는 제네릭 `P` 추가**: 이전 `AxiosError<T, D>`와 `isCancel<T>`가 이제 `P = any`(`isCancel`은 `D = any`도)를 추가로 받습니다. `config`는 `InternalAxiosRequestConfig<D, P>`, `response`는 `AxiosResponse<T, D, {}, P>`가 됐습니다. 새 매개변수에 기본값이 있으므로 기존 표기는 그대로 컴파일될 것으로 추정합니다. 응답 기본값 표식 타입이 공개되어 선언 파일 생성 시 생기던 `TS2527`도 해소됩니다. ESM과 CommonJS 선언 모두 해당하며 영향은 TypeScript 컴파일에 한정됩니다. _(우리 코드가 쓰는 API, 우리 코드 해당: `src/client.ts:1`)_ 근거: `axios: AxiosError changed`, `axios: isCancel changed`, `axios: default changed`, CHANGELOG.md 1.21.0, `src/client.ts:1`, `src/retry.ts:1`, `src/retry.ts:8`
- **응답: 어댑터 실행 시간 `response.duration`(ms) 추가**: 이전에 없던 `response.duration`이 밀리초 단위로 추가되며 `error.response`에도 붙습니다. 인터셉터와 변환은 빼고 어댑터 실행 시간만 재고, 이미 들어 있던 `duration` 값은 axios가 덮어씁니다(changelog 문장 일부 잘림). 1.21.0의 타이머가 Next.js 사전 렌더링을 깨뜨린 문제는 1.21.1에서 고쳐졌고, diff는 `performance.now()`를 우선 쓰도록 바뀐 것을 보여줍니다. _(보이는 사용처에는 해당 없음)_ 근거: CHANGELOG.md 1.21.0, `lib/core/dispatchRequest.js:26-35` (일부만 봄), [v1.21.1](https://github.com/axios/axios/releases/tag/v1.21.1), `src/client.ts:7`
- **Node에서 zstd 응답 해제 지원, `transitional` 옵트인 옵션 추가**: Node HTTP 어댑터는 `zlib.createZstdDecompress`가 있는 런타임에서 zstd 응답을 풀 수 있게 됐습니다. `Accept-Encoding`에 `zstd`를 넣으려면 `transitional.advertiseZstdAcceptEncoding`(기본 `false`)을 켜야 합니다(선택 로직은 diff가 잘림). `transitional.encodeBasicAuthUsername`(기본 `false`)은 XHR과 Fetch에서 유니코드 사용자 이름을 허용하며, changelog에 따르면 기본값은 기존 인증 동작을 유지합니다. `validateStatusUndefinedResolves`(기본 `true`)도 추가됐습니다. 근거: `lib/defaults/transitional.js:6-11`, `lib/adapters/http.js:48-58` (일부만 봄), CHANGELOG.md 1.21.0, [v1.17.0](https://github.com/axios/axios/releases/tag/v1.17.0)

#### 버그 수정

- **fetch 어댑터: 암묵적 `cache: 'default'` 거부 런타임에서 요청 복구**: changelog에 따르면 Cloudflare Workers처럼 암묵적 `cache: 'default'`를 거부하는 런타임에서 실패하던 fetch 요청이 복구됐고, 호출자가 명시한 값은 그대로 유지됩니다. 어느 버전부터 실패했는지는 증거에 없습니다. 런타임 래퍼가 오류를 바꿔도 응답 크기 초과 실패는 원래 `ERR_BAD_RESPONSE`와 요청 정보를 유지합니다. fetch 어댑터를 쓰는 런타임에만 해당합니다. 근거: CHANGELOG.md 1.21.0, `lib/adapters/fetch.js:15-27` (일부만 봄)
- **HTTP/2 사용 시: GOAWAY 뒤 세션 재사용 중단, 종료 지연 타이머 제거**: 이전에는 GOAWAY를 받은 세션을 곧바로 다시 쓸 수 있었고, 비워지는 세션이 유휴 타이머를 걸어 프로세스 종료를 늦출 수 있었습니다. 이제는 그 세션을 재사용하지 않고 타이머도 걸지 않습니다. 새 `Http2Sessions` 헬퍼가 추가됐고, 이 범위에서 HTTP/2 어댑터의 DNS lookup과 프록시 설정 우회, 세션 초기화 `error` 이벤트 미처리도 해소됐습니다. Node에서 HTTP/2를 쓰는 요청에만 해당합니다. 근거: CHANGELOG.md 1.21.0, `lib/helpers/Http2Sessions.js:1-12` (일부만 봄), [GHSA-3pq3-5fj3-cg6v](https://osv.dev/vulnerability/GHSA-3pq3-5fj3-cg6v), [GHSA-542g-h47m-68v8](https://osv.dev/vulnerability/GHSA-542g-h47m-68v8)

#### 내부 변경

- **의존성: `follow-redirects`, `form-data` 하한 상향, `https-proxy-agent` 추가**: `follow-redirects`가 `^1.16.0`에서 `^1.16.2`로, `form-data`가 `^4.0.5`에서 `^4.0.6`으로 올라갔고, `https-proxy-agent` `^5.0.1`이 새로 추가됐습니다. 릴리스 노트에 따르면 앞의 두 상향은 보안 수정을 반영하기 위한 것입니다. 설치하는 모든 사용자에게 같은 방식으로 적용되며, 잠금 파일에 새 패키지가 들어갑니다. 근거: `package.json dependencies.follow-redirects`, `package.json dependencies.form-data`, `package.json dependencies.https-proxy-agent`, [v1.19.0](https://github.com/axios/axios/releases/tag/v1.19.0), [v1.21.1](https://github.com/axios/axios/releases/tag/v1.21.1)

<details><summary>변경 근거 (CHANGELOG, 릴리즈 노트, 바뀐 파일, package.json)</summary>

- **`CHANGELOG.md`의 1.21.0, 1.19.0, 1.18.0, 1.17.0, 1.16.1 항목**
  - 1.21.0 ⚠️ Breaking Changes &amp; Deprecations: Header Defaults: Only plain objects, null-prototype maps, and compatible \`AxiosHeaders\` instances are treated as common or method-specific defaults; literal headers such as \`Link\` are now preserved. Applications using custom class instances as defaults must convert them to plain maps, for example \`…
  - 1.21.0 🚀 New Features: Response Timing: Added \`response.duration\`, in milliseconds, including on \`error.response\` when present. Timing measures adapter execution and excludes interceptors and transforms; streamed responses stop timing when the stream becomes available. Axios replaces any existing \`duration\` value supplie…
  - 1.21.0 🚀 New Features: UTF-8 Basic Authentication: Added \`transitional.encodeBasicAuthUsername: true\` to support Unicode usernames in XHR and Fetch requests. The option defaults to \`false\`, preserving existing authentication behavior; applications opting in should supply the original Unicode username and remove manual pr…
  - 1.21.0 🐛 Bug Fixes: Fetch Compatibility: Restored requests in runtimes such as Cloudflare Workers that reject the implicit \`cache: 'default'\`, while preserving explicit caller settings. Response-size failures now retain their original \`ERR\_BAD\_RESPONSE\` and request context when runtime wrappers replace the underlying …
  - 1.21.0 🐛 Bug Fixes: Runtime Consistency: Aligned encoded-byte size accounting, multipart uploads, proxy routing, same-origin resolution, parameter merging, and form serialization across adapters. Circular parameters now reject with \`ERR\_BAD\_OPTION\_VALUE\`, and sparse or non-index numeric form fields serialize as keyed …
  - 1.21.0 🐛 Bug Fixes: Header Handling: Preserved headers named \`\_\_proto\_\_\` using safe casing without changing the \`AxiosHeaders\` instance prototype. Function matchers in \`has()\`, \`delete()\`, and \`clear()\` now receive the headers instance as \`this\`, matching their declared contract. (#​11134, #​11216)
  - 1.21.0 🐛 Bug Fixes: URL and Data URL Parsing: Accepted case-insensitive supported URL schemes and Base64 markers, and corrected decoding of percent-encoded Base64 data URLs. Node data URL allocation estimates remain aligned with decoding so configured size limits apply before allocation. (#​11138, #​11163, #​11294)
  - 1.21.0 🐛 Bug Fixes: Error Diagnostics: Preserved short reconstructed request stacks and appended wrapped error stacks under \`Caused by:\` so tooling that reads only \`error.stack\` retains the original failure context. (#​11132, #​11142)
  - 1.21.0 🐛 Bug Fixes: Interceptor Removal: Restored removal through canonical numeric-string interceptor IDs, including after registry compaction. (#​11139)
  - 1.21.0 🐛 Bug Fixes: Proxy TLS: HTTPS CONNECT tunnels now apply current origin TLS options from an explicit \`httpsAgent\`, or from \`https.globalAgent\` when no explicit agent is supplied. This preserves process-wide custom CA settings through proxy tunnels. (#​11178)
  - 1.21.0 🐛 Bug Fixes: XHR Lifecycle: Used asynchronous Cookie Store reads for XSRF tokens where supported, preserving cookie fallback, timeout accounting, and cancellation. Upload and download progress listeners are now removed on completion, failure, timeout, and cancellation. (#​11166, #​11225)
  - 1.21.0 🐛 Bug Fixes: HTTP/2 Sessions: Stopped reusing sessions immediately after GOAWAY and prevented draining sessions from scheduling idle timers that could delay process exit. (#​11210)
  - 1.21.0 🐛 Bug Fixes: TypeScript Declarations: Exposed the response-default marker as a public type to resolve \`TS2527\` when consumers emit declarations involving unresolved response generics, covering both ESM and CommonJS. (#​11125)
  - 1.21.0 🔧 Maintenance &amp; Chores: Configuration Performance: Reduced request configuration merge overhead, particularly for requests with many headers, while preserving merge semantics and prototype-pollution guards. (#​11208)
  - 1.21.0 🔧 Maintenance &amp; Chores: Same-Origin Checks: Removed obsolete Internet Explorer detection without changing origin decisions in supported environments. (#​11174)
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
| 📦 변경 내용 | 판정에 직접 쓰지 않음 (LLM 해석 참고) | 파일 61개 변경 (추가 9, 삭제 4), 코드 44, 번들 6, 타입 2, 문서 1, 기타 6, API `axios` import 조건 44개 변경, API `axios` require 조건 38개 변경, package.json 3건, diff 발췌 59,961자 수집 (파일 47개), LLM에 diff 발췌 40개 전달 (일부만 33개), LLM 변경 요약 12개 |
| 🛡️ 알려진 이슈 | 없음 | OSV ID 20개 (상세 10개 조회), 해소 20, upstream 이슈 후보 10개 (확정 아님), 범위 안 릴리즈 노트 8개, deprecated 아님 |
| 🎯 우리 코드 | 🟡 쓰는 `AxiosError` 선언 변경, 🟡 쓰는 `create` 선언 변경, 🟡 쓰는 `default` 선언 변경, 외 1건 | 참조 지점 2개 (파일 2개), 바뀐 선언을 쓰는 지점 2개 |

### 규칙으로 찾은 확인 항목

- `AxiosError` 선언이 바뀌었습니다 (import): `…class AxiosError<T = unknown, D = any> extends Error` → `…class AxiosError<T = unknown, D = any, P = any> extends Error`, `config` 변경 (`config?: InternalAxiosRequestConfig<D>;` → `config?: InternalAxiosRequestConfig<D, P>;`), `constructor` 변경 (`…config?: InternalAxiosRequestConfig<D>, request?: any, response?: AxiosResponse<T, D>);` → `…config?: InternalAxiosRequestConfig<D, P>, request?: any, response?: AxiosResponse<T, D, {}, P>);`), `from` 변경 (`static from<T = unknown, D = any>(error: Error \| unknown, code?: string, config?: InternalAxiosRequ…` → `static from<T = unknown, D = any, P = any>(error: Error \| unknown, code?: string, config?: Internal…`), 외 1건. 쓰는 곳: `src/client.ts:1`, `src/retry.ts:1`. 타입 검사와 이 경로의 동작을 확인하세요.
- `isCancel` 선언이 바뀌었습니다 (import): `export function isCancel<T = any>(value: any): value is CanceledError<T>;` → `export function isCancel<T = any, D = any, P = any>(value: any): value is CanceledError<T, D, P>;`. 쓰는 곳: `src/retry.ts:1`. 타입 검사와 이 경로의 동작을 확인하세요.
- `AxiosError` 선언이 바뀌었습니다 (require): `type AxiosError<T = unknown, D = any> = InternalAxiosError<T, D>;` → `type AxiosError<T = unknown, D = any, P = any> = InternalAxiosError<T, D, P>;`. 쓰는 곳: `src/client.ts:1`, `src/retry.ts:1`. 타입 검사와 이 경로의 동작을 확인하세요.
- `default` 선언이 바뀌었습니다 (require): `declare namespace axios { type AxiosError<T = unknown, D = any> = InternalAxiosError<T, D>; interfa…` → `declare namespace axios { interface AxiosResponseDefault { readonly [axiosResponseDefault]: true; }…`. 쓰는 곳: `src/client.ts:1`. 타입 검사와 이 경로의 동작을 확인하세요.
- `create` 선언은 같고 참조하는 타입(Axios, AxiosDefaults, AxiosHeaderParameters 외 24건)이 바뀌었습니다 (import). 쓰는 곳: `src/client.ts:1`. 그 타입을 쓰는 부분을 확인하세요.
- `default` 선언은 같고 참조하는 타입(Axios, AxiosDefaults, AxiosError 외 25건)이 바뀌었습니다 (import). 쓰는 곳: `src/client.ts:1`. 그 타입을 쓰는 부분을 확인하세요.

### 바뀐 선언과 import 관계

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

### 판정 근거

- 사용 중인 `AxiosError` 선언 변경
- 사용 중인 `create` 선언 변경
- 사용 중인 `default` 선언 변경
- 사용 중인 `isCancel` 선언 변경

### 수집된 사실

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
  - [#​11495 AxiosHeaders#toString() joins multi-value headers on one line, merging Set-Cookie values](https://github.com/axios/axios/issues/11495) (open)
  - [#​11493 Fetch adapter sends credentials: 'omit' for withCredentials: false, dropping same-origin cookies](https://github.com/axios/axios/issues/11493) (open)
  - [#​11505 Fetch adapter times out after 1 ms when timeout exceeds 2^31-1 ms](https://github.com/axios/axios/issues/11505) (open)
  - [#​11450 maxRate transfers stall when the system clock moves backwards](https://github.com/axios/axios/issues/11450) (open)
  - [#​11460 Node HTTP multipart serializer does not normalize line endings in field names](https://github.com/axios/axios/issues/11460) (open)
  - [#​11494 Default transformRequest matches Content-Type media types case-sensitively](https://github.com/axios/axios/issues/11494) (open)
  - [#​11446 fetch adapter: stream responses without a body leave the abort listener and timeout timer behind](https://github.com/axios/axios/issues/11446) (open)
  - [#​11448 http adapter: a form-data request canceled while its length is computed is still sent](https://github.com/axios/axios/issues/11448) (open)
  - [#​11463 In-flight HTTP upload cancellation leaves an adapter-created Blob reader open](https://github.com/axios/axios/issues/11463) (open)
  - [#​11440 http adapter: req.setTimeout(0) via follow-redirects leaves a socket destroy listener that breaks other clients sharing http.globalAgent (socket hang up)](https://github.com/axios/axios/issues/11440) (open)
- diff 발췌 59,961자 수집, 생략 0개 파일, LLM에는 40개 파일 전달 (프롬프트 예산)

### LLM 해석

#### 알려진 이슈

- [#​11493 Fetch adapter sends credentials: 'omit' for withCredentials: false, dropping same-origin cookies](https://github.com/axios/axios/issues/11493): 열린 이슈 후보이며 확인된 결함은 아닙니다. `withCredentials: false`일 때 fetch 어댑터가 `credentials: 'omit'`을 보내 같은 출처 쿠키가 빠진다는 내용입니다. 브라우저에서 fetch 어댑터로 같은 출처 API를 쿠키 인증으로 호출하는 경우에만 관련이 있습니다.

#### 우리 코드 영향

- `src/client.ts:3`: `headers` 없이 `baseURL`만 넘기므로 헤더 기본값 변경(CHANGELOG.md 1.21.0)은 해당하지 않습니다. `https://api.example.com`은 끝 슬래시가 없어 `combineURLs` 결과도 이전과 같습니다(lib/helpers/combineURLs.js). 프록시를 쓰는 Node 환경에서는 요청 경로가 lib/helpers/shouldBypassProxy.js, CHANGELOG.md 1.21.0의 영향을 받을 수 있습니다.
- `src/client.ts:7`: `path`는 `baseURL`과 합쳐질 때 lib/core/buildFullPath.js, lib/helpers/normalizeURLForProtocolCheck.js의 새 스킴 검사를 거칩니다. `/`로 시작하는 상대 경로라면 영향이 없을 것으로 보이지만, diff가 잘려 검사에 걸리는 입력이 어떻게 처리되는지는 확인하지 못했습니다.
- `src/retry.ts:8`: `isCancel`의 반환 타입이 `CanceledError<T, D, P>`로 넓어졌습니다(isCancel). 런타임 동작이 바뀌었다는 근거는 증거에 없습니다.
- `src/retry.ts:1`: `instanceof AxiosError`로 좁힌 타입에 새 매개변수 `P`가 붙지만 `error.response.status` 접근은 그대로일 것으로 추정합니다(AxiosError). 다시 던지는 오류의 `stack`에 `Caused by:` 이하가 붙을 수 있어 로그 형태가 달라집니다(CHANGELOG.md 1.21.0).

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

<sub>bumplens, model: claude, pnpm-lock.yaml, af33d16..371f231, 분석 2026-11-27 07:41 UTC</sub>
