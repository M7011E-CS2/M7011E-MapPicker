import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { statsHistoryQuery, type ProfileSnapshot } from '../api/stats'
import { formatLeetifyRank, formatSkillScore, lastSnapshotPerDay } from '../maps'

const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'

/** One value the chart can show. Every value is Leetify's own; we only draw it. */
interface Metric {
  id: 'premier' | 'faceitElo' | 'leetify' | 'aim'
  label: string
  value: (snapshot: ProfileSnapshot) => number | null
  /** How a value is written, e.g. "17,240" or "+2.68". */
  format: (value: number) => string
  /** How a change is written (no sign: "Up" or "Down" says the direction), e.g. "1,820". */
  formatChange: (change: number) => string
  /** Decimals of the rounded value, to decide if a change is really "no change". */
  decimals: number
}

const formatWhole = (value: number) => Math.round(value).toLocaleString('en-US')

const METRICS: Metric[] = [
  {
    id: 'premier',
    label: 'Premier',
    value: snapshot => snapshot.ranks.premier,
    format: formatWhole,
    formatChange: formatWhole,
    decimals: 0,
  },
  {
    id: 'faceitElo',
    label: 'FACEIT Elo',
    value: snapshot => snapshot.ranks.faceitElo,
    format: formatWhole,
    formatChange: formatWhole,
    decimals: 0,
  },
  {
    // ranks.leetify is already on Leetify's display scale (2.68): not × 100.
    id: 'leetify',
    label: 'Leetify Rating',
    value: snapshot => snapshot.ranks.leetify,
    format: formatLeetifyRank,
    formatChange: change => change.toFixed(2),
    decimals: 2,
  },
  {
    // 0–100.
    id: 'aim',
    label: 'Aim',
    value: snapshot => snapshot.skillRatings.aim,
    format: formatSkillScore,
    formatChange: change => change.toFixed(1),
    decimals: 1,
  },
]

// Geometry in viewBox units; the SVG scales to its box (at least 860 px wide).
const WIDTH = 1072
const HEIGHT = 266
const PLOT = { left: 64, right: 1040, top: 14, bottom: 230 }
const DATE_LABEL_Y = 256
/** How many dates are written under the x-axis (first, last, and evenly spaced between). */
const DATE_LABELS = 4

interface Point {
  time: number
  value: number
}

/**
 * A round step for about four ticks over `span`: 1, 2 or 5 times a power of ten
 * (e.g. 1,000 for Premier, 0.5 for the Leetify Rating).
 */
function niceStep(span: number): number {
  const rough = span / 4
  const magnitude = 10 ** Math.floor(Math.log10(rough))
  const normalised = rough / magnitude
  if (normalised <= 1) return magnitude
  if (normalised <= 2) return 2 * magnitude
  if (normalised <= 5) return 5 * magnitude
  return 10 * magnitude
}

/**
 * The y-axis: fits the data with some padding, on round ticks. It does not start at 0, or a
 * change of a few hundred Premier points would be a flat line.
 */
function yAxis(values: number[]): { min: number; max: number; ticks: number[] } {
  const low = Math.min(...values)
  const high = Math.max(...values)
  // All values the same: pad by 5% of the value (or 1), so the line sits in the middle.
  const padding = high > low ? (high - low) * 0.1 : Math.abs(high) * 0.05 || 1
  const step = niceStep(high - low + 2 * padding)
  const min = Math.floor((low - padding) / step) * step
  const max = Math.ceil((high + padding) / step) * step
  const ticks: number[] = []
  // Count steps instead of adding them, so 0.1 + 0.2 rounding errors don't add up.
  for (let i = 0; min + i * step <= max + step / 1000; i++) {
    ticks.push(min + i * step)
  }
  return { min, max, ticks }
}

/** Decimals a tick needs for its step: 1,000 → 0, 0.5 → 1, 0.25 → 2. */
function tickDecimals(ticks: number[]): number {
  if (ticks.length < 2) return 0
  const step = ticks[1] - ticks[0]
  return Math.max(0, Math.ceil(-Math.log10(step) - 1e-9))
}

/** "20 Nov" under the axis. */
const shortDate = (time: number) => new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
/** "20 November" in sentences. */
const longDate = (time: number) => new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })

/** "Up 1,820 since 20 November", "Down …" or "No change since …". */
function changeText(metric: Metric, first: Point, last: Point): string {
  const factor = 10 ** metric.decimals
  const change = Math.round((last.value - first.value) * factor) / factor
  const since = `since ${longDate(first.time)}`
  if (change === 0) return `No change ${since}`
  return `${change > 0 ? 'Up' : 'Down'} ${metric.formatChange(Math.abs(change))} ${since}`
}

