import { createInterface } from 'node:readline'
import { applyAction, newGame, requestFor } from './lib/game.ts'
import type { Game } from './lib/game.ts'
import { decide } from './lib/search.ts'
import type { Variant } from './lib/search.ts'
import { CATEGORIES, categoryScore, totalScore, upperTotal } from './lib/yahtzee.ts'
import type { Action, Category } from './lib/yahtzee.ts'

const HELP = `Commands (dice positions are 1..5, not face values):
  keep 1 3       Keep dice #1 and #3; immediately reroll the other dice
  keep           Keep none; reroll all five dice
  reroll 2 4     Reroll dice #2 and #4; keep the rest
  reroll         Reroll none; consume one roll
  score 9        Score category #9 from the table
  score full_house   Score by English category name
  hint           Show the agent's suggestion without making a move
  step           Let the agent make one move
  help           Show these commands
  quit           Exit the unfinished game`

function show(game: Game) {
  console.log(`\nTurn ${game.turn}/13 | Roll ${game.roll}/3 | Total: ${totalScore(game.scorecard, game.yahtzee_bonus)}`)
  console.log(game.dice.map((d, i) => `#${i + 1}=[${d}]`).join('  '))
  const legal = game.finished ? [] : requestFor(game).legal_categories
  console.log(' #  Category             Saved    Available points')
  CATEGORIES.forEach((c, i) => {
    const saved = game.scorecard[c]
    const preview = saved !== null ? 'used' : legal.includes(c) ? String(categoryScore(game.dice, c, game.scorecard)) : 'blocked by Joker'
    console.log(`${String(i + 1).padStart(2)}  ${c.padEnd(20)} ${String(saved ?? '-').padStart(5)}    ${preview}`)
  })
  const upper = upperTotal(game.scorecard)
  console.log(`Upper: ${upper}/63 | Upper bonus: ${upper >= 63 ? 35 : 0} | Yahtzee bonus: ${game.yahtzee_bonus}`)
  if (!game.finished && game.roll === 3) console.log('Third roll: choose a score category.')
}

function describe(action: Action) {
  return action.action === 'score' ? `score ${action.category}` : `reroll ${action.indices.map((i) => i + 1).join(' ')}`
}

export async function play(seed: number, variant: Variant) {
  const input = createInterface({ input: process.stdin, crlfDelay: Infinity })
  const lines = input[Symbol.asyncIterator]()
  let game = newGame(seed)
  console.log(`Human Yahtzee | seed=${seed} | hint agent=${variant}\n${HELP}`)
  try {
    show(game)
    while (!game.finished) {
      process.stdout.write('\nYour move > ')
      const line = await lines.next()
      if (line.done) { console.log('\nInput closed. Game unfinished.'); return }
      const [command, ...args] = line.value.trim().toLowerCase().split(/\s+/)
      try {
        if (command === 'quit' || command === 'exit') { console.log('Game unfinished. Goodbye.'); return }
        if (command === 'help') { console.log(HELP); continue }
        if (command === 'hint' || command === 'step') {
          const decision = decide(requestFor(game), variant)
          console.log(`Agent: ${describe(decision.action)}`)
          if (command === 'hint') continue
          game = applyAction(game, decision.action, decision.stats)
        } else if (command === 'keep' || command === 'reroll') {
          const positions = args.map(Number)
          if (positions.some((n) => !Number.isInteger(n) || n < 1 || n > 5) || new Set(positions).size !== positions.length) {
            throw new Error('Use distinct dice positions from 1 to 5, separated by spaces.')
          }
          if (game.roll === 3) throw new Error('No rolls left. Use score <category>.')
          const indices = command === 'keep' ? [0, 1, 2, 3, 4].filter((i) => !positions.includes(i + 1)) : positions.map((n) => n - 1)
          game = applyAction(game, { action: 'reroll', indices })
        } else if (command === 'score') {
          if (args.length !== 1) throw new Error('Use score <category number or name>.')
          const category = /^\d+$/.test(args[0]) ? CATEGORIES[Number(args[0]) - 1] : args[0] as Category
          if (!requestFor(game).legal_categories.includes(category)) throw new Error('Category is invalid, already used, or blocked by Joker. Choose an available row.')
          const next = applyAction(game, { action: 'score', category })
          const entry = next.history[next.history.length - 1]
          console.log(`Scored ${category}: ${entry.points}${entry.extraBonus ? ` + ${entry.extraBonus} bonus` : ''}`)
          game = next
        } else throw new Error('Unknown command. Type help for instructions.')
        show(game)
      } catch (error) {
        console.log(`Invalid move: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    console.log(`\nGAME COMPLETE: 13 turns. TOTAL SCORE: ${totalScore(game.scorecard, game.yahtzee_bonus)}`)
  } finally { input.close() }
}
