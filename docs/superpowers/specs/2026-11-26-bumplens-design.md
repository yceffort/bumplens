# bumplens 설계

작성일 2026-11-26. 요청자 용찬님. 작성 Claude.

## 의도

패키지 취약점이 쏟아지는 상황에서 보안 패치를 빨리 반영하려면, 의존성 버전을 올리는 PR마다 "이걸 올려도 안전한가"를 판단하는 시간이 병목이 된다. bumplens는 그 판단을 돕는다. 목표 버전은 외부(Renovate, Dependabot, 사람)가 정한다. bumplens는 PR에 들어온 버전 변경을 읽어 두 버전을 비교하고, 알려진 이슈와 우리 코드에 대한 영향도를 요약해 PR 댓글로 남긴다.

## 목표

1. diff 요약: 두 버전의 npm 배포물(tarball)을 비교해 무엇이 바뀌었는지 요약한다.
2. 알려진 이슈: 그 버전 범위의 보안 권고, deprecated 표시, 이후 버전에서 나온 수정, upstream 저장소의 이슈를 모은다.
3. 실제 영향도: 우리 코드에서 해당 패키지를 쓰는 위치와, 바뀐 API의 교집합을 보여준다.
4. LLM 백엔드를 바꿔 쓸 수 있다: OpenAI 호환 HTTP(LiteLLM, OpenAI, Ollama, vLLM 등)와 명령 실행(stdin으로 프롬프트, stdout으로 응답. 예: `claude -p`, `codex exec`).
5. 사내 GHES의 GitHub Actions에서 PR 댓글로 동작하고, 같은 로직을 CLI로도 실행할 수 있다.

## 비목표

- 목표 버전 선정, 자동 merge, 코드 자동 수정
- 공급망 악성 여부 판정. install script 추가 같은 manifest 변화는 사실로만 표시한다.
- 취약점 reachability 판정
- yarn, bun, npm lockfile v1, pnpm lockfile v8 이하 지원
- 벤더별 LLM SDK 어댑터

## 반목표 (돌아가더라도 실패로 보는 것)

- 판단 근거가 매번 달라지는 것. 근거가 되는 사실(버전, manifest 변화, API 변화, 사용처, 이슈 목록)은 결정론적으로 수집하고 댓글에 그대로 노출한다. LLM은 그 사실을 읽고 요약과 판정만 한다.
- LLM이 없는 이슈나 사용처를 지어내는 것. LLM 응답의 URL과 `file:line`은 수집된 데이터에 있는 것만 남기고 나머지는 버린다.
- 댓글 스팸. PR당 bumplens 댓글은 1개이고, 다시 실행되면 그 댓글을 갱신한다.
- 설정하지 않은 곳으로 데이터가 나가는 것. 외부 호출 대상은 npm registry(`.npmrc` 설정을 따름), OSV API, api.github.com, 설정된 LLM 엔드포인트 뿐이고, OSV와 GitHub 조회는 끌 수 있다. LLM 엔드포인트에는 우리 코드의 사용처 발췌가 전달된다는 점을 README에 명시한다.

## 제약

- 언어 TypeScript, 런타임 Node 24, ESM only(`"type": "module"`, CJS 산출물 없음).
- GitHub Action은 JS action(`runs.using: node24`)이고, 의존성을 번들한 `dist/`를 저장소에 커밋한다. GHES 러너가 node24 런타임을 지원해야 한다. GHES 버전별 지원 여부는 확인하지 못했다.
- 네이티브 모듈을 쓰지 않는다. Action 번들을 플랫폼 무관한 JS 파일로 유지하기 위해서다. 그래서 소스 파싱은 oxc 대신 `typescript` 패키지의 파서를 쓴다. API diff에 어차피 `typescript`가 필요하므로 의존성도 늘지 않는다.
- 러너에 `git`, `npm`, `tar`가 있어야 한다. npm registry 접근은 `npm view`, `npm pack`을 호출해서 하므로 사내 registry 미러와 인증 설정(`.npmrc`)을 그대로 따른다.
- GHES 환경에서 GitHub 접근은 두 갈래다. PR 댓글은 `GITHUB_API_URL`(GHES)과 `GITHUB_TOKEN`으로 단다. upstream 저장소 조회는 api.github.com으로 가고 별도 토큰(선택)을 쓴다. GHES 토큰은 github.com에서 쓸 수 없다.

## 접근 방식

### 전체 구조 (용찬님이 A 선택)

