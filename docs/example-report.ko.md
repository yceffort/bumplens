<!-- markdownlint-disable MD024 MD033 MD041 -->

# 예시 리포트: axios 1.11.0 → 1.12.0

임시 저장소에서 `package-lock.json`의 axios를 1.11.0에서 1.12.0으로 올리고, 다음 코드를 둔 상태로 실행한 결과입니다. 실제 npm registry, OSV, GitHub를 조회했고 LLM은 `claude -p --tools "" --strict-mcp-config`를 썼습니다.

```ts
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
```

CLI로 실행했기 때문에 사용처가 경로로만 나옵니다. GitHub Action에서는 분석한 커밋의 해당 줄로 가는 링크가 됩니다. 이 예시는 직접 의존성을 파일 하나에서만 쓰므로 import 관계도는 그리지 않습니다. 전이 의존성의 경로 그림은 [express 예시](example-report-express.ko.md)에 있습니다.

아래는 bumplens가 PR 댓글로 남기는 내용 그대로입니다.

---

<!-- bumplens -->
## bumplens 의존성 변경 분석

> [!CAUTION]
> **머지 전에 확인이 필요한 위험 변경이 있습니다.** 분석 1개: 🔴 위험 1.
>
> - `axios` 1.11.0 → 1.12.0, 🔴 위험: 새로 생기는 취약점: GHSA-4hqw-qxg8-jxx2 외 3건 (결정론적 규칙). 보안 변화: 해소 1, 신규 1, 남음 31. OSV 매칭이 없는 가장 낮은 후속 버전: `1.20.0` (후속 안정 버전 22개 중 22개 조회, 호환성 미검증). 주요 변경: params 인코딩에서 '\['와 '\]'가 더 이상 복원되지 않고, AxiosError.from 이 cause 를 비열거 속성으로 붙이고 저수준 에러의 code 를 복사하며 타입의 cause 가 unknown 으….
>
> 판정 방식과 용어는 맨 아래 "이 리포트 읽는 법"에 있습니다.

| 패키지 | 버전 | 구분 | 주요 변경 | 판정 | 사유 | 근거 수집 |
|---|---|---|---|---|---|---|
| `axios` | 1.11.0 → 1.12.0 | 직접, minor | params 인코딩에서 '\['와 '\]'가 더 이상 복원되지 않고, AxiosError.from 이 cause 를 비열거 속성으로 붙이고 저수준 에러의 code 를 복사하며 타입의 cause 가 unknown 으… | 🔴 위험 | 새 취약점 1건 외 3건 | 모두 수집됨 |

<details><summary><b>axios</b> 1.11.0 → 1.12.0: 🔴 위험, 새 취약점 1건 외 3건</summary>

### 무엇이 바뀌었나 (1.11.0 → 1.12.0)

**한 줄 요약**: params 인코딩에서 '\['와 '\]'가 더 이상 복원되지 않고, AxiosError.from 이 cause 를 비열거 속성으로 붙이고 저수준 에러의 code 를 복사하며 타입의 cause 가 unknown 으로 넓어졌고, 비브라우저 환경 FormData 의 Content-Type 처리가 getHeaders() 기반으로 바뀌었습니다.

#### ⚠️ 깨질 수 있는 변경

