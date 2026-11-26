import {mermaidBlock, mermaidLabel} from './mermaid.ts'

/**
 * Node ids, subgraph ids, class names and styles below are constants; values from packages or the
 * repository only ever appear inside quoted labels, escaped by `mermaidLabel`.
 */
const CLASSES = [
  '  classDef importer fill:#f6f8fa,stroke:#57606a,color:#24292f',
  '  classDef target fill:#fff8c5,stroke:#9a6700,color:#4d2d00',
  '  classDef removed fill:#ffebe9,stroke:#cf222e,color:#82071e',
  '  classDef changed fill:#fff8c5,stroke:#9a6700,color:#4d2d00',
  '  classDef via fill:#ddf4ff,stroke:#0969da,color:#0a3069',
]

function ids(): (key: string) => {id: string; fresh: boolean} {
  const known = new Map<string, string>()
  return (key) => {
    const found = known.get(key)
    if (found) return {id: found, fresh: false}
    const id = `n${known.size + 1}`
    known.set(key, id)
    return {id, fresh: true}
  }
}

/** Lockfile chains from importers to a transitive package, merged into one left-to-right graph. */
export function pathDiagram(
  paths: string[][],
  label: (step: string, index: number, last: boolean) => string,
): string {
  const node = ids()
  const nodes: string[] = []
  const edges = new Set<string>()
  for (const path of paths) {
    let previous: string | undefined
    path.forEach((step, index) => {
      const last = index === path.length - 1
      // An importer path and a package can share a spelling; keep them apart.
      const {id, fresh} = node(index === 0 ? `importer\0${step}` : step)
      if (fresh) {
        const style = index === 0 ? ':::importer' : last ? ':::target' : ''
        nodes.push(
          `  ${id}["${mermaidLabel(label(step, index, last))}"]${style}`,
        )
      }
      if (previous) edges.add(`  ${previous} --> ${id}`)
      previous = id
    })
  }
  return mermaidBlock(['flowchart LR', ...nodes, ...edges, ...CLASSES])
}

export type ExportChange = 'removed' | 'changed' | 'via'

/** Our files on the left, the changed exports they import on the right. */
export function importDiagram(opts: {
  /** `key` identifies an export (specifier and name); `name` is only its label. */
  exports: {key: string; name: string; kind: ExportChange}[]
  files: {file: string; keys: string[]}[]
  ours: string
  pkg: string
  kind: Record<ExportChange, string>
}): string {
  const node = ids()
  const lines = [
    'flowchart LR',
    `  subgraph ours["${mermaidLabel(opts.ours)}"]`,
  ]
  for (const {file} of opts.files)
    lines.push(`    ${node(`file\0${file}`).id}["${mermaidLabel(file)}"]`)
  lines.push('  end', `  subgraph pkg["${mermaidLabel(opts.pkg)}"]`)
  const shown = new Set<string>()
  for (const {key, name, kind} of opts.exports) {
    shown.add(key)
    // The kind is kept whole and only the name is shortened, so the label never loses it.
    const label = `${mermaidLabel(name, 48)} (${mermaidLabel(opts.kind[kind])})`
    lines.push(`    ${node(`export\0${key}`).id}["${label}"]:::${kind}`)
  }
  lines.push('  end')
  for (const {file, keys} of opts.files) {
    for (const key of keys) {
      if (!shown.has(key)) continue
      lines.push(
        `  ${node(`file\0${file}`).id} --> ${node(`export\0${key}`).id}`,
      )
    }
  }
  return mermaidBlock([...lines, ...CLASSES])
}
