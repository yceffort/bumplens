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

<details><summary><b>axios</b> 1.11.0 → 1.12.0: 🔴 위험. AxiosError.cause 타입이 unknown 으로 바뀌어 src/client.ts:1 의 error.cause?.message 가 컴파일 오류를 낼 가능성이 높습니다. 같은 파일의 JSON.stringify(error) 는 순환 참조 보고(#7205)에 그대로 해당하고, 신규 취약점 GHSA-4hqw-qxg8-jxx2 도 들어오므로 이 버전을 그대로 올리는 것은 위험합니다.</summary>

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

- AxiosError: AxiosError.cause 타입이 Error 에서 unknown 으로 완화되었고, event?: BrowserProgressEvent 멤버가 추가되었습니다.
- BrowserProgressEvent: require 조건 타입 정의에서 BrowserProgressEvent export 가 제거되었습니다. 우리 코드는 이를 사용하지 않습니다.
- 패키지 exports 필드에 dist 하위 browser 용과 node 용 CJS 진입점 2개가 추가되었습니다.
- v1.12.0: fetch 어댑터의 Node FormData Content-Type 수정이 포함되었고, data: URL 디코딩 크기 추정 헬퍼가 추가되어 GHSA-4hjh-wcwx-xvwj (CVE-2025-58754, HIGH, DoS) 이 해소됩니다.
- fetch, http, xhr 어댑터와 AxiosError, resolveConfig, buildURL 등 런타임 코드도 수정되었으나 diff 발췌가 제공되지 않아 세부 동작 변화는 확인하지 못했습니다.

#### 알려진 이슈

- [#7059 Version 1.12.0 made a breaking type change by no longer guaranteeing by relaxing \`AxiosError.cause?\` from \`Error\` to \`unknown\`](https://github.com/axios/axios/issues/7059): cause 타입을 Error 에서 unknown 으로 바꾼 것이 비호환 타입 변경이라는 보고입니다. src/client.ts:1 11행의 error.cause?.message 가 정확히 이 경우입니다.
- [#7205 AxiosError circular reference when stringifying since v1.12.0](https://github.com/axios/axios/issues/7205): 1.12.0 부터 AxiosError 에 순환 참조가 생겨 JSON.stringify 가 실패한다는 보고입니다. src/client.ts:1 10행이 이 패턴입니다. 후속 v1.18.1(1.18.1)에 AxiosError 직렬화 안전성 개선이 언급되지만, 그것이 #7205 을 해결한 수정인지는 증거로 확인되지 않습니다.
- [#7016 Axios 1.12.0 - typescript build issues](https://github.com/axios/axios/issues/7016): Node 환경에서 RequestInfo 같은 DOM 타입을 찾지 못해 TypeScript 빌드가 깨진다는 보고입니다. TypeScript lib 설정에 DOM 이 없다면 영향받습니다. v1.12.1(1.12.1)의 env config 타입 수정과 관련 있을 수 있으나 확인되지 않았습니다.
- [#7014 Cannot find DOM symbols when using Node](https://github.com/axios/axios/issues/7014): #7016 와 같은 증상(RequestInfo, BodyInit 미해결)이 1.11.0 에서 1.12.0 으로 올릴 때 발생했다는 보고입니다.
- [#7015 Axios 1.12.0's fetch adapter breaks compatibility with MSW](https://github.com/axios/axios/issues/7015): fetch 어댑터와 MSW 조합에서 요청이 가로채지지 않는다는 보고이며, v1.12.2(1.12.2)에서 관련 수정이 언급됩니다. 테스트에서 MSW 와 fetch 어댑터를 쓰는 경우에만 해당합니다.
- [GHSA-4hqw-qxg8-jxx2](https://osv.dev/vulnerability/GHSA-4hqw-qxg8-jxx2): 1.12.0 에서 새로 들어오는 MODERATE 취약점입니다(fetch 어댑터의 상속된 FormData getHeaders 를 통한 헤더 주입). src/client.ts:1 에서 어떤 어댑터를 쓰는지는 증거에 없어 실제 노출 여부는 확인되지 않았습니다.
- [GHSA-35jp-ww65-95wh](https://osv.dev/vulnerability/GHSA-35jp-ww65-95wh): 1.12.0 에도 GHSA-35jp-ww65-95wh, GHSA-3g43-6gmg-66jw, GHSA-43fc-jf86-j433 등 HIGH 를 포함한 취약점 31건이 남아 있습니다. 이번 업그레이드로는 해소되지 않습니다.
- [#10604 axios@1.14.1 and axios@0.30.4 are compromised](https://github.com/axios/axios/issues/10604): 1.14.1 이 악성 버전으로 보고되었습니다. 더 높은 버전으로 갈 때 이 버전은 반드시 피해야 합니다.

#### 우리 코드 영향

- `src/client.ts:1`: 11행: instanceof AxiosError 로 좁혀진 뒤 error.cause 가 unknown 이 되므로 error.cause?.message 접근은 TypeScript 에서 unknown 타입 속성 접근 오류로 컴파일이 실패할 가능성이 높습니다.
- `src/client.ts:1`: 10행: #7205 이 맞다면 JSON.stringify(error) 가 TypeError 를 던집니다. catch 블록 안에서 예외가 나므로 11행의 의도한 에러 대신 직렬화 에러가 상위로 전파되어 원래 실패 원인이 가려집니다.
- `src/client.ts:1`: 3행: axios.create 는 default 변경 집합에 포함되지만 default export 시그니처 자체는 동일하여 직접 영향은 낮아 보입니다.

#### 권장 조치

1.12.0 그대로 머지하지 않을 것을 권합니다. 먼저 src/client.ts:1 11행을 error.cause instanceof Error ? error.cause.message : String(error.cause) 형태로 고치고, 10행의 JSON.stringify(error) 는 error.message, error.code, error.response?.status 처럼 필요한 필드만 로깅하도록 바꾸십시오. 버전은 1.12.0 대신 1.21.1 같은 최신 후속 버전을 검토하되, GHSA-35jp-ww65-95wh 등 남은 취약점과 GHSA-4hqw-qxg8-jxx2 이 그 버전에서 해소되는지 OSV 로 다시 확인하고, #10604 에서 보고된 1.14.1 은 피하십시오. 적용 후 tsc 빌드와 요청 실패 경로 테스트로 검증해야 합니다.

</details>

<sub>bumplens, model: claude, package-lock.json, 1673fb0..70b67b0</sub>
