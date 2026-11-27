import {createHash} from 'node:crypto'
import {mkdirSync, readFileSync, renameSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'

export interface AnswerCache {
  read(): string | undefined
  /** Keeps an answer that parsed. A cache that cannot be written costs a later call, not this run. */
  write(answer: string): void
}

/**
 * The answer kept for one prompt in `dir`, keyed by the provider and the prompt byte for byte, so
 * any change to the evidence, the instructions or the model asks again.
 */
export function answerCache(
  dir: string,
  provider: string,
  system: string,
  user: string,
): AnswerCache {
  const key = createHash('sha256')
    .update(JSON.stringify([provider, system, user]))
    .digest('hex')
  const path = join(dir, `${key}.txt`)
  return {
    read() {
      try {
        return readFileSync(path, 'utf8')
      } catch {
        return undefined
      }
    },
    write(answer) {
      try {
        mkdirSync(dir, {recursive: true})
        // Renamed into place, so a run stopped midway leaves no half-written answer.
        const partial = `${path}.${process.pid}.tmp`
        writeFileSync(partial, answer)
        renameSync(partial, path)
      } catch {
        // Not kept; the next run asks the LLM again.
      }
    },
  }
}
