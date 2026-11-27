import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import {
  CATEGORIES,
  emptyScorecard,
  validateAction,
  validateRequest,
} from '../lib/yahtzee.ts'
import { applyAction, newGame, requestFor, runGame } from '../lib/game.ts'
import { decide, getDiceModel, VARIANTS } from '../lib/search.ts'

test('252 canonical dice states and every multinomial transition distribution is normalized', () => {
  const model = getDiceModel()
  assert.equal(model.length, 252)
  const holds = new Set(model.flatMap((s) => s.holds))
  assert.equal(holds.size, 462)
  for (const hold of holds) {
    assert.ok(
      Math.abs(hold.outcomes.reduce((s, o) => s + o.probability, 0) - 1) <
        1e-12,
    )
    for (const o of hold.outcomes)
      assert.ok(model[o.id].counts.every((n, i) => n >= hold.counts[i]))
  }
  const empty = [...holds].find((h) => h.size === 0)!
  const allSixes = empty.outcomes.find((o) =>
    model[o.id].dice.every((d) => d === 6),
  )!
  assert.ok(Math.abs(allSixes.probability - 1 / 7776) < 1e-15)
})

test('one-roll chance-only optimum matches analytic expectation and preserves original indices', () => {
  const card = emptyScorecard()
  for (const c of CATEGORIES) if (c !== 'chance') card[c] = 0
  const r = {
    ...requestFor(newGame()),
    scorecard: card,
    turn: 13,
    roll: 2,
    dice: [6, 1, 4, 2, 3],
    legal_categories: ['chance'] as const,
  }
  const decision = decide({ ...r, legal_categories: [...r.legal_categories] })
  assert.deepEqual(decision.action, { action: 'reroll', indices: [1, 3, 4] })
  assert.ok(Math.abs(decision.value - 20.5) < 1e-10)
})

test('third-roll decisions respect the supplied legal_categories including a zero score', () => {
  const state = {
    ...requestFor(newGame()),
    dice: [6, 6, 6, 6, 6],
    roll: 3,
    legal_categories: ['ones'] as const,
  }
  for (const v of VARIANTS)
    assert.deepEqual(
      decide({ ...state, legal_categories: [...state.legal_categories] }, v)
        .action,
      { action: 'score', category: 'ones' },
    )
})

test('pruned and exhaustive expectimax agree on every decision in ten full games', () => {
  let skipped = 0
  for (let seed = 0; seed < 10; seed++) {
    let game = newGame(seed)
    while (!game.finished) {
      const state = validateRequest(requestFor(game))
      const full = decide(state, 'full'),
        exhaustive = decide(state, 'no-pruning')
      assert.deepEqual(
        full.action,
        exhaustive.action,
        `seed ${seed}, turn ${game.turn}, roll ${game.roll}`,
      )
      assert.ok(Math.abs(full.value - exhaustive.value) < 1e-8)
      assert.ok(full.stats.nodesExpanded <= exhaustive.stats.nodesExpanded)
      skipped += full.stats.skippedOutcomes
      validateAction(state, full.action)
      game = applyAction(game, full.action)
    }
    assert.equal(
      game.history.filter((h) => h.action.action === 'score').length,
      13,
    )
    assert.ok(CATEGORIES.every((c) => game.scorecard[c] !== null))
    assert.throws(() =>
      applyAction(game, { action: 'score', category: 'chance' }),
    )
  }
  assert.ok(skipped > 0)
})

test('all variants complete reproducible games', () => {
  for (const v of VARIANTS) {
    const a = runGame(31415, v),
      b = runGame(31415, v)
    assert.equal(a.score, b.score)
    assert.deepEqual(a.scorecard, b.scorecard)
    assert.ok(a.decisions >= 13 && a.decisions <= 39)
  }
})

test('competition process replies immediately per line and accepts multiple requests', async () => {
  const child = spawn(
    process.execPath,
    ['--experimental-strip-types', 'scripts/agent.ts'],
    { stdio: ['pipe', 'pipe', 'pipe'] },
  )
  let stdout = '',
    stderr = ''
  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString()
  })
  child.stdout.on('data', (chunk) => {
    stdout += chunk.toString()
  })
  const timeout = setTimeout(() => child.kill(), 10000)
  const state = { ...requestFor(newGame()), roll: 3 }
  try {
    const waitLine = () =>
      new Promise<void>((resolve) => child.stdout.once('data', () => resolve()))
    const first = waitLine()
    child.stdin.write(JSON.stringify(state) + '\n')
    await first
    assert.equal(stdout.trim().split('\n').length, 1)
    const second = waitLine()
    child.stdin.write(JSON.stringify(state) + '\n')
    await second
    child.stdin.end()
    await new Promise<void>((resolve) => child.once('close', () => resolve()))
    assert.equal(stderr, '')
    const lines = stdout.trim().split('\n')
    assert.equal(lines.length, 2)
    for (const line of lines) {
      const action = JSON.parse(line)
      validateAction(state, action)
      assert.deepEqual(Object.keys(action).sort(), ['action', 'category'])
      assert.ok(Buffer.byteLength(line) < 65536)
    }
  } finally {
    clearTimeout(timeout)
    child.kill()
  }
})
