import {spawn} from 'node:child_process'

export interface RunOptions {
  cwd?: string
  input?: string
  timeoutMs?: number
  env?: NodeJS.ProcessEnv
}

export interface RunResult {
  stdout: string
  stderr: string
  /** Exit code, or -1 when the process timed out or could not start. */
  code: number
}

export function run(
  cmd: string,
  args: string[],
  opts: RunOptions = {},
): Promise<RunResult> {
  return new Promise((resolve) => {
    // A separate process group lets a timeout kill grandchildren too, which would otherwise keep
    // the output pipes open.
    const child = spawn(cmd, args, {
      cwd: opts.cwd,
      env: opts.env ?? process.env,
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
    })
    const stdout: Buffer[] = []
    const stderr: Buffer[] = []
    let settled = false
    const finish = (result: RunResult) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(result)
    }
    const output = () => ({
      stdout: Buffer.concat(stdout).toString('utf8'),
      stderr: Buffer.concat(stderr).toString('utf8'),
    })
    const timer =
      opts.timeoutMs === undefined
        ? undefined
        : setTimeout(() => {
            try {
              if (child.pid !== undefined && process.platform !== 'win32') {
                process.kill(-child.pid, 'SIGKILL')
              } else {
                child.kill('SIGKILL')
              }
            } catch {
              child.kill('SIGKILL')
            }
            child.stdout.destroy()
            child.stderr.destroy()
            const {stdout: out, stderr: err} = output()
            finish({
              stdout: out,
              // First, as a caller may keep only the start of stderr.
              stderr: `timed out after ${opts.timeoutMs} ms${err ? `\n${err}` : ''}`,
              code: -1,
            })
          }, opts.timeoutMs)
    child.stdout.on('data', (chunk: Buffer) => stdout.push(chunk))
    child.stderr.on('data', (chunk: Buffer) => stderr.push(chunk))
    child.on('error', (error) =>
      finish({stdout: '', stderr: error.message, code: -1}),
    )
    child.on('close', (code) => finish({...output(), code: code ?? -1}))
    child.stdin.on('error', () => {})
    child.stdin.end(opts.input ?? '')
  })
}

export async function runOk(
  cmd: string,
  args: string[],
  opts: RunOptions = {},
): Promise<string> {
  const result = await run(cmd, args, opts)
  if (result.code !== 0) {
    throw new Error(
      `${cmd} ${args.join(' ')} failed (${result.code}): ${result.stderr.trim()}`,
    )
  }
  return result.stdout
}