| 방식 | 내용 | 장점 | 단점 |
|---|---|---|---|
| **A. 결정론적 수집 + LLM 요약 (선택)** | 코드가 lockfile diff, tarball diff, API diff, 사용처, 이슈를 모아 LLM에 한 번 넘긴다 | 비용과 시간 예측 가능, 같은 입력이면 같은 근거, 근거를 댓글에 노출 가능 | 수집 코드를 직접 작성 |
| B. LLM 에이전트에 도구 제공 | tool calling으로 모델이 파일 읽기, grep, 이슈 검색을 직접 수행 | 코드가 적고 유연 | 호출 횟수와 비용이 들쭉날쭉, 모델별 tool calling 품질 차이, 재현 어려움 |
| C. blastauri 래핑 | 기존 Python 도구에 LLM 요약만 추가 | 타입 diff와 사용처 분석이 이미 있음 | 방치된 1인 프로젝트, LiteLLM 연동 없음, 버그 리포트 수집 없음 |

A를 고른 이유: `next@16.0.0`은 압축 해제 기준 약 139MB, 파일 7,368개다. 어느 방식이든 LLM에 넣기 전에 코드로 범위를 좁혀야 하고, 그 좁히는 작업이 A의 본체다.

### LLM 연동 (용찬님 승인)

OpenAI 호환 HTTP와 명령 실행 두 가지만 지원한다. LiteLLM 자체가 OpenAI 호환 API를 내주므로 사내 경로는 HTTP 쪽에 들어간다. 벤더별 어댑터는 유지보수 대비 이득이 없어 제외했다.

### 언어 (용찬님 승인)

TypeScript. 실행 시간의 대부분은 네트워크와 LLM 대기이고, `.d.ts` 비교에 필요한 TypeScript 타입 체커가 JS 생태계에만 있으며, 대상 저장소의 러너에는 항상 Node가 있다. Rust는 배포(플랫폼별 바이너리)와 팀 기여 비용만 늘린다.

## 동작

### 1. 입력

- `analyze` 모드: base ref, head ref(기본 `HEAD`), lockfile 경로(기본은 자동 감지. `pnpm-lock.yaml` 다음 `package-lock.json`).
- `pkg` 모드: 패키지명, from, to를 직접 받는다. lockfile 없이 단일 패키지를 분석한다.

### 2. 버전 변경 추출

- base와 head의 lockfile을 `git show <ref>:<path>`로 읽어 파싱한다.
- 지원: pnpm lockfile v9, npm lockfile v2, v3. 용찬님 프로젝트의 pnpm lockfile 31개 중 29개가 v9, 2개가 v5.4이고 v6, v7은 없어서 v9만 지원한다.
- 패키지명마다 버전 집합을 비교한다. 빠진 버전 = base에만 있는 것, 추가된 버전 = head에만 있는 것.
- 짝짓기: 추가된 버전 각각을, 빠진 버전 중 그보다 낮으면서 가장 높은 것과 짝짓는다. 없으면 빠진 버전 중 가장 높은 것과 짝짓는다(다운그레이드). 빠진 버전이 없으면 "신규 추가", 추가된 버전이 없으면 "제거"로 분류하고 분석 없이 표에만 남긴다.
- direct 여부: pnpm은 `importers`의 dependencies, devDependencies, optionalDependencies, npm은 루트(`packages[""]`)와 workspace 패키지의 같은 필드로 판단한다.
- dependents: head lockfile에서 `name@to`에 직접 의존하는 패키지 목록(1단계)을 구한다. transitive 보안 패치에서 누가 끌고 오는지 보여주기 위해서다.
- 정렬과 상한: direct 먼저, 그 안에서 major, minor, patch 순. 분석 상한 `maxPackages`(기본 20)를 넘는 것은 표에만 남긴다.

### 3. 패키지별 근거 수집

수집 단계 하나가 실패해도 분석을 멈추지 않고 `warnings`에 기록한다. 패키지 간 동시 실행은 2개.

