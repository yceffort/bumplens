<!-- markdownlint-disable MD024 MD033 MD038 MD041 -->

# 예시 리포트: axios 1.16.0 → 1.21.1 (최신)

pnpm 12 저장소(`"type": "module"`)에서 axios를 1.16.0에서 당시 최신인 1.21.1로 올린 PR에 bumplens가 남기는 댓글입니다. 1.16.0에는 알려진 취약점이 20건 있고 1.21.1에는 없습니다. 실제 npm registry, OSV, GitHub를 조회했고 LLM은 `claude -p --tools "" --strict-mcp-config`를 썼습니다.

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

패키지마다 펼쳐 둔 세 부분이 올려도 되는지를 답합니다. "판단"은 판정과 함께 병합 조건을, "올리기 전에 확인할 것"은 우리 코드의 어느 줄이나 어떤 설정을 어떻게 확인할지를, "무엇이 바뀌었나"는 두 버전 사이의 실제 동작 변화를 보여 줍니다. 변경마다 이전 동작, 이후 동작, 적용 조건과 근거(소스 diff의 파일과 줄 범위, CHANGELOG, 릴리즈 노트, API 변경)는 접힌 패키지 상세의 "변경 상세"에 있습니다. CLI로 실행했기 때문에 사용처는 경로로만 나오고, GitHub Action에서는 분석한 커밋의 해당 줄 링크가 됩니다. 바뀐 export를 두 파일이 쓰므로 import 관계도도 그립니다. 분석한 패키지가 하나라 표는 없고, 요약 상자의 한 줄이 그 내용을 말합니다. 저장소가 `"type": "module"`이라 두 파일 모두 import 조건의 타입을 읽으므로, 규칙 확인 항목은 같은 export의 require 조건 변경을 접어 둡니다.

아래는 bumplens가 PR 댓글로 남기는 내용 그대로입니다.

---

<!-- bumplens -->
## bumplens 의존성 변경 분석

> [!WARNING]
> **사람이 검토할 항목이 있는 변경이 있습니다.** 분석 1개. 분석하지 않은 변경 4개.
>
> - `axios` 1.16.0 → 1.21.1 (직접, minor), 🟡 검토 필요: 사용 중인 `AxiosError` 선언 변경 외 3건 (결정론적 규칙). 보안 변화: 해소 20, 신규 0, 남음 0. 주요 변경: 헤더 기본값은 plain object 만 인식, `cause` non-enumerable, 프록시 터널에 `httpsAgent` TLS 적용.
>
> 판정 방식과 용어는 맨 아래 "이 리포트 읽는 법"에 있습니다.

분석하지 않은 변경 4개:

- `axios` 1.16.0 → 1.21.1 업그레이드로 새로 들어옴: `https-proxy-agent` 5.0.1, 그 하위 `agent-base` 6.0.2, `debug` 4.4.3, `ms` 2.1.3

### `axios` 1.16.0 → 1.21.1

**판단**: 🟡 검토 필요. 실패 요청으로 오류 로그와 `cause` 메시지를 비교하고 타입체크가 통과하면 그대로 머지해도 됩니다. 프록시 환경변수를 쓰는 배포라면 스테이징 요청 확인이 먼저입니다.

#### 올리기 전에 확인할 것

