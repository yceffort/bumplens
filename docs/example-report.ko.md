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

<details><summary><b>axios</b> 1.11.0 → 1.12.0: 🔴 위험. AxiosError.cause 타입이 Error에서 unknown으로 바뀌어 src/client.ts:1의 error.cause?.message 접근이 타입 오류를 낼 가능성이 높고, JSON.stringify(error)도 순환 참조로 실패할 수 있어 이 상태로는 안전하지 않습니다.</summary>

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

- AxiosError.cause 타입이 Error에서 unknown으로 완화되었고 event?: BrowserProgressEvent 멤버가 추가되었습니다 (AxiosError).
- require 조건 타입 정의에서 BrowserProgressEvent export가 제거되었습니다 (BrowserProgressEvent). 우리 코드에서는 사용하지 않습니다.
- data: URL 디코딩 시 데이터 크기 검사가 추가되어 HIGH 등급 DoS 취약점이 해결되었습니다 (GHSA-4hjh-wcwx-xvwj).
- fetch 어댑터가 Node FormData에 올바른 Content-Type을 설정하도록 수정되었습니다 (v1.12.0).
- package.json exports에 browser용과 node용 CJS 번들 엔트리 2개가 추가되었습니다.

#### 알려진 이슈

- [#7059 Version 1.12.0 made a breaking type change by no longer guaranteeing by relaxing \`AxiosError.cause?\` from \`Error\` to \`unknown\`](https://github.com/axios/axios/issues/7059): 1.12.0에서 AxiosError.cause가 Error에서 unknown으로 바뀐 것이 하위 호환을 깨는 타입 변경이라는 보고입니다. src/client.ts:1의 error.cause?.message가 정확히 이 패턴에 해당합니다.
- [#7205 AxiosError circular reference when stringifying since v1.12.0](https://github.com/axios/axios/issues/7205): 1.12.0부터 AxiosError에 순환 참조가 생겨 JSON.stringify()가 'Converting circular structure to JSON'으로 실패한다는 보고입니다. src/client.ts:1 10번째 줄이 그대로 해당합니다. v1.18.1(1.18.1)에 AxiosError 직렬화 안정성 개선이 언급되어 있으나 이 이슈의 수정인지는 evidence만으로 확인되지 않습니다.
- [#7014 Cannot find DOM symbols when using Node](https://github.com/axios/axios/issues/7014): Node 환경에서 RequestInfo, BodyInit 같은 DOM 심볼을 찾지 못해 TypeScript 컴파일이 실패한다는 보고입니다 (#7016도 같은 증상). tsconfig에 DOM lib이 없다면 우리 빌드도 영향을 받을 수 있습니다.
- [GHSA-4hqw-qxg8-jxx2](https://osv.dev/vulnerability/GHSA-4hqw-qxg8-jxx2): 1.12.0에서 새로 유입된 fetch 어댑터 헤더 주입 취약점(MODERATE)입니다. fetch 어댑터를 쓰는지 확인이 필요합니다.
- [#10604 axios@1.14.1 and axios@0.30.4 are compromised](https://github.com/axios/axios/issues/10604): 1.14.1이 악성 버전으로 배포된 사건입니다. 이후 버전으로 올릴 때 1.14.1은 반드시 피해야 합니다.

#### 우리 코드 영향

- `src/client.ts:1`: 11번째 줄 error.cause?.message: cause가 unknown이 되면서 속성 접근이 TypeScript 컴파일 오류가 됩니다. 빌드가 실패할 가능성이 높습니다.
- `src/client.ts:1`: 10번째 줄 JSON.stringify(error): #7205의 순환 참조 문제로 catch 블록 안에서 TypeError가 발생하면 원래 요청 오류 대신 직렬화 오류가 던져져 11번째 줄의 재throw까지 도달하지 못합니다.

#### 권장 조치

1.12.0 그대로의 병합은 권하지 않습니다. 먼저 src/client.ts:1 11번째 줄을 error.cause instanceof Error 로 좁힌 뒤 message를 읽도록 고치고, 10번째 줄은 error 전체 대신 message, code, status 같은 필요한 필드만 직렬화하도록 바꿔 주십시오. 또한 1.12.0은 440일 된 버전이고 GHSA-35jp-ww65-95wh, GHSA-3g43-6gmg-66jw, GHSA-43fc-jf86-j433 등 HIGH 등급 취약점이 남아 있으므로, 1.14.1을 제외한 최신 버전(1.21.1)으로 올리는 방안을 함께 검토하시고, 그 버전에서도 cause 타입 변경과 직렬화 동작을 타입체크와 테스트로 확인하시기 바랍니다.

</details>

<sub>bumplens, model: claude, package-lock.json, 1673fb0..70b67b0</sub>