1. **레지스트리 메타데이터**: `npm view <name> --json`으로 `time`, `versions`, `repository`를, `npm view <name>@<to> --json`으로 `deprecated`를 얻는다. 파생 값: to 버전 배포 경과일, to 이후 같은 major에서 나온 버전 목록과 배포일.
2. **tarball**: `npm pack <name>@<ver> --json --pack-destination <cache>` 후 `tar -xzf`. 캐시는 OS 임시 디렉터리 아래 `bumplens/<name>@<ver>/package`.
3. **manifest diff**: `package.json`의 dependencies, peerDependencies, optionalDependencies, engines, exports, main, module, types, typings, bin, type, sideEffects, 그리고 scripts 중 preinstall, install, postinstall, prepare를 비교해 추가, 삭제, 변경으로 정리한다.
4. **파일 diff 발췌**: `git diff --no-index --numstat`으로 파일별 변경량을 얻는다. 제외: `*.map`, `*.min.*`, 300KB 초과 파일, `package.json`(3에서 구조화). 우선순위: (1) 사용 중인 entry의 `.d.ts`, (2) 그 밖의 `.d.ts`, (3) CHANGELOG 계열 파일(추가된 줄만), (4) 나머지 소스는 사용 중인 export 이름이나 subpath가 경로에 들어간 파일 먼저, 그 다음 변경량이 작은 파일 먼저. 패키지당 발췌 예산 `maxDiffChars`(기본 60,000자)를 넘으면 자르고, 생략한 파일 수와 이름을 기록한다.
5. **API diff**: 우리 코드가 쓰는 specifier(예: `react-dom/client`)마다 두 버전에서 타입 entry를 `ts.resolveModuleName`(moduleResolution Bundler)으로 찾는다. entry 모듈의 export마다 선언 텍스트(공백 정규화, JSDoc 제외)를 비교해 removed, added, changed로 나눈다. class와 interface는 멤버 단위로도 비교해 `AxiosError.cause`처럼 바뀐 멤버를 짚는다(axios 1.11.0과 1.12.0으로 시험했을 때 선언 전체 비교만으로는 `AxiosError` 변경까지만 보였다). 그리고 `@deprecated`가 새로 붙은 export를 따로 표시한다. 우리 코드가 import한 이름은 `used: true`로 표시한다. 타입이 없는 패키지는 `types: none`으로 기록하고 LLM은 JS diff에 의존한다. 외부 패키지에서 re-export한 심볼처럼 해석되지 않는 것은 `unresolved`로 남긴다.
6. **사용처**: `git ls-files`로 `js, jsx, ts, tsx, mjs, cjs, mts, cts` 파일을 얻고, 패키지명 문자열이 들어간 파일만 `typescript` 파서로 읽는다. 수집 대상은 import 선언, `export ... from`, `require()`, 동적 `import()`이고, specifier가 패키지명이거나 `패키지명/`으로 시작하는 것이다. 사용처마다 specifier, 가져온 이름(named, default, namespace), 로컬 바인딩 이름, `file:line`, 그리고 그 파일 안에서 바인딩 이름이 등장하는 줄(파일당 최대 5줄)을 담는다. 패키지당 최대 30곳이고 전체 개수는 따로 센다.
7. **OSV**: `POST https://api.osv.dev/v1/querybatch`로 from과 to 각각의 취약점 ID를 얻는다. from에만 있으면 "이번에 수정됨", to에도 있으면 "여전히 남음". 상세(summary, severity, aliases)는 `GET /v1/vulns/{id}`로 최대 10건.
8. **upstream GitHub**: `repository.url`이 github.com이면 owner와 repo를 뽑는다. releases를 최대 3페이지(300건) 읽어 tag를 버전에 맞춘다(`v1.2.3`, `1.2.3`, `name@1.2.3` 형식). (from, to] 범위 노트는 변경 요약의 근거로, to 이후 같은 major 노트는 "이후 수정" 근거로 쓴다. 이슈는 `repo:<o>/<r> is:issue "<to>" created:>=<to 배포일>` 검색 상위 10건(제목, 상태, 라벨, 댓글 수, URL, 본문 앞 500자). GitHub의 이슈 검색 REST API가 변경 중인지 구현 전에 실제 호출로 확인한다.

### 4. LLM 분석

- 근거를 JSON으로 직렬화해 프롬프트에 넣는다(항목별 예산 안에서 자름). 응답은 아래 JSON 하나로 받는다.

```json
{
  "verdict": "safe | review | risky",
  "headline": "한 줄 요약",
  "diffSummary": ["변경 요약 항목"],
  "knownIssues": [{ "title": "", "url": "", "note": "" }],
  "impact": [{ "location": "src/a.ts:12", "note": "" }],
  "recommendation": "권장 조치"
}
```

