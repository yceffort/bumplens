// Matching control characters is the point: they must not reach the diagram source.
/* oxlint-disable no-control-regex */
const INVISIBLE =
  /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u2028-\u202e\u2066-\u2069]+/g
/* oxlint-enable no-control-regex */

/**
 * Mermaid label text from package, upstream or repository values. Every character that could close the
 * label, start an entity, a directive (`%%{init}%%`), math (`$$`) or a markdown string becomes a
 * numeric entity, and control, line separator and bidirectional characters become spaces so a value
 * can never start a new statement or reorder what is shown.
 */
export function mermaidLabel(value: string, max = 60): string {
  // An empty label (`[""]`) does not parse, so a value that is only blanks shows as a dash.
  const flat = value.replace(INVISIBLE, ' ').replace(/\s+/g, ' ').trim() || '-'
  const chars = Array.from(flat)
  const cut = chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : flat
  return cut.replace(/["#$%&<>`\\|{}]/g, (ch) => `#${ch.codePointAt(0)};`)
}

export function mermaidBlock(lines: string[]): string {
  return ['```mermaid', ...lines, '```'].join('\n')
}
