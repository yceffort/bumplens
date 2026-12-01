import {run} from '../exec.ts'
import {makeWorkdir} from '../registry.ts'

export interface LlmProvider {
  label: string
  /** Tells backends apart for kept answers: the endpoint and model, or the whole command. */
  id?: string
  complete(system: string, user: string): Promise<string>
}

/**
 * How long one answer may take. An answer for a large bump (twelve changes, the checks and the
 * evidence they cite) took four minutes in a real run; a timeout loses the package's analysis.
 */
const LLM_TIMEOUT_MS = 600_000

/**
 * The output tokens an answer may take, sent as `max_tokens`. Left out, the endpoint decides, and a
 * LiteLLM proxy gives an Anthropic model 4,096: the answer for a large bump is longer than that and
 * came back cut in the middle of its JSON.
 */
export const LLM_MAX_TOKENS = 16_000

export function httpProvider(opts: {
  baseUrl: string
  model: string
  apiKey?: string
  /** Output tokens to ask for (`LLM_MAX_TOKENS` when left out); 0 sends no limit, for a model that refuses the field. */
  maxTokens?: number
  timeoutMs?: number
  fetchImpl?: typeof fetch
}): LlmProvider {
  const fetchImpl = opts.fetchImpl ?? fetch
  const maxTokens = opts.maxTokens ?? LLM_MAX_TOKENS
  // Digits enough to read as Infinity pass a check for digits and would go out as `null`.
  if (!Number.isSafeInteger(maxTokens) || maxTokens < 0)
    throw new Error('llm-max-tokens must be a whole number')
  const url = `${opts.baseUrl.replace(/\/+$/, '')}/chat/completions`
  return {
    label: opts.model,
    id: `${url} ${opts.model}`,
    async complete(system, user) {
      const response = await fetchImpl(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(opts.apiKey ? {authorization: `Bearer ${opts.apiKey}`} : {}),
        },
        body: JSON.stringify({
          model: opts.model,
          messages: [
            {role: 'system', content: system},
            {role: 'user', content: user},
          ],
          ...(maxTokens > 0 ? {max_tokens: maxTokens} : {}),
        }),
        signal: AbortSignal.timeout(opts.timeoutMs ?? LLM_TIMEOUT_MS),
      })
      if (!response.ok) {
        throw new Error(
          `LLM endpoint responded ${response.status}: ${(await response.text()).slice(0, 200)}`,
        )
      }
      const data = (await response.json()) as {
        choices?: {message?: {content?: unknown}; finish_reason?: unknown}[]
        usage?: {completion_tokens?: unknown}
      }
      const choice = data.choices?.[0]
      // A cut answer is not the JSON asked for, and the same prompt would be cut at the same place:
      // it is an error of its own, so the caller neither reads it as a bad answer nor asks again.
      if (choice?.finish_reason === 'length') {
        const tokens = data.usage?.completion_tokens
        throw new Error(
          `LLM answer was cut at the output token limit${typeof tokens === 'number' ? ` after ${tokens} tokens` : ''} (max_tokens sent: ${maxTokens > 0 ? maxTokens : 'none'})`,
        )
      }
      const content = choice?.message?.content
      if (typeof content !== 'string')
        throw new Error('LLM response has no choices[0].message.content')
      return content
    },
  }
}

/**
 * Runs a command with the prompt on stdin. It starts in an empty temporary directory, so the
 * repository is not its working directory; this is not a sandbox, and the command can still read
 * whatever the account running it can.
 */
export function commandProvider(opts: {
  command: string
  timeoutMs?: number
}): LlmProvider {
  return {
    label: opts.command.trim().split(/\s+/)[0] ?? 'command',
    // The label is the first word only; `claude --model a` and `claude --model b` differ.
    id: opts.command,
    async complete(system, user) {
      const work = await makeWorkdir('llm')
      try {
        const result = await run('sh', ['-c', opts.command], {
          cwd: work.dir,
          input: `${system}\n\n${user}`,
          timeoutMs: opts.timeoutMs ?? LLM_TIMEOUT_MS,
        })
        if (result.code !== 0) {
          throw new Error(
            `LLM command exited ${result.code}: ${result.stderr.trim().slice(0, 200)}`,
          )
        }
        return result.stdout
      } finally {
        await work.cleanup()
      }
    },
  }
}

export function selectProvider(opts: {
  baseUrl?: string
  model?: string
  apiKey?: string
  maxTokens?: number
  command?: string
}): LlmProvider | null {
  if (opts.command) return commandProvider({command: opts.command})
  if (opts.baseUrl && opts.model) {
    return httpProvider({
      baseUrl: opts.baseUrl,
      model: opts.model,
      ...(opts.apiKey ? {apiKey: opts.apiKey} : {}),
      ...(opts.maxTokens === undefined ? {} : {maxTokens: opts.maxTokens}),
    })
  }
  return null
}
