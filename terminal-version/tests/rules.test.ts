import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CATEGORIES,
  categoryScore,
  emptyScorecard,
  legalCategories,
  recordScore,
  totalScore,
  upperTotal,
  validateAction,
  validateRequest,
} from '../lib/yahtzee.ts'
import { applyAction, diceAt, newGame, requestFor } from '../lib/game.ts'

test('all 13 scoring categories, zero scores and ordinary Yahtzee/full-house distinction', () => {
  const card = emptyScorecard()
  assert.equal(categoryScore([1, 3, 3, 3, 5], 'threes', card), 9)
  assert.equal(categoryScore([2, 2, 2, 4, 6], 'three_of_a_kind', card), 16)
  assert.equal(categoryScore([2, 2, 2, 4, 6], 'four_of_a_kind', card), 0)
  assert.equal(categoryScore([3, 3, 3, 3, 6], 'four_of_a_kind', card), 18)
  assert.equal(categoryScore([1, 1, 3, 3, 3], 'full_house', card), 25)
  assert.equal(categoryScore([3, 3, 3, 3, 3], 'full_house', card), 0)
  assert.equal(categoryScore([1, 2, 2, 3, 4], 'small_straight', card), 30)
  assert.equal(categoryScore([1, 2, 2, 3, 4], 'large_straight', card), 0)
  assert.equal(categoryScore([6, 2, 5, 4, 3], 'large_straight', card), 40)
  assert.equal(categoryScore([6, 6, 6, 6, 6], 'yahtzee', card), 50)
  assert.equal(categoryScore([1, 2, 3, 4, 6], 'chance', card), 16)
  for (let i = 0; i < 6; i++)
    assert.equal(
      categoryScore([i + 1, i + 1, i + 1, i + 1, i + 1], CATEGORIES[i], card),
      5 * (i + 1),
    )
})

test('all 7776 ordered rolls match an independent ordinary scoring oracle', () => {
  for (let n = 0; n < 6 ** 5; n++) {
    let code = n
    const dice = Array.from({ length: 5 }, () => {
      const d = (code % 6) + 1
      code = Math.floor(code / 6)
      return d
    })
    const sorted = [...dice].sort((a, b) => a - b)
    const unique = [...new Set(sorted)].join('')
    const frequencies = [...new Set(dice)]
      .map((v) => dice.filter((d) => d === v).length)
      .sort()
    const sum = dice.reduce((a, b) => a + b, 0)
    const expected = [
      ...Array.from(
        { length: 6 },
        (_, i) => dice.filter((d) => d === i + 1).length * (i + 1),
      ),
      frequencies.some((f) => f >= 3) ? sum : 0,
      frequencies.some((f) => f >= 4) ? sum : 0,
      frequencies.join() === '2,3' ? 25 : 0,
      ['1234', '2345', '3456'].some((s) => unique.includes(s)) ? 30 : 0,
      ['12345', '23456'].includes(unique) ? 40 : 0,
      unique.length === 1 ? 50 : 0,
      sum,
    ]
    CATEGORIES.forEach((c, i) =>
      assert.equal(
        categoryScore(dice, c, emptyScorecard()),
        expected[i],
        `${dice}: ${c}`,
      ),
    )
  }
})

test('upper bonus threshold uses the sum, not three of every face', () => {
  const card = {
    ...emptyScorecard(),
    ones: 0,
    twos: 2,
    threes: 9,
    fours: 12,
    fives: 15,
    sixes: 24,
  }
  assert.equal(upperTotal(card), 62)
  assert.equal(totalScore(card), 62)
  card.ones = 1
  assert.equal(totalScore(card), 98)
  card.ones = 2
  assert.equal(totalScore(card, 200), 299)
})

test('repeat Yahtzee forces corresponding upper category; bonus only after 50', () => {
  for (const previous of [null, 0, 50]) {
    const card = { ...emptyScorecard(), yahtzee: previous }
    const dice = [2, 2, 2, 2, 2]
    assert.equal(legalCategories(dice, card).length, previous === null ? 13 : 1)
    const r = recordScore(card, 0, dice, 'twos')
    assert.equal(r.points, 10)
    assert.equal(r.yahtzee_bonus, previous === 50 ? 100 : 0)
    assert.equal(card.twos, null)
    if (previous !== null)
      assert.throws(() => recordScore(card, 0, dice, 'chance'))
  }
})

test('joker lower section and upper zero fallback apply even after zero Yahtzee', () => {
  for (const previous of [0, 50]) {
    const card = { ...emptyScorecard(), yahtzee: previous, sixes: 18 }
    const dice = [6, 6, 6, 6, 6]
    assert.deepEqual(
      legalCategories(dice, card),
      CATEGORIES.slice(6).filter((c) => c !== 'yahtzee'),
    )
    for (const [c, score] of [
      ['full_house', 25],
      ['small_straight', 30],
      ['large_straight', 40],
      ['three_of_a_kind', 30],
      ['four_of_a_kind', 30],
      ['chance', 30],
    ] as const)
      assert.equal(recordScore(card, 0, dice, c).points, score)
    for (const c of CATEGORIES.slice(6)) if (c !== 'yahtzee') card[c] = 0
    assert.deepEqual(legalCategories(dice, card), CATEGORIES.slice(0, 5))
    const result = recordScore(card, 100, dice, 'fives')
    assert.equal(result.points, 0)
    assert.equal(result.yahtzee_bonus, previous === 50 ? 200 : 100)
  }
})

test('zero consumes a category, scoring can end early, third roll forbids reroll', () => {
  let game = newGame()
  game = { ...game, dice: [1, 1, 1, 1, 1] }
  game = applyAction(game, { action: 'score', category: 'sixes' })
  assert.equal(game.scorecard.sixes, 0)
  assert.equal(game.turn, 2)
  assert.equal(game.roll, 1)
  assert.throws(() => applyAction(game, { action: 'score', category: 'sixes' }))
  const original = [...game.dice]
  game = applyAction(game, { action: 'reroll', indices: [] })
  assert.equal(game.roll, 2)
  assert.deepEqual(game.dice, original)
  game = applyAction(game, { action: 'reroll', indices: [] })
  assert.throws(() => applyAction(game, { action: 'reroll', indices: [] }))
  assert.throws(() =>
    validateAction(requestFor(newGame()), {
      action: 'reroll',
      indices: [1, 1],
    }),
  )
  assert.throws(() =>
    validateAction(requestFor(newGame()), { action: 'reroll', indices: [5] }),
  )
})

test('held dice persist and seeded random rolls are reproducible', () => {
  const game = newGame(123)
  const next = applyAction(game, { action: 'reroll', indices: [0, 3] })
  assert.equal(next.dice[1], game.dice[1])
  assert.equal(next.dice[2], game.dice[2])
  assert.equal(next.dice[4], game.dice[4])
  assert.equal(next.dice[0], diceAt(123, 1, 2)[0])
  assert.deepEqual(newGame(123), game)
})

test('request validation rejects malformed states and allows authoritative legal subsets', () => {
  const r = requestFor(newGame())
  assert.deepEqual(validateRequest(r), r)
  for (const patch of [
    { dice: [1, 2] },
    { roll: 4 },
    { version: 2 },
    { upper_total: 1 },
    { turn: 2 },
    { legal_categories: [] },
    { legal_categories: ['bogus'] },
    { scorecard: {} },
    { yahtzee_bonus: 50 },
  ])
    assert.throws(() => validateRequest({ ...r, ...patch }))
  assert.deepEqual(
    validateRequest({ ...r, legal_categories: ['ones'] }).legal_categories,
    ['ones'],
  )
})
