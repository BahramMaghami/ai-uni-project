import { createInterface } from 'node:readline'
import { decide } from '../lib/search.ts'
import { validateRequest } from '../lib/yahtzee.ts'

// No banners or diagnostics on stdout: exactly one JSON line per valid request.
const lines = createInterface({ input: process.stdin, crlfDelay: Infinity })
for await (const line of lines) {
  try {
    const state = validateRequest(JSON.parse(line))
    const { action } = decide(state)
    await new Promise<void>((resolve, reject) =>
      process.stdout.write(`${JSON.stringify(action)}\n`, (error) =>
        error ? reject(error) : resolve(),
      ),
    )
  } catch (error) {
    process.stderr.write(
      `${error instanceof Error ? error.message : String(error)}\n`,
    )
  }
}
