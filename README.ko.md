# bumplens

[English](README.md)

bumplens는 npm 의존성 버전을 바꾸는 PR을 검토하는 도구입니다. 바뀐 패키지마다 배포된 두 버전의 tarball을 비교하고, 그 버전 범위에 알려진 이슈를 모으고, 우리 코드가 그 패키지를 어디서 쓰는지 찾은 뒤, PR에 판정(안전, 검토 필요, 위험)을 담은 댓글 하나를 남깁니다.

보안 권고가 나왔을 때 패치 버전을 바로 merge해도 되는지 빨리 판단하려고 만들었습니다. 목표 버전은 고르지 않습니다. 그건 Renovate, Dependabot, 사람이 정합니다.

예시 리포트는 [axios 1.16.0 → 1.21.1(최신)](docs/examples/axios.ko.md)(취약점 20건이 해소되는 업그레이드에서 바뀐 동작, 바뀐 export를 두 파일이 쓰는 import 관계도, 아래 예제와 같음)과 [fastify 5.12.4 → 5.12.8(최신)](docs/examples/fastify.ko.md)(최근 취약점 두 건이 있는 버전에서 최신으로 올릴 때, 보안 수정과 함께 들어오는 동작 변경)을 참고하세요. LLM 없이 규칙만으로 나오는 리포트는 React2Shell(CVE-2025-55182)에 해당하는 버전에서 최신으로 올리는 두 PR에서 볼 수 있습니다: [react-server-dom-webpack 19.2.0 → 19.3.1(최신)](docs/examples/react-server-dom-webpack.ko.md)(취약점 8건이 해소되고 repository 변경이 잡히는 경우)과 [next 15.5.6 → 16.4.6(최신)](docs/examples/next.ko.md)(취약점 38건이 해소되는 major 업그레이드에서 우리 코드가 쓰는 export의 선언 변경).

## 사용 방법

