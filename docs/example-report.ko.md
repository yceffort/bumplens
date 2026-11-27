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
> - `axios` 1.16.0 → 1.21.1, 🟡 검토 필요: 사용 중인 `AxiosError` 선언 변경 외 3건 (결정론적 규칙). 보안 변화: 해소 20, 신규 0, 남음 0. 주요 변경: 헤더 기본값은 plain 맵과 AxiosHeaders만 인정, 순환 params 거부, AxiosError cause 비열거.
>
> 판정 방식과 용어는 맨 아래 "이 리포트 읽는 법"에 있습니다.

| 패키지 | 버전 | 구분 | 주요 변경 | 판정 | 사유 | 근거 수집 |
|---|---|---|---|---|---|---|
| `axios` | 1.16.0 → 1.21.1 | 직접, minor | 헤더 기본값은 plain 맵과 AxiosHeaders만 인정, 순환 params 거부, AxiosError cause 비열거 | 🟡 검토 필요 | 쓰는 `AxiosError` 선언 변경 외 3건 | 모두 수집됨 |

분석하지 않은 변경 4개:

- `axios` 1.16.0 → 1.21.1 업그레이드로 새로 들어옴: `https-proxy-agent` 5.0.1, 그 하위 `agent-base` 6.0.2, `debug` 4.4.3, `ms` 2.1.3

### `axios` 1.16.0 → 1.21.1

**판단**: 🟡 검토 필요. 실패 요청의 에러 로그 출력과 타입체크를 확인하고, 프록시를 쓰는 배포라면 스테이징 호출까지 확인한 뒤 병합하시면 됩니다.

#### 올리기 전에 확인할 것