- 응답 텍스트에서 첫 JSON 객체를 찾아 파싱한다(코드 펜스 허용). 실패하면 "JSON만 반환하라"는 메시지를 덧붙여 1회 재시도하고, 그래도 실패하면 LLM 결과 없이 결정론적 결과만 낸다.
- 검증: `knownIssues[].url`이 수집된 URL(OSV, releases, issues)에 없으면 버리고, `impact[].location`이 수집된 사용처에 없으면 버린다. 버린 개수는 `warnings`에 남긴다.
- 출력 언어는 `language`(기본 `ko`).
- HTTP: `POST <baseUrl>/chat/completions`, 본문 `{ model, messages: [system, user] }`, `Authorization: Bearer <apiKey>`(키가 있을 때만), 응답 `choices[0].message.content`. temperature는 보내지 않는다(일부 추론 모델이 거부함). 타임아웃 기본 180초.
- 명령: `sh -c <command>`로 실행하고 system과 user 프롬프트를 합쳐 stdin으로 넘긴다. stdout이 응답이다. 타임아웃 기본 300초. 종료 코드가 0이 아니면 실패.
- 선택 순서: `llmCommand`가 있으면 명령, 아니면 `llmBaseUrl`과 `llmModel`이 있으면 HTTP, 둘 다 없으면 LLM 없이 진행.

### 5. 판정

- verdict는 `safe`, `review`, `risky`, `unknown` 중 하나.
- 결정론적 하한: 우리가 import한 export가 removed면 `risky`. 우리가 import한 export가 changed이거나, OSV 취약점이 to에도 남아 있거나, to가 deprecated면 최소 `review`. LLM 판정이 하한보다 낮으면 하한으로 올리고, 올렸다는 사실을 표시한다.
- LLM이 없으면 하한이 있으면 하한, 없으면 `unknown`.

### 6. 출력

- `md`(기본): PR 댓글용 마크다운. 첫 줄에 `<!-- bumplens -->` 마커.
- `json`: 수집 근거와 LLM 결과 전체. 다른 도구가 이어서 쓸 수 있다.
- Action은 PR 댓글 목록에서 마커가 있는 댓글을 찾아 수정하고, 없으면 새로 단다. 버전 변경이 없으면 댓글을 달지 않는다(기존 댓글이 있으면 "변경 없음"으로 갱신).

댓글 모양:

```text
<!-- bumplens -->
## bumplens 의존성 변경 분석

| 패키지 | 버전 | 구분 | 판정 |
|---|---|---|---|
| axios | 1.7.2 → 1.7.4 | direct, patch | ✅ safe |
| follow-redirects | 1.15.5 → 1.15.6 | transitive (axios), patch | 🟡 review |

<details><summary><b>axios</b> 1.7.2 → 1.7.4: ✅ safe. 헤더 처리 버그 수정 2건, 공개 API 변화 없음</summary>

#### 변경 요약
- ...
#### 알려진 이슈
- 🔒 이번에 수정됨: GHSA-xxxx (high) ...
- ⏭️ 이후 버전: 1.7.5 (to 배포 3일 뒤) ...
- 🐛 upstream 이슈: [#1234 ...](url) ...
#### 우리 코드 영향
- `src/api/client.ts:12` `axios.create(...)`: ...
#### 권장 조치
...
#### 근거
- manifest: engines.node `>=14` → `>=18`
- API: removed 0, changed 1 (`AxiosHeaders.set`, 사용 안 함)
- 사용처 3곳 / diff 발췌 12,345자 (생략 4파일)
</details>

<sub>bumplens, model: xxx, 경고 0</sub>
```

## 인터페이스

### CLI

```text
bumplens analyze --base <ref> [--head <ref>] [--lockfile <path>] [--format md|json] [--out <file>]
bumplens pkg <name> <from> <to> [--format md|json] [--out <file>]

공통 옵션: --cwd <dir> --llm-base-url <url> --llm-model <model> --llm-command <cmd>
          --language <code> --max-packages <n> --no-osv --no-github
환경 변수: BUMPLENS_LLM_API_KEY, BUMPLENS_UPSTREAM_GITHUB_TOKEN
```

비밀값은 명령줄 인자로 받지 않는다(프로세스 목록에 노출되므로).

### GitHub Action 입력

| 입력 | 기본값 | 설명 |
|---|---|---|
| `github-token` | `${{ github.token }}` | PR 댓글용 (GHES면 GHES 토큰) |
| `upstream-github-token` | 빈 값 | api.github.com 조회용. 비어 있고 `GITHUB_API_URL`이 api.github.com이면 `github-token`을 쓴다 |
| `llm-base-url`, `llm-api-key`, `llm-model` | 빈 값 | OpenAI 호환 HTTP |
| `llm-command` | 빈 값 | 명령 실행 방식 |
| `language` | `ko` | 출력 언어 |
| `max-packages` | `20` | 분석 상한 |
| `lockfile` | 자동 감지 | lockfile 경로 |
| `working-directory` | `.` | 실행 위치 |
| `osv`, `upstream-github` | `true` | 조회 on/off |

