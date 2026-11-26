<!-- markdownlint-disable MD033 MD041 -->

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

아래는 bumplens가 PR 댓글로 남기는 내용 그대로입니다.

---

<!-- bumplens -->
## bumplens 의존성 변경 분석

| 패키지 | 버전 | 구분 | 판정 | 근거 |
|---|---|---|---|---|
| `axios` | 1.11.0 → 1.12.0 | 직접, minor | 🔴 위험 | 정상 |

<details><summary><b>axios</b> 1.11.0 → 1.12.0: 🔴 위험. AxiosError.cause 타입이 Error에서 unknown으로 바뀌어 src/client.ts:1의 error.cause?.message가 타입 오류를 내고, 1.12.0은 신규 취약점 GHSA-4hqw-qxg8-jxx2을 들여오는 데다 HIGH 등급을 포함한 31건의 취약점이 남아 있어 위험합니다.</summary>

**근거 상태**: 배포물 정상, 파일 diff 정상, API 정상, 사용처 정상, 취약점 정상, registry 정상, release 정상, 이슈 정상

### 판정 근거

- 사용 중인 `AxiosError` 선언 변경
- 사용 중인 `default` 선언 변경
- 새로 생기는 취약점: GHSA-4hqw-qxg8-jxx2
- 여전히 남는 취약점: GHSA-35jp-ww65-95wh, GHSA-3g43-6gmg-66jw, GHSA-3p68-rc4w-qgx5, GHSA-3w6x-2g7m-8v23, GHSA-42h9-826w-cgv3 +26

### 수집된 사실

- **package.json 변화**
  - `exports["./dist/browser/axios.cjs"]`: - → `"./dist/browser/axios.cjs"`
  - `exports["./dist/node/axios.cjs"]`: - → `"./dist/node/axios.cjs"`
- **공개 API 변화** (`axios`, import, bundled)
  - ⚠️ `AxiosError` changed [cause changed, event added]
  - ⚠️ `default` changed (via AxiosError, AxiosRequestConfig, AxiosResponse, BrowserProgressEvent, CanceledError, isCancel)
  - `Axios` changed (via AxiosRequestConfig, AxiosResponse, AxiosResponse.H, Key)
  - `AxiosAdapter` changed (via AxiosRequestConfig, AxiosResponse, AxiosResponse.H)
  - `AxiosDefaults` changed (via AxiosRequestConfig)
  - `AxiosInstance` changed (via AxiosRequestConfig, AxiosResponse, AxiosResponse.H, RawAxiosHeaders)
  - `AxiosInterceptorManager` changed (via AxiosRequestConfig, AxiosResponse, AxiosResponse.H)
  - `AxiosInterceptorOptions` changed (via AxiosRequestConfig)
  - `AxiosPromise` changed (via AxiosRequestConfig, AxiosResponse, AxiosResponse.H)
  - `AxiosRequestConfig` changed [env changed, parseReviver added]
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
- **사용처 1곳**
  - `src/client.ts:1` `axios`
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
- 대상 버전 배포 후 440일
- **이후 버전**: `1.12.1`, `1.12.2`, `1.13.0`, `1.13.1`, `1.13.2`, `1.13.3`, `1.13.4`, `1.13.5`, `1.13.6`, `1.14.0`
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
- diff 발췌 53,423자, 생략 4개 파일

### LLM 해석

#### 변경 요약