1. **PR에서 쓰기 (GitHub Action).** [GitHub Action](#github-action) 절의 workflow를 `.github/workflows/bumplens.yml`로 추가하고 LLM을 연결합니다([LLM 연동](#llm-연동) 참고). OpenAI 호환 엔드포인트라면 `llm-base-url`, `llm-model`과 키를 담은 `llm-api-key` secret을, 명령 실행이라면 `llm-command`를 줍니다. 그러면 같은 저장소에서 올린 PR 중 `pnpm-lock.yaml`이나 `package-lock.json`의 의존성을 바꾸는 PR마다 댓글이 하나 달리고, push할 때마다 그 댓글이 갱신됩니다. 한번 달린 댓글은 변경을 되돌린 뒤에도 갱신됩니다. fork에서 온 PR은 secret을 받지 못해 건너뛰고, 의존성을 한 번도 바꾸지 않은 PR에는 댓글이 달리지 않습니다.
2. **댓글 읽기.** 표에는 패키지마다 판정과 주요 변경 한 줄이 있고(패키지가 하나면 표 대신 요약 상자의 한 줄), 그 아래 펼쳐 둔 "무엇이 바뀌었나" 목록에 변경이 깨질 수 있는 변경, 동작 변경, 새 기능, 버그 수정, 내부 변경으로 묶여 있습니다(댓글이 길이 한도에 걸리면 패키지마다 5개까지). 패키지별 접힌 상세에는 변경마다 이전 동작, 이후 동작, 적용 조건, 근거가 있고, 그다음 우리 코드에서 확인할 것이 있습니다. [댓글 읽는 법](#댓글-읽는-법)을 참고하세요.
3. **내 컴퓨터에서 쓰기 (CLI).** 이 저장소를 내 프로젝트 옆 폴더에 clone합니다(아래 명령은 `../bumplens`로 가정합니다). `dist/`가 커밋되어 있어 따로 설치할 것은 없습니다. 내 프로젝트에서 base 브랜치와 lockfile을 비교하거나, lockfile 없이 패키지 하나를 볼 수 있습니다.

   ```sh
   node ../bumplens/dist/cli.js analyze --base origin/main \
     --llm-command "claude -p --tools '' --strict-mcp-config"
   node ../bumplens/dist/cli.js pkg axios 1.16.0 1.21.1
   ```

   전체 옵션은 [CLI](#cli) 절에 있습니다. LLM이 없어도 결정론적 판정과 수집한 변경(CHANGELOG 항목, 릴리즈 노트, 바뀐 파일)은 보여 줍니다.

<!-- example:start -->

## 예시: axios 1.16.0 → 1.21.1

pnpm 12 저장소(`"type": "module"`)에서 axios를 1.16.0에서 1.21.1로 올린 PR에 bumplens가 남기는 댓글입니다. `src/client.ts`와 `src/retry.ts` 두 파일이 axios를 쓰고, 실제 npm registry, OSV, GitHub를 조회했으며 LLM은 `claude -p --tools "" --strict-mcp-config`를 썼습니다. CLI로 실행해 사용처는 경로로만 나오고, GitHub Action에서는 분석한 커밋의 해당 줄 링크가 됩니다. 분석한 패키지가 하나라 표는 없고, 요약 상자의 한 줄이 그 내용을 말합니다. 패키지 상세는 댓글에서처럼 접혀 있습니다.

<!-- markdownlint-disable MD024 MD033 -->

### bumplens 의존성 변경 분석

> [!WARNING]
> **사람이 검토할 항목이 있는 변경이 있습니다.** 분석 1개. 분석하지 않은 변경 4개.
>
> - `axios` 1.16.0 → 1.21.1 (직접, minor), 🟡 검토 필요: 사용 중인 `AxiosError` 선언 변경 외 3건 (결정론적 규칙). 보안 변화: 해소 20, 신규 0, 남음 0. 주요 변경: 헤더 기본값은 plain object 만 인식, `cause` non-enumerable, 프록시 터널에 `httpsAgent` TLS 적용.
>
> 판정 방식과 용어는 맨 아래 "이 리포트 읽는 법"에 있습니다.

분석하지 않은 변경 4개:

- `axios` 1.16.0 → 1.21.1 업그레이드로 새로 들어옴: `https-proxy-agent` 5.0.1, 그 하위 `agent-base` 6.0.2, `debug` 4.4.3, `ms` 2.1.3

#### `axios` 1.16.0 → 1.21.1

**판단**: 🟡 검토 필요. 실패 요청으로 오류 로그와 `cause` 메시지를 비교하고 타입체크가 통과하면 그대로 머지해도 됩니다. 프록시 환경변수를 쓰는 배포라면 스테이징 요청 확인이 먼저입니다.

##### 올리기 전에 확인할 것

1. **실패 요청으로 `JSON.stringify(error)` 로그와 `cause` 메시지 확인**: `src/client.ts:10` 은 `AxiosError` 를 `JSON.stringify` 로 기록하고 `src/client.ts:11` 은 `error.cause?.message` 를 오류 메시지에 넣습니다. `cause` 가 non-enumerable 이 되고(v1.18.1) `stack` 에 `Caused by:` 가 붙어(CHANGELOG.md 1.21.0) 로그 내용과 크기가 달라질 수 있습니다. 연결 거부 같은 네트워크 실패를 일으켜 1.16.0 과 1.21.1 에서 `src/client.ts:10` 출력과 `src/client.ts:11` 메시지를 비교해 주십시오. 근거: `src/client.ts:10`, `src/client.ts:11`, [v1.18.1](https://github.com/axios/axios/releases/tag/v1.18.1), CHANGELOG.md 1.21.0
2. **타입체크로 `AxiosError`, `isCancel` 사용부 컴파일 확인**: `src/client.ts:9`, `src/retry.ts:9` 의 `error instanceof AxiosError` 뒤 `error.response.status` 접근과 `src/retry.ts:8` 의 `isCancel(error)` 좁히기가 새 제네릭 `P` 가 들어간 선언(AxiosError, isCancel)을 거칩니다. 기본값이 있어 깨진다는 근거는 없지만 간접 타입 변경이 증거에 다 나오지 않았습니다. 프로젝트의 타입체크 명령(예: `tsc --noEmit`)을 실행해 오류가 없는지 확인해 주십시오. 근거: `src/client.ts:9`, `src/retry.ts:8`, `src/retry.ts:9`, `axios: AxiosError changed`, `axios: isCancel changed`
3. **배포 환경의 프록시 환경변수와 `NO_PROXY` 값 확인**: `src/client.ts:3` 의 `api` 는 HTTPS `baseURL` 로 요청을 보냅니다(`src/client.ts:7`). Node 에서 프록시 환경변수를 쓰는 배포라면 `NO_PROXY` 매칭 변경(lib/helpers/shouldBypassProxy.js, GHSA-44g4-m2mj-wpvx), CONNECT 터널의 TLS 옵션 적용(CHANGELOG.md 1.21.0), 새 의존성 `https-proxy-agent`(dependencies.https-proxy-agent) 때문에 요청 경로나 인증서 검증 결과가 달라질 수 있습니다. 배포 설정에서 프록시 변수와 `NO_PROXY` 값을 읽고, 설정돼 있으면 스테이징에서 `src/client.ts:7` 요청을 보내 확인해 주십시오. 프록시를 쓰지 않으면 해당 없습니다. 근거: `src/client.ts:3`, `src/client.ts:7`, `lib/helpers/shouldBypassProxy.js:1-15` (일부만 봄), CHANGELOG.md 1.21.0, `package.json dependencies.https-proxy-agent`, [GHSA-44g4-m2mj-wpvx](https://osv.dev/vulnerability/GHSA-44g4-m2mj-wpvx)

##### 무엇이 바뀌었나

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

#### 변경 상세 (1.16.0 → 1.21.1)

##### ⚠️ 깨질 수 있는 변경

- **헤더 기본값: plain object, null-prototype map, `AxiosHeaders` 만 인식**: 1.21.0 부터 `headers` 에서 공통 또는 메서드별 기본값으로 취급하는 대상이 plain object, null-prototype map, 호환되는 `AxiosHeaders` 인스턴스로 좁아졌습니다. 이전에는 커스텀 클래스 인스턴스도 기본값으로 쓸 수 있었고, 노트에 따르면 `Link` 같은 이름의 실제 헤더는 보존되지 않았습니다. 이제 그런 리터럴 헤더는 그대로 남고, 커스텀 클래스 인스턴스는 plain map 으로 바꿔야 합니다. `defaults.headers` 의 메서드 키도 lib/core/methodList.js 목록 기준으로 `options`, `purge`, `link`, `unlink` 까지 늘었습니다. _(동작 변경, 보이는 사용처에는 해당 없음)_ 근거: CHANGELOG.md 1.21.0, [v1.21.0](https://github.com/axios/axios/releases/tag/v1.21.0), `lib/defaults/index.js:172-176` (일부만 봄), `lib/core/methodList.js:1-17`, `src/client.ts:3`, `src/client.ts:7`
- **`AxiosError#cause`: enumerable 에서 non-enumerable 로 변경**: 1.18.1 릴리즈 노트에 따르면 `AxiosError` 의 `cause` 가 non-enumerable 로 바뀌었습니다. 이전에는 `Object.keys(error)`, 스프레드처럼 속성을 열거하는 코드와 직렬화에 `cause` 가 포함됐고 이제는 빠집니다. `error.cause` 를 직접 읽는 코드는 이 변경만으로는 달라지지 않습니다. 노트가 `to prevent circular` 에서 잘려 있고 diff 발췌에도 해당 부분이 없어, `JSON.stringify(error)` 결과가 바뀌는지는 확인하지 못했습니다. _(버그 수정, 릴리즈 노트 기준)_ 근거: [v1.18.1](https://github.com/axios/axios/releases/tag/v1.18.1), `src/client.ts:10`, `src/client.ts:11`
- **Node 프록시: `NO_PROXY` 매칭 수정, CONNECT 터널에 origin TLS 옵션 적용**: Node `http` 어댑터로 프록시를 거칠 때 적용됩니다. `NO_PROXY` 판정 코드에 끝의 `.` 제거, `domainToASCII`, 루프백 호스트 집합의 `0.0.0.0` 이 추가됐고, 이전에 무시되던 CIDR 형식 항목 문제(GHSA-44g4-m2mj-wpvx)가 이 범위에서 해소됩니다. HTTPS CONNECT 터널은 이제 명시한 `httpsAgent`, 없으면 `https.globalAgent` 의 TLS 옵션(커스텀 CA 등)을 origin 연결에 적용합니다. `https-proxy-agent` `^5.0.1` 이 의존성으로 추가됐습니다. 프록시를 타던 요청이 직접 연결로 바뀌거나 TLS 검증 결과가 달라질 수 있습니다. _(버그 수정)_ 근거: `lib/helpers/shouldBypassProxy.js:1-15` (일부만 봄), [v1.19.0](https://github.com/axios/axios/releases/tag/v1.19.0), CHANGELOG.md 1.21.0, `package.json dependencies.https-proxy-agent`, [GHSA-44g4-m2mj-wpvx](https://osv.dev/vulnerability/GHSA-44g4-m2mj-wpvx)
- **`formDataToJSON`: 중첩 100단계 초과 시 `ERR_FORM_DATA_DEPTH_EXCEEDED`**: 이전에는 `formDataToJSON` 이 중첩 깊이 제한 없이 재귀했습니다(GHSA-42h9-826w-cgv3). 이제 깊이가 `100`(`DEFAULT_FORM_DATA_MAX_DEPTH`)을 넘으면 `AxiosError` 를 `ERR_FORM_DATA_DEPTH_EXCEEDED` 코드로 던지는 검사가 추가됐습니다. FormData 를 객체로 변환하는 경로에 적용되며, 검사 호출 지점은 잘린 hunk 에 있어 정확한 조건은 확인하지 못했습니다. 별도로 1.21.0 노트는 sparse 배열이나 인덱스가 아닌 숫자 키의 폼 필드가 keyed 형태로 직렬화된다고 적고 있습니다(문장이 잘려 있습니다). `form-data` 하한도 `^4.0.6` 으로 올랐습니다. _(동작 변경, 보이는 사용처에는 해당 없음)_ 근거: `lib/helpers/formDataToJSON.js:2-18` (일부만 봄), `lib/helpers/toFormData.js:5-13` (일부만 봄), CHANGELOG.md 1.21.0, `package.json dependencies.form-data`, [GHSA-42h9-826w-cgv3](https://osv.dev/vulnerability/GHSA-42h9-826w-cgv3), `src/client.ts:3`, `src/client.ts:7`
- **`baseURL` 결합: 끝의 `/` 가 3개 이상이어도 모두 제거**: 이전에는 `baseURL` 과 상대 경로를 합칠 때 `baseURL` 끝의 `/` 를 최대 2개까지만 제거했고, 이제는 개수와 무관하게 모두 제거합니다. 끝에 `/` 가 3개 이상인 `baseURL` 에서만 결과 URL 이 달라집니다(끝이 `///` 면 이전에는 경로 앞에 `//` 가 남았습니다). 같은 범위에서 `buildFullPath` 에 `http:` 또는 `https:` 뒤에 `//` 가 없는 형태를 가리는 패턴과 `AxiosError` import 가 추가됐지만, 잘린 발췌라 그 URL 을 어떻게 처리하는지는 확인하지 못했습니다. `follow-redirects` 하한은 `^1.16.2` 로 올랐고 1.21.1 노트는 공개된 CVE 수정 때문이라고 적습니다. _(버그 수정)_ 근거: `lib/helpers/combineURLs.js:10-23`, `lib/core/buildFullPath.js:1-10` (일부만 봄), [v1.18.0](https://github.com/axios/axios/releases/tag/v1.18.0), `package.json dependencies.follow-redirects`, [v1.21.1](https://github.com/axios/axios/releases/tag/v1.21.1), `src/client.ts:3`, `src/client.ts:7`

##### 동작 변경

- **`params` 순환 참조: `ERR_BAD_OPTION_VALUE` 로 reject**: 1.21.0 부터 `params` 에 순환 참조(plain object 와 배열 기준)가 있으면 요청이 `ERR_BAD_OPTION_VALUE` 로 reject 됩니다. 검사 함수 `assertParamsAcyclic` 이 새로 생겼고 `mergeConfig` 가 이를 가져옵니다. 이전 버전에서 순환 `params` 가 다른 오류로 실패했는지 통과했는지는 증거에 없습니다. 커스텀 `paramsSerializer` 로 순환 구조를 처리하던 코드에서도 reject 되는지는 잘린 발췌로는 확인하지 못했습니다. _(보이는 사용처에는 해당 없음)_ 근거: CHANGELOG.md 1.21.0, `lib/core/assertParamsAcyclic.js:1-16` (일부만 봄), `lib/core/mergeConfig.js:3-12` (일부만 봄), `src/client.ts:3`, `src/client.ts:7`

##### 새 기능

- **`response.duration`: 어댑터 실행 시간(ms) 필드 추가**: 1.21.0 부터 응답 객체에 `duration`(밀리초)이 추가되고, `error.response` 가 있으면 거기에도 붙습니다. 어댑터 실행 시간만 재며 인터셉터와 transform 은 제외하고, 스트림 응답은 스트림을 쓸 수 있게 된 시점에 측정을 멈춥니다. 노트에 따르면 이미 있던 `duration` 값은 axios 가 덮어씁니다(문장이 잘려 누가 넣은 값인지는 확인하지 못했습니다). 1.21.1 은 시계를 `performance.now()` 우선, 없으면 `Date.now()` 로 정해 Next.js prerender 실패를 고쳤습니다. 근거: CHANGELOG.md 1.21.0, `lib/core/dispatchRequest.js:26-35` (일부만 봄), [v1.21.1](https://github.com/axios/axios/releases/tag/v1.21.1), `src/client.ts:7`
- **`transitional`: 플래그 3개 추가(zstd 광고, `validateStatus`, Basic 인증)**: `transitional` 기본값에 `advertiseZstdAcceptEncoding: false`, `validateStatusUndefinedResolves: true`, `encodeBasicAuthUsername: false` 가 추가됐습니다. 노트에 따르면 1.17.0 은 Node `http` 어댑터에 zstd 압축 해제를, 1.18.0 은 `validateStatus` 설정 의미 개선을, 1.21.0 은 XHR 과 Fetch 에서 유니코드 사용자명을 위한 opt-in `encodeBasicAuthUsername` 을 넣었습니다. `encodeBasicAuthUsername` 은 기본 `false` 로 기존 인증 동작을 유지한다고 명시돼 있습니다. 나머지 둘은 노트가 잘려 있어 플래그를 넘기지 않을 때의 세부 동작은 확인하지 못했습니다. _(보이는 사용처에는 해당 없음)_ 근거: `lib/defaults/transitional.js:6-11`, `lib/adapters/http.js:48-58` (일부만 봄), [v1.17.0](https://github.com/axios/axios/releases/tag/v1.17.0), [v1.18.0](https://github.com/axios/axios/releases/tag/v1.18.0), CHANGELOG.md 1.21.0, `src/client.ts:3`, `src/client.ts:7`
- **타입: `AxiosError`, `isCancel` 등에 제네릭 `P` 추가(기본값 `any`)**: 타입 선언의 변경입니다. `AxiosError<T, D>` 가 `AxiosError<T, D, P = any>` 가 되어 `config` 는 `InternalAxiosRequestConfig<D, P>`, `response` 는 `AxiosResponse<T, D, {}, P>` 로 바뀌었고, `isCancel` 은 `value is CanceledError<T>` 대신 `value is CanceledError<T, D, P>` 로 좁힙니다. ESM 과 CommonJS 선언 모두 해당합니다. 새 매개변수에 기본값이 있어 기존 타입 인자 표기가 깨진다는 근거는 없으나, `AxiosResponse` 등 간접 타입의 전체 변경은 증거에 다 나오지 않았습니다. 응답 기본값 마커 타입도 공개돼 `TS2527` 이 해소된다고 노트가 적습니다. _(우리 코드가 쓰는 API, 우리 코드 해당: `src/client.ts:9`)_ 근거: `axios: AxiosError changed`, `axios: isCancel changed`, `axios: default changed`, CHANGELOG.md 1.21.0, `src/client.ts:9`, `src/retry.ts:8`, `src/retry.ts:9`
- **`HttpStatusCode`: `ContentTooLarge` 추가, `PayloadTooLarge` deprecated**: 1.20.0 부터 RFC 9110 이름의 상태 코드 별칭이 추가됐습니다. diff 로 확인한 것은 `ContentTooLarge: 413` 추가와 `PayloadTooLarge` 의 `@deprecated` 표시이며, 기존 이름은 값 `413` 그대로 남아 있습니다. 릴리즈 노트는 이 항목을 Breaking Changes &amp; Deprecations 로 분류하지만 문장이 잘려 있고 hunk 4개 중 1개만 보여, 다른 별칭이나 숫자에서 이름으로의 역방향 조회 결과가 바뀌는지는 확인하지 못했습니다. _(보이는 사용처에는 해당 없음)_ 근거: [v1.20.0](https://github.com/axios/axios/releases/tag/v1.20.0), `lib/helpers/HttpStatusCode.js:36-44` (일부만 봄), `src/client.ts:1`, `src/retry.ts:1`

##### 버그 수정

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

#### 규칙으로 찾은 확인 항목

- 쓰는 export 4개의 타입 선언이 바뀌었습니다. 타입 검사를 실행하고, 바뀐 부분을 쓰는 코드의 동작을 확인하세요.
  - `AxiosError` 선언이 바뀌었습니다 (import): `…class AxiosError<T = unknown, D = any> extends Error` → `…class AxiosError<T = unknown, D = any, P = any> extends Error`, `config` 변경 (`config?: InternalAxiosRequestConfig<D>;` → `config?: InternalAxiosRequestConfig<D, P>;`), `constructor` 변경 (`…config?: InternalAxiosRequestConfig<D>, request?: any, response?: AxiosResponse<T, D>);` → `…config?: InternalAxiosRequestConfig<D, P>, request?: any, response?: AxiosResponse<T, D, {}, P>);`), `from` 변경 (`static from<T = unknown, D = any>(error: Error | unknown, code?: string, config?: InternalAxiosRequ…` → `static from<T = unknown, D = any, P = any>(error: Error | unknown, code?: string, config?: Internal…`), 외 1건. 쓰는 곳: `src/client.ts:1`, `src/retry.ts:1`.
  - `isCancel` 선언이 바뀌었습니다 (import): `export function isCancel<T = any>(value: any): value is CanceledError<T>;` → `export function isCancel<T = any, D = any, P = any>(value: any): value is CanceledError<T, D, P>;`. 쓰는 곳: `src/retry.ts:1`.
  - `create` 선언은 같고 참조하는 타입(Axios, AxiosDefaults, AxiosHeaderParameters 외 24건)이 바뀌었습니다 (import): `Axios` (`…request<T = any, R = AxiosResponse<T>, D = any>(config: AxiosRequestConfig<D>): Promise<R>; get<T =…` → `…request<T = any, R = AxiosResponseDefault, D = any, P = any>(config: AxiosRequestConfig<D, P>): Pro…`), `AxiosDefaults` (`export interface AxiosDefaults<D = any> extends Omit<AxiosRequestConfig<D>, 'headers'> { headers: H…` → `export interface AxiosDefaults<D = any, P = any> extends Omit<AxiosRequestConfig<D, P>, 'headers'> …`), `AxiosHeaders` (`…rewrite?: boolean): AxiosHeaders; get(headerName: string, parser: RegExp): RegExpExecArray | null; …` → `…rewrite?: boolean): AxiosHeaders; set(headers?: Iterable<[ string, AxiosHeaderValue ]>, rewrite?: b…`). 쓰는 곳: `src/client.ts:1`.
  - `default` 선언은 같고 참조하는 타입(Axios, AxiosDefaults, AxiosError 외 25건)이 바뀌었습니다 (import): `Axios` (`…request<T = any, R = AxiosResponse<T>, D = any>(config: AxiosRequestConfig<D>): Promise<R>; get<T =…` → `…request<T = any, R = AxiosResponseDefault, D = any, P = any>(config: AxiosRequestConfig<D, P>): Pro…`), `AxiosDefaults` (`export interface AxiosDefaults<D = any> extends Omit<AxiosRequestConfig<D>, 'headers'> { headers: H…` → `export interface AxiosDefaults<D = any, P = any> extends Omit<AxiosRequestConfig<D, P>, 'headers'> …`), `AxiosError` (`…class AxiosError<T = unknown, D = any> extends Error { constructor(message?: string, code?: string,…` → `…class AxiosError<T = unknown, D = any, P = any> extends Error { constructor(message?: string, code?…`). 쓰는 곳: `src/client.ts:1`.
- 파일 확장자와 `package.json`의 `type`으로 보면 우리 파일은 모두 이 패키지를 import 조건으로 읽습니다. 같은 export의 require 조건 변경 2건은 "수집된 사실"에만 적었습니다.

#### 바뀐 선언과 import 관계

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

#### 판정 근거

- 사용 중인 `AxiosError` 선언 변경
- 사용 중인 `create` 선언 변경
- 사용 중인 `default` 선언 변경
- 사용 중인 `isCancel` 선언 변경

#### 수집된 사실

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

#### LLM 해석

##### 알려진 이슈

- [#​11493 Fetch adapter sends credentials: 'omit' for withCredentials: false, dropping same-origin cookies](https://github.com/axios/axios/issues/11493): 확인되지 않은 후보입니다. Fetch 어댑터에서 `withCredentials: false` 일 때 same-origin 쿠키가 빠진다는 제보이며 본문이 비어 재현 조건은 확인하지 못했습니다. 스캔된 호출(`src/client.ts:3`, `src/client.ts:7`)은 `withCredentials` 를 넘기지 않습니다.
- [#​11505 Fetch adapter times out after 1 ms when timeout exceeds 2^31-1 ms](https://github.com/axios/axios/issues/11505): 확인되지 않은 후보입니다. Fetch 어댑터에서 `timeout` 이 2^31-1 ms 를 넘으면 1 ms 뒤 타임아웃된다는 제보입니다. 스캔된 호출(`src/client.ts:3`, `src/client.ts:7`)은 `timeout` 을 넘기지 않습니다.

##### 우리 코드 영향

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

<!-- markdownlint-enable MD024 MD033 -->

<!-- example:end -->

## 판정 방식

사실은 코드로 먼저 모으고, LLM은 그 사실을 해석하는 데만 씁니다.

1. **버전 변경**: base 커밋과 `HEAD`의 `pnpm-lock.yaml`(lockfileVersion 9. pnpm 9부터 12까지가 쓰는 형식이고, pnpm 12가 앞에 붙이는 패키지 매니저 문서는 건너뜁니다)이나 `package-lock.json`(lockfileVersion 2, 3)을 읽습니다. direct 변경은 importer 단위로, transitive 변경은 lockfile의 부모 연결로 짝짓습니다.
2. **무엇이 바뀌었나**: 두 버전을 `npm pack`으로 받아 `package.json`(dependencies, peer, engines, exports, 설치 스크립트), 바뀐 파일, 공개 타입(`import`와 `require` 조건별 `.d.ts`, class와 interface 멤버, export가 참조하는 내부 타입까지)을 비교합니다. 바뀐 파일은 코드, 번들, 타입, 문서, 테스트로 나누고, 코드 diff를 먼저 여러 파일에 고르게 hunk 단위로 담습니다. 번들은 그 밖의 코드가 바뀌지 않았을 때만 읽습니다. 모듈 형식만 바꿔 다시 나온 파일(`index.mjs`가 사라지고 `index.js`가 생김)은 같은 이름의 삭제된 파일과 비교하되 공백의 양만 달라진 줄은 바뀐 것으로 보지 않고, 바뀐 파일의 다른 형식 사본이 삭제된 것(`index.cjs`, `index.d.cts`)은 목록에만 두고 내용은 싣지 않습니다. 한 파일 안에서는 그 파일 몫의 절반을 넘는 hunk가 나머지 hunk 뒤로 갑니다. 같은 분류 안에서는 바뀐 파일이 통째로 추가되거나 삭제된 파일보다 먼저 자리를 받고, 통째로 추가되거나 삭제된 파일은 바뀐 파일들이 쓰고 남은 자리만큼만 첫 부분보다 더 실립니다. 새 버전에 들어 있는 CHANGELOG(`CHANGELOG`, `HISTORY`, `RELEASES`의 Markdown, 텍스트, reStructuredText)에서 범위 안 버전의 항목을 읽고, 범위 안 upstream 릴리즈 노트는 하나당 8,000자까지 남깁니다.
3. **알려진 이슈**: OSV 취약점을 "이번 변경으로 벗어남", "여전히 남음", "새로 생김"으로 나누고, 대상 버전의 `deprecated` 여부, 같은 major의 이후 버전, 범위 안의 upstream GitHub 릴리즈 노트, 대상 버전을 언급한 upstream 이슈(후보로 표시)를 모읍니다. 대상 버전에 취약점이 남아 있으면 같은 major의 이후 안정 버전(최대 30개)을 OSV에 한 번에 조회해, 매칭이 없는 가장 낮은 버전을 바꿀 후보로 제안합니다. npm에 deprecated 표시가 있으면 함께 보여 줍니다. 호환성은 확인하지 않으므로 대상을 바꾼 뒤 다시 분석하세요. lockfile에 새로 생긴 패키지는 비교할 이전 버전이 없어 분석하지 않고, OSV를 한 번에 조회한 결과와 lockfile에 적힌 `deprecated`, 설치 스크립트 유무(npm lockfile만 적음)만 목록으로 보여 줍니다. 판정에는 넣지 않습니다.
4. **영향도**: git이 추적하는 JS, TS 파일에서 그 패키지의 `import`, `export from`, `require()`, `import()`를 찾고, namespace나 default 바인딩에서 쓰는 멤버까지 모읍니다. named import에서 꺼내 쓰는 멤버(`import {z}`의 `z.object`)도 모으되, 쓰는 이름과는 따로 둡니다.
5. **판정**: 결정론적 규칙이 하한을 정합니다. 우리가 쓰는 export가 사라졌거나 취약점이 새로 생기면 `risky`, 우리가 쓰는 export가 바뀌었거나, 타입 entry가 사라졌거나, 취약점이 남아 있거나, 대상 버전이 deprecated거나, `preinstall`, `install`, `postinstall` 스크립트가 추가되거나 바뀌었거나, repository가 이전 버전과 다르면(GitHub, GitLab, Bitbucket 저장소를 npm이 받아들이는 다른 형식으로 적은 것은 제외. 다른 호스트는 `git+` 접두사, `#` 뒷부분, 끝 슬래시만 무시) 최소 `review`입니다. 배포물, 파일 diff, API, 사용처, OSV 단계 중 하나라도 실패하면 `safe`를 줄 수 없습니다. 최종 판정은 이 하한보다 낮아지지 않습니다. 하한이 없으면 LLM 판정을 쓰고, 둘 다 없으면 `unknown`입니다.

LLM의 주 임무는 두 버전 사이에 무엇이 바뀌었는지를 이전 동작, 이후 동작, 적용 조건으로 설명하는 것입니다. 동작 변경, 새 기능, 버그 수정, 내부 변경으로 나누고 기존 코드를 깨뜨릴 수 있는 것은 따로 표시합니다. 프롬프트를 줄일 때 diff와 릴리즈 노트는 가장 나중에 줄입니다. 변경마다 diff 발췌, API 변경, `package.json` 변경, CHANGELOG 항목, 범위 안 릴리즈 노트 중 하나를 근거로 인용해야 하고, 근거가 없는 변경과 지어낸 ID, 이후 버전의 릴리즈 노트 인용은 버립니다. 올리기 전에 확인할 것(항목마다 근거 인용)과 그대로 올려도 되는지도 씁니다. 링크와 코드 위치는 bumplens가 직접 만들고, LLM이 쓴 문장은 이스케이프해서 댓글에 넣습니다.

## 댓글 읽는 법

1. **요약 상자**(GitHub 경고 상자): 전체 결과, 판정별 개수, 그리고 안전이 아닌 패키지마다 가장 강한 사유와 그 출처(결정론적 규칙, LLM, 수집 실패), 보안 변화(해소, 신규, 남는 취약점 수). 사유가 새로 생기거나 남는 취약점이면 그 ID는 OSV 링크입니다(표의 칸에는 건수만 적음). 새로 들어오는 패키지에 알려진 취약점, deprecated, 설치 스크립트가 있으면 그 개수를 적고, 분석한 패키지가 없거나 모두 안전이어도 경고 상자로 올립니다.
2. **표**: 분석한 패키지가 둘 이상일 때 나옵니다. 하나뿐이면 표가 할 말(구분, 주요 변경, 판정, 사유, 수집하지 못한 근거)을 요약 상자의 그 패키지 줄이 하고, 판정별 개수도 적지 않습니다. 분석한 패키지마다 구분(직접인지 전이인지. devDependencies를 통해서만 설치되고 런타임 의존성에서는 닿지 않으면 `(dev)`를 붙이며, 판정에는 쓰지 않음), 주요 변경(LLM이 쓴 80자 안팎의 요약, 자르지 않음), 판정, 주된 사유, 수집하지 못한 근거. 그 아래에 분석하지 않은 변경을 바뀐 이유별로 묶습니다. 분석한 업그레이드의 의존성이면 그 아래에(직접 의존성 먼저, 그 하위는 뒤에. 두 업그레이드를 거쳐 오는 패키지는 양쪽에 다 적음), 그 밖에 새로 생기거나 빠진 직접 의존성, 플랫폼별 패키지, 분석 한도를 넘은 변경, 나머지로 나눕니다. 그 아래에 새로 들어오는 패키지 중 확인할 것이 있는 것(알려진 취약점과 심각도, deprecated 메시지, 설치 스크립트)을 따로 나열합니다.
3. **패키지별 펼친 영역**: 올려도 되는지를 이 순서로 답합니다. 펼쳐서 읽을 것이 없는 패키지(LLM 해석이 없고, 규칙이 찾은 확인 항목도 없고, 범위 안 CHANGELOG 항목도 없음)는 이 영역 없이 표의 행(하나뿐이면 요약 상자의 줄)과 접힌 상세만 둡니다.
   - **판단**: 판정과, LLM이 본 그대로 올려도 되는지 또는 무엇이 먼저 확인돼야 하는지. 규칙이 LLM보다 엄격한 판정을 냈으면 판정과 어긋나는 LLM의 권고 대신 규칙의 사유를 적고, LLM이 없으면 규칙의 사유를 적습니다.
   - **올리기 전에 확인할 것**: LLM이 중요한 순서로 꼽은 확인 항목을 최대 5개까지 번호를 붙여 보여 줍니다. 항목마다 어디를(우리 코드의 파일과 줄, 또는 그 변경이 걸리는 환경이나 설정), 거기서 무엇이 잘못될 수 있는지, 어떻게 확인하는지(명령, 테스트, 읽어 볼 설정)와 근거를 적습니다. 근거를 하나도 인용하지 않은 항목은 버립니다. 새로 생기는 취약점, deprecated, 수집 실패는 LLM의 의견과 상관없이 올릴지에 영향을 주므로 그 뒤에 이어 붙입니다. LLM 확인 항목이 없으면 규칙이 찾은 확인 항목을 여기에 대신 보여 줍니다.
   - **무엇이 바뀌었나**: 변경 제목을 깨질 수 있는 변경, 동작 변경, 새 기능, 버그 수정, 내부 변경으로 묶어 보여 줍니다. 깨질 수 있는 변경은 이전 버전을 문서대로 쓴 코드가 바꾸지 않아도 실패하거나 결과가 달라지는 변경입니다. 결과를 바꾸는 버그 수정도 여기에 들어갑니다. 이것은 그 패키지를 쓰는 모든 코드 기준으로 판단하고, 우리 코드가 해당하는지는 따로 표시합니다. 우리 코드가 쓰는 API에 걸린 변경은 따로 표시합니다. 사용처 스캔으로 알 수 있으면 우리 코드가 그 변경의 조건에 해당하는지도 표시합니다. 해당하면 그 호출의 파일과 줄을, 아니면 "보이는 사용처에는 해당 없음"을 붙입니다. 스캔은 패키지에서 나온 값(`Fastify()`나 `axios.create()`가 만든 인스턴스, 그 값에 넘긴 콜백의 매개변수)까지 따라가므로 `reply.trailer()` 같은 호출도 봅니다. 다만 다른 파일을 거쳐 쓰는 호출은 놓칠 수 있고, 알 수 없는 경우를 "해당 없음"으로 표시하지는 않으며, 스캔이나 프롬프트가 사용처 일부를 빼야 했다면 어떤 변경도 "해당 없음"으로 표시하지 않습니다. 제목에는 변경의 조건(옵션, 런타임, 입력)이 있으면 함께 적습니다. CHANGELOG나 릴리즈 노트만 근거인 변경은 "릴리즈 노트 기준"으로 표시합니다. 변경 상세에서는 변경에 나온 코드 이름 중 bumplens가 LLM에 준 근거 어디에서도 찾지 못한 것(JavaScript 자체 이름은 제외)을 확인할 경고로 나열합니다. 경고가 없다고 그 변경이 검증된 것은 아닙니다. LLM 변경이 없으면 범위 안 CHANGELOG 항목을 보여 줍니다.
4. **패키지별 상세**(접힘): 맨 앞에 **변경 상세**. 변경마다 이전 동작, 이후 동작, 적용 조건과 근거(파일은 본 줄 범위와 일부만 봤는지, export는 우리 코드가 쓰는지, `package.json` 필드, CHANGELOG 버전, 릴리즈 노트)를 보여 주고, 그 아래 접힌 절에 수집한 근거 자체(범위 안 CHANGELOG 항목, 릴리즈 노트, 크기순으로 바뀐 코드 파일, 종류별 그 밖의 파일 수, `package.json` 변경)를 둡니다. LLM이 없거나, 실패하거나, 근거 검증을 통과한 변경이 없으면 수집한 근거를 대신 보여 줍니다. 빈 목록은 변경이 없다는 뜻이 아닙니다. 그다음 세 축(변경 내용, 알려진 이슈, 우리 코드)에서 판정 근거와 수집한 범위를 나눈 표, 그리고 **규칙으로 찾은 확인 항목**(LLM 확인 항목이 없으면 펼친 영역에 대신 보임). 바뀐 사용 중 export의 전후 선언(선언은 같고 참조하는 타입만 바뀌었으면 그 타입의 전후, 세 개까지. 그런 export가 여럿이면 할 일을 한 번만 적은 항목 아래에 모읍니다. zod의 `z`처럼 모듈 네임스페이스인 export는 그 모듈의 export 중 바뀐 것을, 우리 코드가 거기서 쓰는 것부터 보여 줍니다), 그 export를 쓰는 곳의 링크(Action에서는 분석한 커밋의 고정 링크), 새로 생기거나 남는 취약점과 심각도 분포, deprecated, 수집 실패를 보여 줍니다. 목록보다 그림이 나을 때만 Mermaid 다이어그램이 붙습니다. 전이 의존성이면 우리 importer부터 그 패키지까지의 lockfile 경로(텍스트로도 항상 씀)를, 직접 의존성이면 바뀐 export를 우리 파일 중 어디서 import하는지(파일 2개 이상일 때만)를 그립니다. 그 뒤에 수집된 사실과 LLM 해석이 이어집니다.
5. **이 리포트 읽는 법**(접힘, 맨 아래): 판정 단계의 뜻, 하한과 LLM의 결합 방식, "수집됨", "참조 지점", "이슈 후보"가 뜻하는 것과 뜻하지 않는 것.

다이어그램은 github.com(Mermaid 12.3.0)이 그리는 flowchart 문법만 씁니다. 사내 GHES에서 코드로 보이면 `diagrams: false`로 끄세요. 댓글이 예산을 넘으면 요약 상자, 표, 패키지마다 판단과 확인 항목과 변경 제목(가장 빠듯할 때는 확인 항목 3개, 제목 5개까지)은 남기고, 패키지 상세는 변경 상세, 세 축 표, 규칙으로 찾은 확인 항목만 남긴 축약형으로 먼저 줄인 뒤에야 생략합니다.

## 지원하는 패키지 매니저

같은 변경(axios 1.16.0 → 1.21.1)을 각 버전으로 lockfile에 담아 bumplens가 같은 결과를 내는지 테스트로 확인합니다(`test/lockfile/matrix.test.ts`).

| 패키지 매니저 | 확인한 버전 | lockfile |
|---|---|---|
| npm | 7.24.2, 8.19.4, 9.9.4, 10.9.11, 11.21.3, 12.2.3 | `package-lock.json` lockfileVersion 2, 3 |
| pnpm | 9.15.9, 10.34.9, 11.29.0, 12.23.0 | `pnpm-lock.yaml` lockfileVersion 9 (pnpm 12가 앞에 붙이는 패키지 매니저 문서 포함) |

npm 6 이하(lockfileVersion 1), pnpm 8 이하(lockfileVersion 6 이하), yarn, bun은 지원하지 않습니다.

## LLM 연동

둘 중 하나를 고릅니다.

- **OpenAI 호환 HTTP**(LiteLLM, OpenAI, vLLM, Ollama 등): `--llm-base-url`, `--llm-model`, `BUMPLENS_LLM_API_KEY`. `POST <base-url>/chat/completions`를 호출하고, 출력 토큰을 16,000개까지 요청합니다(`max_tokens`). 이 값을 보내지 않으면 엔드포인트가 정하는데, LiteLLM 프록시는 Anthropic 모델에 4,096을 넣어서 큰 범프의 답이 중간에 잘립니다. `--llm-max-tokens`나 `BUMPLENS_LLM_MAX_TOKENS`로 바꿉니다. 출력 한도가 더 작거나 컨텍스트 창이 작은 모델이면 낮추고, 이 필드를 거부하는 모델이면 `0`으로 한도를 보내지 않습니다(OpenAI의 추론 모델은 `max_completion_tokens`를 받습니다). 엔드포인트가 한도에서 자른 답은 쓴 토큰 수와 함께 잘렸다고 보고하고, 다시 묻지 않습니다.
- **명령 실행**: `--llm-command "<명령>"`이 stdin으로 프롬프트를 받아 stdout으로 답을 냅니다. 비어 있는 임시 폴더에서 실행됩니다. 다만 에이전트 CLI는 자기 도구와 네트워크를 쓸 수 있고 bumplens는 이를 막지 못합니다. 그래서 `claude -p --tools "" --strict-mcp-config`처럼 도구를 끄고 쓰세요.

둘 다 없어도 동작하며, 결정론적 판정만 냅니다.

**LLM 호출 줄이기.** 분석한 패키지마다 LLM을 한 번 호출하고, 프롬프트는 패키지마다 지시문과 근거를 합쳐 4만여 자입니다. LLM 한도가 작으면 `--max-llm-packages <n>`(Action은 `max-llm-packages`)으로 LLM에 물을 패키지 수를 정하세요. 우리 코드가 import하는 직접 의존성, 그 밖의 직접 의존성, 전이 의존성 순으로 고릅니다. 고르지 않은 패키지도 취약점, 설치 스크립트 같은 결정론적 분석은 그대로 받고, 댓글에는 LLM 호출 한도 밖이라고 표시됩니다. `0`이면 LLM을 부르지 않습니다.

LLM에는 수집한 근거가 그대로 넘어갑니다. 사용처 주변의 우리 코드 발췌도 들어가므로, 그 코드를 맡겨도 되는 엔드포인트를 쓰세요.

## CLI

Node 24 이상과 `git`, `npm`, `tar`가 필요합니다.

```sh
node dist/cli.js analyze --base origin/main \
  --llm-base-url https://litellm.example.com/v1 --llm-model gpt-5

node dist/cli.js pkg axios 1.11.0 1.12.0 --format json --out report.json
```

`analyze`는 `HEAD`가 `--base`에서 갈라진 커밋(merge base, pull request와 같은 기준)의 lockfile과 체크아웃된 `HEAD`를 비교합니다. 그래서 나중에 `--base`에 들어온 bump는 나오지 않습니다. `pkg`는 lockfile 없이 패키지 하나를 분석합니다.

| 옵션 | 기본값 | 설명 |
|---|---|---|
| `--base <ref>` | | 기준 브랜치나 커밋, `HEAD`와의 merge base부터 비교 (`analyze` 전용, 필수) |
| `--lockfile <path>` | 자동 | `pnpm-lock.yaml`, 없으면 `package-lock.json` |
| `--cwd <dir>` | `.` | 저장소 폴더 |
| `--format md\|json` | `md` | 출력 형식 |
| `--out <file>` | stdout | 결과를 파일로 저장 |
| `--language ko\|en` | `ko` | 리포트 언어 |
| `--max-packages <n>` | `20` | 분석할 최대 개수, 나머지는 표에만 표시 |
| `--max-llm-packages <n>` | 전부 | 분석한 것 중 LLM에 물을 최대 개수. 나머지는 결정론적 판정과 수집한 근거만 표시 |
| `--llm-base-url`, `--llm-model` | | OpenAI 호환 엔드포인트 |
| `--llm-max-tokens <n>` | `16000` | 엔드포인트의 답이 쓸 수 있는 출력 토큰 수. `0`이면 한도를 보내지 않음 |
| `--llm-command <cmd>` | | 명령 실행 방식 |
| `--llm-cache <dir>` | | LLM 답을 이 폴더에 저장하고, 같은 모델에 같은 프롬프트가 다시 오면 재사용 |
| `--no-osv`, `--no-github` | | OSV나 upstream GitHub 조회 생략 |
| `--no-diagrams` | | 마크다운 리포트에서 Mermaid 다이어그램 생략 |

환경 변수: `BUMPLENS_LLM_API_KEY`, `BUMPLENS_LLM_BASE_URL`, `BUMPLENS_LLM_MODEL`, `BUMPLENS_LLM_MAX_TOKENS`, `BUMPLENS_LLM_COMMAND`, `BUMPLENS_UPSTREAM_GITHUB_TOKEN`(api.github.com용. 토큰 없는 이슈 검색은 분당 10회로 제한됩니다). 비밀값은 명령줄 인자로 받지 않습니다.

## GitHub Action

```yaml
name: bumplens
on:
  pull_request:

permissions:
  contents: read
  pull-requests: write

concurrency:
  group: bumplens-${{ github.event.pull_request.number }}
  cancel-in-progress: true

jobs:
  bumplens:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
        with:
          fetch-depth: 0
      - uses: actions/setup-node@v5
        with:
          node-version: 24
      - uses: yceffort/bumplens@v0
        with:
          llm-base-url: ${{ vars.LITELLM_URL }}
          llm-api-key: ${{ secrets.LITELLM_KEY }}
          llm-model: gpt-5
```

입력: `github-token`, `upstream-github-token`, `llm-base-url`, `llm-api-key`, `llm-model`, `llm-max-tokens`, `llm-command`, `llm-cache`, `language`, `max-packages`, `max-llm-packages`, `fail-on`, `lockfile`, `working-directory`, `osv`, `upstream-github`, `diagrams`, `npm-registry`. 출력: `report-path`(전체 JSON 결과 경로. `actions/upload-artifact`와 함께 쓰면 좋습니다), `verdict`(전체 판정. 분석한 패키지 중 가장 심한 것으로 `risky`, `review`, `unknown`, `safe` 중 하나이고, 분석한 패키지가 없으면 `none`. 새로 들어오는 패키지에 확인할 것이 있으면 최소 `review`).

`fail-on`에 `risky`나 `review`를 주면 전체 판정이 그 이상일 때 댓글을 단 뒤 단계를 실패시킵니다(`review`는 `risky`에서도 실패). 기본은 판정과 상관없이 성공입니다. 판정은 LLM 답에 따라 실행마다 달라질 수 있으니, `verdict`로 자동 승인이나 자동 merge를 걸 때는 `llm-cache`를 함께 쓰세요.

- **GitHub Enterprise Server**: GitHub Connect는 github.com의 공개 Action만 GHES로 가져오고, 이 저장소는 private입니다. 태그까지 포함해 사내 GHES로 미러링(인증된 `git push --mirror`. `actions-sync`는 공개 저장소만 받아 쓸 수 없습니다)한 뒤 `<사내 org>/bumplens@v0`로 쓰세요. 미러 저장소의 Settings > Actions에서 Access를 조직의 다른 저장소가 쓸 수 있도록 열어야 다른 저장소의 workflow가 이 Action을 내려받을 수 있습니다. `dist/`가 커밋돼 있어 그 밖의 준비는 필요 없습니다. 댓글은 `GITHUB_API_URL`로 `github-token`을 써서 달고, upstream 조회는 api.github.com으로 `upstream-github-token`을 써서 합니다. GHES 토큰은 github.com에서 쓸 수 없기 때문입니다. `node24` 런타임 때문에 runner는 2.327.1 이상이어야 하고, npm registry, api.osv.dev, api.github.com에 접근할 수 있어야 합니다.
- **Dependabot**: Dependabot이 띄운 workflow는 Dependabot 시크릿만 읽습니다. LLM 키를 Dependabot 시크릿에도 넣고, `permissions`에 `pull-requests: write`를 유지하세요.
- **fork PR**: 시크릿과 쓰기 토큰이 없어서 분석하지 않고 건너뜁니다.
- **npm registry**: npm은 비어 있는 폴더에서 실행되므로 PR이 바꾼 `.npmrc`는 읽지 않습니다. registry는 runner에서 설정하거나(예: `actions/setup-node`의 `registry-url`) `npm-registry` 입력으로 지정하세요.

댓글은 실행할 때마다 같은 댓글을 고칩니다. bot이 쓴 댓글 중 `<!-- bumplens -->`로 시작하는 것만 고치고, 실행 도중 PR head가 바뀌면 게시하지 않습니다.

**LLM 답 재사용.** 실행할 때마다 PR을 다시 분석하고, LLM은 같은 근거에도 다르게 답할 수 있습니다. 그래서 분석이 읽는 것이 하나도 바뀌지 않은 push에서도 판정과 확인 항목이 바뀔 수 있습니다. `llm-cache`를 주면 해석에 성공한 답을 backend(endpoint와 model, 또는 적힌 그대로의 명령)와 프롬프트의 해시로 저장해 두고, 같은 프롬프트가 다시 오면 그 답을 씁니다. 프롬프트의 내용을 바꾸는 것은 새로 묻게 합니다. bump, 그 패키지를 쓰는 코드, 새로 나온 취약점이나 upstream 이슈가 그렇습니다. 시간이 지나기만 해도 바뀌는 두 값은 예외입니다. 대상 버전이 배포된 뒤 지난 일수는 구간(오늘 배포됨, 일주일 안, 그 이전)이 바뀔 때만 새로 묻고, 이슈 후보의 댓글 수는 영향을 주지 않습니다. 그래서 재사용한 답이 며칠 전의 일수를 말할 수 있습니다. 프롬프트 예산 때문에 빠진 내용은 해당하지 않고, 만료 시간은 없습니다. 모델을 환경 변수나 설정 파일에서 고르는 명령은 그것만 바꾸면 key가 그대로이므로, 모델을 명령에 적거나 다른 폴더를 쓰세요. 캐시는 거기에 쓸 수 있는 작업만큼만 믿을 수 있습니다. PR의 코드를 실행하는 작업과 같이 쓰지 마세요. 실행 사이에 폴더를 남기려면 bumplens 단계 앞에 `actions/cache`를 둡니다.

```yaml
      - uses: actions/cache@v6
        with:
          path: ${{ runner.temp }}/bumplens-cache
          key: bumplens-${{ github.event.pull_request.number }}-${{ github.run_id }}-${{ github.run_attempt }}
          restore-keys: bumplens-${{ github.event.pull_request.number }}-
      - uses: yceffort/bumplens@v0
        with:
          llm-cache: ${{ runner.temp }}/bumplens-cache
          # LLM 입력은 위와 같이
```

## 한계

- yarn, bun, npm lockfile v1, pnpm lockfile v8 이하는 지원하지 않습니다. git, file, URL 의존성은 "건너뜀"으로 표시합니다.
- pnpm `patchedDependencies`는 반영하지 않습니다.
- 새로 들어오는 패키지의 설치 스크립트는 npm lockfile에서만 알 수 있습니다. pnpm lockfile(v9)은 그 정보를 적지 않습니다. pnpm 10 이상은 빌드를 허용한 패키지의 스크립트만 실행합니다.
- `(dev)` 표시는 npm lockfile에서는 npm이 적어 둔 `dev` 값을 그대로 쓰고, pnpm lockfile에는 그 값이 없어 의존 경로로 계산합니다. pnpm lockfile에 git, file, URL 의존성이 있으면 그 아래 경로를 읽지 못하므로 아무것도 `(dev)`로 표시하지 않습니다.
- lockfile에 `os`나 `cpu` 제약이 적힌 전이 의존성(`@esbuild/linux-x64` 같은 플랫폼별 바이너리)은 분석하지 않고 목록에만 적습니다. 본체(`esbuild`)와 같이 바뀌고 바이너리만 담고 있어, 본체를 분석합니다. 그래서 이 패키지 자체의 취약점과 설치 스크립트는 보지 않습니다. 직접 의존성이면 분석합니다.
- 전이 의존성의 의존 경로는 lockfile의 `name@version` 단위로 계산합니다. 같은 버전이 여러 위치에 따로 설치되어 하위 의존성이 다르면(npm의 중첩 설치, pnpm의 peer 조합) 실제로는 없는 경로가 보일 수 있습니다.
- pnpm named registry 패키지(`foo@work:1.0.0`)는 "건너뜀"으로 표시합니다. npm CLI를 그 registry로 안전하게 향하게 할 방법이 없기 때문입니다.
- 타입을 함께 배포하지 않는 패키지는 API diff가 없고, LLM은 파일 diff에 기댑니다.
- 사용처는 git이 추적하는 `.js`, `.mjs`, `.cjs`, `.jsx`, `.ts`, `.mts`, `.cts`, `.tsx` 파일의 import, re-export, `require()`, `import()`에서만 찾습니다. `.vue`, `.svelte`, `.astro` 파일에서만 쓰거나, 설정에 문자열로 적는(플러그인, preset) 패키지는 사용처가 없다고 나오고, 사용처가 필요한 규칙도 적용되지 않습니다. `package.json` scripts에서 명령으로 실행하는 패키지(`tsc`, `vitest`)는 대상 버전의 `bin` 이름으로 그 스크립트를 찾아 "scripts에서 실행"으로 따로 보여 주고, LLM이 가리킬 수 있는 위치로 함께 줍니다. 규칙에서는 사용처로 세지 않습니다. 명령이 스크립트 안 명령의 첫 단어이거나, 실행기(`npx`, `pnpm exec`, `cross-env`)와 그 옵션 뒤에 올 때 찾습니다. 다른 래퍼를 거치거나 workflow, hook에서 실행하는 명령은 찾지 못합니다.
- 패키지가 `import`와 `require`에 다른 타입을 주면 둘 다 비교합니다. 규칙 확인 항목과 관계 그림은, 같은 export가 우리 파일이 읽는 조건에서도 바뀌었을 때 읽지 않는 조건의 변경을 뺍니다. 다만 그 패키지를 쓰는 파일이 모두 스스로 조건을 알려 줄 때만 그렇게 합니다. `require()`, `.mjs`, `.mts`, `.cjs`, `.cts` 파일, 또는 `"type": "module"`인 패키지 안의 파일입니다. 그 밖에는 둘 다 보여 줍니다. `tsconfig.json`은 읽지 않으므로, `"type": "module"`이면서 CommonJS로도 빌드해 require 타입으로 검사하는 프로젝트는 그쪽 변경을 "수집된 사실"에서만 볼 수 있습니다. 판정 하한은 어느 경우든 모든 조건을 읽습니다.
- 설치 스크립트 규칙은 `package.json`의 `preinstall`, `install`, `postinstall` 명령만 봅니다. 명령은 그대로인데 그 명령이 실행하는 파일이 바뀐 경우(그 파일은 파일 diff와 LLM이 봅니다)와, `install`이나 `preinstall` 스크립트가 없는 패키지에서 npm이 `binding.gyp`로 실행하는 `node-gyp rebuild`에는 이 규칙이 걸리지 않습니다.
- 이슈 검색 결과는 후보입니다. 대상 버전이 배포된 날부터 올라온 이슈 중 그 버전을 언급한 것을 찾고, 라벨이나 제목이 기능 요청, 문서, 질문인 것은 뺍니다(라벨 이름은 저장소마다 달라 다 걸러지지는 않습니다). 버전이 언급됐다고 그 버전의 결함이라는 뜻은 아닙니다.
- 댓글은 60,000자, 표는 100행까지입니다. GitHub 댓글 한도는 65,536자이고, 사내 GHES의 한도는 확인하지 못했습니다.

## 개발

pnpm 12(`packageManager`)를 쓰고 기본 정책을 그대로 둡니다. 버전을 고를 때 범위 안에 배포된 지 하루가 지난 버전이 있으면 그것을 고릅니다. 없으면(하루가 안 된 버전을 정확히 지정한 경우 포함) pnpm이 하루 미만 버전을 `pnpm-workspace.yaml`의 `minimumReleaseAgeExclude`에 예외로 적고 받아들이므로, 그런 변경은 리뷰에서 확인하세요. 이미 있는 lockfile을 설치할 때(`--frozen-lockfile`, CI)는 예외에 없는 하루 미만 버전을 거부합니다. esbuild의 설치 스크립트는 실행하지 않습니다(`allowBuilds`).

```sh
pnpm install
pnpm check   # typecheck, oxlint, oxfmt, rust-markdownlint, vitest
pnpm build   # dist/cli.js, dist/action.js
pnpm smoke   # node_modules 없이 dist/cli.js를 실제 npm registry에 대고 실행
BUMPLENS_E2E=1 pnpm test   # axios 실제 패키지 E2E 포함
BUMPLENS_LLM_COMMAND="claude -p --tools ''" pnpm eval --runs 3 --language ko
```

`pnpm eval`은 LLM이 버전 변경을 얼마나 잘 설명하는지 재서, 프롬프트나 모델을 바꾼 전후를 비교할 수 있게 합니다. `eval/`의 사례마다 실제 실행의 근거(`evidence.json`)와 맞는 답이 갖춰야 할 것(`expect.json`)이 있습니다. 설명해야 할 변경과 데모 코드 기준의 올바른 `applies`, 틀린 주장, 요구해야 할 확인 항목과 요구하면 안 되는 확인 항목입니다. 같은 프롬프트를 여러 번 돌려 답마다 점수를 매깁니다. 설명한 변경, 판정한 `applies`와 틀린 것(unknown은 틀린 것으로 세지 않음), 틀린 breaking 표시, 금지된 주장, 찾은 확인 항목, 실행 사이 개수의 편차를 봅니다. `pnpm check`는 기대한 변경이 모두 그 사례의 근거에 있는지 확인하므로, 사례가 모델의 기억을 시험하지 않습니다. 기댓값은 이전 답이 아니라 릴리즈 노트와 데모 코드에서 정했습니다. `--out`은 점수와 함께 답을 저장하고, `--from`은 기댓값을 고친 뒤 저장한 답을 LLM 없이 다시 채점합니다. 패턴은 자유 문장에 대한 근사입니다. 두 변경이 같은 단어를 쓰기도 하고, 해당하지 않는다고 말하려고 이름을 꺼내기도 합니다. 걸린 항목은 저장한 답을 읽고 판단하고, 실제 답을 잘못 채점했을 때 패턴을 좁히세요.

릴리즈: `package.json`의 `version`을 올리는 PR을 merge하면 됩니다. release workflow가 `v<version>` 태그와 자동 생성 노트가 붙은 GitHub Release를 만들고, `v<major>`, `v<major>.<minor>` 태그를 옮깁니다.

## 라이선스

[MIT](LICENSE)