base ref는 `pull_request` 이벤트의 `pull_request.base.sha`를 쓴다. base 커밋이 체크아웃에 없으면 `git fetch --depth=1 origin <sha>`를 시도한다. README에 `actions/checkout`의 `fetch-depth: 0` 사용 예를 넣는다.

## 저장소 구성

```text
src/
  cli.ts              CLI 진입점 (node:util parseArgs)
  action.ts           Action 진입점 (INPUT_* 환경 변수, PR 댓글)
  analyze.ts          전체 흐름 조립
  types.ts            Bump, Evidence, PackageReport 등 공용 타입
  lockfile/           detect, npm, pnpm, bumps(짝짓기, 정렬)
  registry.ts         npm view, npm pack, tar 추출
  diff/               manifest, files, api
  usage.ts            사용처 수집
  issues/             osv, github
  llm/                http, command, prompt, parse
  report.ts           md, json 렌더링
  exec.ts             자식 프로세스 실행 헬퍼 (테스트에서 대체 가능)
test/                 vitest, fixtures/
action.yml
dist/                 esbuild 번들 (cli.js, action.js)
```

외부 의존성: `typescript@~6.0.3`(7.0은 네이티브 컴파일러라 JS 컴파일러 API가 없다), `yaml`, `semver`. 개발 의존성: `vitest`, `oxlint`, `oxfmt`, `@yceffort/rust-markdownlint`, `esbuild`, `@types/node`, `@types/semver`. 패키지 매니저는 pnpm. 설정은 용찬님 저장소를 따른다: `.oxfmtrc.json`은 number-flow, `.oxlintrc.json`은 coldpath, `.markdownlint-cli2.jsonc`는 rust-markdownlint. Action 번들은 esbuild ESM 출력이고, `typescript` 같은 CJS 의존성이 `require`를 쓸 수 있게 `createRequire` banner를 넣는다. HTTP는 Node 내장 `fetch`, Actions 툴킷과 Octokit은 쓰지 않는다(입력은 환경 변수, 댓글은 REST 호출 2개면 충분).

## 검증

- `pnpm check`: typecheck(`tsc --noEmit`), lint(`oxlint --deny-warnings`), 포맷 검사(`oxfmt --check`), 마크다운 lint(`rust-markdownlint`), test(`vitest run`), 번들 최신 여부(`pnpm build` 후 `git diff --exit-code dist`). CI에서도 같은 명령을 돌린다.
- 단위 테스트는 fixture 기반으로 작성한다. 네트워크와 자식 프로세스는 주입한 함수로 대체한다.
- 실제 npm registry와 GitHub, OSV를 호출하는 테스트는 `BUMPLENS_E2E=1`일 때만 돈다.
- 데모: 실제 공개 패키지 버전 변경이 담긴 임시 git 저장소에 CLI를 돌리고, LLM은 `--llm-command "claude -p"`로 연결한다. HTTP 경로는 로컬 mock 서버로 검증한다.
- 이 작업에서 검증할 수 없는 것: 사내 GHES에서의 실제 Action 실행, 사내 LiteLLM 실제 호출. 결과 보고에 명시한다.

## 진행 방식

- 마일스톤: M1 스캐폴드, lockfile diff, CLI 뼈대. M2 tarball, manifest diff, 파일 diff, API diff. M3 사용처, 알려진 이슈. M4 LLM, 리포트, Action, 번들, 데모.
- 구현 계획서는 마일스톤마다 GitHub 이슈 하나로 만든다. PR은 `Closes #N`으로 이슈를 닫는다.
- 마일스톤마다 브랜치에서 작업하고 `pnpm check` 통과 후 아스트라(Codex CLI) 리뷰를 받아 반영한다. 그다음 PR을 열고 CodeRabbit 리뷰와 CI를 반영한 뒤 merge한다. main에 직접 push하지 않는다.
- 릴리즈는 changesets를 쓰지 않는다. rust-markdownlint와 같은 방식으로, `package.json` 버전을 올리는 PR을 merge하는 것이 곧 릴리즈다. main push 때 workflow가 `v<version>` 태그가 없으면 태그를 만들고 `gh release create --generate-notes`로 릴리즈한 뒤 Action용 `v0`, `v0.1` 같은 major, minor 태그를 옮긴다. npm publish는 하지 않는다.

## 빌더에게 남긴 것

- 파일 diff 우선순위의 세부 정렬과 CJS/ESM 중복 산출물 처리
- 프롬프트 문구와 항목별 예산 배분
- 캐시 정리 시점

## Claude가 정한 것 (용찬님 확인용)

