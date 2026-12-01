import {existsSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs'
import {createServer} from 'node:http'
import type {AddressInfo} from 'node:net'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

import {beforeAll, describe, expect, it} from 'vitest'

import {type CliDeps, main} from '../src/cli.ts'
import {runOk} from '../src/exec.ts'
import {
  fakeNpm,
  fixturePath,
  gitRepo,
  packFixtures,
  quietFetch,
} from './helpers.ts'

let repo: string
let deps: CliDeps

function capture() {
  const out = {stdout: '', stderr: ''}
  return {
    out,
    io: {
      stdout: (s: string) => (out.stdout += s),
      stderr: (s: string) => (out.stderr += s),
    },
  }
}

function lock(version: string): string {
  return JSON.stringify({
    lockfileVersion: 3,
    packages: {
      '': {dependencies: {'fixture-api': '^1.0.0'}},
      'node_modules/fixture-api': {version},
    },
  })
}

beforeAll(async () => {
  const tarballs = await packFixtures({
    'fixture-api@1.0.0': fixturePath('api/v1'),
    'fixture-api@2.0.0': fixturePath('api/v2'),
  })
  deps = {
    npm: fakeNpm({'fixture-api': {tarballs, versions: ['1.0.0', '2.0.0']}}),
    fetchImpl: quietFetch(),
    env: {},
  }
  repo = await gitRepo({
    'package-lock.json': lock('1.0.0'),
    'src/a.ts': "import {run} from 'fixture-api'\nrun()\n",
  })
  writeFileSync(join(repo, 'package-lock.json'), lock('2.0.0'))
  await runOk('git', ['commit', '-qam', 'bump'], {cwd: repo})
})

describe('main', () => {
  it('prints a JSON report between base and HEAD', async () => {
    const {out, io} = capture()
    const code = await main(
      [
        'analyze',
        '--base',
        'HEAD~1',
        '--cwd',
        repo,
        '--format',
        'json',
        '--no-github',
      ],
      io,
      deps,
    )
    expect(out.stderr).toBe('')
    expect(code).toBe(0)
    const report = JSON.parse(out.stdout)
    expect(report.lockfile).toBe('package-lock.json')
    expect(report.packages[0].bump).toMatchObject({
      name: 'fixture-api',
      from: '1.0.0',
      to: '2.0.0',
    })
    expect(report.packages[0].verdict).toBe('review')
  })

  it('prints a markdown report in English', async () => {
    const {out, io} = capture()
    await main(
      [
        'analyze',
        '--base',
        'HEAD~1',
        '--cwd',
        repo,
        '--language',
        'en',
        '--no-github',
      ],
      io,
      deps,
    )
    expect(out.stdout).toContain('## bumplens dependency change analysis')
  })

  it('draws the import diagram unless --no-diagrams is given', async () => {
    const two = await gitRepo({
      'package-lock.json': lock('1.0.0'),
      'src/a.ts': "import {run} from 'fixture-api'\nrun()\n",
      'src/b.ts': "import {run} from 'fixture-api'\nrun()\n",
    })
    writeFileSync(join(two, 'package-lock.json'), lock('2.0.0'))
    await runOk('git', ['commit', '-qam', 'bump'], {cwd: two})
    const args = ['analyze', '--base', 'HEAD~1', '--cwd', two, '--no-github']
    const drawn = capture()
    await main(args, drawn.io, deps)
    expect(drawn.out.stdout).toContain('```mermaid')
    const plain = capture()
    await main([...args, '--no-diagrams'], plain.io, deps)
    expect(plain.out.stdout).not.toContain('```mermaid')
    expect(plain.out.stdout).toContain('`run`')
  })

  it('analyzes a single package with pkg', async () => {
    const {out, io} = capture()
    const code = await main(
      [
        'pkg',
        'fixture-api',
        '1.0.0',
        '2.0.0',
        '--cwd',
        repo,
        '--format',
        'json',
        '--no-github',
      ],
      io,
      deps,
    )
    expect(code).toBe(0)
    expect(JSON.parse(out.stdout).packages[0].bump).toMatchObject({
      kind: 'upgrade',
      change: 'major',
      direct: true,
    })
  })

  it('applies --max-packages 0 and rejects empty values for pkg', async () => {
    const zero = capture()
    await main(
      [
        'pkg',
        'fixture-api',
        '1.0.0',
        '2.0.0',
        '--cwd',
        repo,
        '--format',
        'json',
        '--no-github',
        '--max-packages',
        '0',
      ],
      zero.io,
      deps,
    )
    expect(JSON.parse(zero.out.stdout).packages).toEqual([])
    const empty = capture()
    expect(
      await main(
        ['pkg', 'fixture-api', '1.0.0', '2.0.0', '--out='],
        empty.io,
        deps,
      ),
    ).toBe(2)
  })

  it('holds the LLM back with --max-llm-packages and rejects a value that is not a whole number', async () => {
    const marker = join(mkdtempSync(join(tmpdir(), 'bumplens-llm-')), 'called')
    const {out, io} = capture()
    const code = await main(
      [
        'pkg',
        'fixture-api',
        '1.0.0',
        '2.0.0',
        '--cwd',
        repo,
        '--format',
        'json',
        '--no-github',
        '--llm-command',
        `touch ${marker}`,
        '--max-llm-packages',
        '0',
      ],
      io,
      deps,
    )
    expect(code).toBe(0)
    expect(JSON.parse(out.stdout).packages[0].llmSkipped).toBe(true)
    expect(existsSync(marker)).toBe(false)
    const bad = capture()
    expect(
      await main(
        ['pkg', 'fixture-api', '1.0.0', '2.0.0', '--max-llm-packages', 'two'],
        bad.io,
        deps,
      ),
    ).toBe(2)
    expect(bad.out.stderr).toContain(
      '--max-llm-packages must be a whole number',
    )
  })

  it('asks for --llm-max-tokens output tokens, and reports an answer cut at the limit without asking again', async () => {
    const bodies: {max_tokens?: number}[] = []
    const server = createServer((req, res) => {
      let raw = ''
      req.on('data', (chunk) => (raw += chunk))
      req.on('end', () => {
        bodies.push(JSON.parse(raw))
        res.setHeader('content-type', 'application/json')
        res.end(
          JSON.stringify({
            choices: [
              {message: {content: '{"verdict":'}, finish_reason: 'length'},
            ],
            usage: {completion_tokens: 1234},
          }),
        )
      })
    })
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    const args = [
      'pkg',
      'fixture-api',
      '1.0.0',
      '2.0.0',
      '--cwd',
      repo,
      '--format',
      'json',
      '--no-github',
      '--llm-base-url',
      `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
      '--llm-model',
      'm',
    ]
    try {
      const {out, io} = capture()
      expect(await main([...args, '--llm-max-tokens', '1234'], io, deps)).toBe(
        0,
      )
      expect(bodies.map((body) => body.max_tokens)).toEqual([1234])
      expect(JSON.parse(out.stdout).packages[0].llmError).toBe(
        'LLM answer was cut at the output token limit after 1234 tokens (max_tokens sent: 1234)',
      )
      // The environment sets it too, and 0 names no limit.
      await main(args, capture().io, {
        ...deps,
        env: {BUMPLENS_LLM_MAX_TOKENS: '0'},
      })
      expect(bodies[1]).not.toHaveProperty('max_tokens')
    } finally {
      await new Promise<void>((done) => server.close(() => done()))
    }
    for (const value of ['many', '1.5', '-1']) {
      const bad = capture()
      expect(
        await main([...args, `--llm-max-tokens=${value}`], bad.io, deps),
      ).toBe(2)
      expect(bad.out.stderr).toContain(
        '--llm-max-tokens must be a whole number',
      )
    }
    expect(bodies).toHaveLength(2)
  })

  it('records the commits it compared', async () => {
    const {out, io} = capture()
    await main(
      [
        'analyze',
        '--base',
        'HEAD~1',
        '--cwd',
        repo,
        '--format',
        'json',
        '--no-github',
      ],
      io,
      deps,
    )
    const report = JSON.parse(out.stdout)
    const head = (await runOk('git', ['rev-parse', 'HEAD'], {cwd: repo})).trim()
    const base = (
      await runOk('git', ['rev-parse', 'HEAD~1'], {cwd: repo})
    ).trim()
    expect([report.base, report.head]).toEqual([base, head])
  })

  it('compares with where the branch left --base, not with what --base gained since', async () => {
    const behind = await gitRepo({
      'package-lock.json': lock('1.0.0'),
      'src/a.ts': "import {run} from 'fixture-api'\nrun()\n",
    })
    const git = (...args: string[]) => runOk('git', args, {cwd: behind})
    const fork = (await git('rev-parse', 'HEAD')).trim()
    await git('switch', '-q', '-c', 'feature')
    await git('switch', '-q', '-')
    writeFileSync(join(behind, 'package-lock.json'), lock('2.0.0'))
    await git('commit', '-qam', 'bump on the base branch')
    const base = (await git('rev-parse', 'HEAD')).trim()
    await git('switch', '-q', 'feature')
    writeFileSync(join(behind, 'src/a.ts'), "import {run} from 'fixture-api'\n")
    await git('commit', '-qam', 'a change on the branch')
    const {out, io} = capture()
    const code = await main(
      [
        'analyze',
        '--base',
        base,
        '--cwd',
        behind,
        '--format',
        'json',
        '--no-github',
      ],
      io,
      deps,
    )
    expect(code).toBe(0)
    const report = JSON.parse(out.stdout)
    expect(report.base).toBe(fork)
    expect([...report.packages, ...report.listed]).toEqual([])
  })

  it('does not read a --base that starts with a dash as an option of git', async () => {
    const {out, io} = capture()
    const code = await main(
      ['analyze', '--base=--independent', '--cwd', repo, '--no-github'],
      io,
      deps,
    )
    expect(code).toBe(1)
    expect(out.stderr).toContain('cannot find where HEAD left --independent')
  })

  it('reuses an LLM answer kept with --llm-cache', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bumplens-cli-cache-'))
    const answer = join(dir, 'answer.json')
    const count = join(dir, 'count')
    writeFileSync(
      answer,
      JSON.stringify({
        verdict: 'review',
        headline: 'h',
        changes: [],
        knownIssues: [],
        impact: [],
        recommendation: 'r',
      }),
    )
    writeFileSync(count, '')
    const args = [
      'pkg',
      'fixture-api',
      '1.0.0',
      '2.0.0',
      '--cwd',
      repo,
      '--format',
      'json',
      '--no-github',
      '--llm-command',
      `echo x >> '${count}'; cat '${answer}'`,
      '--llm-cache',
      join(dir, 'kept'),
    ]
    const first = capture()
    expect(await main(args, first.io, deps)).toBe(0)
    const second = capture()
    expect(await main(args, second.io, deps)).toBe(0)
    expect(readFileSync(count, 'utf8')).toBe('x\n')
    const [p] = JSON.parse(second.out.stdout).packages
    expect(p.llmCached).toBe(true)
    expect(p.llm.headline).toBe('h')
  })

  it('normalizes v-prefixed versions given to pkg', async () => {
    const {out, io} = capture()
    await main(
      [
        'pkg',
        'fixture-api',
        'v1.0.0',
        'v2.0.0',
        '--cwd',
        repo,
        '--format',
        'json',
        '--no-github',
      ],
      io,
      deps,
    )
    expect(JSON.parse(out.stdout).packages[0].bump).toMatchObject({
      from: '1.0.0',
      to: '2.0.0',
    })
  })

  it('treats pkg as a direct dependency outside a git repository', async () => {
    const {out, io} = capture()
    const outside = mkdtempSync(join(tmpdir(), 'bumplens-nogit-'))
    await main(
      [
        'pkg',
        'fixture-api',
        '1.0.0',
        '2.0.0',
        '--cwd',
        outside,
        '--format',
        'json',
        '--no-github',
      ],
      io,
      deps,
    )
    const [p] = JSON.parse(out.stdout).packages
    expect(p.bump.direct).toBe(true)
    expect(p.evidence.usage.status).toBe('disabled')
  })

  it('rejects bad arguments with exit code 2', async () => {
    for (const args of [
      ['analyze', '--cwd', repo],
      ['analyze', '--base', 'HEAD~1', '--head', 'HEAD~1', '--cwd', repo],
      ['analyze', '--base', 'HEAD~1', '--language', 'fr'],
      ['analyze', '--nope'],
      ['pkg', 'x', '1.0'],
    ]) {
      const {out, io} = capture()
      expect(await main(args, io, deps)).toBe(2)
      expect(out.stderr).toContain('Usage:')
    }
  })

  it('rejects options given an empty value', async () => {
    for (const flag of ['--head=', '--lockfile=']) {
      const {out, io} = capture()
      expect(
        await main(['analyze', '--base', 'HEAD~1', flag, '--cwd', repo], io),
      ).toBe(2)
      expect(out.stderr).toMatch(/needs a value/)
    }
  })
})
