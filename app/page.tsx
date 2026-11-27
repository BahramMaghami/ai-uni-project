'use client'

import { useRef, useState } from 'react'
import { applyAction, newGame, requestFor, summarize } from '@/lib/game'
import type { Game, GameResult } from '@/lib/game'
import {
  CATEGORIES,
  LABELS,
  categoryScore,
  legalCategories,
  totalScore,
  upperTotal,
} from '@/lib/yahtzee'
import type { Action } from '@/lib/yahtzee'
import { VARIANTS, VARIANT_LABELS } from '@/lib/search'
import type { SearchStats, Variant } from '@/lib/search'

type Decision = { action: Action; stats: SearchStats; value: number }
const number = (n: number, digits = 0) =>
  n.toLocaleString('fa-IR', { maximumFractionDigits: digits })
async function post<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error ?? 'خطا در ارتباط با سرور')
  return data
}
function download(name: string, data: unknown) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], {
      type: 'application/json;charset=utf-8',
    }),
  )
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
function describe(action: Action) {
  return action.action === 'score'
    ? `ثبت در ${LABELS[action.category]}`
    : action.indices.length
      ? `پرتاب دوبارهٔ تاس‌های ${action.indices.map((i) => number(i + 1)).join('، ')}`
      : 'نگه داشتن همهٔ تاس‌ها و مصرف یک پرتاب'
}