- 이름 `bumplens`, 저장소 github.com/yceffort/bumplens (private)
- 지원 lockfile: pnpm lockfileVersion 9, npm lockfileVersion 2, 3 (용찬님 프로젝트 45개 중 pnpm 31, npm 14, yarn 0 기준)
- registry 접근은 `npm` CLI 호출로 해서 사내 미러와 인증 설정을 그대로 따름
- 파서는 oxc 대신 `typescript` (네이티브 모듈 회피)
- 출력 언어 기본값 `ko`, README도 한국어
- 결정론적 판정 하한과 LLM 응답 검증(URL, 위치)
- 테스트는 vitest, 번들은 esbuild, 패키지 매니저는 pnpm
- pnpm lockfile은 v9만 지원

## 설계 리뷰 반영 (아스트라, 2026-11-26)

아스트라(Codex CLI) 설계 리뷰 30건을 검증해 아래처럼 정했다. 이 절의 결정이 위 본문과 다르면 이 절을 따른다. 번호는 리뷰 항목 번호다.

### 배포와 실행 환경

- 1 (blocker): GHES의 GitHub Connect는 github.com의 공개 Action만 가져온다. 저장소가 private이므로 GHES에서는 이 저장소를 사내 GHES의 저장소로 미러링(태그 포함 push)해서 `uses: <사내 org>/bumplens@v0`로 쓴다. `dist/`가 커밋돼 있어 미러링만으로 동작한다. 공개 전환은 용찬님 결정 사항으로 남긴다. CI 어디서든 `node dist/cli.js`로도 실행할 수 있다.
- 4: 지원하는 PR은 같은 저장소 브랜치에서 온 PR(Renovate, Dependabot, 사람)이다. fork PR은 시크릿과 쓰기 토큰이 없으므로 분석하지 않고 종료 메시지만 남긴다. `pull_request_target`은 쓰지 않는다. Dependabot PR은 workflow의 `permissions: pull-requests: write`와 Dependabot 시크릿에 LLM 키를 넣는 방법을 README에 쓴다.
- 30: Action은 `node24` 런타임이라 runner 2.327.1 이상이 필요하다. README에 명시하고, 사내 실행 확인은 이번 작업에서 검증하지 못한 항목으로 남긴다.
- 17: esbuild ESM 번들에 `createRequire`, `__filename`, `__dirname` banner를 넣는다. API 분석은 `noLib: true`, `types: []`로 돌려 `lib.*.d.ts` 파일이 필요 없게 한다. 검증에 `node_modules` 없는 임시 폴더로 `dist/`만 복사해 API diff까지 실행하는 smoke test를 넣는다.

### 신뢰 경계

- 5: `npm view`, `npm pack`은 매 실행마다 만든 비어 있는 임시 폴더를 cwd로 실행한다. 그래서 PR이 바꾼 프로젝트 `.npmrc`는 읽지 않고, 러너의 사용자 설정과 환경 변수(`npm_config_registry` 등)만 따른다. Action 입력 `npm-registry`가 있으면 `npm_config_registry`로 넘긴다. tarball 호스트 제한은 npm CLI로 강제하지 않으며, 필요하면 러너 네트워크 정책으로 막으라고 README에 쓴다.
- 6: 명령 실행 방식은 비어 있는 임시 폴더를 cwd로 실행한다. 환경 변수는 인증 때문에 그대로 넘긴다. bumplens가 에이전트 CLI의 도구 사용을 막을 수는 없으므로, README 예시는 `claude -p --tools "" --strict-mcp-config`처럼 도구를 끈 형태로 쓰고 그 한계를 명시한다.
- 7: 공유 캐시를 쓰지 않는다. 실행마다 `fs.mkdtemp`로 만든 폴더에 추출하고 끝나면 지운다. 추출 전에 `npm pack --json`의 `unpackedSize`가 300MB를 넘으면 tarball 분석을 건너뛰고 상태를 `failed`로 둔다. 파일을 읽을 때 `lstat`으로 심볼릭 링크는 건너뛴다.

### 버전 변경 추출

