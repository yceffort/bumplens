// Runs the LLM on fixed evidence several times and scores each answer against eval/*/expect.json.
// It calls a real model, so it is not part of `pnpm check`:
//   BUMPLENS_LLM_COMMAND="claude -p --tools ''" pnpm eval --runs 3 --language en
import {existsSync, readdirSync, readFileSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {parseArgs} from 'node:util'

import type {PackageEvidence} from '../src/evidence.ts'
import {parseLanguage} from '../src/i18n.ts'
import {type LlmResult, parseLlmResponse} from '../src/llm/parse.ts'
import {buildPrompt} from '../src/llm/prompt.ts'
import {selectProvider} from '../src/llm/provider.ts'
import {type Expect, type RunScore, score, summarize} from './eval-score.ts'

const {values} = parseArgs({
  options: {
    runs: {type: 'string', default: '3'},
    case: {type: 'string'},
    language: {type: 'string', default: 'en'},
    out: {type: 'string'},
    // Score the answers an earlier --out saved again, without the LLM: for a changed expectation.
    from: {type: 'string'},
  },
})
type Saved = Record<
  string,
  {runs: RunScore[]; failed: number; answers: LlmResult[]}
>
const saved = values.from
  ? (JSON.parse(readFileSync(values.from, 'utf8')) as Saved)
  : undefined
const runs = Number(values.runs)
const language = parseLanguage(values.language as string)
const env = process.env
const maxTokens = env.BUMPLENS_LLM_MAX_TOKENS
if (maxTokens && !/^\d+$/.test(maxTokens)) {
  console.error('BUMPLENS_LLM_MAX_TOKENS must be a whole number')
  process.exit(1)
}
const provider = selectProvider({
  ...(env.BUMPLENS_LLM_COMMAND ? {command: env.BUMPLENS_LLM_COMMAND} : {}),
  ...(env.BUMPLENS_LLM_BASE_URL ? {baseUrl: env.BUMPLENS_LLM_BASE_URL} : {}),
  ...(env.BUMPLENS_LLM_MODEL ? {model: env.BUMPLENS_LLM_MODEL} : {}),
  ...(env.BUMPLENS_LLM_API_KEY ? {apiKey: env.BUMPLENS_LLM_API_KEY} : {}),
  ...(maxTokens ? {maxTokens: Number(maxTokens)} : {}),
})
if (!provider && !saved) {
  console.error(
    'Set BUMPLENS_LLM_COMMAND, or BUMPLENS_LLM_BASE_URL and BUMPLENS_LLM_MODEL.',
  )
  process.exit(1)
}

const root = join(import.meta.dirname, '..', 'eval')
const cases = readdirSync(root).filter(
  (name) =>
    existsSync(join(root, name, 'expect.json')) &&
    (!values.case || name === values.case),
)
if (cases.length === 0) {
  console.error(
    `No eval case${values.case ? ` named ${values.case}` : ''} in ${root}.`,
  )
  process.exit(1)
}
const report: Saved = {}
const sections: string[] = []
const errors: string[] = []
for (const name of cases) {
  const evidence = JSON.parse(
    readFileSync(join(root, name, 'evidence.json'), 'utf8'),
  ) as PackageEvidence
  const expect = JSON.parse(
    readFileSync(join(root, name, 'expect.json'), 'utf8'),
  ) as Expect
  const scored: RunScore[] = []
  const kept: LlmResult[] = []
  let failed = 0
  const earlier = saved?.[name]
  if (saved) {
    if (!earlier) continue
    for (const result of earlier.answers) {
      scored.push(score(result, expect))
      kept.push(result)
    }
    failed = earlier.failed
  } else if (provider) {
    const {system, user, refs, usageComplete} = buildPrompt(evidence, language)
    // A call that fails is reported with its reason, never scored as a bad answer.
    const answers = await Promise.all(
      Array.from({length: runs}, () =>
        provider.complete(system, user).catch((error: unknown) => {
          errors.push(
            `${name}: ${error instanceof Error ? error.message : String(error)}`,
          )
          return ''
        }),
      ),
    )
    for (const text of answers) {
      const {result} = parseLlmResponse(text, refs, {
        usageComplete,
        evidence: user,
      })
      if (result) {
        scored.push(score(result, expect))
        kept.push(result)
      } else failed++
    }
  }
  // The answers go into --out, so a flagged item can be read: a model error or a loose pattern.
  report[name] = {runs: scored, failed, answers: kept}
  sections.push(summarize(name, expect, scored, failed))
}
console.log(
  [
    `## bumplens eval (${saved ? `answers from ${values.from}` : `${provider?.label}, ${language}, ${runs} runs`})`,
    '',
    ...sections,
  ].join('\n\n'),
)
if (values.out)
  writeFileSync(values.out, `${JSON.stringify(report, null, 2)}\n`)
for (const error of errors) console.error(`LLM call failed: ${error}`)
// No scored run in a case means there is nothing to compare: fail, so a script never reads it as a pass.
if (
  Object.keys(report).length === 0 ||
  Object.values(report).some((r) => r.runs.length === 0)
)
  process.exit(1)
