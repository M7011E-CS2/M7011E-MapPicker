import type { Match } from '../api/stats'
import { formatRating, formatSignedTick } from '../maps'

interface MapFormChartProps {
  /** The matches to draw, OLDEST first (at most 20). */
  matches: Match[]
  /** The map's average Leetify Rating from /maps (raw scale), drawn as a dashed line. */
  average: number | null | undefined
  /** e.g. "Inferno", for the text and the aria-label. */
  label: string
  /** The map's own colour, for the dashed average line. */
  averageColour: string
}

// Geometry in viewBox units; the SVG scales to its box (at least 760 px wide).
const WIDTH = 1072
const HEIGHT = 222
const PLOT = { left: 44, right: 1066, top: 15, bottom: 190 }
const BAR_MAX_WIDTH = 34
/** Baseline of the W / L / T letters under the bars. */
const LETTER_Y = 212

const OUTCOME = {
  win: { letter: 'W', colour: 'var(--color-success)' },
  loss: { letter: 'L', colour: 'var(--color-danger)' },
  tie: { letter: 'T', colour: 'var(--color-muted)' },
} as const

/** A round tick step for an axis that spans `span` units. */
function tickStep(span: number): number {
  if (span <= 8) return 2
  if (span <= 20) return 5
  if (span <= 50) return 10
  return 20
}

/**
 * One bar per match, oldest to newest. Height = Leetify Rating (× 100, the scale Leetify shows),
 * up from the zero line when positive, down when negative. Colour AND letter show the result.
 */
export function MapFormChart({ matches, average, label, averageColour }: MapFormChartProps) {
  // Work in Leetify's display units (+7.12), so the ticks are round numbers.
  const ratings = matches.map(match => match.leetifyRating * 100)
  const averageValue = average != null && Number.isFinite(average) ? average * 100 : null

  // The axis always includes 0 and fits every bar and the average line.
  const extremes = averageValue === null ? [...ratings, 0] : [...ratings, 0, averageValue]
  const step = tickStep(Math.max(...extremes) - Math.min(...extremes))
  const min = Math.floor(Math.min(...extremes) / step) * step
  const max = Math.max(Math.ceil(Math.max(...extremes) / step) * step, min + step)
  const toY = (value: number) => PLOT.bottom - ((value - min) / (max - min)) * (PLOT.bottom - PLOT.top)
  const zeroY = toY(0)

  const ticks: number[] = []
  for (let value = min; value <= max; value += step) {
    ticks.push(value)
  }

  const slot = (PLOT.right - PLOT.left) / matches.length
  const barWidth = Math.min(BAR_MAX_WIDTH, slot * 0.67)

  // A one-sentence summary for screen readers (the table below has every number as text).
  const count = (outcome: Match['outcome']) => matches.filter(match => match.outcome === outcome).length
  const positive = ratings.filter(rating => rating > 0).length
  const ariaLabel =
    `Leetify Rating in your last ${matches.length} ${label} matches, oldest to newest: ` +
    `${count('win')} wins, ${count('loss')} losses, ${count('tie')} ties. ` +
    `${positive} of ${matches.length} ratings are above zero.` +
    (averageValue === null ? '' : ` Your ${label} average is ${formatRating(average)}.`)

  return (
    // The panel around it (with the heading) is in MapDetailPage; the chart itself is sunken.
    <div>
      <p className="mt-1.5 mb-4.5 text-text/80">
        Leetify Rating, oldest to newest.
        {averageValue !== null && ` The dashed line is your ${label} average, ${formatRating(average)}.`}
      </p>
      {/* Scrolls sideways in its own box on a phone; focusable so it can scroll by keyboard. */}
      <div
        role="region"
        aria-label="Chart, scrolls sideways"
        tabIndex={0}
        className="well overflow-x-auto px-2.5 pt-3.5 pb-1.5 focus-visible:outline-2 focus-visible:outline-accent"
      >
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          role="img"
          aria-label={ariaLabel}
          className="block h-auto w-full min-w-190 font-sans"
        >
          {ticks.map(value => (
            <g key={value}>
              <path
                d={`M${PLOT.left} ${toY(value)}H${PLOT.right}`}
                stroke={value === 0 ? '#7b8398' : '#232938'}
              />
              <text x={PLOT.left - 8} y={toY(value) + 5} textAnchor="end" fontSize="14" fill="var(--color-muted)">
                {formatSignedTick(value)}
              </text>
            </g>
          ))}

          {matches.map((match, index) => {
            const y = toY(ratings[index])
            const centre = PLOT.left + slot * (index + 0.5)
            const outcome = OUTCOME[match.outcome]
            // Up from zero when positive, down when negative. At least 2 units, so 0.00 stays visible.
            const top = Math.min(y, zeroY)
            const height = Math.max(2, Math.abs(zeroY - y))
            return (
              <g key={match.matchId}>
                <rect x={centre - barWidth / 2} y={top} width={barWidth} height={height} rx="3" fill={outcome.colour} />
                <text x={centre} y={LETTER_Y} textAnchor="middle" fontSize="14" fontWeight="700" fill={outcome.colour}>
                  {outcome.letter}
                </text>
              </g>
            )
          })}

          {averageValue !== null && (
            <path
              d={`M${PLOT.left} ${toY(averageValue)}H${PLOT.right}`}
              stroke={averageColour}
              strokeWidth="2"
              strokeDasharray="6 5"
            />
          )}
        </svg>
      </div>
    </div>
  )
}
