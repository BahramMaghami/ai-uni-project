import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { runGame } from '../lib/game.ts'

test('standalone command runs a full game and outputs valid JSON', () => {
  const result = spawnSync(process.execPath, ['run.ts', '--seed', '42', '--json'], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.stderr, '')
  const game = JSON.parse(result.stdout)
  assert.equal(game.score, runGame(42, 'full').score)
  assert.equal(game.history.filter((h: { action: { action: string } }) => h.action.action === 'score').length, 13)
  assert.ok(Object.values(game.scorecard).every((v) => typeof v === 'number'))
})

test('standalone command prints help and rejects invalid options', () => {
  const help = spawnSync(process.execPath, ['run.ts', '--help'], { encoding: 'utf8' })
  assert.equal(help.status, 0)
  assert.ok(help.stdout.includes('Usage:'))
  for (const args of [['--seed', '-1'], ['--variant', 'unknown'], ['--seed', 'abc']]) {
    const result = spawnSync(process.execPath, ['run.ts', ...args], { encoding: 'utf8' })
    assert.equal(result.status, 1)
    assert.equal(result.stdout, '')
    assert.ok(result.stderr.length > 0)
  }
})
