import {resolve} from 'node:path'
import {parseArgs} from 'node:util'

import {runOk} from './exec.ts'
import {collectBumps} from './lockfile/index.ts'

export interface Io {
  stdout: (s: string) => void
  stderr: (s: string) => void
}

const defaultIo: Io = {
  stdout: (s) => process.stdout.write(s),
  stderr: (s) => process.stderr.write(s),
}

const USAGE = `Usage:
  bumplens analyze --base <ref> [--head <ref>] [--lockfile <path>] [--cwd <dir>]
`

class UsageError extends Error {}

async function revParse(cwd: string, ref: string): Promise<string> {
  return (
    await runOk('git', ['rev-parse', '--verify', `${ref}^{commit}`], {cwd})
  ).trim()
}

async function analyze(args: string[], io: Io): Promise<number> {
  const {values} = parseArgs({
    args,
    options: {
      base: {type: 'string'},
      head: {type: 'string'},
      lockfile: {type: 'string'},
      cwd: {type: 'string'},
    },
    strict: true,
    allowPositionals: false,
  })
  if (!values.base) throw new UsageError('--base is required')
  for (const [name, value] of Object.entries(values)) {
    if (value === '') throw new UsageError(`--${name} needs a value`)
  }
  const cwd = resolve(values.cwd ?? '.')
  if (values.head) {
    const [head, current] = await Promise.all([
      revParse(cwd, values.head),
      revParse(cwd, 'HEAD'),
    ])
    if (head !== current) {
      throw new UsageError(
        `--head ${values.head} is not the checked-out HEAD; check out that commit first`,
      )
    }
  }
  const result = await collectBumps({
    cwd,
    base: values.base,
    ...(values.lockfile ? {lockfile: values.lockfile} : {}),
  })
  io.stdout(`${JSON.stringify(result, null, 2)}\n`)
  return 0
}

export async function main(
  argv: string[],
  io: Io = defaultIo,
): Promise<number> {
  const [command, ...rest] = argv
  try {
    if (command === 'analyze') return await analyze(rest, io)
    throw new UsageError(
      command ? `Unknown command ${command}` : 'Missing command',
    )
  } catch (error) {
    const message = (error as Error).message
    if (
      error instanceof UsageError ||
      (error as {code?: string}).code?.startsWith('ERR_PARSE_ARGS')
    ) {
      io.stderr(`${message}\n\n${USAGE}`)
      return 2
    }
    io.stderr(`bumplens: ${message}\n`)
    return 1
  }
}
