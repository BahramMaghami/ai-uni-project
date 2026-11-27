import { parseArgs } from 'node:util'
import { applyAction, newGame, requestFor } from './lib/game.ts'
import { decide, emptyStats, VARIANTS } from './lib/search.ts'
import type { SearchStats, Variant } from './lib/search.ts'
import { CATEGORIES, totalScore, upperTotal } from './lib/yahtzee.ts'

async function main() {
  const { values } = parseArgs({
    options: {
      seed: { type: 'string', default: '42' },
      variant: { type: 'string', default: 'full' },
      quiet: { type: 'boolean', default: false },
      json: { type: 'boolean', default: false },
      human: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
    allowPositionals: false,
  })
  if (values.help) {
    console.log(`Yahtzee standalone terminal game (Node.js 24+, no installation needed)

Usage: node run.ts [--seed 42] [--variant full] [--quiet] [--json]

  --seed       Integer from 0 to 4294967295 (default: 42)
  --variant    full | no-pruning | simple | greedy (default: full)
  --quiet      Print only the final scorecard and statistics
  --human      Play interactively: choose dice and score categories yourself
  --json       Print only a JSON object, including the complete move history
  --help, -h   Show this help

Run all tests:       node --test tests/*.test.ts
Compare agents:     node scripts/benchmark.ts 50 1000
Competition agent: node scripts/agent.ts`)
    return
  }
  const seed = Number(values.seed)
  if (
    !values.seed.trim() ||
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed > 0xffffffff
  ) {
    throw new Error('--seed must be an integer from 0 to 4294967295.')
  }
  if (!VARIANTS.includes(values.variant as Variant)) {
    throw new Error(`--variant must be one of: ${VARIANTS.join(', ')}.`)
  }
  const variant = values.variant as Variant
  if (values.human) {
    if (values.json || values.quiet) throw new Error('--human cannot be combined with --json or --quiet.')
    const { play } = await import('./play.ts')
    await play(seed, variant)
    return
  }
  const started = performance.now()
  const stats = emptyStats()
  let game = newGame(seed)
  if (!values.json) console.log(`Yahtzee | seed=${seed} | agent=${variant}\n`)
  while (!game.finished) {
    const decision = decide(requestFor(game), variant)
    const next = applyAction(game, decision.action, decision.stats)
    for (const key of Object.keys(stats) as (keyof SearchStats)[]) {
      stats[key] += decision.stats[key]
    }
    if (!values.quiet && !values.json) {
      const prefix = `Turn ${String(game.turn).padStart(2)} / roll ${game.roll} | [${game.dice.join(', ')}]`
      if (decision.action.action === 'reroll') {
        const indices = decision.action.indices
        const reroll = indices.map((i) => i + 1)
        const kept = game.dice.filter((_, i) => !indices.includes(i))
        console.log(
          `${prefix} -> keep [${kept.join(', ')}], reroll dice #${reroll.join(', #')}`,
        )
      } else {
        const entry = next.history[next.history.length - 1]
        console.log(
          `${prefix} -> ${decision.action.category}: ${entry.points}${entry.extraBonus ? ` (+${entry.extraBonus} Yahtzee bonus)` : ''}`,
        )
      }
    }
    game = next
  }
  const result = {
    seed,
    variant,
    score: totalScore(game.scorecard, game.yahtzee_bonus),
    upper: upperTotal(game.scorecard),
    upperBonus: upperTotal(game.scorecard) >= 63 ? 35 : 0,
    yahtzeeBonus: game.yahtzee_bonus,
    elapsedMs: performance.now() - started,
    decisions: game.history.length,
    stats,
    scorecard: game.scorecard,
    history: game.history,
  }
  if (values.json) {
    console.log(JSON.stringify(result, null, 2))
    return
  }
  console.log('\nFinal scorecard (13 turns completed)')
  for (const category of CATEGORIES) {
    console.log(
      `  ${category.padEnd(19)} ${String(game.scorecard[category]).padStart(3)}`,
    )
  }
  console.log(`\nUpper section: ${result.upper} / 63`)
  console.log(
    `Upper bonus: ${result.upperBonus} | Extra Yahtzee bonus: ${result.yahtzeeBonus}`,
  )
  console.log(`TOTAL SCORE: ${result.score}`)
  console.log(
    `Decisions: ${result.decisions} | Expanded nodes: ${stats.nodesExpanded} | Pruned actions: ${stats.prunedActions}`,
  )
  console.log(
    `Search time: ${stats.elapsedMs.toFixed(2)} ms | Total time (including terminal output): ${result.elapsedMs.toFixed(2)} ms`,
  )
}

try {
  await main()
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
}
