import {
  CATEGORIES,
  emptyScorecard,
  legalCategories,
  recordScore,
  totalScore,
  upperTotal,
  validateAction,
} from './yahtzee.ts'
import type { Action, AgentRequest, Scorecard } from './yahtzee.ts'
import { decide, emptyStats } from './search.ts'
import type { SearchStats, Variant } from './search.ts'

export interface HistoryEntry {
  turn: number
  roll: number
  dice: number[]
  action: Action
  nextDice: number[]
  points?: number
  extraBonus?: number
  stats?: SearchStats
}
export interface Game {
  seed: number
  turn: number
  roll: number
  dice: number[]
  scorecard: Scorecard
  yahtzee_bonus: number
  finished: boolean
  history: HistoryEntry[]
}
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
// Preassigned dice per (seed, turn, roll, index): a strategy consuming fewer
// random values cannot shift the stream used by another strategy.
export function diceAt(seed: number, turn: number, roll: number): number[] {
  const random = seededRandom(seed)
  const offset = ((turn - 1) * 3 + roll - 1) * 5
  for (let i = 0; i < offset; i++) random()
  return Array.from({ length: 5 }, () => 1 + Math.floor(random() * 6))
}
export function newGame(seed = 42): Game {
  return {
    seed: seed >>> 0,
    turn: 1,
    roll: 1,
    dice: diceAt(seed, 1, 1),
    scorecard: emptyScorecard(),
    yahtzee_bonus: 0,
    finished: false,
    history: [],
  }
}
export function requestFor(game: Game): AgentRequest {
  return {
    version: 1,
    turn: game.turn,
    roll: game.roll,
    dice: game.dice,
    scorecard: game.scorecard,
    upper_total: upperTotal(game.scorecard),
    yahtzee_bonus: game.yahtzee_bonus,
    legal_categories: legalCategories(game.dice, game.scorecard),
  }
}
export function applyAction(
  game: Game,
  action: Action,
  stats?: SearchStats,
): Game {
  if (game.finished) throw new Error('بازی تمام شده است.')
  validateAction(requestFor(game), action)
  const entry: HistoryEntry = {
    turn: game.turn,
    roll: game.roll,
    dice: [...game.dice],
    action,
    nextDice: [],
    stats,
  }
  let next: Game
  if (action.action === 'reroll') {
    const rolled = diceAt(game.seed, game.turn, game.roll + 1)
    const dice = game.dice.map((d, i) =>
      action.indices.includes(i) ? rolled[i] : d,
    )
    next = { ...game, roll: game.roll + 1, dice }
  } else {
    const scored = recordScore(
      game.scorecard,
      game.yahtzee_bonus,
      game.dice,
      action.category,
    )
    entry.points = scored.points
    entry.extraBonus = scored.extraBonus
    const finished = CATEGORIES.every((c) => scored.scorecard[c] !== null)
    next = {
      ...game,
      scorecard: scored.scorecard,
      yahtzee_bonus: scored.yahtzee_bonus,
      finished,
      turn: finished ? 13 : game.turn + 1,
      roll: finished ? game.roll : 1,
      dice: finished ? game.dice : diceAt(game.seed, game.turn + 1, 1),
    }
  }
  entry.nextDice = [...next.dice]
  return { ...next, history: [...game.history, entry] }
}
export interface GameResult {
  seed: number
  variant: Variant
  score: number
  upper: number
  upperBonus: number
  yahtzeeBonus: number
  elapsedMs: number
  decisions: number
  stats: SearchStats
  scorecard: Scorecard
}
export function runGame(seed: number, variant: Variant): GameResult {
  const started = performance.now()
  let game = newGame(seed)
  const stats = emptyStats()
  while (!game.finished) {
    const decision = decide(requestFor(game), variant)
    for (const name of Object.keys(stats) as (keyof SearchStats)[])
      stats[name] += decision.stats[name]
    game = applyAction(game, decision.action)
  }
  return {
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
  }
}
export function summarize(results: GameResult[]) {
  const count = results.length
  const average = (f: (r: GameResult) => number) =>
    count ? results.reduce((sum, r) => sum + f(r), 0) / count : 0
  const mean = average((r) => r.score)
  const sd =
    count > 1
      ? Math.sqrt(
          results.reduce((sum, r) => sum + (r.score - mean) ** 2, 0) /
            (count - 1),
        )
      : 0
  return {
    games: count,
    averageScore: mean,
    scoreStdDev: sd,
    confidence95: count > 1 ? (1.96 * sd) / Math.sqrt(count) : 0,
    minScore: count ? Math.min(...results.map((r) => r.score)) : 0,
    maxScore: count ? Math.max(...results.map((r) => r.score)) : 0,
    averageMs: average((r) => r.elapsedMs),
    averageNodes: average((r) => r.stats.nodesExpanded),
    averagePruned: average((r) => r.stats.prunedActions),
    averageSkipped: average((r) => r.stats.skippedOutcomes),
    upperBonusRate: average((r) => Number(r.upperBonus > 0)),
  }
}
