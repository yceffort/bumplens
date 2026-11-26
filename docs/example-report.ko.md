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
> **머지 전에 확인이 필요한 위험 변경이 있습니다.** 분석 1개: 🔴 위험 1. 전체 취약점 변화: 해소 1, 신규 1, 남음 31.
>
> - `axios` 1.11.0 → 1.12.0, 🔴 위험: 새로 생기는 취약점: GHSA-4hqw-qxg8-jxx2 외 3건 (결정론적 규칙). 보안 변화: 해소 1, 신규 1, 남음 31. OSV 매칭이 없는 가장 낮은 후속 버전: `1.20.0` (후속 안정 버전 22개 중 22개 조회, 호환성 미검증).
>
> 판정 방식과 용어는 맨 아래 "이 리포트 읽는 법"에 있습니다.

| 패키지 | 버전 | 구분 | 판정 | 사유 | 근거 수집 |
|---|---|---|---|---|---|
| `axios` | 1.11.0 → 1.12.0 | 직접, minor | 🔴 위험 | 새 취약점 1건 외 3건 | 모두 수집됨 |

<details><summary><b>axios</b> 1.11.0 → 1.12.0: 🔴 위험, 새 취약점 1건 외 3건</summary>

| 축 | 판정 근거 | 수집한 범위 |
|---|---|---|
| 📦 변경 내용 | 판정에 직접 쓰지 않음 (LLM 해석 참고) | 파일 29개 변경 (추가 1, 삭제 0), API `axios` import 조건 25개 변경, API `axios` require 조건 23개 변경, package.json 2건, diff 발췌 53,423자 (파일 16개, LLM에 0개 전달) |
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
- diff 발췌 53,423자 수집, 생략 4개 파일, LLM에는 0개 파일 전달 (프롬프트 예산)

### LLM 해석

**한 줄 요약**: 1.12.0은 AxiosError의 cause 타입 변경(AxiosError)과 JSON.stringify 순환 참조 문제(#7205) 때문에 src/client.ts:1의 에러 처리 경로가 깨질 가능성이 높고, 신규 취약점 GHSA-4hqw-qxg8-jxx2이 들어오며 기존 취약점 31건(GHSA-35jp-ww65-95wh부터 GHSA-xx6v-rp6x-q39c까지)도 그대로 남습니다.

#### 변경 요약

- AxiosError.cause 타입이 Error에서 unknown으로 완화되었고, event?: BrowserProgressEvent 멤버가 추가되었습니다 (AxiosError, #7059).
- require 조건의 타입 정의에서 BrowserProgressEvent export가 제거되었습니다 (BrowserProgressEvent).
- package.json exports에 ./dist/browser/axios.cjs와 ./dist/node/axios.cjs 경로가 추가되었습니다.
- data: URL 디코딩 크기 검사가 추가되어 DoS 취약점 GHSA-4hjh-wcwx-xvwj이 해결되었습니다.
- fetch adapter가 Node FormData에 올바른 Content-Type을 설정하도록 수정되었습니다 (v1.12.0).
- fetch adapter의 FormData getHeaders 헤더 주입 취약점 GHSA-4hqw-qxg8-jxx2이 이 버전에서 새로 도입되었습니다.

#### 알려진 이슈

- [#7205 AxiosError circular reference when stringifying since v1.12.0](https://github.com/axios/axios/issues/7205): 1.12.0부터 AxiosError에 순환 참조가 생겨 JSON.stringify가 'Converting circular structure to JSON'으로 실패한다는 보고입니다. src/client.ts:1 10행이 정확히 JSON.stringify(error)를 호출하므로 직접 해당됩니다. 이슈는 closed 상태이지만 어느 버전에서 수정되었는지는 증거에 없습니다. v1.18.1에 AxiosError 직렬화 안전성 개선 언급이 있으나 #7205의 수정과 같은 것인지는 확인할 수 없습니다.
- [#7059 Version 1.12.0 made a breaking type change by no longer guaranteeing by relaxing \`AxiosError.cause?\` from \`Error\` to \`unknown\`](https://github.com/axios/axios/issues/7059): cause?: Error가 cause?: unknown으로 바뀐 것은 하위 호환이 깨지는 타입 변경이라는 보고입니다 (AxiosError). src/client.ts:1 11행의 error.cause?.message가 이 변경에 걸립니다.
- [#7016 Axios 1.12.0 - typescript build issues](https://github.com/axios/axios/issues/7016): Node 환경에서 index.d.ts가 RequestInfo, BodyInit 같은 DOM 타입을 찾지 못해 TypeScript 빌드가 실패한다는 보고입니다 (#7014도 같은 증상). 우리 tsconfig의 lib에 DOM이 없다면 빌드가 깨질 수 있으나, 증거만으로는 설정을 확인할 수 없습니다.
- [GHSA-4hqw-qxg8-jxx2](https://osv.dev/vulnerability/GHSA-4hqw-qxg8-jxx2): 1.12.0에서 새로 도입된 MODERATE 취약점으로, fetch adapter와 FormData 조합에서 헤더 주입이 가능합니다. src/client.ts:1에는 FormData 사용이 보이지 않지만 어떤 adapter가 선택되는지는 증거에 없어 영향 여부를 단정할 수 없습니다.
- [#7015 Axios 1.12.0's fetch adapter breaks compatibility with MSW](https://github.com/axios/axios/issues/7015): fetch adapter를 쓰는 경우 MSW 가로채기가 동작하지 않는 회귀입니다. v1.12.2(1.12.2)에서 관련 수정이 언급됩니다. 테스트에서 MSW와 fetch adapter를 함께 쓸 때만 해당되며, src/client.ts:1에서는 확인되지 않습니다.

#### 우리 코드 영향

- `src/client.ts:1`: 10행 console.error(JSON.stringify(error))가 순환 참조 때문에 TypeError를 던질 가능성이 높습니다 (#7205). 그러면 catch 블록 안에서 원래 요청 실패 대신 직렬화 예외가 전파되고, 11행의 의도한 에러 메시지는 만들어지지 않습니다.
- `src/client.ts:1`: 11행 error.cause?.message는 cause가 unknown이 되면서 unknown 타입에 대한 속성 접근이 되어 TypeScript 컴파일 오류가 납니다 (AxiosError, #7059). 이 오류는 strict 설정과 관계없이 발생합니다.

#### 권장 조치

1.12.0으로 그대로 병합하지 않으시기를 권합니다. 먼저 src/client.ts:1을 수정하셔야 합니다. 10행은 JSON.stringify(error) 대신 error.message, error.code, error.status처럼 필요한 필드만 골라 로깅하시고, 11행은 error.cause instanceof Error로 좁힌 뒤 message에 접근하도록 바꾸십시오. 이 두 수정은 이후 버전에서도 유효합니다. 버전은 1.12.0이 GHSA-4hqw-qxg8-jxx2을 새로 들이고 HIGH 등급을 포함한 31건을 그대로 남기므로, OSV 매치가 0건인 가장 낮은 버전 1.20.0을 재타겟 후보로 검토하시되, 이는 OSV 기준 후보일 뿐 안전성이나 호환성이 검증된 것은 아니므로 1.20.0 기준으로 이 분석을 다시 돌려 API 변경과 이슈를 확인하셔야 합니다. 어느 버전이든 Node 대상 빌드라면 tsconfig의 lib 설정으로 #7016, #7014 증상이 재현되는지 타입체크를 실제로 실행해 확인하십시오.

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

<sub>bumplens, model: claude, package-lock.json, 1673fb0..70b67b0, 분석 2026-11-26 23:28 UTC</sub>
