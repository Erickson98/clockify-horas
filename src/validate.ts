import type { EntryRow } from './input.ts'
import { buildPlan, type Interval, type PlanItem, type Target } from './plan.ts'
import { addDays, formatClock, formatDay, formatDuration, weekday } from './time.ts'

export type ValidateOptions = {
  dayStart: number
  lunch: Interval | null
  /** Minutos que debe sumar cada día (por ejemplo 480). null = no se exige total. */
  dayMinutes: number | null
  /** Si se indica, cada día hábil del rango debe tener entradas. */
  from?: string | null
  to?: string | null
}

export type DayReport = {
  date: string
  minutes: number
  entries: number
  /** Total que mostrará Clockify: suma de cada entrada redondeada a 2 decimales. */
  clockifyHours: number
  problems: string[]
  suggestion: string | null
}

/** Clockify redondea cada entrada a 2 decimales de hora y después suma. Trabajamos en centésimas. */
export const clockifyCents = (minutes: number) => Math.round((minutes * 5) / 3)

const isWeekend = (date: string) => [0, 6].includes(weekday(date))

function targetsFor(rows: EntryRow[]): Target[] {
  return rows.flatMap((row) =>
    row.dates.map((date) => ({
      row,
      date,
      description: row.note ? `${row.ticket} — ${row.note}` : row.ticket,
      projectId: row.project ?? '',
      projectName: row.project,
      taskName: row.task,
      taskId: null,
      tagIds: [],
      billable: row.billable,
    })),
  )
}

function dayCents(items: PlanItem[]) {
  return items.reduce((sum, item) => sum + item.blocks.reduce((acc, b) => acc + clockifyCents(b.end - b.start), 0), 0)
}

function planDay(targets: Target[], options: ValidateOptions) {
  return buildPlan(targets, [], { dayStart: options.dayStart, lunch: options.lunch, allowOverlap: false })
}

/**
 * Busca el cambio más chico (mover 1–2 minutos de una fila a otra del mismo día) que haga que
 * la suma redondeada de Clockify coincida con el total exacto.
 */
function suggestRoundingFix(targets: Target[], options: ValidateOptions, wanted: number) {
  const movable = targets.filter((t) => t.row.start === null && t.row.dates.length === 1)
  for (const delta of [1, 2]) {
    for (const a of movable) {
      for (const b of movable) {
        if (a === b || b.row.minutes - delta <= 0) continue
        const tweaked = targets.map((t) => {
          if (t === a) return { ...t, row: { ...t.row, minutes: t.row.minutes + delta } }
          if (t === b) return { ...t, row: { ...t.row, minutes: t.row.minutes - delta } }
          return t
        })
        if (dayCents(planDay(tweaked, options)) === wanted) {
          return `cambia «${a.row.ticket}» de ${formatDuration(a.row.minutes)} a ${formatDuration(a.row.minutes + delta)} y «${b.row.ticket}» de ${formatDuration(b.row.minutes)} a ${formatDuration(b.row.minutes - delta)}`
        }
      }
    }
  }
  return null
}

export function validateRows(rows: EntryRow[], options: ValidateOptions): DayReport[] {
  const targets = targetsFor(rows)
  const dates = new Set(targets.map((t) => t.date))
  if (options.from && options.to) {
    for (let d = options.from; d <= options.to; d = addDays(d, 1)) if (!isWeekend(d)) dates.add(d)
  }

  return [...dates].sort().map((date) => {
    const dayTargets = targets.filter((t) => t.date === date)
    const plan = planDay(dayTargets, options)
    const minutes = plan.reduce((sum, item) => sum + item.minutes, 0)
    const entries = plan.reduce((sum, item) => sum + item.blocks.length, 0)
    const cents = dayCents(plan)
    const problems: string[] = []
    let suggestion: string | null = null

    if (!dayTargets.length) problems.push('no tiene entradas')
    if (dayTargets.length && isWeekend(date)) problems.push('cae en fin de semana')
    if (options.from && date < options.from) problems.push(`está antes del rango (${options.from})`)
    if (options.to && date > options.to) problems.push(`está después del rango (${options.to})`)
    for (const item of plan) {
      if (item.status === 'no-cabe') problems.push(`«${item.row.ticket}» no cabe en el día`)
      if (item.status === 'solapa') problems.push(`«${item.row.ticket}» choca con otra entrada a las ${formatClock(item.blocks[0].start)}`)
    }
    if (options.dayMinutes !== null && dayTargets.length && minutes !== options.dayMinutes) {
      const diff = options.dayMinutes - minutes
      problems.push(`suma ${formatDuration(minutes)}; ${diff > 0 ? 'faltan' : 'sobran'} ${formatDuration(Math.abs(diff))}`)
    }
    const exactCents = (minutes * 5) / 3
    if (dayTargets.length && Number.isInteger(exactCents) && cents !== exactCents) {
      problems.push(
        `Clockify lo mostrará como ${(cents / 100).toFixed(2)} en vez de ${(exactCents / 100).toFixed(2)} (redondea cada entrada)`,
      )
      suggestion = suggestRoundingFix(dayTargets, options, exactCents)
    }

    return { date, minutes, entries, clockifyHours: cents / 100, problems, suggestion }
  })
}

export function formatReport(reports: DayReport[]) {
  const lines = reports.map((r) => {
    const head = `${formatDay(r.date)}  ${formatDuration(r.minutes).padEnd(7)} Clockify ${r.clockifyHours.toFixed(2)}  ${String(r.entries).padStart(2)} entradas`
    if (!r.problems.length) return `✓ ${head}`
    const detail = r.problems.map((p) => `    - ${p}`)
    if (r.suggestion) detail.push(`    → arreglo: ${r.suggestion}`)
    return [`✖ ${head}`, ...detail].join('\n')
  })
  const bad = reports.filter((r) => r.problems.length).length
  lines.push('', bad ? `${bad} día(s) con problemas.` : `Todo bien: ${reports.length} día(s) revisados.`)
  return lines.join('\n')
}
