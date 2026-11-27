import os from 'node:os'
import { mkdir, writeFile } from 'node:fs/promises'
import { runGame, summarize } from '../lib/game.ts'
import type { GameResult } from '../lib/game.ts'
import { CAPACITY, getDiceModel, VARIANTS } from '../lib/search.ts'

const count = Number(process.argv[2] ?? 50)
const startSeed = Number(process.argv[3] ?? 1000)
if (
  !Number.isInteger(count) ||
  count < 1 ||
  count > 1000 ||
  !Number.isInteger(startSeed) ||
  startSeed < 0 ||
  startSeed + count - 1 > 0xffffffff
)
  throw new Error(
    'Usage: node scripts/benchmark.ts [games:1..1000] [firstSeed:uint32]',
  )
const modelStart = performance.now()
getDiceModel()
const modelInitializationMs = performance.now() - modelStart
// Warm every variant, outside measured games; rotate order to reduce timing bias.
for (const variant of VARIANTS) runGame(0xffffffff, variant)
const results: GameResult[] = []
for (let i = 0; i < count; i++) {
  for (let j = 0; j < VARIANTS.length; j++) {
    const variant = VARIANTS[(i + j) % VARIANTS.length]
    results.push(runGame(startSeed + i, variant))
  }
  if ((i + 1) % 5 === 0 || i + 1 === count)
    process.stderr.write(
      `Completed ${i + 1}/${count} seeds (${(i + 1) * 4} games)\n`,
    )
}
const summary = Object.fromEntries(
  VARIANTS.map((v) => [v, summarize(results.filter((r) => r.variant === v))]),
)
const paired = Array.from({ length: count }, (_, i) => {
  const full = results.find(
    (r) => r.seed === startSeed + i && r.variant === 'full',
  )!
  const unpruned = results.find(
    (r) => r.seed === startSeed + i && r.variant === 'no-pruning',
  )!
  return {
    seed: full.seed,
    scoreDifference: full.score - unpruned.score,
    scorecardsMatch:
      JSON.stringify(full.scorecard) === JSON.stringify(unpruned.scorecard),
  }
})
const report = {
  generatedAt: new Date().toISOString(),
  settings: {
    countPerVariant: count,
    startSeed,
    endSeed: startSeed + count - 1,
    horizon:
      'remaining rolls of current turn (0..2); exact multinomial chance outcomes',
    sampling: false,
    rng: 'Mulberry32, indexed by turn/roll/die',
    capacity: CAPACITY,
    upperMeanCount: 2.8,
    upperCountVariance: 1,
    logisticScale: 1.7,
    modelInitializationMs,
    warmup: 'one excluded game per variant, seed 4294967295',
    order: 'rotated per seed',
  },
  system: {
    cpu: os.cpus()[0]?.model,
    logicalCpus: os.cpus().length,
    memoryGB: +(os.totalmem() / 1024 ** 3).toFixed(1),
    platform: `${os.platform()} ${os.release()} ${os.arch()}`,
    node: process.version,
    memoryAtEnd: process.memoryUsage(),
    processMaxRssKB: process.resourceUsage().maxRSS,
  },
  summary,
  paired,
  results,
}
await mkdir('reports', { recursive: true })
await writeFile(
  'reports/benchmark.json',
  JSON.stringify(report, null, 2) + '\n',
)
const headers = [
  'variant',
  'seed',
  'score',
  'elapsedMs',
  'nodesExpanded',
  'prunedActions',
  'skippedOutcomes',
  'upperBonus',
  'yahtzeeBonus',
]
const rows = results.map((r) =>
  [
    r.variant,
    r.seed,
    r.score,
    r.elapsedMs,
    r.stats.nodesExpanded,
    r.stats.prunedActions,
    r.stats.skippedOutcomes,
    r.upperBonus,
    r.yahtzeeBonus,
  ].join(','),
)
await writeFile(
  'reports/benchmark.csv',
  headers.join(',') + '\n' + rows.join('\n') + '\n',
)
console.log(JSON.stringify(summary, null, 2))