1. **실패 요청으로 `JSON.stringify(error)` 로그와 `cause` 메시지 확인**: `src/client.ts:10` 은 `AxiosError` 를 `JSON.stringify` 로 기록하고 `src/client.ts:11` 은 `error.cause?.message` 를 오류 메시지에 넣습니다. `cause` 가 non-enumerable 이 되고(v1.18.1) `stack` 에 `Caused by:` 가 붙어(CHANGELOG.md 1.21.0) 로그 내용과 크기가 달라질 수 있습니다. 연결 거부 같은 네트워크 실패를 일으켜 1.16.0 과 1.21.1 에서 `src/client.ts:10` 출력과 `src/client.ts:11` 메시지를 비교해 주십시오. 근거: `src/client.ts:10`, `src/client.ts:11`, [v1.18.1](https://github.com/axios/axios/releases/tag/v1.18.1), CHANGELOG.md 1.21.0
2. **타입체크로 `AxiosError`, `isCancel` 사용부 컴파일 확인**: `src/client.ts:9`, `src/retry.ts:9` 의 `error instanceof AxiosError` 뒤 `error.response.status` 접근과 `src/retry.ts:8` 의 `isCancel(error)` 좁히기가 새 제네릭 `P` 가 들어간 선언(AxiosError, isCancel)을 거칩니다. 기본값이 있어 깨진다는 근거는 없지만 간접 타입 변경이 증거에 다 나오지 않았습니다. 프로젝트의 타입체크 명령(예: `tsc --noEmit`)을 실행해 오류가 없는지 확인해 주십시오. 근거: `src/client.ts:9`, `src/retry.ts:8`, `src/retry.ts:9`, `axios: AxiosError changed`, `axios: isCancel changed`
3. **배포 환경의 프록시 환경변수와 `NO_PROXY` 값 확인**: `src/client.ts:3` 의 `api` 는 HTTPS `baseURL` 로 요청을 보냅니다(`src/client.ts:7`). Node 에서 프록시 환경변수를 쓰는 배포라면 `NO_PROXY` 매칭 변경(lib/helpers/shouldBypassProxy.js, GHSA-44g4-m2mj-wpvx), CONNECT 터널의 TLS 옵션 적용(CHANGELOG.md 1.21.0), 새 의존성 `https-proxy-agent`(dependencies.https-proxy-agent) 때문에 요청 경로나 인증서 검증 결과가 달라질 수 있습니다. 배포 설정에서 프록시 변수와 `NO_PROXY` 값을 읽고, 설정돼 있으면 스테이징에서 `src/client.ts:7` 요청을 보내 확인해 주십시오. 프록시를 쓰지 않으면 해당 없습니다. 근거: `src/client.ts:3`, `src/client.ts:7`, `lib/helpers/shouldBypassProxy.js:1-15` (일부만 봄), CHANGELOG.md 1.21.0, `package.json dependencies.https-proxy-agent`, [GHSA-44g4-m2mj-wpvx](https://osv.dev/vulnerability/GHSA-44g4-m2mj-wpvx)

#### 무엇이 바뀌었나

- **⚠️ 깨질 수 있는 변경**
  - 헤더 기본값: plain object, null-prototype map, `AxiosHeaders` 만 인식 _(보이는 사용처에는 해당 없음)_
  - `AxiosError#cause`: enumerable 에서 non-enumerable 로 변경 _(릴리즈 노트 기준)_
  - Node 프록시: `NO_PROXY` 매칭 수정, CONNECT 터널에 origin TLS 옵션 적용
  - `formDataToJSON`: 중첩 100단계 초과 시 `ERR_FORM_DATA_DEPTH_EXCEEDED` _(보이는 사용처에는 해당 없음)_
  - `baseURL` 결합: 끝의 `/` 가 3개 이상이어도 모두 제거
- **동작 변경**
  - `params` 순환 참조: `ERR_BAD_OPTION_VALUE` 로 reject _(보이는 사용처에는 해당 없음)_
- **새 기능**
  - `response.duration`: 어댑터 실행 시간(ms) 필드 추가
  - `transitional`: 플래그 3개 추가(zstd 광고, `validateStatus`, Basic 인증) _(보이는 사용처에는 해당 없음)_
  - 타입: `AxiosError`, `isCancel` 등에 제네릭 `P` 추가(기본값 `any`) _(우리 코드 해당: `src/client.ts:9`)_
  - `HttpStatusCode`: `ContentTooLarge` 추가, `PayloadTooLarge` deprecated _(보이는 사용처에는 해당 없음)_
- **버그 수정**
  - `error.stack`: 감싼 오류의 스택이 `Caused by:` 아래에 추가됨
  - Fetch 어댑터: 암묵적 `cache: 'default'` 를 거부하는 런타임에서 요청 복구

<details><summary><b>axios</b> 1.16.0 → 1.21.1: 🟡 검토 필요, 쓰는 <code>AxiosError</code> 선언 변경 외 3건</summary>

### 변경 상세 (1.16.0 → 1.21.1)

#### ⚠️ 깨질 수 있는 변경

- **헤더 기본값: plain object, null-prototype map, `AxiosHeaders` 만 인식**: 1.21.0 부터 `headers` 에서 공통 또는 메서드별 기본값으로 취급하는 대상이 plain object, null-prototype map, 호환되는 `AxiosHeaders` 인스턴스로 좁아졌습니다. 이전에는 커스텀 클래스 인스턴스도 기본값으로 쓸 수 있었고, 노트에 따르면 `Link` 같은 이름의 실제 헤더는 보존되지 않았습니다. 이제 그런 리터럴 헤더는 그대로 남고, 커스텀 클래스 인스턴스는 plain map 으로 바꿔야 합니다. `defaults.headers` 의 메서드 키도 lib/core/methodList.js 목록 기준으로 `options`, `purge`, `link`, `unlink` 까지 늘었습니다. _(동작 변경, 보이는 사용처에는 해당 없음)_ 근거: CHANGELOG.md 1.21.0, [v1.21.0](https://github.com/axios/axios/releases/tag/v1.21.0), `lib/defaults/index.js:172-176` (일부만 봄), `lib/core/methodList.js:1-17`, `src/client.ts:3`, `src/client.ts:7`
- **`AxiosError#cause`: enumerable 에서 non-enumerable 로 변경**: 1.18.1 릴리즈 노트에 따르면 `AxiosError` 의 `cause` 가 non-enumerable 로 바뀌었습니다. 이전에는 `Object.keys(error)`, 스프레드처럼 속성을 열거하는 코드와 직렬화에 `cause` 가 포함됐고 이제는 빠집니다. `error.cause` 를 직접 읽는 코드는 이 변경만으로는 달라지지 않습니다. 노트가 `to prevent circular` 에서 잘려 있고 diff 발췌에도 해당 부분이 없어, `JSON.stringify(error)` 결과가 바뀌는지는 확인하지 못했습니다. _(버그 수정, 릴리즈 노트 기준)_ 근거: [v1.18.1](https://github.com/axios/axios/releases/tag/v1.18.1), `src/client.ts:10`, `src/client.ts:11`
- **Node 프록시: `NO_PROXY` 매칭 수정, CONNECT 터널에 origin TLS 옵션 적용**: Node `http` 어댑터로 프록시를 거칠 때 적용됩니다. `NO_PROXY` 판정 코드에 끝의 `.` 제거, `domainToASCII`, 루프백 호스트 집합의 `0.0.0.0` 이 추가됐고, 이전에 무시되던 CIDR 형식 항목 문제(GHSA-44g4-m2mj-wpvx)가 이 범위에서 해소됩니다. HTTPS CONNECT 터널은 이제 명시한 `httpsAgent`, 없으면 `https.globalAgent` 의 TLS 옵션(커스텀 CA 등)을 origin 연결에 적용합니다. `https-proxy-agent` `^5.0.1` 이 의존성으로 추가됐습니다. 프록시를 타던 요청이 직접 연결로 바뀌거나 TLS 검증 결과가 달라질 수 있습니다. _(버그 수정)_ 근거: `lib/helpers/shouldBypassProxy.js:1-15` (일부만 봄), [v1.19.0](https://github.com/axios/axios/releases/tag/v1.19.0), CHANGELOG.md 1.21.0, `package.json dependencies.https-proxy-agent`, [GHSA-44g4-m2mj-wpvx](https://osv.dev/vulnerability/GHSA-44g4-m2mj-wpvx)
- **`formDataToJSON`: 중첩 100단계 초과 시 `ERR_FORM_DATA_DEPTH_EXCEEDED`**: 이전에는 `formDataToJSON` 이 중첩 깊이 제한 없이 재귀했습니다(GHSA-42h9-826w-cgv3). 이제 깊이가 `100`(`DEFAULT_FORM_DATA_MAX_DEPTH`)을 넘으면 `AxiosError` 를 `ERR_FORM_DATA_DEPTH_EXCEEDED` 코드로 던지는 검사가 추가됐습니다. FormData 를 객체로 변환하는 경로에 적용되며, 검사 호출 지점은 잘린 hunk 에 있어 정확한 조건은 확인하지 못했습니다. 별도로 1.21.0 노트는 sparse 배열이나 인덱스가 아닌 숫자 키의 폼 필드가 keyed 형태로 직렬화된다고 적고 있습니다(문장이 잘려 있습니다). `form-data` 하한도 `^4.0.6` 으로 올랐습니다. _(동작 변경, 보이는 사용처에는 해당 없음)_ 근거: `lib/helpers/formDataToJSON.js:2-18` (일부만 봄), `lib/helpers/toFormData.js:5-13` (일부만 봄), CHANGELOG.md 1.21.0, `package.json dependencies.form-data`, [GHSA-42h9-826w-cgv3](https://osv.dev/vulnerability/GHSA-42h9-826w-cgv3), `src/client.ts:3`, `src/client.ts:7`
- **`baseURL` 결합: 끝의 `/` 가 3개 이상이어도 모두 제거**: 이전에는 `baseURL` 과 상대 경로를 합칠 때 `baseURL` 끝의 `/` 를 최대 2개까지만 제거했고, 이제는 개수와 무관하게 모두 제거합니다. 끝에 `/` 가 3개 이상인 `baseURL` 에서만 결과 URL 이 달라집니다(끝이 `///` 면 이전에는 경로 앞에 `//` 가 남았습니다). 같은 범위에서 `buildFullPath` 에 `http:` 또는 `https:` 뒤에 `//` 가 없는 형태를 가리는 패턴과 `AxiosError` import 가 추가됐지만, 잘린 발췌라 그 URL 을 어떻게 처리하는지는 확인하지 못했습니다. `follow-redirects` 하한은 `^1.16.2` 로 올랐고 1.21.1 노트는 공개된 CVE 수정 때문이라고 적습니다. _(버그 수정)_ 근거: `lib/helpers/combineURLs.js:10-23`, `lib/core/buildFullPath.js:1-10` (일부만 봄), [v1.18.0](https://github.com/axios/axios/releases/tag/v1.18.0), `package.json dependencies.follow-redirects`, [v1.21.1](https://github.com/axios/axios/releases/tag/v1.21.1), `src/client.ts:3`, `src/client.ts:7`

#### 동작 변경

- **`params` 순환 참조: `ERR_BAD_OPTION_VALUE` 로 reject**: 1.21.0 부터 `params` 에 순환 참조(plain object 와 배열 기준)가 있으면 요청이 `ERR_BAD_OPTION_VALUE` 로 reject 됩니다. 검사 함수 `assertParamsAcyclic` 이 새로 생겼고 `mergeConfig` 가 이를 가져옵니다. 이전 버전에서 순환 `params` 가 다른 오류로 실패했는지 통과했는지는 증거에 없습니다. 커스텀 `paramsSerializer` 로 순환 구조를 처리하던 코드에서도 reject 되는지는 잘린 발췌로는 확인하지 못했습니다. _(보이는 사용처에는 해당 없음)_ 근거: CHANGELOG.md 1.21.0, `lib/core/assertParamsAcyclic.js:1-16` (일부만 봄), `lib/core/mergeConfig.js:3-12` (일부만 봄), `src/client.ts:3`, `src/client.ts:7`

#### 새 기능

- **`response.duration`: 어댑터 실행 시간(ms) 필드 추가**: 1.21.0 부터 응답 객체에 `duration`(밀리초)이 추가되고, `error.response` 가 있으면 거기에도 붙습니다. 어댑터 실행 시간만 재며 인터셉터와 transform 은 제외하고, 스트림 응답은 스트림을 쓸 수 있게 된 시점에 측정을 멈춥니다. 노트에 따르면 이미 있던 `duration` 값은 axios 가 덮어씁니다(문장이 잘려 누가 넣은 값인지는 확인하지 못했습니다). 1.21.1 은 시계를 `performance.now()` 우선, 없으면 `Date.now()` 로 정해 Next.js prerender 실패를 고쳤습니다. 근거: CHANGELOG.md 1.21.0, `lib/core/dispatchRequest.js:26-35` (일부만 봄), [v1.21.1](https://github.com/axios/axios/releases/tag/v1.21.1), `src/client.ts:7`
- **`transitional`: 플래그 3개 추가(zstd 광고, `validateStatus`, Basic 인증)**: `transitional` 기본값에 `advertiseZstdAcceptEncoding: false`, `validateStatusUndefinedResolves: true`, `encodeBasicAuthUsername: false` 가 추가됐습니다. 노트에 따르면 1.17.0 은 Node `http` 어댑터에 zstd 압축 해제를, 1.18.0 은 `validateStatus` 설정 의미 개선을, 1.21.0 은 XHR 과 Fetch 에서 유니코드 사용자명을 위한 opt-in `encodeBasicAuthUsername` 을 넣었습니다. `encodeBasicAuthUsername` 은 기본 `false` 로 기존 인증 동작을 유지한다고 명시돼 있습니다. 나머지 둘은 노트가 잘려 있어 플래그를 넘기지 않을 때의 세부 동작은 확인하지 못했습니다. _(보이는 사용처에는 해당 없음)_ 근거: `lib/defaults/transitional.js:6-11`, `lib/adapters/http.js:48-58` (일부만 봄), [v1.17.0](https://github.com/axios/axios/releases/tag/v1.17.0), [v1.18.0](https://github.com/axios/axios/releases/tag/v1.18.0), CHANGELOG.md 1.21.0, `src/client.ts:3`, `src/client.ts:7`
- **타입: `AxiosError`, `isCancel` 등에 제네릭 `P` 추가(기본값 `any`)**: 타입 선언의 변경입니다. `AxiosError<T, D>` 가 `AxiosError<T, D, P = any>` 가 되어 `config` 는 `InternalAxiosRequestConfig<D, P>`, `response` 는 `AxiosResponse<T, D, {}, P>` 로 바뀌었고, `isCancel` 은 `value is CanceledError<T>` 대신 `value is CanceledError<T, D, P>` 로 좁힙니다. ESM 과 CommonJS 선언 모두 해당합니다. 새 매개변수에 기본값이 있어 기존 타입 인자 표기가 깨진다는 근거는 없으나, `AxiosResponse` 등 간접 타입의 전체 변경은 증거에 다 나오지 않았습니다. 응답 기본값 마커 타입도 공개돼 `TS2527` 이 해소된다고 노트가 적습니다. _(우리 코드가 쓰는 API, 우리 코드 해당: `src/client.ts:9`)_ 근거: `axios: AxiosError changed`, `axios: isCancel changed`, `axios: default changed`, CHANGELOG.md 1.21.0, `src/client.ts:9`, `src/retry.ts:8`, `src/retry.ts:9`
- **`HttpStatusCode`: `ContentTooLarge` 추가, `PayloadTooLarge` deprecated**: 1.20.0 부터 RFC 9110 이름의 상태 코드 별칭이 추가됐습니다. diff 로 확인한 것은 `ContentTooLarge: 413` 추가와 `PayloadTooLarge` 의 `@deprecated` 표시이며, 기존 이름은 값 `413` 그대로 남아 있습니다. 릴리즈 노트는 이 항목을 Breaking Changes &amp; Deprecations 로 분류하지만 문장이 잘려 있고 hunk 4개 중 1개만 보여, 다른 별칭이나 숫자에서 이름으로의 역방향 조회 결과가 바뀌는지는 확인하지 못했습니다. _(보이는 사용처에는 해당 없음)_ 근거: [v1.20.0](https://github.com/axios/axios/releases/tag/v1.20.0), `lib/helpers/HttpStatusCode.js:36-44` (일부만 봄), `src/client.ts:1`, `src/retry.ts:1`

#### 버그 수정

- **`error.stack`: 감싼 오류의 스택이 `Caused by:` 아래에 추가됨**: 1.21.0 노트에 따르면 axios 가 원본 오류를 감싸 만든 오류의 `error.stack` 끝에 원본 스택이 `Caused by:` 로 붙고, 짧게 재구성된 요청 스택도 보존됩니다. 이전에는 `error.stack` 만 읽는 도구에서 원본 실패 맥락이 빠졌습니다. `stack` 문자열의 길이와 내용이 달라지므로 스택을 파싱하거나 스냅샷으로 비교하는 코드, 로그 크기에 영향이 있을 수 있습니다. diff 로는 `getCauseStackIndex` import 가 추가된 것까지만 확인했습니다. 근거: CHANGELOG.md 1.21.0, `lib/core/Axios.js:7-16` (일부만 봄), `src/client.ts:10`
- **Fetch 어댑터: 암묵적 `cache: 'default'` 를 거부하는 런타임에서 요청 복구**: Fetch 어댑터를 쓰는 런타임에 적용됩니다. 노트에 따르면 Cloudflare Workers 처럼 암묵적 `cache: 'default'` 를 거부하는 런타임에서 요청이 다시 동작하고, 호출자가 명시한 설정은 유지됩니다. 'Restored' 라는 표현으로 보아 범위 안의 버전에서 생긴 회귀를 고친 것으로 추정합니다. 또 응답 크기 초과 실패가 런타임 래퍼에 의해 바뀌어도 원래의 `ERR_BAD_RESPONSE` 와 요청 컨텍스트를 유지합니다. diff 로는 기본 요청 옵션 표(`cache`, `redirect`, `mode` 등)가 추가된 것까지 확인했습니다. 근거: CHANGELOG.md 1.21.0, `lib/adapters/fetch.js:15-28` (일부만 봄)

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
| 📦 변경 내용 | 설치 스크립트 추가나 변경 없음 (나머지는 LLM 해석 참고) | 파일 61개 변경 (추가 9, 삭제 4), 코드 44, 번들 6, 타입 2, 문서 1, 기타 6, API `axios` import 조건 44개 변경, API `axios` require 조건 38개 변경, package.json 3건, diff 발췌 59,961자 수집 (파일 47개), LLM에 diff 발췌 40개 전달 (일부만 34개), LLM 변경 요약 12개 |
| 🛡️ 알려진 이슈 | 없음 | OSV ID 20개 (상세 20개 조회), 해소 20, upstream 이슈 후보 10개 (확정 아님), 범위 안 릴리즈 노트 8개, deprecated 아님 |
| 🎯 우리 코드 | 🟡 쓰는 `AxiosError` 선언 변경, 🟡 쓰는 `create` 선언 변경, 🟡 쓰는 `default` 선언 변경, 외 1건 | 참조 지점 2개 (파일 2개), 바뀐 선언을 쓰는 지점 2개 |

### 규칙으로 찾은 확인 항목

- 쓰는 export 4개의 타입 선언이 바뀌었습니다. 타입 검사를 실행하고, 바뀐 부분을 쓰는 코드의 동작을 확인하세요.
  - `AxiosError` 선언이 바뀌었습니다 (import): `…class AxiosError<T = unknown, D = any> extends Error` → `…class AxiosError<T = unknown, D = any, P = any> extends Error`, `config` 변경 (`config?: InternalAxiosRequestConfig<D>;` → `config?: InternalAxiosRequestConfig<D, P>;`), `constructor` 변경 (`…config?: InternalAxiosRequestConfig<D>, request?: any, response?: AxiosResponse<T, D>);` → `…config?: InternalAxiosRequestConfig<D, P>, request?: any, response?: AxiosResponse<T, D, {}, P>);`), `from` 변경 (`static from<T = unknown, D = any>(error: Error | unknown, code?: string, config?: InternalAxiosRequ…` → `static from<T = unknown, D = any, P = any>(error: Error | unknown, code?: string, config?: Internal…`), 외 1건. 쓰는 곳: `src/client.ts:1`, `src/retry.ts:1`.
  - `isCancel` 선언이 바뀌었습니다 (import): `export function isCancel<T = any>(value: any): value is CanceledError<T>;` → `export function isCancel<T = any, D = any, P = any>(value: any): value is CanceledError<T, D, P>;`. 쓰는 곳: `src/retry.ts:1`.
  - `create` 선언은 같고 참조하는 타입(Axios, AxiosDefaults, AxiosHeaderParameters 외 24건)이 바뀌었습니다 (import): `Axios` (`…request<T = any, R = AxiosResponse<T>, D = any>(config: AxiosRequestConfig<D>): Promise<R>; get<T =…` → `…request<T = any, R = AxiosResponseDefault, D = any, P = any>(config: AxiosRequestConfig<D, P>): Pro…`), `AxiosDefaults` (`export interface AxiosDefaults<D = any> extends Omit<AxiosRequestConfig<D>, 'headers'> { headers: H…` → `export interface AxiosDefaults<D = any, P = any> extends Omit<AxiosRequestConfig<D, P>, 'headers'> …`), `AxiosHeaders` (`…rewrite?: boolean): AxiosHeaders; get(headerName: string, parser: RegExp): RegExpExecArray | null; …` → `…rewrite?: boolean): AxiosHeaders; set(headers?: Iterable<[ string, AxiosHeaderValue ]>, rewrite?: b…`). 쓰는 곳: `src/client.ts:1`.
  - `default` 선언은 같고 참조하는 타입(Axios, AxiosDefaults, AxiosError 외 25건)이 바뀌었습니다 (import): `Axios` (`…request<T = any, R = AxiosResponse<T>, D = any>(config: AxiosRequestConfig<D>): Promise<R>; get<T =…` → `…request<T = any, R = AxiosResponseDefault, D = any, P = any>(config: AxiosRequestConfig<D, P>): Pro…`), `AxiosDefaults` (`export interface AxiosDefaults<D = any> extends Omit<AxiosRequestConfig<D>, 'headers'> { headers: H…` → `export interface AxiosDefaults<D = any, P = any> extends Omit<AxiosRequestConfig<D, P>, 'headers'> …`), `AxiosError` (`…class AxiosError<T = unknown, D = any> extends Error { constructor(message?: string, code?: string,…` → `…class AxiosError<T = unknown, D = any, P = any> extends Error { constructor(message?: string, code?…`). 쓰는 곳: `src/client.ts:1`.
- 파일 확장자와 `package.json`의 `type`으로 보면 우리 파일은 모두 이 패키지를 import 조건으로 읽습니다. 같은 export의 require 조건 변경 2건은 "수집된 사실"에만 적었습니다.

### 바뀐 선언과 import 관계

```mermaid
flowchart LR
  subgraph ours["우리 코드"]
    n1["src/client.ts"]
    n2["src/retry.ts"]
  end
  subgraph pkg["axios 1.16.0 → 1.21.1"]
    n3["AxiosError (변경)"]:::changed
    n4["isCancel (변경)"]:::changed
    n5["create (참조 타입 변경)"]:::via
    n6["default (참조 타입 변경)"]:::via
  end
  n1 --> n3
  n1 --> n5
  n1 --> n6
  n2 --> n3
  n2 --> n4
  classDef importer fill:#f6f8fa,stroke:#57606a,color:#24292f
  classDef target fill:#fff8c5,stroke:#9a6700,color:#4d2d00
  classDef removed fill:#ffebe9,stroke:#cf222e,color:#82071e
  classDef changed fill:#fff8c5,stroke:#9a6700,color:#4d2d00
  classDef via fill:#ddf4ff,stroke:#0969da,color:#0a3069
```

- `src/client.ts`: `AxiosError` 변경, `create` 참조 타입 변경, `default` 참조 타입 변경
- `src/retry.ts`: `AxiosError` 변경, `isCancel` 변경

### 판정 근거

- 사용 중인 `AxiosError` 선언 변경
- 사용 중인 `create` 선언 변경
- 사용 중인 `default` 선언 변경
- 사용 중인 `isCancel` 선언 변경

### 수집된 사실

**근거 수집**: 배포물 수집됨, 파일 diff 수집됨, API 수집됨, 사용처 수집됨, 취약점 수집됨, registry 수집됨, release 수집됨, 이슈 수집됨

- **공개 API 변화** (`axios`, import)
  - ⚠️ `AxiosError` 변경 \[config 변경, constructor 변경, from 변경, response 변경\]
  - ⚠️ `create` 변경 (참조 타입: Axios, AxiosDefaults, AxiosHeaderParameters, AxiosHeaderParser, AxiosHeaders, AxiosHeaders.parseParameters, AxiosInstance, AxiosInterceptorManager, AxiosRequestConfig, AxiosRequestConfig.P, AxiosResponse, AxiosResponse.H, AxiosResponse.T, AxiosResponseDefault, AxiosResponseHeaders, AxiosResponseResult, CancelToken, CreateAxiosDefaults, CreateAxiosDefaults.P, CustomParamsSerializer, HttpStatusCode, InternalAxiosRequestConfig, P, ParamsSerializerOptions, R, RawAxiosResponseHeaders, TransitionalOptions)
  - ⚠️ `default` 변경 (참조 타입: Axios, AxiosDefaults, AxiosError, AxiosError.P, AxiosHeaderParameters, AxiosHeaders, AxiosHeaders.parseParameters, AxiosInstance, AxiosRequestConfig, AxiosResponse, AxiosResponseDefault, AxiosResponseResult, AxiosStatic, Cancel, CancelStatic, CancelToken, CanceledError, CanceledError.D, CanceledError.P, ContentType, CreateAxiosDefaults, HttpStatusCode, InternalAxiosRequestConfig, P, getAdapter, isAxiosError, isCancel, mergeConfig)
  - ⚠️ `isCancel` 변경
  - `Axios` 변경 \[delete 변경, get 변경, head 변경, options 변경, patch 변경, patchForm 변경, post 변경, postForm 변경, put 변경, putForm 변경, query 변경, request 변경\]
  - `AxiosAdapter` 변경 (참조 타입: AxiosHeaders, AxiosPromise, AxiosRequestConfig, AxiosRequestConfig.P, AxiosResponse, AxiosResponse.P, CancelToken, CustomParamsSerializer, D, HttpStatusCode, InternalAxiosRequestConfig, InternalAxiosRequestConfig.P, P, ParamsSerializerOptions, TransitionalOptions)
  - `AxiosDefaults` 변경
  - `AxiosHeaderParameters` 추가
  - `AxiosHeaderValue` 변경 (참조 타입: AxiosHeaderParameters, AxiosHeaders, AxiosHeaders.parseParameters)
  - `AxiosHeaders` 변경 \[get 변경, parseParameters 추가, set 변경, toJSON 변경, toString 추가\]
  - … +34
- **공개 API 변화** (`axios`, require)
  - ⚠️ `AxiosError` 변경
  - ⚠️ `default` 변경
  - `AxiosAdapter` 변경 (참조 타입: AxiosHeaders, D, HttpStatusCode, P, axios.AxiosPromise, axios.AxiosRequestConfig, axios.AxiosRequestConfig.P, axios.AxiosResponse, axios.AxiosResponse.P, axios.CancelToken, axios.CustomParamsSerializer, axios.InternalAxiosRequestConfig, axios.InternalAxiosRequestConfig.P, axios.ParamsSerializerOptions, axios.TransitionalOptions)
  - `AxiosAdapterConfig` 변경 (참조 타입: D, P, axios.AxiosPromise, axios.AxiosRequestConfig, axios.AxiosResponse, axios.InternalAxiosRequestConfig, axios.InternalAxiosRequestConfig.P)
  - `AxiosDefaults` 변경
  - `AxiosHeaderParameters` 추가
  - `AxiosHeaderValue` 변경 (참조 타입: AxiosHeaders, AxiosHeaders.parseParameters, axios.AxiosHeaderParameters)
  - `AxiosInstance` 변경 \[() 변경\]
  - `AxiosInterceptorHandler` 변경 (참조 타입: AxiosHeaders, HttpStatusCode, axios.AxiosRequestConfig, axios.AxiosRequestConfig.P, axios.CancelToken, axios.CustomParamsSerializer, axios.InternalAxiosRequestConfig, axios.InternalAxiosRequestConfig.P, axios.ParamsSerializerOptions, axios.TransitionalOptions)
  - `AxiosInterceptorManager` 변경 (참조 타입: AxiosHeaders, axios.AxiosRequestConfig, axios.AxiosResponse, axios.AxiosResponse.P, axios.InternalAxiosRequestConfig, axios.InternalAxiosRequestConfig.P)
  - … +28
- **참조 지점 2개**
  - `src/client.ts:1` `axios`
  - `src/retry.ts:1` `axios`
- **취약점 심각도**

  | 구분 | CRITICAL | HIGH | MODERATE | LOW | 미확인 |
  |---|---|---|---|---|---|
  | 해소 | 0 | 6 | 14 | 0 | 0 |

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
- 대상 버전 배포 후 19일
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

- [#​11493 Fetch adapter sends credentials: 'omit' for withCredentials: false, dropping same-origin cookies](https://github.com/axios/axios/issues/11493): 확인되지 않은 후보입니다. Fetch 어댑터에서 `withCredentials: false` 일 때 same-origin 쿠키가 빠진다는 제보이며 본문이 비어 재현 조건은 확인하지 못했습니다. 스캔된 호출(`src/client.ts:3`, `src/client.ts:7`)은 `withCredentials` 를 넘기지 않습니다.
- [#​11505 Fetch adapter times out after 1 ms when timeout exceeds 2^31-1 ms](https://github.com/axios/axios/issues/11505): 확인되지 않은 후보입니다. Fetch 어댑터에서 `timeout` 이 2^31-1 ms 를 넘으면 1 ms 뒤 타임아웃된다는 제보입니다. 스캔된 호출(`src/client.ts:3`, `src/client.ts:7`)은 `timeout` 을 넘기지 않습니다.

#### 우리 코드 영향

- `src/client.ts:10`: `JSON.stringify(error)` 출력이 달라질 수 있습니다. `cause` 는 non-enumerable 이 됐고(v1.18.1) `stack` 에는 `Caused by:` 가 붙습니다(CHANGELOG.md 1.21.0). 직렬화 결과에 어떤 필드가 들어가는지는 증거에 없어 실행으로 확인해야 합니다.
- `src/client.ts:11`: `error.cause?.message` 는 속성을 직접 읽으므로 non-enumerable 변경만으로는 값이 바뀌지 않습니다. 다만 v1.18.1 노트가 잘려 있어 `cause` 관련 다른 변경 여부는 확인하지 못했습니다.
- `src/retry.ts:8`: `isCancel(error)` 의 타입 가드 결과가 `CanceledError<T, D, P>` 로 바뀝니다. 런타임 동작 변경은 증거에 없습니다.
- `src/retry.ts:9`: `error.response` 타입이 `AxiosResponse<T, D, {}, P>` 로 바뀌고 `duration` 필드가 추가됩니다. `status < 500` 비교에 영향을 주는 변경은 증거에 없습니다.
- `src/client.ts:3`: `baseURL` 만 넘기므로 헤더 기본값 변경과 `transitional` 플래그는 해당하지 않고, `baseURL` 끝에 `/` 가 없어 lib/helpers/combineURLs.js 의 결합 결과도 그대로입니다. 프록시 환경에서는 라우팅과 TLS 처리가 달라질 수 있습니다.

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

<sub>bumplens, model: claude, pnpm-lock.yaml, a870855..61dfe27, 분석 2026-11-29 04:14 UTC</sub>