export default function Home() {
  const [game, setGame] = useState<Game>(() => newGame(42))
  const [seed, setSeed] = useState('42')
  const [variant, setVariant] = useState<Variant>('full')
  const [held, setHeld] = useState<boolean[]>([
    false,
    false,
    false,
    false,
    false,
  ])
  const [busy, setBusy] = useState(false)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState('')
  const [decision, setDecision] = useState<Decision | null>(null)
  const [gameCount, setGameCount] = useState('50')
  const [benchmarkSeed, setBenchmarkSeed] = useState('1000')
  const [results, setResults] = useState<GameResult[]>([])
  const [system, setSystem] = useState<Record<string, unknown> | null>(null)
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const token = useRef(0)
  const legal = game.finished ? [] : legalCategories(game.dice, game.scorecard)
  const upper = upperTotal(game.scorecard)
  const nodes = game.history.reduce(
    (sum, h) => sum + (h.stats?.nodesExpanded ?? 0),
    0,
  )

  function readSeed(value: string) {
    const n = Number(value)
    if (!value.trim() || !Number.isInteger(n) || n < 0 || n > 0xffffffff)
      throw new Error('بذر باید عدد صحیح بین ۰ و ۴۲۹۴۹۶۷۲۹۵ باشد.')
    return n
  }
  function resetGame() {
    try {
      const next = newGame(readSeed(seed))
      token.current++
      setGame(next)
      setHeld([false, false, false, false, false])
      setDecision(null)
      setError('')
    } catch (e) {
      setError((e as Error).message)
    }
  }
  function manual(action: Action) {
    try {
      setGame(applyAction(game, action))
      setDecision(null)
      if (action.action === 'score')
        setHeld([false, false, false, false, false])
      setError('')
    } catch (e) {
      setError((e as Error).message)
    }
  }
  function stop() {
    token.current++
    setRunning(false)
    setBusy(false)
  }
  async function agent(mode: 'hint' | 'step' | 'auto') {
    const run = ++token.current
    setBusy(true)
    setRunning(mode === 'auto')
    setError('')
    let current = game
    try {
      do {
        const result = await post<Decision>('/api/agent', {
          state: requestFor(current),
          variant,
        })
        if (token.current !== run) return
        setDecision(result)
        if (mode === 'hint') {
          setHeld(
            current.dice.map(
              (_, i) =>
                result.action.action === 'reroll' &&
                !result.action.indices.includes(i),
            ),
          )
          break
        }
        current = applyAction(current, result.action, result.stats)
        setGame(current)
        setHeld([false, false, false, false, false])
        if (mode !== 'auto' || current.finished) break
        await new Promise((resolve) => setTimeout(resolve, 160))
      } while (token.current === run)
    } catch (e) {
      if (token.current === run) setError((e as Error).message)
    } finally {
      if (token.current === run) {
        setBusy(false)
        setRunning(false)
      }
    }
  }
  async function benchmark() {
    let count: number, first: number
    try {
      count = Number(gameCount)
      first = readSeed(benchmarkSeed)
      if (
        !Number.isInteger(count) ||
        count < 1 ||
        count > 100 ||
        first + count - 1 > 0xffffffff
      )
        throw new Error('تعداد بازی باید بین ۱ و ۱۰۰ و بازهٔ بذر معتبر باشد.')
    } catch (e) {
      setError((e as Error).message)
      return
    }
    const run = ++token.current
    setBusy(true)
    setRunning(true)
    setError('')
    setResults([])
    setSystem(null)
    setProgress({ done: 0, total: count * 4 })
    const collected: GameResult[] = []
    try {
      for (let i = 0; i < count; i++)
        for (let j = 0; j < 4; j++) {
          if (token.current !== run) return
          const response = await post<{
            result: GameResult
            system: Record<string, unknown>
          }>('/api/benchmark', {
            seed: first + i,
            variant: VARIANTS[(i + j) % 4],
          })
          if (token.current !== run) return
          collected.push(response.result)
          setResults([...collected])
          setSystem(response.system)
          setProgress({ done: collected.length, total: count * 4 })
        }
    } catch (e) {
      if (token.current === run) setError((e as Error).message)
    } finally {
      if (token.current === run) {
        setBusy(false)
        setRunning(false)
      }
    }
  }

  return (
    <main>
      <header>
        <h1>پروژهٔ هوش مصنوعی — Yahtzee</h1>
        <p>
          بازی تک‌نفره با ۵ تاس، ۱۳ دور و حداکثر ۳ پرتاب در هر دور. عامل:
          Expectimax با هرس و هیوریستیک.
        </p>
      </header>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <section aria-labelledby="game-heading">
        <h2 id="game-heading">بازی</h2>
        <div className="controls">
          <label>
            بذر بازی
            <input
              aria-label="بذر بازی"
              type="number"
              min="0"
              max="4294967295"
              value={seed}
              onChange={(e) => setSeed(e.target.value)}
              disabled={busy}
            />
          </label>
          <label>
            نسخهٔ عامل
            <select
              value={variant}
              onChange={(e) => {
                setVariant(e.target.value as Variant)
                setDecision(null)
              }}
              disabled={busy}
            >
              {VARIANTS.map((v) => (
                <option key={v} value={v}>
                  {VARIANT_LABELS[v]}
                </option>
              ))}
            </select>
          </label>
          <button onClick={resetGame} disabled={busy}>
            بازی جدید
          </button>
        </div>
        <p className="status" aria-live="polite">
          {game.finished
            ? 'بازی تمام شد'
            : `دور ${number(game.turn)} از ۱۳ · پرتاب ${number(game.roll)} از ۳`}{' '}
          · امتیاز کل:{' '}
          <strong>
            {number(totalScore(game.scorecard, game.yahtzee_bonus))}
          </strong>{' '}
          · بذر: {number(game.seed)}
        </p>
        <div className="dice" dir="ltr">
          {game.dice.map((die, i) => (
            <button
              key={i}
              className={held[i] ? 'die held' : 'die'}
              aria-label={`تاس ${i + 1}: ${die}`}
              aria-pressed={held[i]}
              disabled={busy || game.finished || game.roll === 3}
              onClick={() => setHeld(held.map((h, j) => (j === i ? !h : h)))}
            >
              <span>{die}</span>
              <small dir="rtl">
                {held[i] ? 'نگه‌دار' : `تاس ${number(i + 1)}`}
              </small>
            </button>
          ))}
        </div>
        <p className="muted">
          برای نگه داشتن یا آزاد کردن تاس کلیک کنید. برای ثبت دستی امتیاز، خانهٔ
          مجاز را در جدول انتخاب کنید.
        </p>
        <div className="controls">
          <button
            disabled={busy || game.finished || game.roll === 3}
            onClick={() =>
              manual({
                action: 'reroll',
                indices: held.flatMap((keep, i) => (keep ? [] : [i])),
              })
            }
          >
            پرتاب تاس‌های آزاد
          </button>
          <button
            disabled={busy || game.finished}
            onClick={() => agent('hint')}
          >
            پیشنهاد عامل
          </button>
          <button
            disabled={busy || game.finished}
            onClick={() => agent('step')}
          >
            یک تصمیم عامل
          </button>
          <button
            className="primary"
            disabled={busy || game.finished}
            onClick={() => agent('auto')}
          >
            اجرای خودکار تا پایان
          </button>
          {busy && <span role="status">در حال محاسبه…</span>}
          {(running || busy) && <button onClick={stop}>توقف</button>}
        </div>
        {decision && (
          <p className="notice" aria-live="polite">
            آخرین تصمیم: {describe(decision.action)} · زمان:{' '}
            {number(decision.stats.elapsedMs, 2)} ms · گره‌ها:{' '}
            {number(decision.stats.nodesExpanded)} · شاخهٔ هرس‌شده:{' '}
            {number(decision.stats.prunedActions)}
          </p>
        )}
        <div className="table-wrap">
          <table>
            <caption>کارت امتیاز — عدد صفر یعنی خانه مصرف شده است.</caption>
            <thead>
              <tr>
                <th>خانه</th>
                <th>ثبت‌شده</th>
                <th>امتیاز تاس فعلی</th>
                <th>انتخاب دستی</th>
              </tr>
            </thead>
            <tbody>
              {CATEGORIES.map((category, i) => (
                <tr key={category} className={i === 6 ? 'section-start' : ''}>
                  <th scope="row">
                    {LABELS[category]}
                    <small className="category-key" dir="ltr">
                      {category}
                    </small>
                  </th>
                  <td>
                    {game.scorecard[category] === null
                      ? '—'
                      : number(game.scorecard[category])}
                  </td>
                  <td>
                    {legal.includes(category)
                      ? number(
                          categoryScore(game.dice, category, game.scorecard),
                        )
                      : '—'}
                  </td>
                  <td>
                    <button
                      disabled={busy || !legal.includes(category)}
                      onClick={() => manual({ action: 'score', category })}
                      aria-label={`ثبت ${LABELS[category]}`}
                    >
                      {game.scorecard[category] !== null
                        ? 'پر شده'
                        : legal.includes(category)
                          ? 'ثبت'
                          : 'غیرمجاز'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th>مجموع بخش بالا</th>
                <td colSpan={3}>{number(upper)} / ۶۳</td>
              </tr>
              <tr>
                <th>پاداش بخش بالا</th>
                <td colSpan={3}>{upper >= 63 ? '۳۵' : '۰'}</td>
              </tr>
              <tr>
                <th>پاداش یاتزی مجدد</th>
                <td colSpan={3}>{number(game.yahtzee_bonus)}</td>
              </tr>
              <tr>
                <th>امتیاز کل</th>
                <td colSpan={3}>
                  <strong>
                    {number(totalScore(game.scorecard, game.yahtzee_bonus))}
                  </strong>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="muted">
          گره‌های بسط‌داده‌شده در تصمیم‌های اجراشدهٔ عامل: {number(nodes)}
        </p>
        <details>
          <summary>قوانین جوکر و امتیازدهی</summary>
          <p>
            سه و چهار همسان: مجموع پنج تاس؛ فول‌هاوس: ۲۵؛ دنبالهٔ کوچک: ۳۰؛
            دنبالهٔ بزرگ: ۴۰؛ یاتزی: ۵۰؛ شانس: مجموع تاس‌ها. پنج تاس همسان در
            حالت عادی فول‌هاوس نیست.
          </p>
          <p>
            اگر خانهٔ یاتزی پر باشد، یاتزی مجدد ابتدا باید در خانهٔ بالاییِ همان
            عدد ثبت شود. اگر آن خانه پر باشد، خانه‌های خالی پایین با قانون جوکر
            مجازند؛ اگر پایین هم پر باشد، در یکی از خانه‌های باقی‌ماندهٔ بالا
            صفر ثبت می‌شود. پاداش ۱۰۰ فقط وقتی داده می‌شود که یاتزی قبلی ۵۰ بوده
            باشد؛ جوکر با یاتزی صفر هم برقرار است.
          </p>
        </details>
      </section>
      <section aria-labelledby="history-heading">
        <div className="section-title">
          <h2 id="history-heading">تاریخچهٔ تصمیم‌ها</h2>
          <button
            disabled={!game.history.length}
            onClick={() => download(`yahtzee-game-${game.seed}.json`, game)}
          >
            دریافت JSON بازی
          </button>
        </div>
        {game.history.length === 0 ? (
          <p className="muted">هنوز تصمیمی ثبت نشده است.</p>
        ) : (
          <div className="history table-wrap">
            <table>
              <thead>
                <tr>
                  <th>دور / پرتاب</th>
                  <th>تاس قبل</th>
                  <th>تصمیم</th>
                  <th>نتیجه</th>
                </tr>
              </thead>
              <tbody>
                {game.history.map((h, i) => (
                  <tr key={i}>
                    <td>
                      {number(h.turn)} / {number(h.roll)}
                    </td>
                    <td dir="ltr">{h.dice.join(' · ')}</td>
                    <td>{describe(h.action)}</td>
                    <td>
                      {h.action.action === 'score' ? (
                        `${number(h.points ?? 0)} امتیاز${h.extraBonus ? ` + ${number(h.extraBonus)} پاداش` : ''}`
                      ) : (
                        <span dir="ltr">{h.nextDice.join(' · ')}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section aria-labelledby="benchmark-heading">
        <h2 id="benchmark-heading">ارزیابی و مقایسهٔ عامل‌ها</h2>
        <p>
          هر چهار نسخه روی بذرهای یکسان اجرا می‌شوند. پیشنهاد پروژه: ۵۰ تا ۱۰۰
          بازی برای هر نسخه. زمان جدول فقط اجرای بازی در سرور است.
        </p>
        <div className="controls">
          <label>
            تعداد بازی برای هر نسخه
            <input
              type="number"
              min="1"
              max="100"
              value={gameCount}
              onChange={(e) => setGameCount(e.target.value)}
              disabled={busy}
            />
          </label>
          <label>
            بذر شروع ارزیابی
            <input
              type="number"
              min="0"
              max="4294967295"
              value={benchmarkSeed}
              onChange={(e) => setBenchmarkSeed(e.target.value)}
              disabled={busy}
            />
          </label>
          <button onClick={benchmark} disabled={busy}>
            اجرای مقایسهٔ چهار نسخه
          </button>
          <button
            disabled={!results.length}
            onClick={() =>
              download('yahtzee-benchmark.json', {
                results,
                system,
                horizon: 'current turn, exact chance probabilities',
                summary: Object.fromEntries(
                  VARIANTS.map((v) => [
                    v,
                    summarize(results.filter((r) => r.variant === v)),
                  ]),
                ),
              })
            }
          >
            دریافت گزارش JSON
          </button>
        </div>
        {progress.total > 0 && (
          <p aria-live="polite">
            {number(progress.done)} از {number(progress.total)} بازی کامل شده
            است.
            {progress.done < progress.total && !running
              ? ' ارزیابی ناتمام است؛ اعداد فعلی موقت‌اند.'
              : ''}
          </p>
        )}
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>نسخه</th>
                <th>بازی</th>
                <th>میانگین امتیاز</th>
                <th>میانگین زمان (ms)</th>
                <th>میانگین گره</th>
                <th>میانگین هرس</th>
              </tr>
            </thead>
            <tbody>
              {VARIANTS.map((v) => {
                const s = summarize(results.filter((r) => r.variant === v))
                return (
                  <tr key={v}>
                    <th>{VARIANT_LABELS[v]}</th>
                    <td>{number(s.games)}</td>
                    <td>{s.games ? number(s.averageScore, 2) : '—'}</td>
                    <td>{s.games ? number(s.averageMs, 2) : '—'}</td>
                    <td>{s.games ? number(s.averageNodes) : '—'}</td>
                    <td>{s.games ? number(s.averagePruned) : '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {system && (
          <details>
            <summary>مشخصات سیستم اجرا</summary>
            <pre dir="ltr">{JSON.stringify(system, null, 2)}</pre>
          </details>
        )}
        <p className="muted">
          نسخهٔ حریصانه بلافاصله بیشترین امتیاز واقعی را ثبت می‌کند. نسخهٔ ساده
          جستجو و هرس دارد اما ظرفیت خانه‌های باقی‌مانده و احتمال پاداش آینده را
          ارزیابی نمی‌کند.
        </p>
      </section>
      <footer>
        جستجوی دقیق تا پایان دور جاری؛ ارزش دورهای آینده با هیوریستیک تخمین زده
        می‌شود. جزئیات الگوریتم، آزمون‌ها و رابط مسابقه در README پروژه آمده
        است.
      </footer>
    </main>
  )
}
