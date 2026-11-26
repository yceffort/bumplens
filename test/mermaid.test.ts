import {parse, render} from 'pele'
import {describe, expect, it} from 'vitest'

import {mermaidLabel} from '../src/mermaid.ts'

describe('mermaidLabel', () => {
  it('turns quotes, entities, directives and fences into numeric entities', () => {
    expect(mermaidLabel('a "b" #1 %%{init}%% `x` <y> & |z| \\')).toBe(
      'a #34;b#34; #35;1 #37;#37;#123;init#125;#37;#37; #96;x#96; #60;y#62; #38; #124;z#124; #92;',
    )
  })

  it('flattens newlines so a value cannot start a new statement', () => {
    const label = mermaidLabel('x\nclick n1 href "https://evil"\r\n')
    expect(label).not.toMatch(/[\r\n]/)
    const {svg} = render(`flowchart LR\n  n1["${label}"]`)
    expect(svg).not.toContain('https://evil"')
    expect(svg).toContain('click n1 href')
  })

  it('blanks line separators and bidirectional controls and encodes math', () => {
    expect(mermaidLabel('a\u2028b\u202ec\u2066d $$x$$')).toBe(
      'a b c d #36;#36;x#36;#36;',
    )
  })

  it('cuts long values by code point and marks the cut', () => {
    expect(mermaidLabel('가'.repeat(10), 5)).toBe('가가가가…')
    expect(mermaidLabel('😀'.repeat(3), 2)).toBe('😀…')
  })

  it('stays parseable for hostile input', () => {
    const hostile = '"] --> evil["x"]\n%%{init: {"securityLevel": "loose"}}%%'
    expect(() =>
      parse(`flowchart LR\n  n1["${mermaidLabel(hostile)}"] --> n2`),
    ).not.toThrow()
  })
})
