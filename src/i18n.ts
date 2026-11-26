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

export const LANGUAGE_NAME: Record<Language, string> = {
  ko: 'Korean',
  en: 'English',
}

export interface Messages {
  title: string
  noChanges: string
  headers: [string, string, string, string, string]
  evidenceOk: string
  direct: string
  transitive: string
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
  evidenceStatus: string
  facts: string
  interpretation: string
  floor: string
  raised: string
  manifest: string
  apiChanges: string
  usage: (shown: number, total: number) => string
  usageNone: string
  vulnResolved: string
  vulnRemaining: string
  vulnIntroduced: string
  releasesInRange: string
  laterVersions: string
  issueCandidates: string
  deprecated: string
  published: (days: number) => string
  dependents: string
  diffExcerpt: (chars: number, omitted: number) => string
  summary: string
  knownIssues: string
  impact: string
  recommendation: string
  llmFailed: string
  llmNone: string
  notAnalyzed: string
  unsupported: string
  omittedDetails: (count: number) => string
  omittedRows: (count: number, path: string) => string
  warnings: string
  reason: (reason: FloorReason) => string
  blocked: (source: BlockedSource) => string
}

const ko: Messages = {
  title: 'bumplens 의존성 변경 분석',
  noChanges: '의존성 버전 변경이 없습니다.',
  headers: ['패키지', '버전', '구분', '판정', '근거'],
  evidenceOk: '정상',
  direct: '직접',
  transitive: '전이',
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
  status: {ok: '정상', partial: '일부', failed: '실패', disabled: '꺼짐'},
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
  evidenceStatus: '근거 상태',
  facts: '수집된 사실',
  interpretation: 'LLM 해석',
  floor: '판정 근거',
  raised: '결정론적 근거로 판정을 올렸습니다.',
  manifest: 'package.json 변화',
  apiChanges: '공개 API 변화',
  usage: (shown, total) =>
    shown < total ? `사용처 ${total}곳 (${shown}곳 표시)` : `사용처 ${total}곳`,
  usageNone: '우리 코드에서 직접 사용하는 곳을 찾지 못했습니다.',
  vulnResolved: '이번 변경으로 벗어나는 취약점',
  vulnRemaining: '여전히 남는 취약점',
  vulnIntroduced: '이번 변경으로 새로 생기는 취약점',
  releasesInRange: '범위 안 릴리즈 노트',
  laterVersions: '이후 버전',
  issueCandidates: '관련 이슈 후보',
  deprecated: '대상 버전 deprecated',
  published: (days) => `대상 버전 배포 후 ${days}일`,
  dependents: '이 버전에 의존하는 패키지',
  diffExcerpt: (chars, omitted) =>
    `diff 발췌 ${chars.toLocaleString('ko-KR')}자, 생략 ${omitted}개 파일`,
  summary: '변경 요약',
  knownIssues: '알려진 이슈',
  impact: '우리 코드 영향',
  recommendation: '권장 조치',
  llmFailed: 'LLM 분석 실패',
  llmNone: 'LLM이 설정되지 않아 결정론적 근거로만 판정했습니다.',
  notAnalyzed: '분석하지 않은 변경',
  unsupported: '지원하지 않는 출처라 건너뜀',
  omittedDetails: (count) => `예산을 넘어 상세 ${count}개를 생략했습니다.`,
  omittedRows: (count, path) =>
    `표에서 ${count}행을 생략했습니다. 전체 결과: \`${path}\``,
  warnings: '경고',
  reason: (r) => {
    switch (r.code) {
      case 'export-removed':
        return `사용 중인 \`${r.name}\` 제거됨`
      case 'export-changed':
        return `사용 중인 \`${r.name}\` 선언 변경`
      case 'entry-removed':
        return `\`${r.specifier}\`(${r.condition}) 타입 entry 사라짐`
      case 'vuln-introduced':
        return `새로 생기는 취약점: ${ids(r.ids)}`
      case 'vuln-remaining':
        return `여전히 남는 취약점: ${ids(r.ids)}`
      case 'deprecated':
        return `대상 버전이 deprecated: ${r.message}`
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
  headers: ['Package', 'Version', 'Type', 'Verdict', 'Evidence'],
  evidenceOk: 'ok',
  direct: 'direct',
  transitive: 'transitive',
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
  status: {ok: 'ok', partial: 'partial', failed: 'failed', disabled: 'off'},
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
  evidenceStatus: 'Evidence status',
  facts: 'Collected facts',
  interpretation: 'LLM interpretation',
  floor: 'Verdict floor',
  raised: 'The verdict was raised by deterministic evidence.',
  manifest: 'package.json changes',
  apiChanges: 'Public API changes',
  usage: (shown, total) =>
    shown < total
      ? `${total} usage sites (${shown} shown)`
      : `${total} usage sites`,
  usageNone: 'No direct usage found in our code.',
  vulnResolved: 'Vulnerabilities this change moves out of',
  vulnRemaining: 'Vulnerabilities still present',
  vulnIntroduced: 'Vulnerabilities introduced by this change',
  releasesInRange: 'Release notes in range',
  laterVersions: 'Later versions',
  issueCandidates: 'Related issue candidates',
  deprecated: 'Target version deprecated',
  published: (days) => `Target version published ${days} days ago`,
  dependents: 'Depended on by',
  diffExcerpt: (chars, omitted) =>
    `diff excerpts ${chars.toLocaleString('en-US')} chars, ${omitted} files omitted`,
  summary: 'Changes',
  knownIssues: 'Known issues',
  impact: 'Impact on our code',
  recommendation: 'Recommendation',
  llmFailed: 'LLM analysis failed',
  llmNone: 'No LLM configured; the verdict uses deterministic evidence only.',
  notAnalyzed: 'Not analyzed',
  unsupported: 'Skipped unsupported sources',
  omittedDetails: (count) =>
    `${count} details omitted to stay within the comment budget.`,
  omittedRows: (count, path) =>
    `${count} rows omitted from the table. Full result: \`${path}\``,
  warnings: 'Warnings',
  reason: (r) => {
    switch (r.code) {
      case 'export-removed':
        return `\`${r.name}\`, which we use, was removed`
      case 'export-changed':
        return `the declaration of \`${r.name}\`, which we use, changed`
      case 'entry-removed':
        return `the type entry for \`${r.specifier}\` (${r.condition}) is gone`
      case 'vuln-introduced':
        return `introduces ${ids(r.ids)}`
      case 'vuln-remaining':
        return `still affected by ${ids(r.ids)}`
      case 'deprecated':
        return `target version is deprecated: ${r.message}`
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