/** The line, its points and its axes. Needs at least 2 points on different days. */
function Chart({ metric, points }: { metric: Metric; points: Point[] }) {
  const scrollRef = useRef<HTMLDivElement>(null)

  // Start scrolled to the newest point (the right end) on a narrow screen.
  useEffect(() => {
    const box = scrollRef.current
    if (box) box.scrollLeft = box.scrollWidth
  }, [metric.id])

  const first = points[0]
  const last = points[points.length - 1]
  // Real time on the x-axis: a week without imports is wider than a day.
  const toX = (time: number) => PLOT.left + ((time - first.time) / (last.time - first.time)) * (PLOT.right - PLOT.left)
  const { min, max, ticks } = yAxis(points.map(point => point.value))
  const toY = (value: number) => PLOT.bottom - ((value - min) / (max - min)) * (PLOT.bottom - PLOT.top)
  const decimals = tickDecimals(ticks)
  const formatTick = (value: number) =>
    metric.id === 'leetify' ? formatLeetifyRank(value) : value.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })

  const dateTimes = Array.from(
    { length: DATE_LABELS },
    (_, i) => first.time + ((last.time - first.time) * i) / (DATE_LABELS - 1),
  )
  const line = points.map((point, i) => `${i === 0 ? 'M' : 'L'}${toX(point.time).toFixed(1)} ${toY(point.value).toFixed(1)}`).join('')
  const ariaLabel =
    `${metric.label} over time, from ${metric.format(first.value)} on ${longDate(first.time)} ` +
    `to ${metric.format(last.value)} on ${longDate(last.time)}`

  return (
    // Scrolls sideways in its own box on a phone; focusable so it can scroll by keyboard.
    <div
      ref={scrollRef}
      role="region"
      aria-label="Chart, scrolls sideways"
      tabIndex={0}
      className="well overflow-x-auto px-2.5 pt-3.5 pb-1.5 focus-visible:outline-2 focus-visible:outline-accent"
    >
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={ariaLabel} className="block h-auto w-full min-w-215 font-sans">
        {ticks.map(value => (
          <g key={value}>
            <path d={`M${PLOT.left} ${toY(value)}H${WIDTH - 16}`} stroke="var(--color-border)" />
            <text x={PLOT.left - 12} y={toY(value) + 5} textAnchor="end" fontSize="14" fill="var(--color-muted)">
              {formatTick(value)}
            </text>
          </g>
        ))}

        {dateTimes.map((time, i) => (
          <text
            key={i}
            x={toX(time)}
            y={DATE_LABEL_Y}
            textAnchor={i === 0 ? 'start' : i === DATE_LABELS - 1 ? 'end' : 'middle'}
            fontSize="14"
            fill="var(--color-muted)"
          >
            {shortDate(time)}
          </text>
        ))}

        <path d={line} stroke="var(--color-accent)" strokeWidth="2.5" strokeLinejoin="round" fill="none" />
        {points.map(point => (
          <circle
            key={point.time}
            cx={toX(point.time)}
            cy={toY(point.value)}
            r="4"
            fill="var(--color-accent)"
            stroke="var(--color-sunken)"
            strokeWidth="1.5"
          />
        ))}
        {/* The latest value, above the last point. */}
        <text x={toX(last.time)} y={toY(last.value) - 14} textAnchor="middle" fontSize="16" fontWeight="700" fill="var(--color-text)">
          {metric.format(last.value)}
        </text>
      </svg>
    </div>
  )
}

/** "Your progress": one value over time, one point per day, with buttons to pick the value. */
export function ProgressChart({ steam64Id }: { steam64Id: string }) {
  const history = useQuery(statsHistoryQuery(steam64Id))
  const [chosen, setChosen] = useState<Metric['id']>('premier')

  let body
  let available: Metric[] = []
  let summary = ''
  if (history.isPending) {
    body = (
      <p role="status" className="text-muted">
        Loading your progress…
      </p>
    )
  } else if (history.data === undefined) {
    // Only the history failed: the rest of the profile page stays.
    body = (
      <div role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="text-muted">Could not load your progress.</p>
        <button
          type="button"
          onClick={() => history.refetch()}
          className={`min-h-11 cursor-pointer rounded-[9px] bg-[#232938] shadow-[inset_0_1px_0_rgb(255_255_255/0.1),0_4px_10px_-4px_#000] hover:bg-[#2b3244] px-4 font-semibold ${focusRing}`}
        >
          Try again
        </button>
      </div>
    )
  } else {
    const days = lastSnapshotPerDay(history.data)
    // A button only for values the player has at least once.
    available = METRICS.filter(metric => days.some(day => metric.value(day) !== null))
    // The chosen value, or the first one there is (e.g. no Premier rating).
    const metric = available.find(m => m.id === chosen) ?? available[0]
    // Skip days without the value: the line goes straight to the next point.
    const points: Point[] = metric
      ? days.flatMap(day => {
          const value = metric.value(day)
          return value === null ? [] : [{ time: new Date(day.takenAt).getTime(), value }]
        })
      : []
    if (!metric || points.length < 2) {
      body = <p className="text-muted">Your progress shows up here once you have data from two different days.</p>
    } else {
      summary = changeText(metric, points[0], points[points.length - 1])
      body = <Chart metric={metric} points={points} />
    }
  }

  const shown = available.find(m => m.id === chosen) ?? available[0]

  return (
    <>
      <h2 className="mt-11 mb-3.5 text-2xl font-bold tracking-tight">Your progress</h2>
      <section className="panel px-6 pt-5 pb-4.5">
        {available.length > 0 && (
          <div className="mb-4.5 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <div role="group" aria-label="Show progress for" className="flex flex-wrap gap-1">
              {available.map(metric => (
                <button
                  key={metric.id}
                  type="button"
                  aria-pressed={metric.id === shown?.id}
                  onClick={() => setChosen(metric.id)}
                  className={`min-h-11 cursor-pointer rounded-lg px-4 font-semibold ${focusRing} ${
                    metric.id === shown?.id ? 'bg-[#232938] text-text' : 'text-muted hover:text-text'
                  }`}
                >
                  {metric.label}
                </button>
              ))}
            </div>
            {summary && <p className="text-text/80">{summary}</p>}
          </div>
        )}
        {body}
      </section>
    </>
  )
}