1. **실패 요청의 `JSON.stringify(error)` 출력 비교하기**: src/client.ts:1의 `load`는 실패 시 `JSON.stringify(error)`를 로그로 남기고 `error.cause?.message`로 메시지를 만듭니다. `cause` 비열거화와 `Caused by:` 스택 덧붙임으로 로그 내용이 바뀌면 로그 파서나 알림 규칙이 놓칠 수 있습니다. 목 서버 500 응답이나 연결 거부로 실패하는 요청을 두 버전에서 실행하고, 출력과 `error.cause?.message` 값을 비교하십시오. 근거: `src/client.ts:1`, [v1.18.1](https://github.com/axios/axios/releases/tag/v1.18.1), CHANGELOG.md 1.21.0
2. **`tsc --noEmit`으로 에러 처리 코드 타입체크하기**: src/client.ts:1, src/retry.ts:1는 `AxiosError`의 `instanceof` 좁히기와 `isCancel(error)`(src/retry.ts:8) 결과에 기대어 `error.response.status`, `error.cause`를 읽습니다. 두 선언에 제네릭 `P`가 추가되고 응답 타입 매개변수가 늘었습니다. 기본값이 있어도 좁혀진 타입이 달라질 수 있습니다. 업그레이드 후 프로젝트 타입체크를 실행해 오류가 없는지 확인하십시오. 근거: `src/client.ts:1`, `src/retry.ts:1`, `src/retry.ts:8`, `axios: AxiosError changed`, `axios: isCancel changed`
3. **배포 환경의 프록시 환경 변수와 TLS 설정 확인하기**: src/client.ts:3, src/client.ts:7의 요청은 `proxy`나 `httpsAgent`를 넘기지 않지만, 배포 환경의 `HTTPS_PROXY`, `NO_PROXY` 설정을 따를 수 있습니다. 이번 범위에서 `NO_PROXY`의 CIDR와 `0.0.0.0` 처리, CONNECT 터널의 TLS 옵션 적용이 바뀌어 프록시 경유 여부나 TLS 검증 결과가 달라질 수 있습니다. 배포 환경 변수를 확인하고, 프록시가 있다면 스테이징에서 `baseURL` 대상 호출을 한 번 실행하십시오. 근거: `src/client.ts:3`, `src/client.ts:7`, `lib/helpers/shouldBypassProxy.js:1-15` (일부만 봄), CHANGELOG.md 1.21.0, [GHSA-44g4-m2mj-wpvx](https://osv.dev/vulnerability/GHSA-44g4-m2mj-wpvx)

#### 무엇이 바뀌었나

- **⚠️ 깨질 수 있는 변경**
  - 헤더 기본값: 사용자 클래스 인스턴스는 더 이상 기본값 맵이 아님 _(보이는 사용처에는 해당 없음)_
  - params: 순환 참조가 있으면 `ERR_BAD_OPTION_VALUE`로 reject _(보이는 사용처에는 해당 없음)_
  - data: URL: `;BASE64` 대소문자 무시, 퍼센트 인코딩 base64 디코딩 수정
  - `baseURL` 결합: 끝의 슬래시를 개수와 무관하게 모두 제거 _(보이는 사용처에는 해당 없음)_
- **새 기능**
  - 타입: `AxiosError`와 `isCancel`에 기본값 있는 제네릭 `P` 추가 _(우리 코드 해당: `src/client.ts:1`)_
  - `transitional`: 새 옵션 3개 추가, zstd와 UTF-8 인증은 기본 꺼짐 _(보이는 사용처에는 해당 없음)_
  - 응답: `response.duration` 추가, 어댑터 실행 시간을 밀리초로 기록 _(보이는 사용처에는 해당 없음)_
- **버그 수정**
  - `AxiosError`: `cause` 비열거화, `stack`에 `Caused by:` 추가 _(우리 코드 해당: `src/client.ts:1`, 릴리즈 노트 기준)_
  - `NO_PROXY`: CIDR 항목과 `0.0.0.0`을 우회 대상으로 처리
  - HTTPS 프록시 터널: 대상 TLS 옵션을 `httpsAgent`나 `https.globalAgent`에서 적용 _(릴리즈 노트 기준)_
  - fetch 어댑터: 암묵적 `cache: 'default'`를 보내지 않음
- **내부 변경**
  - 의존성: `follow-redirects`, `form-data` 하한 상향, `https-proxy-agent` 추가

<details><summary><b>axios</b> 1.16.0 → 1.21.1: 🟡 검토 필요, 쓰는 <code>AxiosError</code> 선언 변경 외 3건</summary>

### 변경 상세 (1.16.0 → 1.21.1)

#### ⚠️ 깨질 수 있는 변경

- **헤더 기본값: 사용자 클래스 인스턴스는 더 이상 기본값 맵이 아님**: 1.21.0부터 `defaults.headers`의 공통 또는 메서드별 기본값 자리는 세 가지만 기본값 맵으로 취급합니다: plain 객체, null 프로토타입 맵, 호환되는 `AxiosHeaders` 인스턴스입니다. `Link` 같은 문자열 헤더는 헤더로 그대로 보존합니다. changelog에 따르면 사용자 정의 클래스 인스턴스를 기본값으로 넣던 코드는 plain 맵으로 바꿔야 합니다. 메서드별 기본 헤더 객체를 만드는 목록에도 `options`, `purge`, `link`, `unlink`가 추가되었습니다(diff 2개 hunk 중 1개만 표시). _(동작 변경, 보이는 사용처에는 해당 없음)_ 근거: CHANGELOG.md 1.21.0, `lib/defaults/index.js:172-176` (일부만 봄), `lib/core/methodList.js:1-17`, `src/client.ts:3`, `src/client.ts:7`
- **params: 순환 참조가 있으면 `ERR_BAD_OPTION_VALUE`로 reject**: 1.21.0부터 `mergeConfig`가 `assertParamsAcyclic`으로 `params`를 검사해, 순환 참조가 있으면 `ERR_BAD_OPTION_VALUE`로 reject합니다. 이전에 어떻게 처리됐는지는 근거에 없습니다. changelog에 따르면 희소 배열이나 인덱스가 아닌 숫자 키를 가진 폼 필드도 키를 붙인 형태로 직렬화되도록 바뀌었습니다(문장이 잘림). 이런 데이터를 보내던 코드는 서버가 받는 필드 이름이 달라질 수 있습니다. _(동작 변경, 보이는 사용처에는 해당 없음)_ 근거: CHANGELOG.md 1.21.0, `lib/core/mergeConfig.js:3-12` (일부만 봄), `lib/core/assertParamsAcyclic.js:1-16` (일부만 봄), `src/client.ts:3`, `src/client.ts:7`
- **data: URL: `;BASE64` 대소문자 무시, 퍼센트 인코딩 base64 디코딩 수정**: Node에서 data: URL을 처리할 때 이전 정규식은 소문자 `base64` 표식만 base64로 받았습니다. 이제는 `i` 플래그로 `;BASE64` 같은 변형도 base64로 해석하고, 퍼센트 인코딩된 base64 본문의 디코딩도 바로잡았습니다. 지원 URL scheme도 대소문자를 구분하지 않습니다. 퍼센트 인코딩 base64 data: URL을 받던 코드는 디코딩 결과가 달라질 수 있습니다. 크기 추정도 디코딩과 맞춰져 설정한 크기 한도가 할당 전에 적용됩니다. _(버그 수정)_ 근거: CHANGELOG.md 1.21.0, `lib/helpers/fromDataURI.js:5-10` (일부만 봄), `lib/helpers/estimateDataURLDecodedBytes.js:1-2` (일부만 봄)
- **`baseURL` 결합: 끝의 슬래시를 개수와 무관하게 모두 제거**: 이전 `combineURLs`는 `baseURL` 끝의 슬래시를 최대 두 개까지만 지웠습니다. 이제는 끝의 슬래시를 모두 지운 뒤 `/` 하나와 상대 경로를 붙입니다. 상대 경로 요청에서 `baseURL`이 `///`처럼 슬래시 세 개 이상으로 끝날 때만 결과 URL이 달라집니다(이전에는 경로 앞에 `//`가 남음). 그 외 입력은 결과가 같습니다. _(동작 변경, 보이는 사용처에는 해당 없음)_ 근거: `lib/helpers/combineURLs.js:10-23`, `src/client.ts:3`

#### 새 기능

- **타입: `AxiosError`와 `isCancel`에 기본값 있는 제네릭 `P` 추가**: `AxiosError<T, D>`가 `AxiosError<T, D, P = any>`로, `isCancel<T>`가 `isCancel<T, D, P>`로 바뀌었습니다. `config`, `AxiosError.from`에도 `P`가 전달되고 `response`는 `AxiosResponse<T, D, {}, P>`가 됩니다. 새 매개변수에 모두 기본값이 있어 기존 코드는 그대로 컴파일될 것으로 추정합니다. 선언 출력 시의 `TS2527`을 고치려고 응답 기본값 마커 타입(`AxiosResponseDefault`)이 ESM, CommonJS 양쪽에 공개되었습니다. _(우리 코드가 쓰는 API, 우리 코드 해당: `src/client.ts:1`)_ 근거: `axios: AxiosError changed`, `axios: isCancel changed`, `axios: default changed`, CHANGELOG.md 1.21.0, `src/client.ts:1`, `src/retry.ts:1`, `src/retry.ts:8`
- **`transitional`: 새 옵션 3개 추가, zstd와 UTF-8 인증은 기본 꺼짐**: `transitional` 기본값에 세 옵션이 추가되었습니다: `advertiseZstdAcceptEncoding: false`, `validateStatusUndefinedResolves: true`, `encodeBasicAuthUsername: false`. Node `http` 어댑터는 `zstd`를 포함한 `Accept-Encoding` 값을 따로 두며, 옵션 이름상 켤 때만 광고하는 것으로 보입니다(사용처는 잘림). `encodeBasicAuthUsername`은 켜야만 XHR, fetch에서 유니코드 사용자 이름을 인코딩합니다. `validateStatusUndefinedResolves`의 정확한 의미는 표시된 줄로 확인되지 않습니다. _(보이는 사용처에는 해당 없음)_ 근거: `lib/defaults/transitional.js:6-11`, `lib/adapters/http.js:48-59` (일부만 봄), CHANGELOG.md 1.21.0, [v1.17.0](https://github.com/axios/axios/releases/tag/v1.17.0), `src/client.ts:3`, `src/client.ts:7`
- **응답: `response.duration` 추가, 어댑터 실행 시간을 밀리초로 기록**: 1.21.0부터 응답과 `error.response`에 어댑터 실행 시간(밀리초)인 `duration`이 붙습니다. 인터셉터와 변환은 측정에서 제외되고, 스트림 응답은 스트림을 받은 시점에 측정이 끝납니다. 이미 있던 `duration` 값은 axios가 덮어씁니다(문장이 잘려 누가 넣은 값인지는 확인되지 않음). 1.21.1은 `performance.now()`를 우선 쓰도록 바꿔, 이 타이머가 Next.js 프리렌더링을 깨던 문제를 고쳤습니다. _(보이는 사용처에는 해당 없음)_ 근거: CHANGELOG.md 1.21.0, `lib/core/dispatchRequest.js:26-35` (일부만 봄), [v1.21.1](https://github.com/axios/axios/releases/tag/v1.21.1), `src/client.ts:1`, `src/client.ts:7`

#### 버그 수정

- **`AxiosError`: `cause` 비열거화, `stack`에 `Caused by:` 추가**: 1.18.1 릴리스 노트에 따르면 순환 참조 문제를 막기 위해 `AxiosError#cause`가 열거되지 않는 속성으로 바뀌었습니다(노트가 잘렸고 diff로는 확인되지 않음). 1.21.0부터는 감싼 에러의 스택을 `error.stack` 뒤에 `Caused by:`로 덧붙입니다. `error.cause` 값은 그대로 읽힙니다. 다만 `Object.keys`, 전개 연산자, 열거 기반 직렬화 결과에서는 빠질 수 있습니다. `JSON.stringify` 결과가 달라지는지는 `toJSON` 구현이 근거에 없어 확인되지 않습니다. _(우리 코드 해당: `src/client.ts:1`, 릴리즈 노트 기준)_ 근거: [v1.18.1](https://github.com/axios/axios/releases/tag/v1.18.1), CHANGELOG.md 1.21.0, `src/client.ts:1`
- **`NO_PROXY`: CIDR 항목과 `0.0.0.0`을 우회 대상으로 처리**: 1.19.0 노트는 `NO_PROXY` 매칭 수정을 밝힙니다. diff의 `shouldBypassProxy`는 루프백 호스트 목록에 `0.0.0.0`을 더하고, 끝의 점을 잘라내는 헬퍼와 `domainToASCII`를 들여옵니다(8개 hunk 중 1개만 표시). 해결된 취약점 기록대로라면 CIDR 형식 `NO_PROXY` 항목도 이제 적용됩니다. 그러면 프록시 환경 변수를 쓰는 배포에서 해당 대역 IP와 `0.0.0.0`으로 가는 요청이 프록시를 거치지 않게 됩니다. 구체적인 판정 로직은 잘린 부분에 있습니다. 근거: `lib/helpers/shouldBypassProxy.js:1-15` (일부만 봄), [v1.19.0](https://github.com/axios/axios/releases/tag/v1.19.0), [GHSA-44g4-m2mj-wpvx](https://osv.dev/vulnerability/GHSA-44g4-m2mj-wpvx)
- **HTTPS 프록시 터널: 대상 TLS 옵션을 `httpsAgent`나 `https.globalAgent`에서 적용**: 1.21.0부터 프록시를 통한 HTTPS CONNECT 터널이 대상 서버 연결에 TLS 옵션을 적용합니다. 명시한 `httpsAgent`가 있으면 그 현재 옵션을, 없으면 `https.globalAgent`의 옵션을 씁니다. changelog는 이로써 프로세스 전역 사용자 CA 설정이 터널 너머로도 유지된다고 설명하므로, 이전에는 이 설정이 빠졌던 것으로 읽힙니다. 프록시를 쓰는 Node 환경에서만 해당하며, diff는 근거에 없습니다. _(릴리즈 노트 기준)_ 근거: CHANGELOG.md 1.21.0
- **fetch 어댑터: 암묵적 `cache: 'default'`를 보내지 않음**: 이전 fetch 어댑터는 호출자가 지정하지 않은 `cache: 'default'`를 요청에 넣었습니다. 그래서 Cloudflare Workers처럼 이를 거부하는 런타임에서 요청이 실패했고, 이제는 명시한 값만 전달합니다(diff는 기본 요청 옵션 표 `DEFAULT_REQUEST_OPTIONS` 추가까지만 표시). 런타임 래퍼가 에러를 바꿔치기해도 응답 크기 초과 실패는 원래의 `ERR_BAD_RESPONSE` 코드와 요청 정보를 유지합니다. fetch 어댑터가 선택되는 환경에서만 해당합니다. 근거: CHANGELOG.md 1.21.0, `lib/adapters/fetch.js:15-27` (일부만 봄)

#### 내부 변경

- **의존성: `follow-redirects`, `form-data` 하한 상향, `https-proxy-agent` 추가**: `follow-redirects` 범위가 `^1.16.0`에서 `^1.16.2`로 올라갔습니다(1.21.1 노트는 공개된 CVE 수정 때문이라고 밝힘). `form-data`는 `^4.0.5`에서 `^4.0.6`으로 올라갔고, `https-proxy-agent` `^5.0.1`이 새로 추가되었습니다. 설치하는 모든 사용자에게 같게 적용되어 설치 트리에 새 패키지가 들어옵니다. `https-proxy-agent`를 어디서 쓰는지는 표시된 diff에 없습니다. 근거: `package.json dependencies.follow-redirects`, `package.json dependencies.form-data`, `package.json dependencies.https-proxy-agent`, [v1.21.1](https://github.com/axios/axios/releases/tag/v1.21.1)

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
| 📦 변경 내용 | 판정에 직접 쓰지 않음 (LLM 해석 참고) | 파일 61개 변경 (추가 9, 삭제 4), 코드 44, 번들 6, 타입 2, 문서 1, 기타 6, API `axios` import 조건 44개 변경, API `axios` require 조건 38개 변경, package.json 3건, diff 발췌 59,961자 수집 (파일 47개), LLM에 diff 발췌 40개 전달 (일부만 34개), LLM 변경 요약 12개 |
| 🛡️ 알려진 이슈 | 없음 | OSV ID 20개 (상세 10개 조회), 해소 20, upstream 이슈 후보 10개 (확정 아님), 범위 안 릴리즈 노트 8개, deprecated 아님 |
| 🎯 우리 코드 | 🟡 쓰는 `AxiosError` 선언 변경, 🟡 쓰는 `create` 선언 변경, 🟡 쓰는 `default` 선언 변경, 외 1건 | 참조 지점 2개 (파일 2개), 바뀐 선언을 쓰는 지점 2개 |

### 규칙으로 찾은 확인 항목

- `AxiosError` 선언이 바뀌었습니다 (import): `…class AxiosError<T = unknown, D = any> extends Error` → `…class AxiosError<T = unknown, D = any, P = any> extends Error`, `config` 변경 (`config?: InternalAxiosRequestConfig<D>;` → `config?: InternalAxiosRequestConfig<D, P>;`), `constructor` 변경 (`…config?: InternalAxiosRequestConfig<D>, request?: any, response?: AxiosResponse<T, D>);` → `…config?: InternalAxiosRequestConfig<D, P>, request?: any, response?: AxiosResponse<T, D, {}, P>);`), `from` 변경 (`static from<T = unknown, D = any>(error: Error | unknown, code?: string, config?: InternalAxiosRequ…` → `static from<T = unknown, D = any, P = any>(error: Error | unknown, code?: string, config?: Internal…`), 외 1건. 쓰는 곳: `src/client.ts:1`, `src/retry.ts:1`. 타입 검사와 이 경로의 동작을 확인하세요.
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

- [#​11493 Fetch adapter sends credentials: 'omit' for withCredentials: false, dropping same-origin cookies](https://github.com/axios/axios/issues/11493): 확인되지 않은 열린 이슈 후보입니다. fetch 어댑터가 `withCredentials: false`일 때 같은 출처 쿠키를 빠뜨린다는 내용입니다. 우리 코드는 어댑터를 지정하지 않으므로(src/client.ts:3), fetch 어댑터가 선택되는 런타임에서 쿠키 인증을 쓸 때만 관련이 있습니다.

#### 우리 코드 영향

- `src/client.ts:1`: `JSON.stringify(error)` 결과에서 `cause`가 빠지거나 `stack`에 `Caused by:`가 붙어 로그가 달라질 수 있습니다. `error.cause?.message`는 비열거 속성이어도 그대로 읽힙니다. `AxiosError` 타입에 `P`가 추가되었지만 기본값이 있습니다.
- `src/client.ts:3`: `baseURL`만 넘기고 끝에 슬래시가 없어서, 헤더 기본값 인식 변경과 `baseURL` 결합 변경의 영향을 받지 않습니다.
- `src/client.ts:7`: config 없이 호출하므로 params, `transitional` 변경과는 무관합니다. 다만 `path`에 data: URL 같은 절대 URL이 들어오면 data: URL 해석 변경이 적용될 수 있습니다.
- `src/retry.ts:1`: `isCancel` 타입 시그니처가 바뀌었지만 기본값이 있습니다. `error.response.status`로 재시도를 가르는 동작이 바뀌었다는 근거는 없습니다.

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

<sub>bumplens, model: claude, pnpm-lock.yaml, af33d16..371f231, 분석 2026-11-27 10:59 UTC</sub>
