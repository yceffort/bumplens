<!-- markdownlint-disable MD024 MD033 MD041 -->

# 예시 리포트: express 4.21.1 → 4.21.2 (전이 의존성 path-to-regexp 포함)

임시 저장소에서 `package.json`의 express를 4.21.1에서 4.21.2로 올리고 `npm install --package-lock-only`로 lockfile을 다시 만든 결과입니다. Dependabot이 흔히 여는 PR 모양이고, express 안의 path-to-regexp도 0.1.10에서 0.1.12로 함께 바뀝니다. 실제 npm registry, OSV, GitHub를 조회했고 LLM은 `claude -p --tools "" --strict-mcp-config`를 썼습니다.

```ts
// src/server.ts
import express, {Router} from 'express'

const app = express()
const users = Router()

users.get('/:id', (req, res) => {
  res.json({id: req.params.id})
})

app.use('/users', users)
app.listen(3000)

// src/routes.ts
import {Router} from 'express'

export const health = Router()
health.get('/health', (_req, res) => {
  res.send('ok')
})
```

전이 의존성은 우리 코드가 직접 쓰지 않으므로 사용처 대신 lockfile의 의존 경로를 텍스트와 그림으로 보여 줍니다. express는 타입을 함께 배포하지 않아 API 비교를 하지 않습니다.

아래는 bumplens가 PR 댓글로 남기는 내용 그대로입니다.

---

<!-- bumplens -->
## bumplens 의존성 변경 분석

> [!WARNING]
> **사람이 검토할 항목이 있는 변경이 있습니다.** 분석 2개: 🟡 검토 필요 1, ✅ 안전 1. 전체 취약점 변화: 해소 1, 신규 0, 남음 1.
>
> - `path-to-regexp` 0.1.10 → 0.1.12, 🟡 검토 필요: 여전히 남는 취약점: GHSA-37ch-88jc-xwx2 (결정론적 규칙). 보안 변화: 해소 1, 신규 0, 남음 1. OSV 매칭이 없는 가장 낮은 후속 버전: `0.1.13` (후속 안정 버전 7개 중 7개 조회, 호환성 미검증).
>
> 판정 방식과 용어는 맨 아래 "이 리포트 읽는 법"에 있습니다.

| 패키지 | 버전 | 구분 | 판정 | 사유 | 근거 수집 |
|---|---|---|---|---|---|
| `path-to-regexp` | 0.1.10 → 0.1.12 | 전이, patch | 🟡 검토 필요 | 남는 취약점 1건 | 모두 수집됨 |
| `express` | 4.21.1 → 4.21.2 | 직접, patch | ✅ 안전 | - | 모두 수집됨 |

<details><summary><b>path-to-regexp</b> 0.1.10 → 0.1.12: 🟡 검토 필요, 남는 취약점 1건</summary>

| 축 | 판정 근거 | 수집한 범위 |
|---|---|---|
| 📦 변경 내용 | 판정에 직접 쓰지 않음 (LLM 해석 참고) | 파일 2개 변경 (추가 0, 삭제 0), 타입 선언이 없어 API 비교 안 함, diff 발췌 1,022자 (파일 1개, LLM에 1개 전달) |
| 🛡️ 알려진 이슈 | 🟡 남는 취약점 1건 | OSV ID 2개 (상세 2개 조회), 해소 1, 후속 버전 7개 중 7개 조회, 매칭 없는 가장 낮은 버전 `0.1.13`, upstream 이슈 후보 0개 (확정 아님), 범위 안 릴리즈 노트 2개, deprecated 아님 |
| 🎯 우리 코드 | 전이 의존성이라 사용처를 보지 않음 | 가장 짧은 의존 경로: 루트(.) → `express@4.21.2` → `path-to-regexp@0.1.12` |

### 확인할 것

- 이 버전에도 남는 취약점 1개 (HIGH 1)는 이 변경으로 해소되지 않습니다.
- 조회한 후속 안정 버전 7개 중 OSV 매칭이 없는 가장 낮은 버전은 `0.1.13`입니다. 호환성은 검증하지 않았으니 대상을 이 버전으로 바꿔 다시 분석하세요.

### 의존 경로 (lockfile 기준)

