import os from 'node:os'
import { runGame } from '@/lib/game'
import { VARIANTS } from '@/lib/search'

export async function POST(request: Request) {
  try {
    const { seed, variant } = await request.json()
    if (
      !Number.isInteger(seed) ||
      seed < 0 ||
      seed > 0xffffffff ||
      !VARIANTS.includes(variant)
    )
      throw new Error('بذر یا نسخهٔ عامل نامعتبر است.')
    return Response.json({
      result: runGame(seed, variant),
      system: {
        cpu: os.cpus()[0]?.model,
        logicalCpus: os.cpus().length,
        memoryGB: +(os.totalmem() / 1024 ** 3).toFixed(1),
        platform: `${os.platform()} ${os.release()} ${os.arch()}`,
        node: process.version,
      },
    })
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : 'درخواست نامعتبر' },
      { status: 400 },
    )
  }
}
