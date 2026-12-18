import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Page } from 'playwright-core'
import type { PlanItem } from '../src/plan.ts'
import { loadEntriesSince, verifySaved } from '../src/web.ts'

// 18/12/2026: con la semana llena, el lunes quedó repartido entre la página 1 y la 2 de Clockify,
// que ya no tiene botón «cargar más» sino flechas.
const entry = (id: string, date: string, start: string, end: string, description: string) => ({
  id,
  description,
  project: null,
  task: null,
  timeInterval: { zonedStart: `${date}T${start}:00`, zonedEnd: `${date}T${end}:00` },
})

const PAGES = [
  [entry('c', '2026-12-15', '08:00', '09:00', 'martes'), entry('b', '2026-12-14', '09:00', '10:00', 'lunes tarde')],
  [entry('a', '2026-12-14', '08:00', '09:00', 'lunes temprano'), entry('z', '2026-12-11', '08:00', '09:00', 'viernes')],
  [entry('y', '2026-12-10', '08:00', '09:00', 'jueves')],
]

function fakeTracker(pages: ReturnType<typeof entry>[][], options: { arrows?: boolean } = {}) {
  const state = { settings: null, entries: new Map(), total: pages.flat().length, pages: 0 }
  let current = 0
  let clicks = 0
  const show = (index: number) => {
    current = index
    for (const item of pages[index]) state.entries.set(item.id, item)
    state.pages++
  }
  const nextPage = {
    first: () => nextPage,
    click: async () => {
      if (options.arrows === false) throw new Error('Timeout')
      clicks++
      show(current + 1)
    },
  }
  const page = {
    goto: async () => show(0),
    waitForLoadState: async () => {},
    url: () => 'https://app.clockify.me/tracker',
    locator: (selector: string) => {
      assert.match(selector, /cl-page-link.*Right arrow/)
      return nextPage
    },
  } as unknown as Page
  return { page, state, show, clicks: () => clicks }
}

const pending = (date: string, start: number, description: string) =>
  ({ date, description, blocks: [{ start, end: start + 60 }] }) as unknown as PlanItem

test('pasa de página hasta cubrir completo el primer día, y no más', async () => {
  const tracker = fakeTracker(PAGES)
  tracker.show(0)
  await loadEntriesSince(tracker.page, tracker.state, '2026-12-14')
  assert.ok(tracker.state.entries.has('a'))
  assert.equal(tracker.clicks(), 1)
})

test('si no puede pasar de página, se detiene en vez de arriesgar duplicados', async () => {
  const tracker = fakeTracker(PAGES, { arrows: false })
  tracker.show(0)
  await assert.rejects(loadEntriesSince(tracker.page, tracker.state, '2026-12-14'), /No pude cargar tus entradas anteriores/)
})

test('la comprobación final encuentra entradas que quedaron en la página 2', async (t) => {
  t.mock.method(console, 'log', () => {})
  const tracker = fakeTracker(PAGES)
  await verifySaved(tracker.page, tracker.state, [pending('2026-12-14', 480, 'lunes temprano')])
  assert.equal(tracker.clicks(), 1)
})

test('la comprobación final no da por buena una entrada que Clockify ya no muestra', async () => {
  const tracker = fakeTracker(PAGES)
  tracker.state.entries.set('vieja', entry('vieja', '2026-12-14', '15:00', '16:00', 'fantasma'))
  await assert.rejects(
    verifySaved(tracker.page, tracker.state, [pending('2026-12-14', 900, 'fantasma')]),
    /no muestra 1 entrada/,
  )
})