```mermaid
flowchart LR
  n1["루트(.)"]:::importer
  n2["express@4.21.2"]
  n3["path-to-regexp 0.1.10 → 0.1.12"]:::target
  n1 --> n2
  n2 --> n3
  classDef importer fill:#f6f8fa,stroke:#57606a,color:#24292f
  classDef target fill:#fff8c5,stroke:#9a6700,color:#4d2d00
  classDef removed fill:#ffebe9,stroke:#cf222e,color:#82071e
  classDef changed fill:#fff8c5,stroke:#9a6700,color:#4d2d00
  classDef via fill:#ddf4ff,stroke:#0969da,color:#0a3069
```

- 루트(.) → `express@4.21.2` → `path-to-regexp@0.1.12`

### 판정 근거

- 여전히 남는 취약점: GHSA-37ch-88jc-xwx2

### 수집된 사실

**근거 수집**: 배포물 수집됨, 파일 diff 수집됨, API 수집됨, 사용처 꺼짐, 취약점 수집됨, registry 수집됨, release 수집됨, 이슈 수집됨

- **이 버전에 의존하는 패키지**: `express@4.21.2`
- **취약점 심각도**

  | 구분 | CRITICAL | HIGH | MODERATE | LOW | 미확인 |
  |---|---|---|---|---|---|
  | 남음 | 0 | 1 | 0 | 0 | 0 |
  | 해소 | 0 | 1 | 0 | 0 | 0 |

