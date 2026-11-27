import assert from 'node:assert/strict'
import { applyAction, newGame, requestFor, runGame } from '../lib/game.ts'
import { totalScore, validateAction } from '../lib/yahtzee.ts'
import type { Action } from '../lib/yahtzee.ts'
import { VARIANTS } from '../lib/search.ts'

const base = process.env.BASE_URL ?? 'http://127.0.0.1:3000'
const page = await fetch(base)
assert.equal(page.status, 200)
const html = await page.text()
assert.ok(html.includes('lang="fa"'))
assert.ok(html.includes('Yahtzee'))
assert.ok(html.includes('اجرای خودکار تا پایان'))
const post = (path: string, body: unknown) =>
  fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
let game = newGame(42)
while (!game.finished) {
  const state = requestFor(game)
  const response = await post('/api/agent', { state, variant: 'full' })
  assert.equal(response.status, 200)
  const data = (await response.json()) as { action: Action }
  validateAction(state, data.action)
  game = applyAction(game, data.action)
}
assert.equal(
  totalScore(game.scorecard, game.yahtzee_bonus),
  runGame(42, 'full').score,
)
assert.equal(game.history.filter((h) => h.action.action === 'score').length, 13)
for (const variant of VARIANTS) {
  const response = await post('/api/benchmark', { seed: 42, variant })
  assert.equal(response.status, 200)
  const data = await response.json()
  assert.equal(data.result.score, runGame(42, variant).score)
  assert.ok(data.system.cpu)
}
assert.equal(
  (await post('/api/agent', { state: {}, variant: 'full' })).status,
  400,
)
assert.equal(
  (await post('/api/benchmark', { seed: -1, variant: 'full' })).status,
  400,
)
console.log(
  `HTTP smoke passed: Persian page, 13-round game, all benchmark variants, invalid inputs. Score: ${totalScore(game.scorecard, game.yahtzee_bonus)}`,
)
