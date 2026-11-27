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
> - `path-to-regexp` 0.1.10 → 0.1.12, 🟡 검토 필요: 여전히 남는 취약점: GHSA-37ch-88jc-xwx2 (결정론적 규칙). 보안 변화: 해소 1, 신규 0, 남음 1. OSV 매칭이 없는 가장 낮은 후속 버전: `0.1.13` (후속 안정 버전 7개 중 7개 조회, 호환성 미검증). 주요 변경: 0.1.12는 경로 문자열의 백트래킹 보호 문자열(backtrack) 계산을 고쳐서 슬래시가 아닌 리터럴 뒤에 오는 파라미터의 정규식을 바꾸고(일부 기존 경로가 깨질 수 있음), 문자열이 아닌 경로에는 명시적 Ty….
>
> 판정 방식과 용어는 맨 아래 "이 리포트 읽는 법"에 있습니다.

| 패키지 | 버전 | 구분 | 주요 변경 | 판정 | 사유 | 근거 수집 |
|---|---|---|---|---|---|---|
| `path-to-regexp` | 0.1.10 → 0.1.12 | 전이, patch | 0.1.12는 경로 문자열의 백트래킹 보호 문자열(backtrack) 계산을 고쳐서 슬래시가 아닌 리터럴 뒤에 오는 파라미터의 정규식을 바꾸고(일부 기존 경로가 깨질 수 있음), 문자열이 아닌 경로에는 명시적 Ty… | 🟡 검토 필요 | 남는 취약점 1건 | 모두 수집됨 |
| `express` | 4.21.1 → 4.21.2 | 직접, patch | express 자체 코드는 바뀌지 않았고 path-to-regexp를 0.1.10에서 0.1.12로 올려 잘못된 경로 값에 에러를 던지게 하고 백트래킹 보호를 수정한 패치입니다. | ✅ 안전 | - | 모두 수집됨 |

<details><summary><b>path-to-regexp</b> 0.1.10 → 0.1.12: 🟡 검토 필요, 남는 취약점 1건</summary>

### 무엇이 바뀌었나 (0.1.10 → 0.1.12)

**한 줄 요약**: 0.1.12는 경로 문자열의 백트래킹 보호 문자열(backtrack) 계산을 고쳐서 슬래시가 아닌 리터럴 뒤에 오는 파라미터의 정규식을 바꾸고(일부 기존 경로가 깨질 수 있음), 문자열이 아닌 경로에는 명시적 TypeError를 던집니다.

#### ⚠️ 깨질 수 있는 변경