- AxiosError의 cause 멤버 타입이 Error에서 unknown으로 바뀌었고 event?: BrowserProgressEvent 멤버가 추가되었습니다 (AxiosError).
- require 조건 타입 정의에서 BrowserProgressEvent 타입이 제거되었고, AxiosRequestConfig, AxiosInstance 등 다수의 공개 타입 정의가 바뀌었습니다 (BrowserProgressEvent, AxiosRequestConfig, AxiosInstance).
- package.json exports 필드에 browser용, node용 CJS 진입점 2개가 추가되었습니다.
- data URL 디코딩 크기 검사가 추가되어 HIGH 등급 DoS 취약점이 해소되었습니다 (GHSA-4hjh-wcwx-xvwj, #7023).
- fetch 어댑터의 Node FormData Content-Type 처리 수정 등 fetch, http, xhr 어댑터 코드가 변경되었습니다 (v1.12.0).

#### 알려진 이슈

- [#7059 Version 1.12.0 made a breaking type change by no longer guaranteeing by relaxing \`AxiosError.cause?\` from \`Error\` to \`unknown\`](https://github.com/axios/axios/issues/7059): 1.12.0에서 AxiosError.cause가 Error에서 unknown으로 완화된 것이 하위 호환을 깨는 타입 변경이라는 보고입니다. AxiosError의 API 변경과 일치하며 src/client.ts:1 11행에 직접 해당합니다.
- [#7205 AxiosError circular reference when stringifying since v1.12.0](https://github.com/axios/axios/issues/7205): 1.12.0부터 AxiosError에 순환 참조가 생겨 JSON.stringify가 'Converting circular structure to JSON'으로 실패한다는 보고입니다. 후보 이슈이지만 src/client.ts:1 10행이 정확히 이 패턴을 사용합니다. v1.18.1(1.18.1)에 AxiosError 직렬화 안전성 개선이 언급되어 있으나 이 이슈의 수정인지는 증거로 확인되지 않습니다.
- [#7016 Axios 1.12.0 - typescript build issues](https://github.com/axios/axios/issues/7016): 1.11.0에서 1.12.0으로 올린 뒤 RequestInfo 등 DOM 타입을 찾지 못해 TypeScript 빌드가 실패한다는 보고입니다. #7014도 Node 환경에서 RequestInfo, BodyInit 누락을 보고합니다. tsconfig의 lib에 DOM이 없다면 사용 코드와 무관하게 빌드가 깨질 수 있습니다.
- [#7015 Axios 1.12.0's fetch adapter breaks compatibility with MSW](https://github.com/axios/axios/issues/7015): 1.12.0의 fetch 어댑터가 MSW 가로채기를 깨뜨린다는 보고이며, v1.12.2(1.12.2)에서 전역 fetch를 매번 참조하도록 수정되었습니다. 우리 코드가 fetch 어댑터와 MSW를 쓰는지는 증거에 없어 확인이 필요합니다.
- [GHSA-4hqw-qxg8-jxx2](https://osv.dev/vulnerability/GHSA-4hqw-qxg8-jxx2): 1.12.0에서 새로 들어오는 MODERATE 취약점으로, fetch 어댑터에서 상속된 FormData getHeaders를 통한 헤더 주입입니다.
- [GHSA-35jp-ww65-95wh](https://osv.dev/vulnerability/GHSA-35jp-ww65-95wh): 1.12.0 이후에도 남는 HIGH 취약점으로 config.proxy 프로토타입 오염 가젯을 통한 중간자 공격입니다. GHSA-3g43-6gmg-66jw(자격 증명 탈취), GHSA-43fc-jf86-j433(mergeConfig의 \_\_proto\_\_ DoS)도 HIGH로 남아 있으며, v1.13.5에 따르면 GHSA-43fc-jf86-j433 계열은 1.13.5에서 수정되었습니다.
- [#10604 axios@1.14.1 and axios@0.30.4 are compromised](https://github.com/axios/axios/issues/10604): axios 1.14.1이 침해되어 악성 코드가 배포되었다는 이슈입니다. 1.12.0 이후 버전으로 올릴 때 1.14.1이 lockfile에 들어오지 않도록 해야 합니다. laterVersions 목록에는 1.14.1이 없습니다.

#### 우리 코드 영향

- `src/client.ts:1`: 11행 error.cause?.message는 cause가 unknown이 되면서 unknown 타입의 속성 접근으로 TypeScript 컴파일 오류가 납니다. 9행에서 instanceof AxiosError로 좁혀도 cause는 여전히 unknown이므로 별도 타입 가드가 필요합니다 (AxiosError, #7059).
- `src/client.ts:1`: 10행 JSON.stringify(error)는 #7205이 사실이라면 런타임에 TypeError를 던집니다. catch 블록 안이므로 11행의 의도한 'request failed' 에러 대신 직렬화 에러가 상위로 전파되어 에러 메시지와 처리 흐름이 바뀝니다.
- `src/client.ts:1`: 3행 axios.create와 default export는 default에서 변경으로 잡혔지만 시그니처(axios: AxiosStatic)는 동일하고 변경은 참조 타입을 경유한 것이어서 직접적인 파손 근거는 없습니다.

#### 권장 조치

1.12.0으로 그대로 병합하지 말 것을 권합니다. 첫째, src/client.ts:1 11행을 error.cause instanceof Error ? error.cause.message : String(error.cause) 형태의 타입 가드로 바꾸고, 10행 JSON.stringify(error)는 error.message, error.code, error.response?.status 등 필요한 필드만 직렬화하도록 바꾸십시오. 둘째, 1.12.0은 GHSA-4hjh-wcwx-xvwj을 해소하지만 GHSA-4hqw-qxg8-jxx2을 새로 들이고 GHSA-35jp-ww65-95wh를 포함한 31건을 남기므로 대상 버전을 최신 1.21.1로 올리고 그 버전 기준으로 OSV 결과를 다시 확인하십시오(남은 취약점 각각이 어느 버전에서 해소되는지는 주어진 증거로 확인되지 않습니다). 셋째, 1.14.1(#10604)이 lockfile에 포함되지 않았는지 확인하고, 업그레이드 후 tsc 빌드(#7016, #7014)와 MSW를 쓰는 테스트가 있다면 그 테스트(#7015)를 실행해 결과로 판단하십시오.

</details>

<sub>bumplens, model: claude, package-lock.json, 1673fb0..70b67b0</sub>
