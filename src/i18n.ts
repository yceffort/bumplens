import type {ApiChange} from './diff/api.ts'
import type {FileCategory} from './diff/files.ts'
import type {ChangeKind} from './llm/parse.ts'
import type {BumpKind, EvidenceStatus} from './types.ts'
import type {BlockedSource, FloorReason, Verdict} from './verdict.ts'

export const LANGUAGES = ['ko', 'en'] as const
export type Language = (typeof LANGUAGES)[number]

export function parseLanguage(value: string): Language {
  if ((LANGUAGES as readonly string[]).includes(value)) return value as Language
  throw new Error(
    `Unsupported language ${value}; use one of ${LANGUAGES.join(', ')}`,
  )
}

const MAX_IDS = 5

function ids(list: string[]): string {
  const shown = list.slice(0, MAX_IDS).join(', ')
  return list.length > MAX_IDS ? `${shown} +${list.length - MAX_IDS}` : shown
}

/** A condition in parentheses after a sentence, or nothing when there is none to name. */
function paren(text: string): string {
  return text ? ` (${text})` : ''
}

/** English count with a noun: `1 file`, `2 files`. */
function n(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`
}

export const LANGUAGE_NAME: Record<Language, string> = {
  ko: 'Korean',
  en: 'English',
}

/** What npm says about the suggested later version: fine, deprecated (with its message), or unknown. */
export type LaterDeprecation =
  | {kind: 'none'}
  | {kind: 'deprecated'; message: string}
  | {kind: 'unknown'}

export type Severity = 'CRITICAL' | 'HIGH' | 'MODERATE' | 'LOW' | 'unknown'
export type VulnGroup = 'introduced' | 'remaining' | 'resolved'

export interface Messages {
  title: string
  noChanges: string
  headers: [string, string, string, string, string, string, string]
  evidenceOk: string
  changesTitle: string
  decision: string
  rulesStricter: (llm: string) => string
  beforeMerge: string
  noInterpretation: string
  changeDetails: (versions: string) => string
  changeKind: Record<ChangeKind, string>
  breakingTitle: string
  ourApi: string
  appliesYes: (where: string) => string
  appliesNo: string
  notesOnly: string
  unseenNames: (names: string) => string
  evidence: string
  noLlmChanges: string
  llmChangesFailed: string
  llmChangesNone: string
  llmChangesSkipped: string
  sourcesTitle: string
  changelogTitle: (file: string, versions: string) => string
  moreEntries: (count: number, truncated: boolean) => string
  changelogNone: string
  changelogUnparsed: (file: string) => string
  changelogFailed: string
  cut: string
  codeFilesTitle: string
  bundleFilesTitle: string
  fileChange: Record<'added' | 'removed' | 'modified', string>
  lines: (count: number) => string
  otherFiles: (list: string) => string
  category: Record<FileCategory, string>
  codeFilesChanged: (count: number) => string
  llmExcerpts: (given: number, cut: number) => string
  llmChangeCount: (count: number) => string
  partialDiff: string
  compactChangesNote: string
  direct: string
  transitive: string
  /** Appended to direct or transitive in the table for a package installed only for development. */
  devMark: string
  devOnly: string
  kind: Record<BumpKind, string>
  verdict: Record<Verdict, string>
  status: Record<EvidenceStatus, string>
  sources: {
    tarball: string
    files: string
    api: string
    usage: string
    osv: string
    registry: string
    upstream: string
    issues: string
  }
  /** Opening sentence of the summary box, by the most severe verdict. */
  lead: Record<Verdict | 'none', string>
  counts: (analyzed: number, byVerdict: string, listed: number) => string
  moreInTable: (count: number) => string
  guideHint: string
  sourceDeterministic: string
  leadLlm: (reason: string | null, blocked: string | null) => string
  leadBlocked: (sources: string) => string
  leadNone: (blocked: string | null, skipped: boolean) => string
  llmLimited: (asked: number, analyzed: number) => string
  more: (count: number) => string
  security: (resolved: number, introduced: number, remaining: number) => string
  securityTotal: (
    resolved: number,
    introduced: number,
    remaining: number,
  ) => string
  reasonShort: (reason: FloorReason) => string
  axes: {diff: string; issues: string; code: string}
  axisHeaders: [string, string, string]
  noInstallScript: string
  noReason: string
  transitiveCode: string
  filesScope: (changed: number, added: number, removed: number) => string
  apiScope: (specifier: string, condition: string, count: number) => string
  apiEntryRemoved: (specifier: string, condition: string) => string
  apiNoChanges: string
  apiNoTypes: string
  manifestScope: (count: number) => string
  excerptScope: (chars: number, files: number) => string
  osvScope: (total: number, detailed: number, resolved: number) => string
  issuesScope: (count: number) => string
  releasesScope: (count: number) => string
  notDeprecated: string
  codeScope: (
    total: number,
    sample: number,
    files: number,
    hits: number,
  ) => string
  dependentsScope: (list: string) => string
  shortestPath: (path: string) => string
  rootImporter: string
  pathsTitle: string
  relationTitle: string
  ourCode: string
  relationKind: Record<'removed' | 'changed' | 'via', string>
  diagramCap: (
    files: {shown: number; total: number},
    exports: {shown: number; total: number},
    links: {shown: number; total: number},
  ) => string
  checks: string
  noChecks: string
  memberKind: Record<'added' | 'removed' | 'changed', string>
  checkRemoved: (
    name: string,
    conditions: string,
    before: string,
    where: string,
  ) => string
  checkChanged: (
    name: string,
    conditions: string,
    detail: string,
    where: string,
    /** Which of the changed members our code takes, for a namespace export; or an empty string. */
    note: string,
  ) => string
  /** What to do about one changed declaration, and about one changed through the types it references. */
  adviceChanged: string
  adviceVia: string
  /** Several changed declarations, listed under it: what to do is said once. */
  checkTypes: (count: number) => string
  /** Changes under the condition our files do not read, of exports that changed under ours too. */
  checkCondition: (ours: string, other: string, count: number) => string
  /** `changed`: the changed members our code takes, or an empty string; `taken`: all it takes. */
  takenMembers: (changed: string, taken: string) => string
  checkVia: (
    name: string,
    conditions: string,
    via: string,
    where: string,
    /** The changed declarations of some of those types, or an empty string. */
    detail: string,
  ) => string
  checkEntry: (specifier: string, condition: string, where: string) => string
  checkIntroduced: (vuln: string) => string
  checkRemaining: (count: number, breakdown: string) => string
  checkDeprecated: (message: string) => string
  checkInstallScript: (
    script: string,
    kind: 'added' | 'changed',
    command: string,
    /** The command's length when only its start is shown. */
    length: number | null,
  ) => string
  checkRepository: (from: string | null, to: string | null) => string
  checkBlocked: (source: string) => string
  checkLlm: string
  laterClean: (
    version: string,
    checked: number,
    total: number,
    deprecation: LaterDeprecation,
  ) => string
  checkLaterClean: (
    version: string,
    checked: number,
    deprecation: LaterDeprecation,
  ) => string
  checkLaterNone: (checked: number, total: number) => string
  checkLaterFailed: string
  laterScope: (checked: number, total: number, clean: string | null) => string
  laterTitle: (checked: number, total: number) => string
  whereMore: (count: number) => string
  whereUnknown: string
  severityTitle: string
  severityHeaders: [string, string, string, string, string, string]
  severityUnknown: string
  vulnGroup: Record<VulnGroup, string>
  severityNote: (detailed: number, total: number) => string
  evidenceStatus: string
  facts: string
  interpretation: string
  floor: string
  raised: string
  manifest: string
  apiChanges: string
  apiStatus: Record<'entry-removed' | 'entry-added', string>
  apiKind: Record<ApiChange['kind'], string>
  viaTypes: (list: string) => string
  usage: (shown: number, total: number) => string
  usageNone: string
  scriptUses: (shown: number, total: number) => string
  scriptsScope: (count: number) => string
  vulnResolved: string
  vulnRemaining: string
  vulnIntroduced: string
  releasesInRange: (shown: number, total: number) => string
  laterVersions: (shown: number, total: number) => string
  issueCandidates: string
  deprecated: string
  published: (days: number) => string
  dependents: string
  diffExcerpt: (chars: number, omitted: number, toLlm?: number) => string
  summary: string
  knownIssues: string
  impact: string
  recommendation: string
  llmFailed: string
  llmNone: string
  llmSkipped: string
  unsupported: string
  listedTitle: (n: number) => string
  listedAddedBy: (pkg: string) => string
  listedRemovedBy: (pkg: string) => string
  listedBelow: (names: string) => string
  listedNewDirect: string
  listedGoneDirect: string
  listedPlatform: string
  listedOverLimit: string
  listedOtherAdded: string
  listedOtherRemoved: string
  listedMore: (n: number, path: string) => string
  addedTitle: (flagged: number, total: number) => string
  addedLead: (
    flagged: number,
    vulns: number,
    deprecated: number,
    scripts: number,
  ) => string
  addedVulns: (count: number, list: string) => string
  addedDeprecated: (message: string) => string
  addedScript: string
  addedOsvFailed: (total: number) => string
  listedFull: (path: string) => string
  compactNote: (path: string) => string
  omittedDetails: (count: number) => string
  omittedRows: (count: number, path: string) => string
  warnings: string
  generated: string
  guideTitle: string
  guide: string[]
  reason: (reason: FloorReason) => string
  blocked: (source: BlockedSource) => string
}

const ko: Messages = {
  title: 'bumplens 의존성 변경 분석',
  noChanges: '의존성 버전 변경이 없습니다.',
  headers: ['패키지', '버전', '구분', '주요 변경', '판정', '사유', '근거 수집'],
  evidenceOk: '모두 수집됨',
  changesTitle: '무엇이 바뀌었나',
  decision: '판단',
  rulesStricter: (llm) =>
    `LLM의 판정(${llm})보다 규칙의 판정이 높습니다. 병합 전에 이 사유부터 확인하십시오.`,
  beforeMerge: '올리기 전에 확인할 것',
  noInterpretation: '위의 판단과 확인할 것 외에 LLM이 덧붙인 해석은 없습니다.',
  changeDetails: (versions) => `변경 상세 (${versions})`,
  changeKind: {
    behavior: '동작 변경',
    feature: '새 기능',
    fix: '버그 수정',
    internal: '내부 변경',
  },
  breakingTitle: '⚠️ 깨질 수 있는 변경',
  ourApi: '우리 코드가 쓰는 API',
  appliesYes: (where) => `우리 코드 해당${where ? `: ${where}` : ''}`,
  appliesNo: '보이는 사용처에는 해당 없음',
  notesOnly: '릴리즈 노트 기준',
  unseenNames: (names) => `근거에서 찾지 못한 이름: ${names}`,
  evidence: '근거',
  noLlmChanges:
    'LLM 변경 요약 중 근거 검증을 통과한 항목이 없어, 수집한 변경 근거를 그대로 보여 줍니다. 변경이 없다는 뜻이 아닙니다.',
  llmChangesFailed: 'LLM 분석이 실패해 수집한 변경 근거를 그대로 보여 줍니다.',
  llmChangesNone: 'LLM이 설정되지 않아 수집한 변경 근거를 그대로 보여 줍니다.',
  llmChangesSkipped:
    'LLM 호출 한도 밖이라 LLM에 묻지 않고, 수집한 변경 근거를 그대로 보여 줍니다.',
  sourcesTitle: '변경 근거 (CHANGELOG, 릴리즈 노트, 바뀐 파일, package.json)',
  changelogTitle: (file, versions) => `${file}의 ${versions} 항목`,
  moreEntries: (count, truncated) =>
    count > 0
      ? `외 ${count}개${truncated ? ', 상한을 넘어 일부 생략' : ''}`
      : '상한을 넘어 일부 생략',
  changelogNone: '배포본에 CHANGELOG가 없습니다.',
  changelogUnparsed: (file) =>
    `${file}가 있지만 범위 안 버전 절을 읽지 못했습니다. 변경이 없다는 뜻이 아닙니다.`,
  changelogFailed: 'CHANGELOG를 읽지 못했습니다.',
  cut: '(본문 일부 잘림)',
  codeFilesTitle: '바뀐 코드 파일',
  bundleFilesTitle: '바뀐 번들 파일 (번들 밖 코드 변경 없음)',
  fileChange: {added: '추가', removed: '삭제', modified: '수정'},
  lines: (count) => `${count}줄`,
  otherFiles: (list) => `그 밖에 바뀐 파일: ${list}`,
  category: {
    code: '코드',
    bundle: '번들',
    types: '타입',
    changelog: 'CHANGELOG',
    docs: '문서',
    test: '테스트',
    manifest: 'package.json',
    other: '기타',
  },
  codeFilesChanged: (count) => `코드 ${count}개 파일 변경`,
  llmExcerpts: (given, cut) =>
    `LLM에 diff 발췌 ${given}개 전달${cut > 0 ? ` (일부만 ${cut}개)` : ''}`,
  llmChangeCount: (count) => `LLM 변경 요약 ${count}개`,
  partialDiff: '(일부만 봄)',
  compactChangesNote:
    '댓글 길이 예산 때문에 더 짧은 수집 근거 목록으로 보여 줍니다.',
  direct: '직접',
  transitive: '전이',
  devMark: '(dev)',
  devOnly: '개발 의존성',
  kind: {
    upgrade: '업그레이드',
    downgrade: '다운그레이드',
    added: '추가',
    removed: '제거',
  },
  verdict: {
    safe: '✅ 안전',
    review: '🟡 검토 필요',
    risky: '🔴 위험',
    unknown: '⚪ 판정 없음',
  },
  status: {ok: '수집됨', partial: '일부만', failed: '실패', disabled: '꺼짐'},
  sources: {
    tarball: '배포물',
    files: '파일 diff',
    api: 'API',
    usage: '사용처',
    osv: '취약점',
    registry: 'registry',
    upstream: 'release',
    issues: '이슈',
  },
  lead: {
    risky: '머지 전에 확인이 필요한 위험 변경이 있습니다.',
    review: '사람이 검토할 항목이 있는 변경이 있습니다.',
    unknown: '판정할 근거가 부족한 변경이 있습니다.',
    safe: '수집한 근거에서 위험 신호를 찾지 못했습니다. 안전을 보증하지는 않습니다.',
    none: '분석한 패키지가 없습니다.',
  },
  counts: (analyzed, byVerdict, listed) =>
    [
      analyzed > 0
        ? `분석 ${analyzed}개${byVerdict ? `: ${byVerdict}` : ''}.`
        : '',
      listed > 0 ? `분석하지 않은 변경 ${listed}개.` : '',
    ]
      .filter(Boolean)
      .join(' '),
  moreInTable: (count) => `나머지 ${count}개는 아래 표를 보세요.`,
  guideHint: '판정 방식과 용어는 맨 아래 "이 리포트 읽는 법"에 있습니다.',
  sourceDeterministic: '결정론적 규칙',
  leadLlm: (reason, blocked) =>
    `${reason ? `LLM 판정, 결정론적 사유는 ${reason}` : 'LLM 판정 (결정론적 사유 없음)'}${blocked ? `, 수집 실패: ${blocked}` : ''}`,
  leadBlocked: (sources) => `수집 실패로 안전 판정 불가: ${sources}`,
  leadNone: (blocked, skipped) =>
    blocked
      ? `판정 근거 없음, 수집 실패: ${blocked}`
      : skipped
        ? '규칙에 걸린 것이 없고, LLM 호출 한도 밖이라 묻지 않음'
        : 'LLM과 결정론적 규칙 모두 판정하지 못함',
  llmLimited: (asked, analyzed) =>
    `분석한 ${analyzed}개 중 ${asked}개만 LLM에 물었습니다 (LLM 호출 한도).`,
  more: (count) => ` 외 ${count}건`,
  security: (resolved, introduced, remaining) =>
    `보안 변화: 해소 ${resolved}, 신규 ${introduced}, 남음 ${remaining}.`,
  securityTotal: (resolved, introduced, remaining) =>
    `전체 취약점 변화: 해소 ${resolved}, 신규 ${introduced}, 남음 ${remaining}.`,
  reasonShort: (r) => {
    switch (r.code) {
      case 'export-removed':
        return `쓰는 \`${r.name}\` 제거`
      case 'export-changed':
        return `쓰는 \`${r.name}\` 선언 변경`
      case 'entry-removed':
        return `\`${r.specifier}\` 타입 entry 사라짐`
      case 'vuln-introduced':
        return `새 취약점 ${r.ids.length}건`
      case 'vuln-remaining':
        return `남는 취약점 ${r.ids.length}건`
      case 'deprecated':
        return '대상 버전 deprecated'
      case 'install-script':
        return `\`${r.script}\` 스크립트 ${r.kind === 'added' ? '추가' : '변경'}`
      case 'repository-changed':
        return !r.to
          ? 'repository 사라짐'
          : r.from
            ? 'repository 변경'
            : 'repository 생김'
    }
  },
  axes: {diff: '📦 변경 내용', issues: '🛡️ 알려진 이슈', code: '🎯 우리 코드'},
  axisHeaders: ['축', '판정 근거', '수집한 범위'],
  noInstallScript: '설치 스크립트 추가나 변경 없음 (나머지는 LLM 해석 참고)',
  noReason: '없음',
  transitiveCode: '전이 의존성이라 사용처를 보지 않음',
  filesScope: (changed, added, removed) =>
    `파일 ${changed}개 변경 (추가 ${added}, 삭제 ${removed})`,
  apiScope: (specifier, condition, count) =>
    `API ${specifier}${condition ? ` ${condition} 조건` : ''} ${count}개 변경`,
  apiEntryRemoved: (specifier, condition) =>
    `API ${specifier}${condition ? ` ${condition} 조건` : ''} 타입 entry 사라짐`,
  apiNoChanges: '공개 API 변경 없음',
  apiNoTypes: '타입 선언이 없어 API 비교 안 함',
  manifestScope: (count) => `package.json ${count}건`,
  excerptScope: (chars, files) =>
    `diff 발췌 ${chars.toLocaleString('ko-KR')}자 수집 (파일 ${files}개)`,
  osvScope: (total, detailed, resolved) =>
    `OSV ID ${total}개 (상세 ${detailed}개 조회), 해소 ${resolved}`,
  issuesScope: (count) => `upstream 이슈 후보 ${count}개 (확정 아님)`,
  releasesScope: (count) => `범위 안 릴리즈 노트 ${count}개`,
  notDeprecated: 'deprecated 아님',
  codeScope: (total, sample, files, hits) =>
    sample < total
      ? `참조 지점 ${total}개 (보관한 ${sample}개 기준으로 파일 ${files}개, 바뀐 선언을 쓰는 지점 ${hits}개)`
      : `참조 지점 ${total}개 (파일 ${files}개), 바뀐 선언을 쓰는 지점 ${hits}개`,
  dependentsScope: (list) => `이 버전에 의존하는 패키지: ${list}`,
  shortestPath: (path) => `가장 짧은 의존 경로: ${path}`,
  rootImporter: '루트(.)',
  pathsTitle: '의존 경로 (lockfile 기준)',
  relationTitle: '바뀐 선언과 import 관계',
  ourCode: '우리 코드',
  relationKind: {removed: '제거', changed: '변경', via: '참조 타입 변경'},
  diagramCap: (files, exports, links) =>
    `그림에는 파일 ${files.total}개 중 ${files.shown}개, export ${exports.total}개 중 ${exports.shown}개, 연결 ${links.total}개 중 ${links.shown}개만 그렸습니다. 아래 목록이 파일마다 더 많이 보여 줍니다.`,
  checks: '규칙으로 찾은 확인 항목',
  noChecks: '결정론적 규칙에서 확인할 항목을 찾지 못했습니다.',
  memberKind: {added: '추가', removed: '제거', changed: '변경'},
  checkRemoved: (name, conditions, before, where) =>
    `${name}이(가) 제거됐습니다${paren(conditions)}${before ? `. 이전 선언: ${before}` : ''}. 쓰는 곳: ${where}. 이 코드를 고쳐야 올릴 수 있습니다.`,
  checkChanged: (name, conditions, detail, where, note) =>
    `${name} 선언이 바뀌었습니다${paren(conditions)}${detail ? `: ${detail}` : ''}.${note ? ` ${note}` : ''} 쓰는 곳: ${where}.`,
  adviceChanged: '타입 검사와 이 경로의 동작을 확인하세요.',
  adviceVia: '그 타입을 쓰는 부분을 확인하세요.',
  checkTypes: (count) =>
    `쓰는 export ${count}개의 타입 선언이 바뀌었습니다. 타입 검사를 실행하고, 바뀐 부분을 쓰는 코드의 동작을 확인하세요.`,
  checkCondition: (ours, other, count) =>
    `파일 확장자와 \`package.json\`의 \`type\`으로 보면 우리 파일은 모두 이 패키지를 ${ours} 조건으로 읽습니다. 같은 export의 ${other} 조건 변경 ${count}건은 "수집된 사실"에만 적었습니다.`,
  takenMembers: (changed, taken) =>
    changed
      ? `그중 우리 코드가 쓰는 멤버: ${changed}.`
      : `바뀐 멤버 중 우리 코드가 직접 쓰는 것은 없습니다 (쓰는 멤버: ${taken}; 그 멤버가 돌려주는 타입은 비교하지 않음).`,
  checkVia: (name, conditions, via, where, detail) =>
    `${name} 선언은 같고 참조하는 타입(${via})이 바뀌었습니다${paren(conditions)}${detail ? `: ${detail}` : ''}. 쓰는 곳: ${where}.`,
  checkEntry: (specifier, condition, where) =>
    `${specifier}${condition ? `(${condition})` : ''} 타입 entry가 사라졌습니다. 쓰는 곳: ${where}. 빌드와 타입 검사를 확인하세요.`,
  checkIntroduced: (vuln) =>
    `새로 생기는 취약점 ${vuln}. 우리 사용 방식이 영향 조건에 해당하는지 확인하세요.`,
  checkRemaining: (count, breakdown) =>
    `이 버전에도 남는 취약점 ${count}개${breakdown ? ` (${breakdown})` : ''}는 이 변경으로 해소되지 않습니다.`,
  checkDeprecated: (message) =>
    `대상 버전이 deprecated입니다: ${message}. 다른 버전을 검토하세요.`,
  checkInstallScript: (script, kind, command, length) =>
    `설치할 때 실행되는 ${script} 스크립트가 ${kind === 'added' ? '추가됐습니다' : '바뀌었습니다'}: ${command}${length ? ` (전체 ${length.toLocaleString('ko-KR')}자 중 앞부분)` : ''}. 이 스크립트와 그것이 실행하는 파일을 확인하세요. pnpm 10 이상은 빌드를 허용한 패키지에서만 실행합니다.`,
  checkRepository: (from, to) =>
    `${!to ? `repository 항목이 사라졌습니다 (이전: ${from})` : from ? `repository가 바뀌었습니다: ${from} → ${to}` : `이전 버전에 없던 repository가 생겼습니다: ${to}`}. 패키지를 관리하는 쪽이 바뀌었는지 확인하세요.`,
  checkBlocked: (source) =>
    `${source} 수집이 실패했습니다. 다시 실행하거나 직접 확인하세요.`,
  checkLlm:
    'LLM이 결정론적 하한보다 높게 판정했습니다. 아래 LLM 해석의 근거를 확인하세요.',
  laterClean: (version, checked, total, deprecation) =>
    ` OSV 매칭이 없는 가장 낮은 후속 버전: ${version} (후속 안정 버전 ${total}개 중 ${checked}개 조회, 호환성 미검증${deprecation.kind === 'deprecated' ? ', deprecated' : deprecation.kind === 'unknown' ? ', deprecated 여부 미확인' : ''}).`,
  checkLaterClean: (version, checked, deprecation) =>
    deprecation.kind === 'deprecated'
      ? `조회한 후속 안정 버전 ${checked}개 중 OSV 매칭이 없는 가장 낮은 버전은 ${version}이지만 npm에서 deprecated입니다: ${deprecation.message}. 이 버전으로 바꾸기 전에 deprecated 사유부터 확인하세요.`
      : deprecation.kind === 'unknown'
        ? `조회한 후속 안정 버전 ${checked}개 중 OSV 매칭이 없는 가장 낮은 버전은 ${version}입니다. deprecated 여부를 확인하지 못했고 호환성도 검증하지 않았으니, 둘 다 확인한 뒤 대상을 바꿔 다시 분석하세요.`
        : `조회한 후속 안정 버전 ${checked}개 중 OSV 매칭이 없는 가장 낮은 버전은 ${version}입니다. 호환성은 검증하지 않았으니 대상을 이 버전으로 바꿔 다시 분석하세요.`,
  checkLaterNone: (checked, total) =>
    `조회한 후속 안정 버전 ${checked}개 모두 OSV 매칭이 있습니다${total > checked ? ` (전체 ${total}개 중 처음 ${checked}개만 조회)` : ''}.`,
  checkLaterFailed:
    '후속 버전의 OSV 조회가 실패해 다른 버전을 제안하지 못했습니다.',
  laterScope: (checked, total, clean) =>
    `후속 버전 ${total}개 중 ${checked}개 조회${clean ? `, 매칭 없는 가장 낮은 버전 ${clean}` : ', 매칭 없는 버전 없음'}`,
  laterTitle: (checked, total) =>
    checked < total
      ? `후속 버전별 OSV 매칭 수 (전체 ${total}개 중 처음 ${checked}개)`
      : '후속 버전별 OSV 매칭 수',
  whereMore: (count) => `외 ${count}곳`,
  whereUnknown: '표시한 참조 지점 밖',
  severityTitle: '취약점 심각도',
  severityHeaders: ['구분', 'CRITICAL', 'HIGH', 'MODERATE', 'LOW', '미확인'],
  severityUnknown: '미확인',
  vulnGroup: {introduced: '신규', remaining: '남음', resolved: '해소'},
  severityNote: (detailed, total) =>
    `OSV ID 기준입니다. 상세는 ${total}개 중 ${detailed}개만 조회해 나머지는 심각도 미확인입니다.`,
  evidenceStatus: '근거 수집',
  facts: '수집된 사실',
  interpretation: 'LLM 해석',
  floor: '판정 근거',
  raised: '결정론적 근거로 판정을 올렸습니다.',
  manifest: 'package.json 변화',
  apiChanges: '공개 API 변화',
  apiStatus: {
    'entry-removed': '타입 entry 사라짐',
    'entry-added': '타입 entry 생김',
  },
  apiKind: {
    removed: '제거',
    added: '추가',
    changed: '변경',
    deprecated: 'deprecated 표시',
  },
  viaTypes: (list) => `참조 타입: ${list}`,
  usage: (shown, total) =>
    shown < total
      ? `참조 지점 ${total}개 (${shown}개 표시)`
      : `참조 지점 ${total}개`,
  usageNone: '우리 코드에서 이 패키지를 참조하는 곳을 찾지 못했습니다.',
  scriptUses: (shown, total) =>
    `\`package.json\` scripts에서 실행 ${total}곳${shown < total ? ` (${shown}곳 표시)` : ''}`,
  scriptsScope: (count) => `scripts에서 실행 ${count}곳`,
  vulnResolved: '이번 변경으로 벗어나는 취약점',
  vulnRemaining: '여전히 남는 취약점',
  vulnIntroduced: '이번 변경으로 새로 생기는 취약점',
  releasesInRange: (shown, total) =>
    shown < total
      ? `범위 안 릴리즈 노트 (전체 ${total}개 중 최신 ${shown}개)`
      : '범위 안 릴리즈 노트',
  laterVersions: (shown, total) =>
    shown < total
      ? `이후 버전 (전체 ${total}개 중 처음 ${shown}개)`
      : '이후 버전',
  issueCandidates: '관련 이슈 후보',
  deprecated: '대상 버전 deprecated',
  published: (days) => `대상 버전 배포 후 ${days}일`,
  dependents: '이 버전에 의존하는 패키지',
  diffExcerpt: (chars, omitted, toLlm) =>
    `diff 발췌 ${chars.toLocaleString('ko-KR')}자 수집, 생략 ${omitted}개 파일${toLlm === undefined ? '' : `, LLM에는 ${toLlm}개 파일 전달 (프롬프트 예산)`}`,
  summary: '변경 요약',
  knownIssues: '알려진 이슈',
  impact: '우리 코드 영향',
  recommendation: '권장 조치',
  llmFailed: 'LLM 분석 실패',
  llmNone: 'LLM이 설정되지 않아 결정론적 근거로만 판정했습니다.',
  llmSkipped: 'LLM 호출 한도 밖이라 결정론적 근거로만 판정했습니다.',
  unsupported: '지원하지 않는 출처라 건너뜀',
  listedTitle: (n) => `분석하지 않은 변경 ${n}개:`,
  listedAddedBy: (pkg) => `${pkg} 업그레이드로 새로 들어옴`,
  listedRemovedBy: (pkg) => `${pkg} 업그레이드로 빠짐`,
  listedBelow: (names) => `그 하위 ${names}`,
  listedNewDirect: '새 직접 의존성',
  listedGoneDirect: '빠진 직접 의존성',
  listedPlatform: '플랫폼별 패키지(os, cpu 제약)라 분석하지 않음',
  listedOverLimit: '분석 한도를 넘어 분석하지 않음',
  listedOtherAdded: '그 밖에 새로 들어옴',
  listedOtherRemoved: '그 밖에 빠짐',
  listedMore: (n, path) => `… +${n} (${path}에 전체 목록)`,
  addedTitle: (flagged, total) =>
    `새로 들어오는 패키지 ${total}개 중 ${flagged}개에 확인할 것이 있습니다:`,
  addedLead: (flagged, vulns, deprecated, scripts) =>
    `새로 들어오는 패키지 ${flagged}개에 확인할 것이 있습니다 (알려진 취약점 ${vulns}, deprecated ${deprecated}, 설치 스크립트 ${scripts}). 표 아래 목록을 보세요.`,
  addedVulns: (count, list) => `알려진 취약점 ${count}건 (${list})`,
  addedDeprecated: (message) => `deprecated: ${message}`,
  addedScript: '설치할 때 실행되는 스크립트 있음',
  addedOsvFailed: (total) =>
    `새로 들어오는 패키지 ${total}개의 취약점 조회가 실패했습니다. 다시 실행하거나 직접 확인하세요.`,
  listedFull: (path) => `전체 목록: ${path}`,
  compactNote: (path) =>
    `댓글 길이 예산 때문에 수집된 사실과 LLM 해석을 생략했습니다. 전체 결과: \`${path}\``,
  omittedDetails: (count) => `예산을 넘어 상세 ${count}개를 생략했습니다.`,
  omittedRows: (count, path) =>
    `표에서 ${count}행을 생략했습니다. 전체 결과: \`${path}\``,
  warnings: '경고',
  generated: '분석',
  guideTitle: '이 리포트 읽는 법',
  guide: [
    '**판정**: ✅ 안전은 수집한 근거에서 위험 신호를 찾지 못했다는 뜻이며 안전을 보증하지 않습니다. 🟡 검토 필요는 사람이 확인할 항목이 있다는 뜻, 🔴 위험은 그대로 올리면 문제가 될 근거가 있다는 뜻, ⚪ 판정 없음은 판정할 근거가 없다는 뜻입니다.',
    '**판정 규칙**: 결정론적 규칙(쓰는 export의 제거나 선언 변경, 쓰는 경로의 타입 entry 사라짐, 새로 생기거나 남는 취약점, deprecated, 설치할 때 실행되는 스크립트의 추가나 변경, repository 변경)이 하한을 정합니다. 최종 판정은 이 하한보다 낮아지지 않습니다. 하한이 없으면 LLM 판정을 쓰고, 둘 다 없으면 판정 없음입니다. 배포물, 파일 diff, API, 사용처, 취약점 조회 중 하나라도 실패하면 안전 판정을 줄 수 없습니다.',
    '**구분**: 직접은 `package.json`에 적은 의존성, 전이는 그 의존성이 끌어오는 패키지입니다. (dev)는 devDependencies를 통해서만 설치되고 런타임 의존성(dependencies, optionalDependencies)에서는 닿지 않는 패키지입니다. 판정에는 쓰지 않습니다.',
    '**근거 수집**: 수집됨은 조회가 성공했다는 뜻이지 문제가 없다는 뜻이 아닙니다. 일부만은 결과 일부가 빠졌다는 뜻입니다.',
    '**참조 지점**: git이 추적하는 JS, TS 파일에서 이 패키지를 가리키는 `import`, `export from`, `require()`, `import()` 문의 수입니다. 실제 실행 경로나 취약점 도달 가능성을 뜻하지 않습니다.',
    '**취약점**: OSV ID 단위로 셉니다. 해소는 이번 변경으로 벗어나는 것, 남음은 두 버전 모두 해당하는 것, 신규는 대상 버전에만 해당하는 것입니다.',
    '**새로 들어오는 패키지**: lockfile에 새로 생긴 패키지는 비교할 이전 버전이 없어 분석하지 않습니다. 알려진 취약점(OSV), deprecated, 설치할 때 실행되는 스크립트(npm lockfile에만 적혀 있음)만 확인해 목록으로 보여 주고, 판정에는 넣지 않습니다.',
    '**이슈 후보**: 대상 버전이 배포된 뒤 올라온 upstream 이슈 중 그 버전을 언급한 것입니다. 기능 요청, 문서, 질문으로 표시된 것은 뺍니다. 그 버전의 결함으로 확인된 것이 아니고, closed가 해결을 뜻하지도 않습니다.',
    '**LLM 해석**: 수집한 근거를 LLM이 읽고 쓴 추정입니다. 링크와 코드 위치는 bumplens가 근거 ID로 직접 만듭니다.',
  ],
  reason: (r) => {
    switch (r.code) {
      case 'export-removed':
        return `사용 중인 \`${r.name}\` 제거됨`
      case 'export-changed':
        return `사용 중인 \`${r.name}\` 선언 변경`
      case 'entry-removed':
        return `\`${r.specifier}\`${r.condition === 'both' ? '' : `(${r.condition})`} 타입 entry 사라짐`
      case 'vuln-introduced':
        return `새로 생기는 취약점: ${ids(r.ids)}`
      case 'vuln-remaining':
        return `여전히 남는 취약점: ${ids(r.ids)}`
      case 'deprecated':
        return `대상 버전이 deprecated: ${r.message}`
      case 'install-script':
        return `설치할 때 실행되는 \`${r.script}\` 스크립트 ${r.kind === 'added' ? '추가됨' : '변경됨'}`
      case 'repository-changed':
        return !r.to
          ? `repository 사라짐 (이전: \`${r.from}\`)`
          : r.from
            ? `repository 변경: \`${r.from}\` → \`${r.to}\``
            : `repository 생김: \`${r.to}\``
    }
  },
  blocked: (source) =>
    ({
      tarball: '배포물 분석 실패로 안전 판정을 줄 수 없습니다.',
      files: '파일 diff 실패로 안전 판정을 줄 수 없습니다.',
      api: 'API 분석 실패로 안전 판정을 줄 수 없습니다.',
      usage: '사용처 분석 실패로 안전 판정을 줄 수 없습니다.',
      osv: '취약점 조회 실패로 안전 판정을 줄 수 없습니다.',
    })[source],
}

