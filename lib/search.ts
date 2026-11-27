import {
  CATEGORIES,
  categoryScore,
  countsOf,
  isYahtzee,
  legalCategories,
  totalScore,
  upperTotal,
} from './yahtzee.ts'
import type { Action, AgentRequest, Category, Scorecard } from './yahtzee.ts'

export type Variant = 'full' | 'no-pruning' | 'simple' | 'greedy'
export const VARIANTS: Variant[] = ['full', 'no-pruning', 'simple', 'greedy']
export const VARIANT_LABELS: Record<Variant, string> = {
  full: 'عامل کامل',
  'no-pruning': 'بدون هرس',
  simple: 'هیوریستیک ساده',
  greedy: 'مبنای حریصانه',
}
export interface SearchStats {
  maxNodes: number
  chanceNodes: number
  outcomes: number
  leaves: number
  prunedActions: number
  skippedOutcomes: number
  cacheHits: number
  nodesExpanded: number
  elapsedMs: number
}
export function emptyStats(): SearchStats {
  return {
    maxNodes: 0,
    chanceNodes: 0,
    outcomes: 0,
    leaves: 0,
    prunedActions: 0,
    skippedOutcomes: 0,
    cacheHits: 0,
    nodesExpanded: 0,
    elapsedMs: 0,
  }
}
export const CAPACITY = [
  2.1, 4.2, 6.3, 8.4, 10.5, 12.6, 18, 10, 18, 25, 26, 12, 23,
]

// A cutoff is a completed turn. Remaining turns are valued explicitly, not searched.
export function evaluateAfterScore(
  card: Scorecard,
  bonus: number,
  dice: number[],
  category: Category,
  simple = false,
): number {
  const next = { ...card, [category]: categoryScore(dice, category, card) }
  const extra = isYahtzee(dice) && card.yahtzee === 50 ? 100 : 0
  const total = totalScore(next, bonus + extra)
  if (simple) return total
  const future = CATEGORIES.reduce(
    (sum, c, i) => sum + (next[c] === null ? CAPACITY[i] : 0),
    0,
  )
  const upper = upperTotal(next)
  let mean = upper,
    variance = 0,
    maximum = upper
  for (let i = 0; i < 6; i++)
    if (next[CATEGORIES[i]] === null) {
      mean += 2.8 * (i + 1)
      variance += (i + 1) ** 2
      maximum += 5 * (i + 1)
    }
  // Logistic approximation to the chance of reaching 63; clamp impossible/earned bonuses.
  const bonusPotential =
    upper >= 63 || maximum < 63 || variance === 0
      ? 0
      : 35 / (1 + Math.exp((-1.7 * (mean - 62.5)) / Math.sqrt(variance)))
  return total + future + bonusPotential
}

interface Outcome {
  id: number
  probability: number
}
interface Hold {
  counts: number[]
  size: number
  outcomes: Outcome[]
}
interface DiceState {
  dice: number[]
  counts: number[]
  holds: Hold[]
}
let cachedModel: DiceState[] | undefined
const FACTORIAL = [1, 1, 2, 6, 24, 120]
function compositions(n: number): number[][] {
  const result: number[][] = []
  function walk(left: number, counts: number[]) {
    if (counts.length === 5) {
      result.push([...counts, left])
      return
    }
    for (let k = 0; k <= left; k++) walk(left - k, [...counts, k])
  }
  walk(n, [])
  return result
}
function key(counts: number[]): string {
  return counts.join('')
}
export function getDiceModel(): DiceState[] {
  if (cachedModel) return cachedModel
  const all = Array.from({ length: 6 }, (_, n) => compositions(n))
  const model: DiceState[] = all[5].map((counts) => ({
    counts,
    dice: counts.flatMap((n, i) => Array(n).fill(i + 1) as number[]),
    holds: [],
  }))
  const ids = new Map(model.map((s, id) => [key(s.counts), id]))
  const holds: Hold[] = all.flatMap((group, size) =>
    group.map((counts) => ({
      counts,
      size,
      outcomes: all[5 - size]
        .map((rolled) => ({
          id: ids.get(key(rolled.map((n, i) => n + counts[i])))!,
          probability:
            FACTORIAL[5 - size] /
            rolled.reduce((p, n) => p * FACTORIAL[n], 1) /
            6 ** (5 - size),
        }))
        .sort((a, b) => b.probability - a.probability),
    })),
  )
  for (const state of model)
    state.holds = holds
      .filter((h) => h.counts.every((n, i) => n <= state.counts[i]))
      .sort(
        (a, b) => b.size - a.size || key(a.counts).localeCompare(key(b.counts)),
      )
  cachedModel = model
  return model
}