- 8: direct 변경은 importer 단위 연결(`importer → 이름 → 버전`)을 base와 head에서 비교해 정확히 짝짓는다(`pairing: 'exact'`). 그 다음 남은 버전 집합 차이로 transitive 변경을 짝짓고 `pairing: 'heuristic'`으로 표시한다. direct 변경으로 이미 설명된 from, to 버전은 집합 차이 짝짓기에서 뺀다.
- 9: pnpm은 `snapshots`의 연결을, npm은 설치 경로의 Node 해석 순서를 쓴다. npm alias(`string-width-cjs` 같은 설치 이름)는 `Bump.name`(실제 패키지명, registry와 OSV 조회용)과 `Bump.importNames`(코드에서 쓰는 이름)로 따로 보존한다.
- 10: pnpm lockfile은 `yaml.parseAllDocuments`로 읽고 마지막 문서를 쓴다(용찬님 프로젝트 8개가 2문서 형식).
- 11: registry가 아닌 출처(git, file, link, registry 밖 tarball URL)는 분석하지 않고 표에 "지원하지 않는 출처"로 남긴다. pnpm의 `patchedDependencies` 적용 여부는 이번 범위에서 다루지 않고 한계로 README에 쓴다.
- 13: direct 변경마다 바뀐 importer 경로(pnpm `importers` 키, npm workspace 경로)를 기록한다. 사용처는 그 importer 폴더 안의 파일만 본다. 루트 importer(`.`)는 다른 importer 폴더를 제외한 나머지를 본다. transitive 변경은 우리 코드의 직접 사용으로 연결하지 않고 dependents만 보여주며, 사용처 기반 판정 하한을 적용하지 않는다.
- 12: 분석 대상 head는 체크아웃된 `HEAD` 하나로 고정한다. `--head`가 `HEAD`와 다른 커밋이면 에러로 종료한다. Action은 체크아웃된 커밋(기본값인 PR merge 커밋)과 `pull_request.base.sha`를 비교한다. base 커밋이 없으면 `git fetch --depth=1 origin <sha>`를 시도한다.

### API diff와 사용처

- 14: 타입 entry는 moduleResolution `NodeNext`로 `resolutionMode` ESM과 CJS 두 번 해석한다. 두 entry가 같으면 한 번만 비교하고, 다르면 둘 다 비교해 `condition: 'import' | 'require'`를 붙인다. 버전마다 별도 임시 폴더에 `node_modules/<name>` 심볼릭 링크를 만들어 해석한다. 결과 상태는 `bundled`(타입 있음), `none`(두 버전 모두 타입 없음), `entry-removed`(from에는 있고 to에는 없음)로 나눈다.
- 15: 선언 비교 텍스트는 `ts.createPrinter({removeComments: true})` 출력을 그대로 쓴다(정규식 공백 정규화를 하지 않으므로 문자열 리터럴이 보존된다). 각 export의 선언이 참조하는 패키지 내부 타입 선언(export되지 않은 것 포함)을 깊이 3, 최대 50개까지 따라가 함께 비교한다. 참조 타입만 바뀐 경우 `changed`에 `via: ['Options']`를 붙인다. class와 interface는 멤버 단위 변경도 기록한다.
- 16: 사용처 수집은 namespace import, default import, `require()` 결과 바인딩에서 정적으로 보이는 멤버 접근(`p.foo`)과 구조분해(`const {foo} = require('pkg')`)를 `members`로 기록한다. "사용 중인 이름" = named import 이름 ∪ 그 멤버 이름. 30곳 상한은 표시와 LLM 발췌에만 적용하고, 판정은 전체 사용처로 한다.
- 28: 사용처가 없거나(`pkg` 모드 포함) git 저장소가 아니면 패키지 루트 specifier(패키지명) 하나만 비교한다. 사용처 상태는 `none`(찾았지만 없음)과 `disabled`(git 저장소 아님)를 구분한다.

### 알려진 이슈

- 18: OSV 결과를 `fromOnly`(이번 변경으로 벗어남), `both`(여전히 남음), `toOnly`(이번 변경으로 새로 생김)로 나눈다. 판정 하한: `toOnly`가 있으면 `risky`, `both`가 있으면 `review`. "수정됨" 대신 "벗어남"이라고 쓴다(다운그레이드도 포함하기 위해). `querybatch`의 `next_page_token`을 끝까지 따라간다(26). 심각도는 `database_specific.severity`가 있으면 그 값, 없으면 `severity[].score` 원문을 보여준다(26).
- 19: `repository`는 `npm view <name>@<to> --json`에서 읽는다. from 버전의 repository와 다르면 근거에 표시한다.
- 20: releases tag를 npm 버전에 대조하고, 대조 안 되는 tag는 버린다. prerelease는 from이나 to가 prerelease일 때만 포함한다. "이후 수정"은 to보다 높은 같은 major의 정식 버전이다. from이나 to의 release가 조회 범위에 없으면 상태를 `partial`로 둔다. 다운그레이드는 `(to, from]` 노트를 "되돌려지는 변경"으로 보여준다.
- 21: 이슈 검색에서 생성일 필터를 뺀다(`repo:<o>/<r> is:issue "<to>"`). 결과는 "관련 후보"로 표시하고, 그 버전의 결함으로 확정된 것처럼 쓰지 않는다.
- 22: 같은 저장소에 대한 releases 조회는 한 번만 한다. 403, 429는 `failed`, `incomplete_results: true`는 `partial`로 둔다. 어느 쪽도 "알려진 이슈 없음"으로 보이지 않게 한다.

