import {runAction} from './action.ts'

try {
  process.exitCode = await runAction({env: process.env})
} catch (error) {
  process.stdout.write(
    `::error::bumplens: ${error instanceof Error ? error.message : String(error)}\n`,
  )
  process.exitCode = 1
}
