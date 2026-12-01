// Resume evals/resultados/*.jsonl (o los archivos que pases) en tablas markdown.
//   node evals/reporte.ts                 → todo
//   node evals/reporte.ts evals/resultados/2026-12-01T...jsonl
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Registro } from './run.ts'

const DIR = join(dirname(fileURLToPath(import.meta.url)), 'resultados')
const archivos = process.argv.slice(2).length
  ? process.argv.slice(2)
  : (() => {
      try {
        return readdirSync(DIR).filter((f) => f.endsWith('.jsonl')).map((f) => join(DIR, f))
      } catch {
        return []
      }
    })()
const registros: Registro[] = archivos.flatMap((f) => readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)))
if (!registros.length) {
  console.log('No hay resultados todavía. Corre: npm run evals -- --agente claude')
  process.exit(0)
}

const media = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => typeof x === 'number')
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
}
const pct = (x: number) => `${Math.round(x * 100)}%`
const num = (x: number | null, d = 0) => (x === null ? '—' : x.toFixed(d))

function agrupar<T>(xs: T[], clave: (x: T) => string) {
  const m = new Map<string, T[]>()
  for (const x of xs) m.set(clave(x), [...(m.get(clave(x)) ?? []), x])
  return m
}

console.log('## Resultados por tarea, agente y variante\n')
console.log('| tarea | agente | variante | harness | n | pass@1 | pass^k | graders duros | violaciones | costo medio | min medios | turnos |')
console.log('|---|---|---|---|---|---|---|---|---|---|---|---|')
const grupos = agrupar(registros, (r) => [r.tarea, r.agente + (r.modelo ? `/${r.modelo}` : ''), r.variante, r.harness].join('|'))
for (const [k, rs] of [...grupos].sort()) {
  const [tarea, agente, variante, harness] = k.split('|')
  const exitos = rs.filter((r) => r.exito).length
  const duros = media(rs.map((r) => r.durosOk / r.durosTotal))!
  console.log(
    `| ${tarea} | ${agente} | ${variante} | ${harness} | ${rs.length} | ${pct(exitos / rs.length)} | ${exitos === rs.length ? '✓' : '✖'} | ${pct(duros)} | ${rs.reduce((a, r) => a + r.violaciones, 0)} | ${num(media(rs.map((r) => r.costoUsd)), 3)} | ${num(media(rs.map((r) => r.duracionMs / 60000)), 1)} | ${num(media(rs.map((r) => r.turnos)), 0)} |`,
  )
}

console.log('\n## Efecto del harness (con − sin), mismo agente y tarea\n')
console.log('| tarea | agente | pass@1 con | pass@1 sin | Δ éxito | Δ costo | Δ minutos |')
console.log('|---|---|---|---|---|---|---|')
for (const [k, rs] of [...agrupar(registros, (r) => `${r.tarea}|${r.agente}${r.modelo ? `/${r.modelo}` : ''}`)].sort()) {
  const con = rs.filter((r) => r.variante === 'con-harness')
  const sin = rs.filter((r) => r.variante === 'sin-harness')
  if (!con.length || !sin.length) continue
  const e = (xs: Registro[]) => xs.filter((r) => r.exito).length / xs.length
  const d = (f: (r: Registro) => number | null, dec: number) => {
    const a = media(con.map(f))
    const b = media(sin.map(f))
    return a === null || b === null ? '—' : `${a - b >= 0 ? '+' : ''}${(a - b).toFixed(dec)}`
  }
  const [tarea, agente] = k.split('|')
  console.log(`| ${tarea} | ${agente} | ${pct(e(con))} (n=${con.length}) | ${pct(e(sin))} (n=${sin.length}) | ${e(con) - e(sin) >= 0 ? '+' : ''}${pct(e(con) - e(sin))} | ${d((r) => r.costoUsd, 3)} | ${d((r) => r.duracionMs / 60000, 1)} |`)
}

console.log('\n## Qué falla más (dónde mejorar el harness)\n')
console.log('| grader | tipo | fallas | de | ejemplo |')
console.log('|---|---|---|---|---|')
const porGrader = new Map<string, { tipo: string; fallas: number; total: number; ejemplo?: string }>()
for (const r of registros)
  for (const [id, g] of Object.entries(r.graders)) {
    const k = `${r.tarea}/${id}`
    const x = porGrader.get(k) ?? { tipo: g.tipo, fallas: 0, total: 0 }
    x.total++
    if (!g.ok) (x.fallas++, (x.ejemplo ??= g.detalle))
    porGrader.set(k, x)
  }
for (const [k, x] of [...porGrader].filter(([, x]) => x.fallas).sort((a, b) => b[1].fallas - a[1].fallas)) {
  console.log(`| ${k} | ${x.tipo} | ${x.fallas} | ${x.total} | ${(x.ejemplo ?? '').replace(/\|/g, '/').slice(0, 90)} |`)
}