const en: Messages = {
  title: 'bumplens dependency change analysis',
  noChanges: 'No dependency version changes.',
  headers: [
    'Package',
    'Version',
    'Type',
    'Main changes',
    'Verdict',
    'Reason',
    'Evidence',
  ],
  evidenceOk: 'all collected',
  changesTitle: 'What changed',
  decision: 'Verdict',
  rulesStricter: (llm) =>
    `The rules set a stricter verdict than the LLM (${llm}): check this reason before merging.`,
  beforeMerge: 'Before merging, check',
  noInterpretation:
    'The LLM added nothing beyond the verdict and the checks above.',
  changeDetails: (versions) => `Changes in detail (${versions})`,
  changeKind: {
    behavior: 'behavior change',
    feature: 'new feature',
    fix: 'bug fix',
    internal: 'internal change',
  },
  breakingTitle: '⚠️ May break existing code',
  ourApi: 'an API our code uses',
  appliesYes: (where) => `applies to our code${where ? `: ${where}` : ''}`,
  appliesNo: 'not in the usage shown',
  notesOnly: 'per the release notes',
  unseenNames: (names) => `names not in the evidence: ${names}`,
  evidence: 'Evidence',
  noLlmChanges:
    'No change in the LLM summary passed the evidence check, so the collected change evidence is shown as is. This does not mean nothing changed.',
  llmChangesFailed:
    'The LLM analysis failed, so the collected change evidence is shown as is.',
  llmChangesNone:
    'No LLM is configured, so the collected change evidence is shown as is.',
  llmChangesSkipped:
    'Past the LLM call limit, so the LLM was not asked and the collected change evidence is shown as is.',
  sourcesTitle:
    'Change evidence (changelog, release notes, changed files, package.json)',
  changelogTitle: (file, versions) => `${file} entries for ${versions}`,
  moreEntries: (count, truncated) =>
    count > 0
      ? `${count} more${truncated ? ', some left out over the cap' : ''}`
      : 'some left out over the cap',
  changelogNone: 'The package ships no changelog.',
  changelogUnparsed: (file) =>
    `${file} is there, but no version section in the range could be read. This does not mean nothing changed.`,
  changelogFailed: 'The changelog could not be read.',
  cut: '(body cut)',
  codeFilesTitle: 'Changed code files',
  bundleFilesTitle: 'Changed bundle files (no code outside bundles changed)',
  fileChange: {added: 'added', removed: 'removed', modified: 'modified'},
  lines: (count) => n(count, 'line'),
  otherFiles: (list) => `Other changed files: ${list}`,
  category: {
    code: 'code',
    bundle: 'bundle',
    types: 'types',
    changelog: 'changelog',
    docs: 'docs',
    test: 'tests',
    manifest: 'package.json',
    other: 'other',
  },
  codeFilesChanged: (count) => `${n(count, 'code file')} changed`,
  llmExcerpts: (given, cut) =>
    `${n(given, 'diff excerpt')} given to the LLM${cut > 0 ? ` (${cut} in part)` : ''}`,
  llmChangeCount: (count) =>
    n(count, 'change', 'changes') + ' in the LLM summary',
  partialDiff: '(partly seen)',
  compactChangesNote:
    'Shown as the shorter list of collected evidence to fit the comment.',
  direct: 'direct',
  transitive: 'transitive',
  devMark: ' (dev)',
  devOnly: 'development only',
  kind: {
    upgrade: 'upgrade',
    downgrade: 'downgrade',
    added: 'added',
    removed: 'removed',
  },
  verdict: {
    safe: '✅ safe',
    review: '🟡 review',
    risky: '🔴 risky',
    unknown: '⚪ unknown',
  },
  status: {
    ok: 'collected',
    partial: 'partial',
    failed: 'failed',
    disabled: 'off',
  },
  sources: {
    tarball: 'tarball',
    files: 'file diff',
    api: 'API',
    usage: 'usage',
    osv: 'vulnerabilities',
    registry: 'registry',
    upstream: 'releases',
    issues: 'issues',
  },
  lead: {
    risky: 'Some changes are risky and need a look before merging.',
    review: 'Some changes have items a person should review.',
    unknown: 'Some changes lack the evidence for a verdict.',
    safe: 'No risk signal was found in the collected evidence. This is not a guarantee of safety.',
    none: 'No package was analyzed.',
  },
  counts: (analyzed, byVerdict, listed) =>
    [
      analyzed > 0
        ? `Analyzed ${analyzed}${byVerdict ? `: ${byVerdict}` : ''}.`
        : '',
      listed > 0 ? `${listed} changes not analyzed.` : '',
    ]
      .filter(Boolean)
      .join(' '),
  moreInTable: (count) => `See the table below for the other ${count}.`,
  guideHint:
    'How verdicts are made is explained in "How to read this report" at the end.',
  sourceDeterministic: 'deterministic rule',
  leadLlm: (reason, blocked) =>
    `${reason ? `LLM verdict; the deterministic reason is ${reason}` : 'LLM verdict (no deterministic reason)'}${blocked ? `, collection failed: ${blocked}` : ''}`,
  leadBlocked: (sources) => `cannot be safe, collection failed: ${sources}`,
  leadNone: (blocked, skipped) =>
    blocked
      ? `no verdict, collection failed: ${blocked}`
      : skipped
        ? 'nothing matched the rules, and the LLM was not asked: past the LLM call limit'
        : 'neither the LLM nor the deterministic rules gave a verdict',
  llmLimited: (asked, analyzed) =>
    `The LLM was asked about only ${asked} of the ${analyzed} analyzed (LLM call limit).`,
  more: (count) => ` and ${count} more`,
  security: (resolved, introduced, remaining) =>
    `Security change: ${resolved} resolved, ${introduced} introduced, ${remaining} remaining.`,
  securityTotal: (resolved, introduced, remaining) =>
    `Vulnerabilities overall: ${resolved} resolved, ${introduced} introduced, ${remaining} remaining.`,
  reasonShort: (r) => {
    switch (r.code) {
      case 'export-removed':
        return `used \`${r.name}\` removed`
      case 'export-changed':
        return `used \`${r.name}\` changed`
      case 'entry-removed':
        return `\`${r.specifier}\` type entry gone`
      case 'vuln-introduced':
        return `${r.ids.length} new vulnerabilities`
      case 'vuln-remaining':
        return `${r.ids.length} remaining vulnerabilities`
      case 'deprecated':
        return 'target version deprecated'
      case 'install-script':
        return `\`${r.script}\` script ${r.kind}`
      case 'repository-changed':
        return !r.to
          ? 'repository removed'
          : r.from
            ? 'repository changed'
            : 'repository added'
    }
  },
  axes: {
    diff: '📦 What changed',
    issues: '🛡️ Known issues',
    code: '🎯 Our code',
  },
  axisHeaders: ['Area', 'Verdict signals', 'What was collected'],
  noInstallScript:
    'no install script added or changed (see the LLM interpretation for the rest)',
  noReason: 'none',
  transitiveCode: 'transitive, so usage is not scanned',
  filesScope: (changed, added, removed) =>
    `${n(changed, 'file')} changed (${added} added, ${removed} removed)`,
  apiScope: (specifier, condition, count) =>
    `API ${specifier}${condition ? ` ${condition}` : ''}: ${n(count, 'change')}`,
  apiEntryRemoved: (specifier, condition) =>
    `API ${specifier}${condition ? ` ${condition}` : ''}: type entry gone`,
  apiNoChanges: 'no public API changes',
  apiNoTypes: 'no type declarations, so the API was not compared',
  manifestScope: (count) => n(count, 'package.json change'),
  excerptScope: (chars, files) =>
    `diff excerpts ${chars.toLocaleString('en-US')} chars collected (${n(files, 'file')})`,
  osvScope: (total, detailed, resolved) =>
    `${n(total, 'OSV id')} (${detailed} with details), ${resolved} resolved`,
  issuesScope: (count) =>
    `${n(count, 'upstream issue candidate')} (unconfirmed)`,
  releasesScope: (count) => `${n(count, 'release note')} in range`,
  notDeprecated: 'not deprecated',
  codeScope: (total, sample, files, hits) =>
    sample < total
      ? `${n(total, 'reference')} (in the ${sample} kept: ${n(files, 'file')}, ${hits} use a changed declaration)`
      : `${n(total, 'reference')} (${n(files, 'file')}), ${hits} use a changed declaration`,
  dependentsScope: (list) => `depended on by ${list}`,
  shortestPath: (path) => `shortest dependency path: ${path}`,
  rootImporter: 'root (.)',
  pathsTitle: 'Dependency paths (from the lockfile)',
  relationTitle: 'Changed declarations and where they are imported',
  ourCode: 'our code',
  relationKind: {
    removed: 'removed',
    changed: 'changed',
    via: 'types it uses changed',
  },
  diagramCap: (files, exports, links) =>
    `The diagram shows ${files.shown} of ${files.total} files, ${exports.shown} of ${exports.total} exports and ${links.shown} of ${links.total} links; the list below shows more per file.`,
  checks: 'What the rules flag',
  noChecks: 'The deterministic rules found nothing to check.',
  memberKind: {added: 'added', removed: 'removed', changed: 'changed'},
  checkRemoved: (name, conditions, before, where) =>
    `${name} was removed${paren(conditions)}${before ? `. It was declared as ${before}` : ''}. Used at ${where}. That code must change before this upgrade.`,
  checkChanged: (name, conditions, detail, where, note) =>
    `The declaration of ${name} changed${paren(conditions)}${detail ? `: ${detail}` : ''}.${note ? ` ${note}` : ''} Used at ${where}.`,
  adviceChanged: 'Check type checking and the behavior of that path.',
  adviceVia: 'Check the parts that use those types.',
  checkTypes: (count) =>
    `The type declarations of ${count} exports our code uses changed. Run the type check, and check the behavior of the code that uses what changed.`,
  checkCondition: (ours, other, count) =>
    `By their extensions and the \`type\` in \`package.json\`, all our files read this package under the ${ours} condition. ${count === 1 ? `The 1 change of the same exports under ${other} is` : `The ${count} changes of the same exports under ${other} are`} listed only in the collected facts.`,
  takenMembers: (changed, taken) =>
    changed
      ? `Of those, our code takes ${changed}.`
      : `Our code takes none of the changed members directly (it takes ${taken}; the types they return are not compared).`,
  checkVia: (name, conditions, via, where, detail) =>
    `${name} is declared the same, but types it references (${via}) changed${paren(conditions)}${detail ? `: ${detail}` : ''}. Used at ${where}.`,
  checkEntry: (specifier, condition, where) =>
    `The type entry for ${specifier}${paren(condition)} is gone. Used at ${where}. Check the build and type checking.`,
  checkIntroduced: (vuln) =>
    `New vulnerability ${vuln}. Check whether our usage meets its conditions.`,
  checkRemaining: (count, breakdown) =>
    `${count} vulnerabilities${breakdown ? ` (${breakdown})` : ''} remain in this version; this change does not resolve them.`,
  checkDeprecated: (message) =>
    `The target version is deprecated: ${message}. Consider another version.`,
  checkInstallScript: (script, kind, command, length) =>
    `The ${script} script, which runs on install, was ${kind}: ${command}${length ? ` (the start of ${length.toLocaleString('en-US')} characters)` : ''}. Check it and the files it runs. pnpm 10 and later run it only for packages allowed to build.`,
  checkRepository: (from, to) =>
    `${!to ? `The repository was removed (it was ${from})` : from ? `The repository changed from ${from} to ${to}` : `A repository the previous version did not have was added: ${to}`}. Check whether the package changed hands.`,
  checkBlocked: (source) =>
    `Collecting ${source} failed. Rerun or check it by hand.`,
  checkLlm:
    'The LLM rated this higher than the deterministic floor. Check the evidence in the LLM interpretation below.',
  laterClean: (version, checked, total, deprecation) =>
    ` Lowest later version with no OSV match: ${version} (${checked} of ${total} later stable versions looked up, compatibility not checked${deprecation.kind === 'deprecated' ? ', deprecated' : deprecation.kind === 'unknown' ? ', deprecation unknown' : ''}).`,
  checkLaterClean: (version, checked, deprecation) =>
    deprecation.kind === 'deprecated'
      ? `Of the ${checked} later stable versions looked up, the lowest with no OSV match is ${version}, but npm marks it deprecated: ${deprecation.message}. Read why before retargeting to it.`
      : deprecation.kind === 'unknown'
        ? `Of the ${checked} later stable versions looked up, the lowest with no OSV match is ${version}. Whether it is deprecated could not be checked and compatibility was not checked; check both, then retarget and analyze again.`
        : `Of the ${checked} later stable versions looked up, the lowest with no OSV match is ${version}. Compatibility was not checked; retarget to it and analyze again.`,
  checkLaterNone: (checked, total) =>
    `All ${checked} later stable versions looked up match OSV entries${total > checked ? ` (the first ${checked} of ${total})` : ''}.`,
  checkLaterFailed:
    'The OSV lookup of later versions failed, so no other version is suggested.',
  laterScope: (checked, total, clean) =>
    `${checked} of ${total} later versions looked up, ${clean ? `lowest without a match ${clean}` : 'none without a match'}`,
  laterTitle: (checked, total) =>
    checked < total
      ? `OSV matches per later version (first ${checked} of ${total})`
      : 'OSV matches per later version',
  whereMore: (count) => `and ${count} more`,
  whereUnknown: 'outside the listed references',
  severityTitle: 'Vulnerability severity',
  severityHeaders: ['Group', 'CRITICAL', 'HIGH', 'MODERATE', 'LOW', 'Unknown'],
  severityUnknown: 'unknown',
  vulnGroup: {
    introduced: 'introduced',
    remaining: 'remaining',
    resolved: 'resolved',
  },
  severityNote: (detailed, total) =>
    `Counted by OSV id. Details were fetched for ${detailed} of ${total}, so the rest have unknown severity.`,
  evidenceStatus: 'Evidence collection',
  facts: 'Collected facts',
  interpretation: 'LLM interpretation',
  floor: 'Verdict floor',
  raised: 'The verdict was raised by deterministic evidence.',
  manifest: 'package.json changes',
  apiChanges: 'Public API changes',
  apiStatus: {
    'entry-removed': 'type entry gone',
    'entry-added': 'type entry added',
  },
  apiKind: {
    removed: 'removed',
    added: 'added',
    changed: 'changed',
    deprecated: 'deprecated',
  },
  viaTypes: (list) => `via ${list}`,
  usage: (shown, total) =>
    shown < total
      ? `${n(total, 'reference')} (${shown} shown)`
      : n(total, 'reference'),
  usageNone: 'No reference to this package was found in our code.',
  scriptUses: (shown, total) =>
    `Run in \`package.json\` scripts: ${total}${shown < total ? ` (${shown} shown)` : ''}`,
  scriptsScope: (count) => `run in ${n(count, 'script')}`,
  vulnResolved: 'Vulnerabilities this change moves out of',
  vulnRemaining: 'Vulnerabilities still present',
  vulnIntroduced: 'Vulnerabilities introduced by this change',
  releasesInRange: (shown, total) =>
    shown < total
      ? `Release notes in range (newest ${shown} of ${total})`
      : 'Release notes in range',
  laterVersions: (shown, total) =>
    shown < total
      ? `Later versions (first ${shown} of ${total})`
      : 'Later versions',
  issueCandidates: 'Related issue candidates',
  deprecated: 'Target version deprecated',
  published: (days) => `Target version published ${days} days ago`,
  dependents: 'Depended on by',
  diffExcerpt: (chars, omitted, toLlm) =>
    `diff excerpts ${chars.toLocaleString('en-US')} chars collected, ${n(omitted, 'file')} omitted${toLlm === undefined ? '' : `, ${n(toLlm, 'file')} given to the LLM (prompt budget)`}`,
  summary: 'Changes',
  knownIssues: 'Known issues',
  impact: 'Impact on our code',
  recommendation: 'Recommendation',
  llmFailed: 'LLM analysis failed',
  llmNone: 'No LLM configured; the verdict uses deterministic evidence only.',
  llmSkipped:
    'Past the LLM call limit; the verdict uses deterministic evidence only.',
  unsupported: 'Skipped unsupported sources',
  listedTitle: (n) => `${n} ${n === 1 ? 'change' : 'changes'} not analyzed:`,
  listedAddedBy: (pkg) => `Added with the ${pkg} upgrade`,
  listedRemovedBy: (pkg) => `Removed with the ${pkg} upgrade`,
  listedBelow: (names) => `and below them ${names}`,
  listedNewDirect: 'New direct dependencies',
  listedGoneDirect: 'Removed direct dependencies',
  listedPlatform:
    'Platform-specific packages (os or cpu constraint), not analyzed',
  listedOverLimit: 'Over the analysis limit, not analyzed',
  listedOtherAdded: 'Other additions',
  listedOtherRemoved: 'Other removals',
  listedMore: (n, path) => `… +${n} (full list in ${path})`,
  addedTitle: (flagged, total) =>
    `${flagged} of ${n(total, 'new package')} need a look:`,
  addedLead: (flagged, vulns, deprecated, scripts) =>
    `${n(flagged, 'new package')} ${flagged === 1 ? 'needs' : 'need'} a look (known vulnerabilities ${vulns}, deprecated ${deprecated}, install scripts ${scripts}): see the list below the table.`,
  addedVulns: (count, list) =>
    `${n(count, 'known vulnerability', 'known vulnerabilities')} (${list})`,
  addedDeprecated: (message) => `deprecated: ${message}`,
  addedScript: 'runs a script on install',
  addedOsvFailed: (total) =>
    `The vulnerability lookup for the ${n(total, 'new package')} failed. Run again or check them yourself.`,
  listedFull: (path) => `Full list: ${path}`,
  compactNote: (path) =>
    `Collected facts and the LLM interpretation were left out to fit the comment. Full result: \`${path}\``,
  omittedDetails: (count) =>
    `${count} details omitted to stay within the comment budget.`,
  omittedRows: (count, path) =>
    `${count} rows omitted from the table. Full result: \`${path}\``,
  warnings: 'Warnings',
  generated: 'analyzed',
  guideTitle: 'How to read this report',
  guide: [
    '**Verdict**: ✅ safe means no risk signal was found in the collected evidence; it is not a guarantee. 🟡 review means there are items a person should check, 🔴 risky means there is evidence the upgrade will cause problems as is, and ⚪ unknown means there was nothing to base a verdict on.',
    '**Rules**: deterministic rules (a used export removed or redeclared, the type entry of a used path gone, new or remaining vulnerabilities, deprecation, an install script added or changed, a repository change) set a floor. The final verdict is never below that floor. Without a floor the LLM verdict is used, and with neither the verdict is unknown. If the tarball, file diff, API, usage or vulnerability lookup fails, the verdict cannot be safe.',
    '**Type**: direct is a dependency written in `package.json`, transitive is a package those bring in. (dev) marks a package installed only through devDependencies, which no runtime dependency (dependencies, optionalDependencies) reaches. It does not change the verdict.',
    '**Evidence collection**: collected means the lookup succeeded, not that nothing is wrong. Partial means some results are missing.',
    '**References**: the number of `import`, `export from`, `require()` and `import()` statements that point at this package in git-tracked JS and TS files. They do not mean the code runs or that a vulnerability is reachable.',
    '**Vulnerabilities**: counted by OSV id. Resolved ones affect only the old version, remaining ones affect both, and introduced ones affect only the target version.',
    '**New packages**: a package new to the lockfile has no older version to compare with and is not analyzed. Only its known vulnerabilities (OSV), its deprecation and a script it runs on install (which only npm lockfiles record) are checked and listed; they do not enter a verdict.',
    '**Issue candidates**: upstream issues opened since the target version was published that mention it, without those marked as a feature request, documentation or a question. They are not confirmed defects of that version, and closed does not mean fixed.',
    '**LLM interpretation**: the LLM reading of the collected evidence, which includes guesses. Links and code locations are built by bumplens from evidence ids.',
  ],
  reason: (r) => {
    switch (r.code) {
      case 'export-removed':
        return `\`${r.name}\`, which we use, was removed`
      case 'export-changed':
        return `the declaration of \`${r.name}\`, which we use, changed`
      case 'entry-removed':
        return `the type entry for \`${r.specifier}\`${r.condition === 'both' ? '' : ` (${r.condition})`} is gone`
      case 'vuln-introduced':
        return `introduces ${ids(r.ids)}`
      case 'vuln-remaining':
        return `still affected by ${ids(r.ids)}`
      case 'deprecated':
        return `target version is deprecated: ${r.message}`
      case 'install-script':
        return `the \`${r.script}\` script, which runs on install, was ${r.kind}`
      case 'repository-changed':
        return !r.to
          ? `the repository was removed (it was \`${r.from}\`)`
          : r.from
            ? `the repository changed from \`${r.from}\` to \`${r.to}\``
            : `a repository was added: \`${r.to}\``
    }
  },
  blocked: (source) =>
    ({
      tarball:
        'The tarball could not be analyzed, so the verdict cannot be safe.',
      files: 'The file diff failed, so the verdict cannot be safe.',
      api: 'The API diff failed, so the verdict cannot be safe.',
      usage: 'The usage scan failed, so the verdict cannot be safe.',
      osv: 'The vulnerability lookup failed, so the verdict cannot be safe.',
    })[source],
}

export const MESSAGES: Record<Language, Messages> = {ko, en}
