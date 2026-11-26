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
  it('links files to the changed exports they use and stays parseable for hostile names', () => {
    const block = importDiagram({
      files: [
        {file: 'src/"a"\nclick n1 href "x".ts', names: ['Client', 'gone']},
        {file: 'src/b.ts', names: ['Client', 'unshown']},
      ],
      exports: [
        {name: 'gone', kind: 'removed'},
        {name: 'Client', kind: 'changed'},
        {name: '%%{init: {"theme":"dark"}}%%', kind: 'via'},
      ],
      ours: '우리 코드',
      pkg: 'p 1.0.0 → 2.0.0',
      kind: {removed: '제거', changed: '변경', via: '참조 타입 변경'},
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
})
