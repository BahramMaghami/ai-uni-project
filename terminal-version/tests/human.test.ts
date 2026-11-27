import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'

function play(input: string) {
  const result = spawnSync(process.execPath, ['run.ts', '--human'], { input, encoding: 'utf8', timeout: 15000 })
  assert.equal(result.status, 0, result.stderr)
  return result.stdout
}
test('human can complete all 13 rounds by choosing categories', () => {
  const output = play(Array.from({ length: 13 }, (_, i) => `score ${i + 1}`).join('\n') + '\n')
  assert.ok(output.includes('GAME COMPLETE: 13 turns.'))
  assert.equal((output.match(/Scored /g) ?? []).length, 13)
})
test('human hints do not move, invalid moves do not consume rolls, held dice survive', () => {
  const output = play('hint\nkeep 1 1\nkeep 1 2 3 4 5\nreroll\nreroll 1\nscore chance\nscore chance\nquit\n')
  assert.ok(output.includes('Agent:'))
  assert.ok(output.includes('Use distinct dice positions'))
  assert.ok(output.includes('No rolls left'))
  assert.ok(output.includes('already used'))
  const dice = output.split('\n').filter((line) => line.startsWith('#1='))
  assert.equal(dice[0], dice[1])
  assert.equal(dice[1], dice[2])
  assert.ok(output.includes('Turn 2/13 | Roll 1/3'))
  assert.ok(output.includes('Game unfinished. Goodbye.'))
})
test('human mode closes cleanly on EOF and can delegate a move', () => {
  const output = play('step\n')
  assert.ok(output.includes('Agent:'))
  assert.ok(output.includes('Input closed. Game unfinished.'))
})
