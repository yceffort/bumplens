import {parse, render} from 'pele'
import {describe, expect, it} from 'vitest'

import {importDiagram, pathDiagram} from '../src/diagrams.ts'

const body = (block: string) =>
  block.replace(/^```mermaid\n/, '').replace(/\n```$/, '')

describe('pathDiagram', () => {
  it('merges chains into one graph and marks importers and the target', () => {
    const block = pathDiagram(
      [
        ['.', 'a@1.0.0', 'c@1.0.1'],
        ['apps/web', 'a@1.0.0', 'c@1.0.1'],
      ],
      (step, index, last) => (last ? 'c 1.0.0 → 1.0.1' : step),
    )
    expect(block.startsWith('```mermaid\nflowchart LR\n')).toBe(true)
    expect(block).toContain('n1["."]:::importer')
    expect(block).toContain('n3["c 1.0.0 → 1.0.1"]:::target')
    expect(block.match(/n2 --> n3/g)).toHaveLength(1)
    expect(parse(body(block)).mermaidType).toBe('flowchart-v2')
  })

  it('keeps an importer apart from a package spelled the same', () => {
    const block = pathDiagram([['a@1.0.0', 'a@1.0.0', 'b@1.0.0']], (s) => s)
    expect(block).toContain('n1["a@1.0.0"]:::importer')
    expect(block).toContain('n2["a@1.0.0"]')
  })
})

describe('importDiagram', () => {
  const kind = {removed: '제거', changed: '변경', via: '참조 타입 변경'}

  it('links files to the changed exports they use and stays parseable for hostile names', () => {
    const block = importDiagram({
      files: [
        {file: 'src/"a"\nclick n1 href "x".ts', keys: ['p\0Client', 'p\0gone']},
        {file: 'src/b.ts', keys: ['p\0Client', 'p\0unshown']},
      ],
      exports: [
        {key: 'p\0gone', name: 'gone', kind: 'removed'},
        {key: 'p\0Client', name: 'Client', kind: 'changed'},
        {key: 'p\0init', name: '%%{init: {"theme":"dark"}}%%', kind: 'via'},
      ],
      ours: '우리 코드',
      pkg: 'p 1.0.0 → 2.0.0',
      kind,
    })
    expect(block).not.toContain('\nclick')
    expect(block).not.toContain('%%{')
    expect(block).toContain('["gone (제거)"]:::removed')
    expect(block).not.toContain('unshown')
    const lines = body(block).split('\n')
    expect(lines.filter((l) => l.includes('-->'))).toHaveLength(3)
    expect(() => parse(body(block))).not.toThrow()
    expect(render(body(block)).svg).toContain('우리 코드')
  })

  it('identifies exports by key and keeps the kind when a long name is cut', () => {
    const long = 'x'.repeat(120)
    const block = importDiagram({
      files: [{file: 'src/a.ts', keys: ['p\0a', 'p\0b']}],
      exports: [
        {key: 'p\0a', name: `${long}A`, kind: 'removed'},
        {key: 'p\0b', name: `${long}B`, kind: 'changed'},
      ],
      ours: 'ours',
      pkg: 'p',
      kind,
    })
    expect(block.match(/:::removed/g)).toHaveLength(1)
    expect(block.match(/:::changed/g)).toHaveLength(1)
    expect(block).toContain('… (제거)"]')
    expect(
      body(block)
        .split('\n')
        .filter((l) => l.includes('-->')),
    ).toHaveLength(2)
  })

  it('gives a blank label a placeholder that still parses', () => {
    const block = pathDiagram([['  \u2028 ', 'a@1.0.0']], (s) => s)
    expect(block).toContain('n1["-"]:::importer')
    expect(() => parse(body(block))).not.toThrow()
  })
})
