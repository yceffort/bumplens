import {readdirSync, readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'

import {describe, expect, it} from 'vitest'

import {diffSnapshots, parseLockfile} from '../../src/lockfile/index.ts'

const dir = fileURLToPath(
  new URL('../fixtures/lockfile/matrix/', import.meta.url),
)

// The same change (axios 1.16.0 to 1.21.1) locked by each package manager version we support.
const tools = [
  ...new Set(
    readdirSync(dir).map((f) =>
      f.replace(/\.(before|after)\.(json|yaml)$/, ''),
    ),
  ),
].sort()

function bumpsOf(tool: string): string[] {
  const npm = tool.startsWith('npm')
  const file = npm ? 'package-lock.json' : 'pnpm-lock.yaml'
  const ext = npm ? 'json' : 'yaml'
  const read = (side: string) =>
    parseLockfile(file, readFileSync(`${dir}${tool}.${side}.${ext}`, 'utf8'))
  return diffSnapshots(read('before'), read('after'))
    .bumps.map(
      (b) =>
        `${b.direct ? 'direct' : 'transitive'} ${b.kind} ${b.name} ${b.from ?? '-'} ${b.to ?? '-'}`,
    )
    .sort()
}

describe('lockfiles written by each supported package manager', () => {
  it('covers npm 7 to 12 and pnpm 9 to 12', () => {
    expect(tools).toEqual([
      'npm-10.9.11',
      'npm-11.21.3',
      'npm-12.2.3',
      'npm-7.24.2',
      'npm-8.19.4',
      'npm-9.9.4',
      'pnpm-10.34.9',
      'pnpm-11.29.0',
      'pnpm-12.23.0',
      'pnpm-9.15.9',
    ])
  })

  it.each(tools)('%s gives the same bumps', (tool) => {
    expect(bumpsOf(tool)).toEqual([
      'direct upgrade axios 1.16.0 1.21.1',
      'transitive added agent-base - 6.0.2',
      'transitive added debug - 4.4.3',
      'transitive added https-proxy-agent - 5.0.1',
      'transitive added ms - 2.1.3',
    ])
  })
})