- **여전히 남는 취약점**
  - [GHSA-37ch-88jc-xwx2](https://osv.dev/vulnerability/GHSA-37ch-88jc-xwx2) (HIGH): path-to-regexp vulnerable to Regular Expression Denial of Service via multiple route parameters
- **이번 변경으로 벗어나는 취약점**
  - [GHSA-rhx6-c78j-4q9w](https://osv.dev/vulnerability/GHSA-rhx6-c78j-4q9w) (HIGH): path-to-regexp contains a ReDoS
- 대상 버전 배포 후 721일
- **이후 버전**: `0.1.13`, `0.2.0`, `0.2.1`, `0.2.2`, `0.2.3`, `0.2.4`, `0.2.5`
- **후속 버전별 OSV 매칭 수**: `0.1.13` 0, `0.2.0` 1, `0.2.1` 1, `0.2.2` 1, `0.2.3` 1, `0.2.4` 1, `0.2.5` 1
- **범위 안 릴리즈 노트**: [v0.1.11](https://github.com/pillarjs/path-to-regexp/releases/tag/v0.1.11), [v0.1.12](https://github.com/pillarjs/path-to-regexp/releases/tag/v0.1.12)
- diff 발췌 1,022자 수집, 생략 0개 파일, LLM에는 1개 파일 전달 (프롬프트 예산)

### LLM 해석

**한 줄 요약**: 이번 업그레이드는 HIGH 등급 ReDoS인 GHSA-rhx6-c78j-4q9w을 해결하지만, HIGH 등급 GHSA-37ch-88jc-xwx2가 0.1.12에도 남아 있고 v0.1.12에 일부 기존 경로가 깨질 수 있다고 명시되어 있어 사람의 확인이 필요합니다.

#### 변경 요약

- v0.1.11(0.1.11): path 인자가 문자열, 문자열 배열, 정규식 중 하나가 아니면 TypeError를 던지는 입력 검증이 추가되었습니다.
- v0.1.12(0.1.12): 0.1.x의 backtracking 보호가 강화되었고, 릴리스 노트에 이전에 유효하던 일부 경로가 더 이상 동작하지 않을 수 있다고 명시되어 있습니다.
- index.js diff에서 슬래시나 점 형식이 없는 경우 backtrack 문자열을 매번 새로 대입하던 방식이 누적 방식으로 바뀌었고, pos 갱신 시점이 매치 처리 뒤로 옮겨졌습니다. 같은 라우트 문자열에서 생성되는 정규식이 달라질 수 있습니다.
- apiChanges 기준 공개 API 시그니처 변경은 없으며, 변경 파일은 index.js와 package.json 2개입니다.

#### 알려진 이슈

- [GHSA-37ch-88jc-xwx2](https://osv.dev/vulnerability/GHSA-37ch-88jc-xwx2): 다중 route 파라미터로 인한 HIGH 등급 ReDoS가 0.1.12에도 남아 있습니다. laterVersionsOsv 기준 0.1.13은 OSV 매치가 0건이라 재지정 후보입니다. 다만 매치가 0건이라는 사실이 안전성이나 호환성을 검증해 주지는 않습니다.
- [GHSA-rhx6-c78j-4q9w](https://osv.dev/vulnerability/GHSA-rhx6-c78j-4q9w): HIGH 등급 ReDoS(CVE-2024-52798)가 이번 업그레이드로 해결됩니다. 보안 측면에서는 0.1.10을 유지하는 것보다 개선입니다.

#### 우리 코드 영향

- [v0.1.12](https://github.com/pillarjs/path-to-regexp/releases/tag/v0.1.12): 직접 사용처는 없지만 express@4.21.2가 라우트 정의를 이 패키지로 정규식으로 변환합니다. 강화된 backtracking 보호 때문에 일부 라우트의 매칭 동작이 바뀌거나 깨질 수 있습니다. diff로 미루어 슬래시나 점 없이 앞 텍스트에 바로 이어지는 파라미터를 가진 라우트가 영향 대상일 가능성이 있으나, 이는 추정입니다. usage 분석이 disabled 상태라 우리 라우트가 해당되는지는 확인되지 않았습니다.
- [v0.1.11](https://github.com/pillarjs/path-to-regexp/releases/tag/v0.1.11): 라우트 경로로 문자열, 문자열 배열, 정규식 이외의 값(예: 설정 누락으로 생긴 undefined)을 express에 넘기는 코드가 있다면, 해당 라우트를 등록하는 시점에 TypeError가 발생합니다.

#### 권장 조치

이번 업그레이드는 GHSA-rhx6-c78j-4q9w을 해결하므로 0.1.10으로 되돌리는 것은 권장하지 않습니다. 병합 전에 express 라우트 정의 중 한 세그먼트에 여러 파라미터가 있거나 파라미터가 텍스트에 바로 이어지는 패턴, 그리고 경로 값이 동적으로 결정되는 라우트를 점검하시고, 라우팅 테스트를 실행하여 매칭 결과를 확인하시기 바랍니다. GHSA-37ch-88jc-xwx2를 해소하려면 0.1.13으로 재지정하는 방안을 검토하시되, express@4.21.2의 의존성 범위가 이를 허용하는지 먼저 확인하십시오. 허용하지 않으면 overrides 설정이나 express 업그레이드가 필요할 수 있으며, 0.1.13 역시 릴리스 노트와 라우트 테스트로 별도 검증이 필요합니다.

</details>

<details><summary><b>express</b> 4.21.1 → 4.21.2: ✅ 안전</summary>

| 축 | 판정 근거 | 수집한 범위 |
|---|---|---|
| 📦 변경 내용 | 판정에 직접 쓰지 않음 (LLM 해석 참고) | 파일 2개 변경 (추가 0, 삭제 0), 타입 선언이 없어 API 비교 안 함, package.json 1건, diff 발췌 312자 (파일 1개, LLM에 1개 전달) |
| 🛡️ 알려진 이슈 | 없음 | OSV ID 0개 (상세 0개 조회), 해소 0, upstream 이슈 후보 10개 (확정 아님), 범위 안 릴리즈 노트 1개, deprecated 아님 |
| 🎯 우리 코드 | 없음 | 참조 지점 2개 (파일 2개), 바뀐 선언을 쓰는 지점 0개 |

### 확인할 것

결정론적 규칙에서 확인할 항목을 찾지 못했습니다.

### 수집된 사실

**근거 수집**: 배포물 수집됨, 파일 diff 수집됨, API 수집됨, 사용처 수집됨, 취약점 수집됨, registry 수집됨, release 수집됨, 이슈 수집됨

- **package.json 변화**
  - `dependencies.path-to-regexp`: `"0.1.10"` → `"0.1.12"`
- **참조 지점 2개**
  - `src/routes.ts:1` `express`
  - `src/server.ts:1` `express`
- 대상 버전 배포 후 721일
- **이후 버전**: `4.22.0`, `4.22.1`, `4.22.2`, `4.22.3`
- **범위 안 릴리즈 노트**: [4.21.2](https://github.com/expressjs/express/releases/tag/4.21.2)
- **관련 이슈 후보**
  - [#7490 Bug: Minimal reproduction for router.use() sub-app prototype corruption (#7427)](https://github.com/expressjs/express/issues/7490) (closed)
  - [#6977 Update transitive dependency qs to &gt;= 6.14.1 to address CVE-2025-15284](https://github.com/expressjs/express/issues/6977) (closed)
  - [#6816 Different route param parsing behavior between POST and GET requests](https://github.com/expressjs/express/issues/6816) (closed)
  - [#6222  CVE-2024-10491](https://github.com/expressjs/express/issues/6222) (closed)
  - [#6432 Express 5.1: req.body is \`undefined\` when using express.json() for requests that do not have a request body](https://github.com/expressjs/express/issues/6432) (closed)
  - [#6428 TypeError: Missing parameter name at 2: https:​//git.new/pathToRegexpError](https://github.com/expressjs/express/issues/6428) (closed)
  - [#18 Quick response callbacks](https://github.com/expressjs/express/issues/18) (closed)
  - [#6381 Cannot get route-params from nested router](https://github.com/expressjs/express/issues/6381) (closed)
  - [#6517 Form data is returned in as strings, not in correct TS types](https://github.com/expressjs/express/issues/6517) (closed)
  - [#6275 Express.js 4.21.2 application runs twice on localhost](https://github.com/expressjs/express/issues/6275) (closed)
- diff 발췌 312자 수집, 생략 0개 파일, LLM에는 1개 파일 전달 (프롬프트 예산)

### LLM 해석

**한 줄 요약**: express 4.21.1에서 4.21.2로의 패치 업그레이드는 path-to-regexp 갱신이 핵심이며, 현재 사용 중인 단순 라우트 경로에는 영향을 줄 근거가 없습니다.

#### 변경 요약

- 의존성 path-to-regexp가 0.1.10에서 0.1.12로 변경되었습니다 (4.21.2).
- path-to-regexp 0.1.11에서 잘못된 경로 값에 대해 에러를 던지도록 바뀌었고, 0.1.12에서 백트래킹 보호가 수정되었습니다 (4.21.2).
- package.json에 funding 필드가 추가되었고 History.md에 CVE-2024-47764 백포트가 기록되었습니다 (4.21.2).
- 공개 API 변경은 없으며, OSV 기준으로 해결, 잔존, 신규 취약점 모두 0건입니다.

#### 알려진 이슈

- [#6977 Update transitive dependency qs to &gt;= 6.14.1 to address CVE-2025-15284](https://github.com/expressjs/express/issues/6977): 4.21.2가 의존하는 qs 6.14.1 미만 버전의 CVE-2025-15284 (bracket notation으로 arrayLimit 우회, 메모리 고갈 DoS) 보고입니다. 이번 업그레이드에서 qs는 바뀌지 않았으므로 새로 생기는 위험은 아니며, 제공된 OSV 결과에도 잡히지 않았습니다. v4.22.2의 4.22.2에서 qs@\~6.15.1로 올라갑니다.
- [#7490 Bug: Minimal reproduction for router.use() sub-app prototype corruption (#7427)](https://github.com/expressjs/express/issues/7490): router.use()로 express() 서브앱을 마운트할 때 req/res 프로토타입이 복원되지 않는 버그 보고입니다. 제공된 사용처 스니펫에는 서브앱을 router.use()로 마운트하는 코드가 보이지 않아 해당 가능성은 낮지만, 스니펫 밖 코드는 확인되지 않았습니다.

#### 우리 코드 영향

- `src/routes.ts:1`: Router()와 '/health' 고정 경로만 사용하므로 path-to-regexp의 잘못된 경로 에러나 백트래킹 수정의 영향을 받을 요소가 없습니다.
- `src/server.ts:1`: '/:id'는 표준 단일 파라미터 경로로 path-to-regexp 0.1.11의 유효성 검사를 통과하는 형태입니다. express()와 Router() 생성 방식도 API 변경이 없어 그대로 동작할 것으로 판단됩니다.

#### 권장 조치

이 PR은 그대로 병합해도 됩니다. 다만 4.21.2는 배포 후 721일이 지난 버전이므로 별도 작업으로 4.22.x 재지정을 검토하시기 바랍니다. 4.22.0은 쿼리 파서 관련 잘못된 breaking change가 있었으므로 (v4.22.1) 건너뛰고, qs 갱신이 포함된 4.22.2 이상 (v4.22.2)을 후보로 삼되 OSV 결과와 req.query 배열 파싱 동작을 직접 확인한 뒤 올리시기 바랍니다.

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

<sub>bumplens, model: claude, package-lock.json, 97ea855..34a6630, 분석 2026-11-26 23:31 UTC</sub>