export function decide(
  request: AgentRequest,
  variant: Variant = 'full',
): { action: Action; stats: SearchStats; value: number } {
  const started = performance.now()
  const stats = emptyStats()
  const simple = variant === 'simple'
  const pruning = variant !== 'no-pruning'
  const card = request.scorecard
  function terminal(dice: number[], categories = legalCategories(dice, card)) {
    let value = -Infinity
    let category = categories[0]
    for (const c of categories) {
      stats.leaves++
      const candidate = evaluateAfterScore(
        card,
        request.yahtzee_bonus,
        dice,
        c,
        simple || variant === 'greedy',
      )
      if (candidate > value + 1e-10) {
        value = candidate
        category = c
      }
    }
    return { value, category }
  }
  const immediate = terminal(request.dice, request.legal_categories)
  let action: Action = { action: 'score', category: immediate.category }
  let value = immediate.value
  if (variant !== 'greedy' && request.roll < 3) {
    const model = getDiceModel()
    const terminals = model.map((s) => terminal(s.dice))
    // Every Max/Chance value is bounded by the maximum terminal evaluation.
    const upperBound = Math.max(...terminals.map((t) => t.value))
    const memo = new Map<number, number>()
    function search(
      id: number,
      remaining: number,
      root = false,
    ): { value: number; hold?: Hold } {
      if (remaining === 0) return { value: terminals[id].value }
      const memoKey = remaining * 252 + id
      if (!root && memo.has(memoKey)) {
        stats.cacheHits++
        return { value: memo.get(memoKey)! }
      }
      stats.maxNodes++
      let best = root ? immediate.value : terminals[id].value
      let bestHold: Hold | undefined
      for (const hold of model[id].holds) {
        // Keeping all dice only consumes a roll. Immediate scoring / the same later
        // reroll dominates it, since there is no observation or score change.
        if (pruning && hold.size === 5) {
          stats.prunedActions++
          stats.skippedOutcomes++
          continue
        }
        stats.chanceNodes++
        let expected = 0,
          mass = 0,
          cut = false
        for (let j = 0; j < hold.outcomes.length; j++) {
          const outcome = hold.outcomes[j]
          stats.outcomes++
          expected +=
            outcome.probability * search(outcome.id, remaining - 1).value
          mass += outcome.probability
          // A valid chance bound, not ordinary alpha-beta. The tolerance is
          // conservative: equality is fully evaluated for deterministic ties.
          if (
            pruning &&
            j + 1 < hold.outcomes.length &&
            expected + Math.max(0, 1 - mass) * upperBound < best - 1e-9
          ) {
            stats.prunedActions++
            stats.skippedOutcomes += hold.outcomes.length - j - 1
            cut = true
            break
          }
        }
        if (!cut && expected > best + 1e-10) {
          best = expected
          bestHold = hold
        }
      }
      if (!root) memo.set(memoKey, best)
      return { value: best, hold: bestHold }
    }
    const id = model.findIndex(
      (s) => key(s.counts) === key(countsOf(request.dice)),
    )
    const result = search(id, 3 - request.roll, true)
    value = result.value
    if (result.hold) {
      const keep = [...result.hold.counts]
      const indices: number[] = []
      request.dice.forEach((die, i) => {
        if (keep[die - 1] > 0) keep[die - 1]--
        else indices.push(i)
      })
      action = { action: 'reroll', indices }
    }
  }
  stats.nodesExpanded =
    stats.maxNodes + stats.chanceNodes + stats.outcomes + stats.leaves
  stats.elapsedMs = performance.now() - started
  return { action, stats, value }
}