### 판정, LLM, 출력

- 3: 근거마다 상태 `ok`, `partial`, `failed`, `disabled`를 둔다. tarball diff, API diff, 사용처 중 하나라도 `failed`면 `safe`를 줄 수 없고(상한 `review`), 이미 정해진 위험 하한은 유지한다. 댓글에 근거별 상태를 보여준다.
- 23: LLM 응답은 런타임에 스키마(필드 타입, verdict enum, 문자열 길이 상한 500자, 배열 상한 10개)를 검증한다. 근거 항목마다 ID(`I1` 이슈, `V1` 취약점, `R1` release, `U1` 사용처, `A1` API 변경)를 붙여 LLM에 넘기고, LLM은 URL이나 위치 대신 ID를 돌려준다. 링크와 위치는 bumplens가 ID로 만든다. 모르는 ID는 버린다. LLM 자유 텍스트는 HTML 특수문자와 `@` 멘션을 무력화해 넣고, 댓글에서 "수집된 사실"과 "LLM 해석"을 다른 절로 나눈다.
- 24: 댓글은 전체 페이지를 읽어 마커가 있고 작성자 타입이 `Bot`인 댓글만 갱신한다. README 예시 workflow에 PR 번호 기준 `concurrency`(cancel-in-progress)를 넣는다. 게시 직전에 PR의 현재 head SHA가 이벤트의 head SHA와 다르면 게시하지 않는다.
- 25: 댓글 전체 예산은 60,000자(GitHub 댓글 한도 65,536자보다 작게)다. 요약 표와 근거 상태는 항상 넣고, 패키지 상세는 판정이 나쁜 순서로 넣다가 예산을 넘으면 생략 수를 표시한다. 전체 결과 JSON은 `$RUNNER_TEMP/bumplens-report.json`에 쓰고 Action 출력 `report-path`로 알린다. 사내 GHES의 실제 한도는 확인하지 못했다.
- 27: `git diff --no-index`는 종료 코드 0과 1을 정상으로 보고, `--numstat -z`로 파싱하며 바이너리(`-`)를 처리한다.
- 29: 지원 lockfile 표기를 lockfileVersion 기준으로 통일했다.

### CodeRabbit 리뷰 반영 (PR #1)

- transitive 짝짓기는 부모 연결 비교로 한다(재리뷰 반영). 먼저 base와 head에 똑같이 있는 부모 인스턴스(`name@version`)끼리, 그다음 자기 버전이 바뀐 부모끼리 이름 기준으로 자식 버전을 비교해 `x@1 → x@2` 전환을 찾는다. 두 버전이 lockfile에 이미 함께 있던 경우도 잡힌다. 부모 연결로 설명되지 않은 버전은, 부모가 반대편에도 남아 있는 버전끼리만 가장 가까운 버전으로 짝짓는다. 새 부모만 쓰는 버전은 `added`, 부모와 함께 사라진 버전은 `removed`로 둔다. 부모 인스턴스가 이미 있던 다른 버전으로 합쳐진 경우(`p@1`이 사라지고 기존 `p@2`만 남음)는 자식의 전환으로 보지 않는다. 트리에 새 코드가 들어오지 않고, 실제 변경인 `p`의 bump가 따로 분석되기 때문이다. npm은 설치된 peerDependencies도 부모 연결에 넣는다.
- importer 사이에서 위치만 옮겨진 direct 의존성(같은 버전이 base에 있던 추가, head에 남아 있는 제거)은 버전 변경이 아니므로 제외한다. 용찬님 blog 저장소의 workspace 이동 커밋에서 이 노이즈 16건을 확인했다.
- 우리가 쓰는 specifier의 타입 entry가 `entry-removed`면 판정 하한 `review`.
- default import(`import f from 'pkg'`)와 `require('pkg')` 결과를 직접 호출하는 경우는 사용 이름에 `default`를 넣는다. 그래서 default export가 removed면 `risky` 하한이 적용된다.
- OSV 조회가 `failed`면 `safe`를 줄 수 없다(상한 `review`). 사용자가 끈 `disabled`는 제한하지 않고 상태만 보여준다.
- 요약 표는 최대 100행이고, 넘으면 생략한 행 수와 `report-path`를 표시한다.
