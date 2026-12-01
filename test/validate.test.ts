import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { EntryRow } from '../src/input.ts'
import { clockifyCents, validateRows, type ValidateOptions } from '../src/validate.ts'

const OPTIONS: ValidateOptions = { dayStart: 8 * 60, lunch: { start: 12 * 60, end: 13 * 60 }, dayMinutes: 480 }

function row(ticket: string, minutes: number, dates: string[] = ['2026-11-13'], start: number | null = null): EntryRow {
  return { label: ticket, dates, ticket, minutes, start, project: null, note: null, task: null, tags: [], billable: null }
}

test('clockifyCents redondea como Clockify', () => {
  assert.equal(clockifyCents(10), 17)
  assert.equal(clockifyCents(90), 150)
  assert.equal(clockifyCents(40), 67)
  assert.equal(clockifyCents(140), 233)
})

// Caso real del 13/11/2026: 8h exactas que Clockify mostró como 8.01.
const INCIDENTE_13_NOV = [
  row('daily', 10, ['2026-11-13'], 11 * 60 + 15),
  row('PDF download section', 140),
  row('document and image links in PDF', 80),
  row('menu UI refactor', 100),
  row('zoom prevention', 40),
  row('user position instead of email', 30),
  row('fixes for 4 reported bugs', 80),
]

test('detecta un día de 8h que Clockify mostrará como 8.01 y propone un arreglo', () => {
  const [day] = validateRows(INCIDENTE_13_NOV, OPTIONS)
  assert.equal(day.minutes, 480)
  assert.equal(day.clockifyHours, 8.01)
  assert.match(day.problems.join(), /8\.01 en vez de 8\.00/)
  assert.ok(day.suggestion)
})

test('el arreglo propuesto deja el día en 8.00', () => {
  const [day] = validateRows(INCIDENTE_13_NOV, OPTIONS)
  const [, a, from, to, b, from2, to2] = day.suggestion!.match(/«(.+)» de (.+) a (.+) y «(.+)» de (.+) a (.+)/)!
  const minutes = (text: string) => text.split(' ').reduce((sum, part) => sum + (part.endsWith('h') ? parseInt(part) * 60 : parseInt(part)), 0)
  const fixed = INCIDENTE_13_NOV.map((r) => {
    if (r.ticket === a) return { ...r, minutes: r.minutes - minutes(from) + minutes(to) }
    if (r.ticket === b) return { ...r, minutes: r.minutes - minutes(from2) + minutes(to2) }
    return r
  })
  const [after] = validateRows(fixed, OPTIONS)
  assert.equal(after.clockifyHours, 8)
  assert.deepEqual(after.problems, [])
})

test('avisa cuando el día no suma el total', () => {
  const [day] = validateRows([row('A', 420)], OPTIONS)
  assert.match(day.problems.join(), /faltan 1h/)
})

test('exige cada día hábil del rango y salta el fin de semana', () => {
  const reports = validateRows([row('A', 480, ['2026-11-13'])], { ...OPTIONS, from: '2026-11-13', to: '2026-11-16' })
  assert.deepEqual(
    reports.map((r) => [r.date, r.problems.length > 0]),
    [
      ['2026-11-13', false],
      ['2026-11-16', true],
    ],
  )
})

test('marca filas en fin de semana y fuera del rango', () => {
  const reports = validateRows([row('A', 480, ['2026-11-14'])], { ...OPTIONS, from: '2026-11-16', to: '2026-11-16' })
  const weekend = reports.find((r) => r.date === '2026-11-14')!
  assert.match(weekend.problems.join(), /fin de semana/)
  assert.match(weekend.problems.join(), /antes del rango/)
})