- 이전에는 buildURL 의 encode 가 encodeURIComponent 결과에서 %5B, %5D 를 '\[' , '\]' 로 되돌렸지만, 이제는 이 치환이 빠져 %5B, %5D 가 그대로 URL 에 남습니다. buildURL 의 기본 encode 를 거치는 params 직렬화에 적용되며, 'ids\[\]=1' 같은 형태를 기대하던 서버에는 쿼리 문자열이 다르게 전달됩니다. _(동작 변경)_ 근거: `lib/helpers/buildURL.js:16-22`, CHANGELOG.md 1.12.0
- 이전에는 AxiosError.from 이 원본 에러의 message 와 name 을 그대로 쓰고 cause 를 일반(열거 가능) 속성으로 대입했습니다. 이제는 code 인자가 null 또는 undefined 이면 원본 에러의 code(예: ECONNREFUSED)를 복사하고, message 나 name 이 없으면 'Error' 로 채우며, cause 는 axiosError 에 아직 값이 없을 때만 Object.defineProperty 로 비열거 속성으로 정의합니다. AxiosError.from 으로 감싸지는 모든 에러에 적용되며, error.code 값이 달라질 수 있고 Object.keys 나 스프레드 같은 열거 기반 처리에서 cause 가 보이지 않게 됩니다. _(동작 변경)_ 근거: `lib/core/AxiosError.js:89-106`, CHANGELOG.md 1.12.0
- 이전 타입 정의는 AxiosError.cause?: Error 였지만 이제 cause?: unknown 이고 event?: BrowserProgressEvent 가 추가됐습니다. index.d.ts 와 index.d.cts 모두 해당하며, error.cause.message 처럼 cause 를 Error 로 가정하고 접근하던 TypeScript 코드는 타입 좁히기 없이는 컴파일 에러가 납니다. index.d.cts 에서는 BrowserProgressEvent 정의가 namespace axios 안에서 파일 최상위로 옮겨져, 보이는 hunk 기준으로는 axios.BrowserProgressEvent 를 참조하던 CJS 타입 코드도 확인이 필요합니다. _(동작 변경, 우리 코드가 쓰는 API)_ 근거: `index.d.ts:355-554`, `index.d.cts:16-474`, `axios: AxiosError changed`
- 이전에는 비브라우저 환경에서 data 가 FormData 이면 기존 Content-Type 을 ';' 기준으로 정리하고 타입이 없으면 'multipart/form-data' 를 채웠습니다(React Native 세미콜론 중복 대응). 이제는 data.getHeaders 가 함수일 때만(form-data 패키지 등) getHeaders() 결과 중 content-type, content-length 만 headers.set 으로 설정하고, getHeaders 가 없는 FormData 에는 Content-Type 기본값을 채우지 않습니다. resolveConfig 를 쓰는 fetch 어댑터의 비브라우저 경로에 적용되며, 브라우저 분기는 그대로입니다. 이번에 새로 들어오는 GHSA-4hqw-qxg8-jxx2 이 이 getHeaders 경로에 관한 취약점입니다. _(동작 변경)_ 근거: `lib/helpers/resolveConfig.js:10-43`, CHANGELOG.md 1.12.0, `lib/adapters/fetch.js:8-25` (일부만 봄), [GHSA-4hqw-qxg8-jxx2](https://osv.dev/vulnerability/GHSA-4hqw-qxg8-jxx2)
- 이전에는 xhr 어댑터의 네트워크 에러 message 가 항상 'Network Error' 였지만, 이제 onerror 이벤트에 message 가 있으면 그 값을 쓰고 err.event 에 원본 이벤트(없으면 null)를 붙입니다. 브라우저 xhr 어댑터에만 적용되며 code 는 여전히 ERR\_NETWORK 입니다. message 문자열 비교에 의존하는 코드는 결과가 달라질 수 있습니다. _(동작 변경)_ 근거: `lib/adapters/xhr.js:104-121`, CHANGELOG.md 1.12.0
- 이전에는 isCancel(value) 가 value is Cancel 로 타입을 좁혔지만, 이제 isCancel&lt;T&gt;(value) 가 value is CanceledError&lt;T&gt; 로 좁히고 CanceledError 에 readonly name: 'CanceledError' 가 추가됐습니다. 타입 검사에만 적용되며, 좁혀진 값을 Cancel 로 다루던 코드나 분기별 타입 추론이 달라질 수 있습니다. _(동작 변경)_ 근거: `index.d.ts:355-554`, CHANGELOG.md 1.12.0
- 이전에는 Node http 어댑터가 data: URL 을 크기 확인 없이 디코딩했지만, 이제 config.maxContentLength 가 -1 보다 크면 estimateDataURLDecodedBytes 로 디코딩 크기를 미리 추정해 초과 시 ERR\_BAD\_RESPONSE 로 reject 합니다. Node http 어댑터의 data: 프로토콜 요청에서 maxContentLength 를 지정한 경우에만 적용되며, 이 변경이 GHSA-4hjh-wcwx-xvwj 해소에 해당합니다. _(버그 수정)_ 근거: `lib/adapters/http.js:25-256`, `lib/helpers/estimateDataURLDecodedBytes.js:1-73`, CHANGELOG.md 1.12.0, [GHSA-4hjh-wcwx-xvwj](https://osv.dev/vulnerability/GHSA-4hjh-wcwx-xvwj)

#### 새 기능

- 이전에는 fetch 어댑터 지원 여부를 모듈 로드 시점의 typeof fetch, Request, Response 로 계산했지만, 이제 knownAdapters.fetch 가 get(config) 형태가 되어 getAdapter 가 요청 config 를 받아 어댑터를 고르고, config.env.fetch, env.Request, env.Response 로 구현을 주입할 수 있습니다. lib/adapters/fetch.js 는 2개 hunk 중 1개만 보여 getFetch 내부 동작과 기본값 처리 방식은 확인할 수 없습니다. 근거: `lib/adapters/adapters.js:1-57`, `lib/core/dispatchRequest.js:46-52`, `lib/adapters/fetch.js:8-25` (일부만 봄), `index.d.ts:355-554`, CHANGELOG.md 1.12.0
- 이전에는 응답 JSON 을 JSON.parse(data) 로 파싱했지만, 이제 JSON.parse(data, this.parseReviver) 로 config.parseReviver 를 reviver 로 넘깁니다. 옵션을 지정하지 않으면 undefined 가 넘어가 결과가 같습니다. 남아 있는 GHSA-3w6x-2g7m-8v23 가 이 parseReviver 경로의 prototype pollution gadget 입니다. 근거: `lib/defaults/index.js:111-117`, `index.d.ts:355-554`, CHANGELOG.md 1.12.0, [GHSA-3w6x-2g7m-8v23](https://osv.dev/vulnerability/GHSA-3w6x-2g7m-8v23)
- 이전에는 AxiosResponse&lt;T, D&gt; 였지만 이제 세 번째 제네릭 H(기본값 {})가 추가되어 headers 타입이 H &amp; RawAxiosResponseHeaders \| AxiosResponseHeaders 가 됩니다. 기본값에서는 이전과 같은 타입이며, H 를 지정할 때만 커스텀 헤더 타입이 붙습니다. _(우리 코드가 쓰는 API)_ 근거: `index.d.ts:355-554`, `index.d.cts:16-474`, CHANGELOG.md 1.12.0, `axios: default changed`
- 이전에는 exports 에 없던 './dist/browser/axios.cjs', './dist/node/axios.cjs' 서브패스가 추가되어 이 경로를 직접 불러올 수 있게 됐습니다. manifest 변경은 이 두 키의 추가뿐이라 기존 진입점 해석에 대한 변경은 기록되어 있지 않습니다. 빌드 산출물 관련 항목(CHANGELOG.md 1.12.0, CHANGELOG.md 1.12.0, CHANGELOG.md 1.12.0)은 노트상 배포 과정 수정입니다. 근거: `package.json exports["./dist/browser/axios.cjs"]`, `package.json exports["./dist/node/axios.cjs"]`, CHANGELOG.md 1.12.0

#### 내부 변경

- 이전에는 utils.merge 가 undefined 값도 항상 결과에 대입했지만, 이제 this 컨텍스트에 skipUndefined 가 있으면 undefined 값을 건너뜁니다. 플래그를 넘기지 않는 기존 호출은 동작이 같으며, 보이는 diff 범위에서는 이 플래그를 넘기는 호출부를 확인할 수 없습니다(lib/adapters/fetch.js 는 일부만 표시). 근거: `lib/utils.js:148-642`

<details><summary>변경 근거 (CHANGELOG, 릴리즈 노트, 바뀐 파일, package.json)</summary>

- **`CHANGELOG.md`의 1.12.0 항목**
  - 1.12.0 Bug Fixes: adding build artifacts
  - 1.12.0 Bug Fixes: dont add dist on release
  - 1.12.0 Bug Fixes: fetch-adapter: set correct Content-Type for Node FormData (#6998)
  - 1.12.0 Bug Fixes: node: enforce maxContentLength for data: URLs (#7011)
  - 1.12.0 Bug Fixes: package exports (#5627)
  - 1.12.0 Bug Fixes: params: removing '\[' and '\]' from URL encode exclude characters (#3316) (#5715)
  - 1.12.0 Bug Fixes: release pr run
  - 1.12.0 Bug Fixes: types: change the type guard on isCancel (#5595)
  - 1.12.0 Features: adapter: surface low‑level network error details; attach original error via cause (#6982)
  - 1.12.0 Features: fetch: add fetch, Request, Response env config variables for the adapter; (#7003)
  - 1.12.0 Features: support reviver on JSON.parse (#5926) , closes #5924
  - 1.12.0 Features: types: extend AxiosResponse interface to include custom headers type (#6782)
- **범위 안 릴리즈 노트**: [v1.12.0](https://github.com/axios/axios/releases/tag/v1.12.0)
- **바뀐 코드 파일**
  - `lib/adapters/fetch.js` (수정, 335줄)
  - `lib/helpers/estimateDataURLDecodedBytes.js` (추가, 74줄)
  - `lib/helpers/resolveConfig.js` (수정, 22줄)
  - `lib/adapters/xhr.js` (수정, 19줄)
  - `lib/adapters/http.js` (수정, 18줄)
  - `lib/core/AxiosError.js` (수정, 13줄)
  - `lib/adapters/adapters.js` (수정, 10줄)
  - `lib/utils.js` (수정, 10줄)
  - `lib/helpers/buildURL.js` (수정, 4줄)
  - `lib/core/dispatchRequest.js` (수정, 2줄)
  - … +2
- 그 밖에 바뀐 파일: 타입 2, 번들 6, 문서 1, 기타 6
- **package.json 변화**
  - `exports["./dist/browser/axios.cjs"]`: - → `"./dist/browser/axios.cjs"`
  - `exports["./dist/node/axios.cjs"]`: - → `"./dist/node/axios.cjs"`

</details>
| 축 | 판정 근거 | 수집한 범위 |
|---|---|---|
| 📦 변경 내용 | 판정에 직접 쓰지 않음 (LLM 해석 참고) | 파일 29개 변경 (추가 1, 삭제 0), 코드 12, 번들 6, 타입 2, 문서 1, 기타 6, API `axios` import 조건 25개 변경, API `axios` require 조건 23개 변경, package.json 2건, diff 발췌 25,142자 수집 (파일 15개), LLM에 diff 발췌 15개 전달 (일부만 2개), LLM 변경 요약 12개 |
| 🛡️ 알려진 이슈 | 🔴 새 취약점 1건, 🟡 남는 취약점 31건 | OSV ID 33개 (상세 10개 조회), 해소 1, 후속 버전 22개 중 22개 조회, 매칭 없는 가장 낮은 버전 `1.20.0`, upstream 이슈 후보 10개 (확정 아님), 범위 안 릴리즈 노트 1개, deprecated 아님 |
| 🎯 우리 코드 | 🟡 쓰는 `AxiosError` 선언 변경, 🟡 쓰는 `default` 선언 변경 | 참조 지점 1개 (파일 1개), 바뀐 선언을 쓰는 지점 1개 |

### 확인할 것

- `AxiosError` 선언이 바뀌었습니다 (import): `cause` 변경 (`cause?: Error;` → `cause?: unknown;`), `event` 추가 (`event?: BrowserProgressEvent;`). 쓰는 곳: `src/client.ts:1`. 타입 검사와 이 경로의 동작을 확인하세요.
- `default` 선언이 바뀌었습니다 (require): `…number; type MaxDownloadRate = number; type BrowserProgressEvent = any; interface AxiosProgressEven…` → `…number; type MaxDownloadRate = number; interface AxiosProgressEvent { loaded: number; total?: numbe…`. 쓰는 곳: `src/client.ts:1`. 타입 검사와 이 경로의 동작을 확인하세요.
- `default` 선언은 같고 참조하는 타입(AxiosError, AxiosRequestConfig, AxiosResponse 외 3건)이 바뀌었습니다 (import). 쓰는 곳: `src/client.ts:1`. 그 타입을 쓰는 부분을 확인하세요.
- `AxiosError` 선언은 같고 참조하는 타입(AxiosError, BrowserProgressEvent, axios.AxiosResponse)이 바뀌었습니다 (require). 쓰는 곳: `src/client.ts:1`. 그 타입을 쓰는 부분을 확인하세요.
- 새로 생기는 취약점 [GHSA-4hqw-qxg8-jxx2](https://osv.dev/vulnerability/GHSA-4hqw-qxg8-jxx2) (MODERATE): Axios: Fetch Adapter Header Injection via Inherited FormData getHeaders. 우리 사용 방식이 영향 조건에 해당하는지 확인하세요.
- 이 버전에도 남는 취약점 31개 (HIGH 3, MODERATE 5, 미확인 23)는 이 변경으로 해소되지 않습니다.
- 조회한 후속 안정 버전 22개 중 OSV 매칭이 없는 가장 낮은 버전은 `1.20.0`입니다. 호환성은 검증하지 않았으니 대상을 이 버전으로 바꿔 다시 분석하세요.

### 판정 근거

- 사용 중인 `AxiosError` 선언 변경
- 사용 중인 `default` 선언 변경
- 새로 생기는 취약점: GHSA-4hqw-qxg8-jxx2
- 여전히 남는 취약점: GHSA-35jp-ww65-95wh, GHSA-3g43-6gmg-66jw, GHSA-3p68-rc4w-qgx5, GHSA-3w6x-2g7m-8v23, GHSA-42h9-826w-cgv3 +26

### 수집된 사실

**근거 수집**: 배포물 수집됨, 파일 diff 수집됨, API 수집됨, 사용처 수집됨, 취약점 수집됨, registry 수집됨, release 수집됨, 이슈 수집됨

- **공개 API 변화** (`axios`, import, bundled)
  - ⚠️ `AxiosError` changed \[cause changed, event added\]
  - ⚠️ `default` changed (via AxiosError, AxiosRequestConfig, AxiosResponse, BrowserProgressEvent, CanceledError, isCancel)
  - `Axios` changed (via AxiosRequestConfig, AxiosResponse, AxiosResponse.H, Key)
  - `AxiosAdapter` changed (via AxiosRequestConfig, AxiosResponse, AxiosResponse.H)
  - `AxiosDefaults` changed (via AxiosRequestConfig)
  - `AxiosInstance` changed (via AxiosRequestConfig, AxiosResponse, AxiosResponse.H, RawAxiosHeaders)
  - `AxiosInterceptorManager` changed (via AxiosRequestConfig, AxiosResponse, AxiosResponse.H)
  - `AxiosInterceptorOptions` changed (via AxiosRequestConfig)
  - `AxiosPromise` changed (via AxiosRequestConfig, AxiosResponse, AxiosResponse.H)
  - `AxiosRequestConfig` changed \[env changed, parseReviver added\]
  - … +15
- **공개 API 변화** (`axios`, require, bundled)
  - ⚠️ `AxiosError` changed (via AxiosError, BrowserProgressEvent, axios.AxiosResponse)
  - ⚠️ `default` changed
  - `AxiosAdapter` changed (via axios.AxiosRequestConfig, axios.AxiosResponse, axios.AxiosResponse.H)
  - `AxiosAdapterConfig` changed (via axios.AxiosRequestConfig, axios.AxiosResponse)
  - `AxiosDefaults` changed (via BrowserProgressEvent, axios.AxiosRequestConfig, axios.BrowserProgressEvent)
  - `AxiosInstance` changed (via RawAxiosHeaders, axios.AxiosRequestConfig, axios.AxiosResponse, axios.AxiosResponse.H)
  - `AxiosInterceptorManager` changed (via axios.AxiosRequestConfig, axios.AxiosResponse, axios.AxiosResponse.H)
  - `AxiosInterceptorOptions` changed (via axios.AxiosRequestConfig)
  - `AxiosProgressEvent` changed (via BrowserProgressEvent, axios.BrowserProgressEvent)
  - `AxiosPromise` changed (via axios.AxiosRequestConfig, axios.AxiosResponse, axios.AxiosResponse.H)
  - … +13
- **참조 지점 1개**
  - `src/client.ts:1` `axios`
- **취약점 심각도**

  | 구분 | CRITICAL | HIGH | MODERATE | LOW | 미확인 |
  |---|---|---|---|---|---|
  | 신규 | 0 | 0 | 1 | 0 | 0 |
  | 남음 | 0 | 3 | 5 | 0 | 23 |
  | 해소 | 0 | 1 | 0 | 0 | 0 |

  OSV ID 기준입니다. 상세는 33개 중 10개만 조회해 나머지는 심각도 미확인입니다.

- **이번 변경으로 새로 생기는 취약점**
  - [GHSA-4hqw-qxg8-jxx2](https://osv.dev/vulnerability/GHSA-4hqw-qxg8-jxx2) (MODERATE): Axios: Fetch Adapter Header Injection via Inherited FormData getHeaders
- **여전히 남는 취약점**
  - [GHSA-35jp-ww65-95wh](https://osv.dev/vulnerability/GHSA-35jp-ww65-95wh) (HIGH): axios Vulnerable to Full Man-in-the-Middle via Prototype Pollution Gadget in \`config.proxy\`
  - [GHSA-3g43-6gmg-66jw](https://osv.dev/vulnerability/GHSA-3g43-6gmg-66jw) (HIGH): axios Vulnerable to Credential Theft and Response Hijacking via Prototype Pollution Gadget in Config Merge
  - [GHSA-3p68-rc4w-qgx5](https://osv.dev/vulnerability/GHSA-3p68-rc4w-qgx5) (MODERATE): Axios has a NO\_PROXY Hostname Normalization Bypass that Leads to SSRF
  - [GHSA-3w6x-2g7m-8v23](https://osv.dev/vulnerability/GHSA-3w6x-2g7m-8v23) (MODERATE): Axios: Invisible JSON Response Tampering via Prototype Pollution Gadget in \`parseReviver\`
  - [GHSA-42h9-826w-cgv3](https://osv.dev/vulnerability/GHSA-42h9-826w-cgv3) (MODERATE): Axios: Excessive recursion in formDataToJSON can cause denial of service
  - [GHSA-43fc-jf86-j433](https://osv.dev/vulnerability/GHSA-43fc-jf86-j433) (HIGH): Axios is Vulnerable to Denial of Service via \_\_proto\_\_ Key in mergeConfig
  - [GHSA-445q-vr5w-6q77](https://osv.dev/vulnerability/GHSA-445q-vr5w-6q77) (MODERATE): Axios: CRLF Injection in multipart/form-data body via unsanitized blob.type in formDataToStream
  - [GHSA-5c9x-8gcm-mpgx](https://osv.dev/vulnerability/GHSA-5c9x-8gcm-mpgx) (MODERATE): Axios' HTTP adapter-streamed uploads bypass maxBodyLength when maxRedirects: 0
  - [GHSA-62hf-57xw-28j9](https://osv.dev/vulnerability/GHSA-62hf-57xw-28j9)
  - [GHSA-6chq-wfr3-2hj9](https://osv.dev/vulnerability/GHSA-6chq-wfr3-2hj9)
  - … +21
- **이번 변경으로 벗어나는 취약점**
  - [GHSA-4hjh-wcwx-xvwj](https://osv.dev/vulnerability/GHSA-4hjh-wcwx-xvwj) (HIGH): Axios is vulnerable to DoS attack through lack of data size check
- 대상 버전 배포 후 441일
- **이후 버전 (전체 22개 중 처음 10개)**: `1.12.1`, `1.12.2`, `1.13.0`, `1.13.1`, `1.13.2`, `1.13.3`, `1.13.4`, `1.13.5`, `1.13.6`, `1.14.0`
- **후속 버전별 OSV 매칭 수**: `1.12.1` 32, `1.12.2` 32, `1.13.0` 36, `1.13.1` 36, `1.13.2` 35, `1.13.3` 35, `1.13.4` 35, `1.13.5` 34, `1.13.6` 34, `1.14.0` 34, `1.15.0` 36, `1.15.1` 27, `1.15.2` 28, `1.16.0` 20, `1.16.1` 21, `1.17.0` 22, `1.18.0` 12, `1.18.1` 12, `1.19.0` 12, `1.20.0` 0, `1.21.0` 0, `1.21.1` 0
- **범위 안 릴리즈 노트**: [v1.12.0](https://github.com/axios/axios/releases/tag/v1.12.0)
- **관련 이슈 후보**
  - [#7205 AxiosError circular reference when stringifying since v1.12.0](https://github.com/axios/axios/issues/7205) (closed)
  - [#7054 Axios fetch adapter: Missing boundary when Content-Type is set manually with FormData](https://github.com/axios/axios/issues/7054) (closed)
  - [#7059 Version 1.12.0 made a breaking type change by no longer guaranteeing by relaxing \`AxiosError.cause?\` from \`Error\` to \`unknown\`](https://github.com/axios/axios/issues/7059) (closed)
  - [#7016 Axios 1.12.0 - typescript build issues](https://github.com/axios/axios/issues/7016) (closed)
  - [#7018 Custom headers in interceptors.use for 1.12.0 version](https://github.com/axios/axios/issues/7018) (closed)
  - [#7015 Axios 1.12.0's fetch adapter breaks compatibility with MSW](https://github.com/axios/axios/issues/7015) (closed)
  - [#7014 Cannot find DOM symbols when using Node](https://github.com/axios/axios/issues/7014) (closed)
  - [#7023 Does CVE-2025-58754(Axios DoS via data: URL) affect the 0.x.x versions?](https://github.com/axios/axios/issues/7023) (closed)
  - [#7012 Snyk: Allocation of Resources Without Limits or Throttling](https://github.com/axios/axios/issues/7012) (closed)
  - [#10604 axios@1.14.1 and axios@0.30.4 are compromised](https://github.com/axios/axios/issues/10604) (closed)
- diff 발췌 25,142자 수집, 생략 0개 파일, LLM에는 15개 파일 전달 (프롬프트 예산)

### LLM 해석

#### 알려진 이슈

- [#7059 Version 1.12.0 made a breaking type change by no longer guaranteeing by relaxing \`AxiosError.cause?\` from \`Error\` to \`unknown\`](https://github.com/axios/axios/issues/7059): cause 타입이 Error 에서 unknown 으로 넓어진 변경(index.d.ts)을 브레이킹 타입 변경으로 지적한 후보입니다. 우리 코드가 AxiosError 를 직접 쓰므로 catch 블록에서 cause 를 Error 로 다루는지 확인이 필요합니다.
- [#7016 Axios 1.12.0 - typescript build issues](https://github.com/axios/axios/issues/7016): 1.12.0 의 TypeScript 빌드 문제 후보입니다. 본문이 비어 있어 원인은 알 수 없고, cause, isCancel, AxiosResponse 타입 변경 중 하나와 관련됐을 것이라는 건 추정입니다. tsc 실행으로 직접 확인하는 것이 확실합니다.
- [#7205 AxiosError circular reference when stringifying since v1.12.0](https://github.com/axios/axios/issues/7205): 1.12.0 부터 AxiosError 문자열화 시 순환 참조가 난다는 후보로, cause 처리 변경(lib/core/AxiosError.js)과 시점이 겹칩니다. 에러 객체를 직렬화해 로깅하는 경로가 있다면 확인이 필요합니다. closed 상태지만 어느 버전에서 해결됐는지는 증거에 없습니다.
- [#7054 Axios fetch adapter: Missing boundary when Content-Type is set manually with FormData](https://github.com/axios/axios/issues/7054): fetch 어댑터에서 FormData 와 수동 Content-Type 을 함께 쓸 때 boundary 가 빠진다는 후보로, lib/helpers/resolveConfig.js 의 FormData Content-Type 처리 변경과 관련될 수 있습니다(추정). src/client.ts:1 스니펫에는 FormData 사용이 보이지 않습니다.
- [#7018 Custom headers in interceptors.use for 1.12.0 version](https://github.com/axios/axios/issues/7018): interceptors 에서 커스텀 헤더를 다루는 1.12.0 관련 후보입니다. 본문이 없어 내용을 알 수 없으며, AxiosResponse 헤더 타입 변경(index.d.ts)과의 관련성은 추정입니다.

#### 우리 코드 영향

- `src/client.ts:1`: 9행의 error instanceof AxiosError 판정 자체는 영향이 없습니다. 다만 스니펫에 블록 내부가 보이지 않아, 그 안에서 error.cause 를 Error 로 쓰면 타입 에러가 나고(index.d.ts), error.code 나 error.message 문자열로 분기하면 값이 달라질 수 있으며(lib/core/AxiosError.js, lib/adapters/xhr.js), 에러 객체를 스프레드하거나 키를 순회해 로깅하면 cause 가 빠집니다(lib/core/AxiosError.js).
- `src/client.ts:1`: 3행 axios.create({baseURL}) 와 load(path) 는 스니펫상 params 나 FormData 를 넘기는지 보이지 않습니다. 배열 형태 params 를 넘기면 '\[' , '\]' 가 %5B, %5D 로 전송되어 서버 해석이 달라질 수 있고(lib/helpers/buildURL.js), Node 에서 fetch 어댑터로 FormData 를 보내면 Content-Type 처리 변경(lib/helpers/resolveConfig.js)과 GHSA-4hqw-qxg8-jxx2 이 해당합니다. baseURL 이 https 이므로 data: URL 크기 제한(lib/adapters/http.js)은 해당하지 않을 가능성이 큽니다.

#### 권장 조치

이 PR 의 목적이 GHSA-4hjh-wcwx-xvwj(data: URL DoS) 해소라면, 1.12.0 은 GHSA-35jp-ww65-95wh, GHSA-3g43-6gmg-66jw(HIGH)를 포함해 31건이 남고 GHSA-4hqw-qxg8-jxx2 을 새로 들여오므로 그대로 머지하기보다 OSV: 1.20.0 에서 OSV 일치가 0건인 가장 낮은 버전 1.20.0 이상으로 목표를 바꾸는 것을 검토하십시오. 단 1.12.1 부터 1.21.1 까지 릴리스 노트 본문이 비어 있어 그 사이 변경은 검증되지 않았고, 0건은 안전이나 호환을 보장하지 않습니다. 어느 버전으로 가든 tsc 를 돌려 AxiosError.cause 와 isCancel 사용부를 확인하고, src/client.ts:1 의 load 가 배열 params 를 넘기는지, catch 블록이 error.code, error.message 값이나 cause 열거에 의존하는지 확인하십시오.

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

<sub>bumplens, model: claude, package-lock.json, 1673fb0..70b67b0, 분석 2026-11-27 02:03 UTC</sub>
