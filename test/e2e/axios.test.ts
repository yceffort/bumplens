import {describe, expect, it} from 'vitest'

import {diffApi} from '../../src/diff/api.ts'
import {diffFiles} from '../../src/diff/files.ts'
import {
  defaultNpmDeps,
  extractPackage,
  makeWorkdir,
} from '../../src/registry.ts'

describe.runIf(process.env.BUMPLENS_E2E === '1')(
  'axios 1.11.0 to 1.12.0',
  () => {
    it(
      'finds the AxiosError.cause type change',
      {timeout: 120_000},
      async () => {
        const work = await makeWorkdir('e2e')
        try {
          const dirA = await extractPackage(
            'axios',
            '1.11.0',
            work.dir,
            defaultNpmDeps,
          )
          const dirB = await extractPackage(
            'axios',
            '1.12.0',
            work.dir,
            defaultNpmDeps,
          )
          const api = await diffApi({
            name: 'axios',
            dirA,
            dirB,
            specifiers: ['axios'],
          })
          const axiosError = api
            .flatMap((d) => d.changes)
            .find((c) => c.name === 'AxiosError' && c.kind === 'changed')
          expect(axiosError?.members?.map((m) => m.name)).toContain('cause')
          const files = await diffFiles(dirA, dirB, {
            budgetChars: 60_000,
            hints: [],
          })
          expect(files.excerpts.map((e) => e.path)).toContain('index.d.ts')
        } finally {
          await work.cleanup()
        }
      },
    )
  },
)
