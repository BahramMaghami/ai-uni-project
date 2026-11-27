export const CATEGORIES = [
  'ones',
  'twos',
  'threes',
  'fours',
  'fives',
  'sixes',
  'three_of_a_kind',
  'four_of_a_kind',
  'full_house',
  'small_straight',
  'large_straight',
  'yahtzee',
  'chance',
] as const
export type Category = (typeof CATEGORIES)[number]
export type Scorecard = Record<Category, number | null>
export const LABELS: Record<Category, string> = {
  ones: 'یک‌ها',
  twos: 'دوها',
  threes: 'سه‌ها',
  fours: 'چهارها',
  fives: 'پنج‌ها',
  sixes: 'شش‌ها',
  three_of_a_kind: 'سه تاس همسان',
  four_of_a_kind: 'چهار تاس همسان',
  full_house: 'فول‌هاوس',
  small_straight: 'دنبالهٔ کوچک',
  large_straight: 'دنبالهٔ بزرگ',
  yahtzee: 'یاتزی',
  chance: 'شانس',
}
export interface AgentRequest {
  version: 1
  turn: number
  roll: number
  dice: number[]
  scorecard: Scorecard
  upper_total: number
  yahtzee_bonus: number
  legal_categories: Category[]
}
export type Action =
  | { action: 'score'; category: Category }
  | { action: 'reroll'; indices: number[] }