- 0.1.10에서는 매치 콜백이 시작될 때 pos를 현재 매치 끝으로 먼저 옮겼습니다. 그다음 path.slice(pos, offset)로 backtrack을 덮어썼습니다. 이때 시작 위치가 끝 위치보다 뒤에 있으므로, 표시된 줄 기준으로 슬래시나 format 접두가 없는 매치에서 backtrack은 항상 빈 문자열이 되었습니다. 앞서 누적한 이스케이프와 점도 함께 지워졌습니다. 0.1.12에서는 pos를 backtrack 계산 뒤에 갱신합니다(이스케이프는 2, 점은 1만큼 전진). 또한 직전 위치부터 현재 매치까지의 리터럴을 backtrack에 누적하고, 슬래시나 format 접두가 있을 때만 초기화합니다. 그래서 경로 문자열에서 파라미터나 \* 앞에 슬래시가 아닌 리터럴이 오는 경우 backtrack 값이 달라집니다. v0.1.12는 이 수정이 기존에 유효하던 일부 경로를 깨뜨린다고 명시합니다. backtrack이 최종 정규식에 어떻게 반영되는지는 발췌 범위 밖이라 확인할 수 없습니다. V… _(동작 변경)_ 근거: `index.js:65-97`, [v0.1.12](https://github.com/pillarjs/path-to-regexp/releases/tag/v0.1.12), [GHSA-rhx6-c78j-4q9w](https://osv.dev/vulnerability/GHSA-rhx6-c78j-4q9w)
- 0.1.10에서는 앞선 분기(배열 등)를 지난 값을 그대로 path.replace에 넘겼습니다. 그래서 replace 메서드가 없는 값(undefined, 숫자 등)은 그 자리에서 일반 TypeError로 실패했고, replace를 가진 비원시 객체(String 래퍼 등)는 그대로 처리되었습니다. 0.1.12에서는 typeof path가 'string'이 아니면 replace 전에 'path must be a string, array of strings, or regular expression' 메시지의 TypeError를 던집니다. 일반 문자열 경로에는 영향이 없습니다. 실제로 깨지는 경우는 문자열이 아닌 객체를 경로로 넘기던 코드로 한정되고, 그 밖의 잘못된 입력은 오류 메시지만 바뀝니다. 0.1.11에서 들어온 변경입니다. _(동작 변경)_ 근거: `index.js:65-97`, [v0.1.11](https://github.com/pillarjs/path-to-regexp/releases/tag/v0.1.11)

<details><summary>변경 근거 (CHANGELOG, 릴리즈 노트, 바뀐 파일, package.json)</summary>

- 배포본에 CHANGELOG가 없습니다.
- **범위 안 릴리즈 노트**: [v0.1.11](https://github.com/pillarjs/path-to-regexp/releases/tag/v0.1.11), [v0.1.12](https://github.com/pillarjs/path-to-regexp/releases/tag/v0.1.12)
- **바뀐 코드 파일**
  - `index.js` (수정, 12줄)

</details>
| 축 | 판정 근거 | 수집한 범위 |
|---|---|---|
| 📦 변경 내용 | 판정에 직접 쓰지 않음 (LLM 해석 참고) | 파일 2개 변경 (추가 0, 삭제 0), 코드 1, 타입 선언이 없어 API 비교 안 함, diff 발췌 1,022자 수집 (파일 1개), LLM에 diff 발췌 1개 전달, LLM 변경 요약 2개 |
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

#### 권장 조치

express@4.21.2를 통한 간접 의존성이고 사용처 분석이 비활성화되어 있어 영향 범위를 증거로 확인하지 못했습니다. 그러므로 앱의 express 라우트 문자열 중 파라미터나 \* 앞에 슬래시가 아닌 리터럴이 붙는 패턴(예: 파라미터 사이를 하이픈으로 잇는 경로)을 찾아 매칭 테스트를 실행해 주십시오. 또한 GHSA-37ch-88jc-xwx2(GHSA-37ch-88jc-xwx2)는 0.1.12에도 남아 있습니다. OSV: 0.1.13 기준으로 OSV 매치가 0건인 가장 낮은 버전은 0.1.13이고 0.2.x는 각각 1건씩 매치되므로, overrides/resolutions 또는 express 갱신으로 0.1.13을 목표로 할지 검토하시기 바랍니다. 다만 0.1.13은 OSV 매치가 없을 뿐 안전성이나 호환성이 검증된 버전은 아니며, 변경 내용도 이 증거에 없으므로 별도로 확인하셔야 합니다.

</details>

<details><summary><b>express</b> 4.21.1 → 4.21.2: ✅ 안전</summary>

### 무엇이 바뀌었나 (4.21.1 → 4.21.2)

**한 줄 요약**: express 자체 코드는 바뀌지 않았고 path-to-regexp를 0.1.10에서 0.1.12로 올려 잘못된 경로 값에 에러를 던지게 하고 백트래킹 보호를 수정한 패치입니다.

#### ⚠️ 깨질 수 있는 변경

- changelog에 따르면 path-to-regexp 0.1.10에서는 잘못된 경로 값을 에러 없이 처리했고, 0.1.11부터는 에러를 던집니다. 라우트 경로 문자열을 정규식으로 변환할 때 적용됩니다(라우트 등록 시점으로 추정). 어떤 값을 잘못된 값으로 보는지는 changelog 한 줄뿐이고 diff 발췌가 없어 확인할 수 없습니다. _(동작 변경)_ 근거: History.md 4.21.2, `package.json dependencies.path-to-regexp`, [4.21.2](https://github.com/expressjs/express/releases/tag/4.21.2)

#### 버그 수정

- path-to-regexp 0.1.12에서 라우트 경로로 만드는 정규식의 백트래킹 보호를 수정했다고 노트에 적혀 있습니다. 어떤 패턴의 정규식이 어떻게 달라졌는지는 diff가 없어 확인하지 못했고, 특정 패턴에서 매칭 결과가 달라지는지도 검증되지 않았습니다. 근거: History.md 4.21.2, `package.json dependencies.path-to-regexp`, [4.21.2](https://github.com/expressjs/express/releases/tag/4.21.2)

#### 내부 변경

- 릴리스 노트에 따르면 package.json에 funding 필드를 추가했습니다. 런타임 동작과는 무관합니다. _(릴리즈 노트 기준)_ 근거: [4.21.2](https://github.com/expressjs/express/releases/tag/4.21.2)

<details><summary>변경 근거 (CHANGELOG, 릴리즈 노트, 바뀐 파일, package.json)</summary>

- **`History.md`의 4.21.2 항목**
  - 4.21.2: deps: path-to-regexp@0.1.12; Fix backtracking protection
  - 4.21.2: deps: path-to-regexp@0.1.11; Throws an error on invalid path values
- **범위 안 릴리즈 노트**: [4.21.2](https://github.com/expressjs/express/releases/tag/4.21.2)
- **package.json 변화**
  - `dependencies.path-to-regexp`: `"0.1.10"` → `"0.1.12"`

</details>
| 축 | 판정 근거 | 수집한 범위 |
|---|---|---|
| 📦 변경 내용 | 판정에 직접 쓰지 않음 (LLM 해석 참고) | 파일 2개 변경 (추가 0, 삭제 0), 타입 선언이 없어 API 비교 안 함, package.json 1건, LLM 변경 요약 3개 |
| 🛡️ 알려진 이슈 | 없음 | OSV ID 0개 (상세 0개 조회), 해소 0, upstream 이슈 후보 10개 (확정 아님), 범위 안 릴리즈 노트 1개, deprecated 아님 |
| 🎯 우리 코드 | 없음 | 참조 지점 2개 (파일 2개), 바뀐 선언을 쓰는 지점 0개 |

### 확인할 것

결정론적 규칙에서 확인할 항목을 찾지 못했습니다.

### 수집된 사실

**근거 수집**: 배포물 수집됨, 파일 diff 수집됨, API 수집됨, 사용처 수집됨, 취약점 수집됨, registry 수집됨, release 수집됨, 이슈 수집됨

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
- diff 발췌 0자 수집, 생략 0개 파일, LLM에는 0개 파일 전달 (프롬프트 예산)

### LLM 해석

#### 알려진 이슈

- [#6977 Update transitive dependency qs to &gt;= 6.14.1 to address CVE-2025-15284](https://github.com/expressjs/express/issues/6977): 4.21.2가 qs 6.14.1 미만에 의존해 bracket notation으로 arrayLimit을 우회할 수 있다는 후보 이슈입니다. 이번 범위의 의존성 변경(dependencies.path-to-regexp)에는 qs가 없으므로 대상 버전에도 해당할 수 있습니다. 다만 이번 OSV 결과에는 잡히지 않아 확정은 아닙니다. v4.22.2 기준으로 4.22.2에서 qs@\~6.15.1로 올라갔습니다.
- [#7490 Bug: Minimal reproduction for router.use() sub-app prototype corruption (#7427)](https://github.com/expressjs/express/issues/7490): router.use()로 express() 하위 앱을 마운트하면 req, res 프로토타입이 복원되지 않는다는 후보입니다(duplicate로 닫힘). 우리 코드는 Router를 쓰지만, snippet에서 하위 앱을 router.use()로 마운트하는 부분은 보이지 않아 해당 여부는 확인하지 못했습니다.

#### 우리 코드 영향

- `src/routes.ts:1`: '/health'는 파라미터 없는 정적 경로라 History.md 4.21.2의 에러 대상이 될 가능성이 낮고, History.md 4.21.2 변경의 영향도 받지 않을 것으로 봅니다(추정).
- `src/server.ts:1`: '/:id'는 세그먼트 하나에 파라미터 하나인 단순 패턴이라 History.md 4.21.2, History.md 4.21.2의 영향 가능성이 낮습니다. 다만 snippet이 6번째 줄까지만 보여 같은 파일의 다른 라우트 경로는 확인하지 못했습니다.

#### 권장 조치

그대로 병합해도 됩니다. History.md 4.21.2 변경은 잘못된 경로가 있으면 라우트를 등록할 때 바로 에러로 드러나므로, 앱 기동이나 라우트 테스트를 한 번 실행해 확인하십시오. 대상 버전은 721일 된 버전이고 #6977가 지적한 qs 문제는 4.22.2에서 qs@\~6.15.1로 올라갔으므로(v4.22.2), 4.22.2 이상으로 재지정을 검토할 만합니다. 4.22.0은 extended query parser 관련 잘못된 breaking change가 있었고 4.22.1에서 되돌려졌으므로(4.22.0, v4.22.1) 건너뛰십시오. 4.22.x의 OSV 집계는 evidence에 없어 안전성과 호환성이 검증되지 않았고, 4.22.2의 req.query 배열 상한 변경(v4.22.2)은 재지정 시 따로 확인해야 합니다.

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

<sub>bumplens, model: claude, package-lock.json, 97ea855..34a6630, 분석 2026-11-27 02:02 UTC</sub>