export function emptyScorecard(): Scorecard {
  return Object.fromEntries(CATEGORIES.map((c) => [c, null])) as Scorecard
}
export function countsOf(dice: readonly number[]): number[] {
  const counts = [0, 0, 0, 0, 0, 0]
  for (const die of dice) counts[die - 1]++
  return counts
}
export function upperTotal(card: Scorecard): number {
  return CATEGORIES.slice(0, 6).reduce((sum, c) => sum + (card[c] ?? 0), 0)
}
export function totalScore(card: Scorecard, bonus = 0): number {
  return (
    CATEGORIES.reduce((sum, c) => sum + (card[c] ?? 0), 0) +
    (upperTotal(card) >= 63 ? 35 : 0) +
    bonus
  )
}
export function isYahtzee(dice: readonly number[]): boolean {
  return dice.length === 5 && dice.every((d) => d === dice[0])
}
export function legalCategories(
  dice: readonly number[],
  card: Scorecard,
): Category[] {
  const open = CATEGORIES.filter((c) => card[c] === null)
  if (!isYahtzee(dice) || card.yahtzee === null) return open
  const matching = CATEGORIES[dice[0] - 1]
  if (card[matching] === null) return [matching]
  const lower = open.filter((c) => CATEGORIES.indexOf(c) >= 6)
  return lower.length ? lower : open
}
export function categoryScore(
  dice: readonly number[],
  category: Category,
  card: Scorecard,
): number {
  const counts = countsOf(dice)
  const index = CATEGORIES.indexOf(category)
  if (index < 6) return counts[index] * (index + 1)
  const sum = dice.reduce((a, b) => a + b, 0)
  const joker =
    isYahtzee(dice) &&
    card.yahtzee !== null &&
    card[CATEGORIES[dice[0] - 1]] !== null
  switch (category) {
    case 'three_of_a_kind':
      return Math.max(...counts) >= 3 ? sum : 0
    case 'four_of_a_kind':
      return Math.max(...counts) >= 4 ? sum : 0
    case 'full_house':
      return joker || (counts.includes(3) && counts.includes(2)) ? 25 : 0
    case 'small_straight':
      return joker ||
        [0, 1, 2].some((start) =>
          counts.slice(start, start + 4).every((n) => n > 0),
        )
        ? 30
        : 0
    case 'large_straight':
      return joker ||
        [0, 1].some((start) =>
          counts.slice(start, start + 5).every((n) => n > 0),
        )
        ? 40
        : 0
    case 'yahtzee':
      return isYahtzee(dice) ? 50 : 0
    case 'chance':
      return sum
    default:
      throw new Error('خانهٔ امتیاز ناشناخته است.')
  }
}
export function recordScore(
  card: Scorecard,
  bonus: number,
  dice: number[],
  category: Category,
) {
  if (!legalCategories(dice, card).includes(category))
    throw new Error('انتخاب خانه غیرمجاز است.')
  const points = categoryScore(dice, category, card)
  const extraBonus = isYahtzee(dice) && card.yahtzee === 50 ? 100 : 0
  return {
    scorecard: { ...card, [category]: points },
    yahtzee_bonus: bonus + extraBonus,
    points,
    extraBonus,
  }
}
export function validateRequest(value: unknown): AgentRequest {
  if (!value || typeof value !== 'object')
    throw new Error('درخواست باید یک شیء JSON باشد.')
  const r = value as AgentRequest
  if (
    r.version !== 1 ||
    !Number.isInteger(r.turn) ||
    r.turn < 1 ||
    r.turn > 13 ||
    !Number.isInteger(r.roll) ||
    r.roll < 1 ||
    r.roll > 3
  )
    throw new Error('نسخه، دور یا پرتاب نامعتبر است.')
  if (
    !Array.isArray(r.dice) ||
    r.dice.length !== 5 ||
    !r.dice.every((d) => Number.isInteger(d) && d >= 1 && d <= 6)
  )
    throw new Error('پنج تاس صحیح بین ۱ و ۶ لازم است.')
  if (
    !r.scorecard ||
    CATEGORIES.some(
      (c) =>
        r.scorecard[c] !== null &&
        (!Number.isInteger(r.scorecard[c]) || r.scorecard[c]! < 0),
    )
  )
    throw new Error('کارت امتیاز نامعتبر است.')
  const possibleScores = CATEGORIES.map((_, i) =>
    i < 6
      ? Array.from({ length: 6 }, (_, n) => n * (i + 1))
      : i === 8
        ? [0, 25]
        : i === 9
          ? [0, 30]
          : i === 10
            ? [0, 40]
            : i === 11
              ? [0, 50]
              : [0, ...Array.from({ length: 26 }, (_, n) => n + 5)],
  )
  if (
    CATEGORIES.some(
      (c, i) =>
        r.scorecard[c] !== null && !possibleScores[i].includes(r.scorecard[c]!),
    )
  )
    throw new Error('امتیاز خانه خارج از محدوده است.')
  if (CATEGORIES.filter((c) => r.scorecard[c] !== null).length !== r.turn - 1)
    throw new Error('شماره دور با کارت امتیاز سازگار نیست.')
  if (
    r.upper_total !== upperTotal(r.scorecard) ||
    !Number.isInteger(r.yahtzee_bonus) ||
    r.yahtzee_bonus < 0 ||
    r.yahtzee_bonus % 100 !== 0 ||
    (r.yahtzee_bonus > 0 && r.scorecard.yahtzee !== 50)
  )
    throw new Error('مجموع امتیاز یا پاداش نامعتبر است.')
  const allowed = legalCategories(r.dice, r.scorecard)
  if (
    !Array.isArray(r.legal_categories) ||
    !r.legal_categories.length ||
    new Set(r.legal_categories).size !== r.legal_categories.length ||
    r.legal_categories.some((c) => !allowed.includes(c))
  )
    throw new Error('فهرست خانه‌های مجاز نامعتبر است.')
  return r
}
export function validateAction(state: AgentRequest, action: Action) {
  if (action.action === 'score') {
    if (!state.legal_categories.includes(action.category))
      throw new Error('خانه در legal_categories نیست.')
  } else if (action.action === 'reroll') {
    if (
      state.roll >= 3 ||
      !Array.isArray(action.indices) ||
      new Set(action.indices).size !== action.indices.length ||
      action.indices.some((i) => !Number.isInteger(i) || i < 0 || i > 4)
    )
      throw new Error('پرتاب مجدد غیرمجاز است.')
  } else throw new Error('عمل ناشناخته است.')
}
