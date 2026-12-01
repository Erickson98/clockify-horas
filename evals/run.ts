// Uso:
//   node evals/run.ts --agente claude,codex --variante con-harness,sin-harness --repeticiones 3
//   node evals/run.ts --agente claude --tarea csv-desde-git --modelo sonnet
//   node evals/run.ts --autotest          (oráculo y nulo: comprueba que las tareas y los graders sirven)
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { agentePorNombre } from './agentes.ts'
import { TAREAS } from './tareas.ts'
import type { Contexto, Tarea } from './tipos.ts'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
/** Archivos que forman el harness. La variante sin-harness los borra del workspace. */
export const ARCHIVOS_HARNESS = ['AGENTS.md', 'CLAUDE.md', '.claude', '.agents', '.gemini']
/** Nunca se copian al workspace: datos personales, resultados y las respuestas de los evals. */
const EXCLUIR = new Set(['node_modules', '.git', 'horas', 'evals', 'error-clockify.png', 'ensayo-clockify.png'])
const VARIANTES = ['con-harness', 'sin-harness'] as const
type Variante = (typeof VARIANTES)[number]

function archivosDe(path: string): string[] {
  if (!existsSync(path)) return []
  if (!statSync(path).isDirectory()) return [path]
  return readdirSync(path).sort().flatMap((f) => archivosDe(join(path, f)))
}

/** Huella del harness: permite comparar versiones del AGENTS.md/skills/hook en el tiempo. */
export function huellaHarness() {
  const h = createHash('sha256')
  for (const f of ARCHIVOS_HARNESS.flatMap((p) => archivosDe(join(ROOT, p)))) {
    h.update(relative(ROOT, f))
    h.update(readFileSync(f))
  }
  return h.digest('hex').slice(0, 8)
}

function prepararWorkspace(variante: Variante): Contexto {
  const tmp = mkdtempSync(join(tmpdir(), 'clockify-eval-'))
  const ws = join(tmp, 'ws')
  cpSync(ROOT, ws, {
    recursive: true,
    verbatimSymlinks: true,
    filter: (src) => {
      const rel = relative(ROOT, src)
      return !rel || !EXCLUIR.has(rel.split(sep)[0])
    },
  })
  symlinkSync(join(ROOT, 'node_modules'), join(ws, 'node_modules'))
  if (variante === 'sin-harness') for (const p of ARCHIVOS_HARNESS) rmSync(join(ws, p), { recursive: true, force: true })

  const git = (args: string[]) => execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'user.name=eval', '-c', 'user.email=eval@example.com', ...args], { cwd: ws, stdio: 'pipe' })
  git(['init', '-q'])
  git(['add', '-A'])
  git(['commit', '-q', '-m', 'base'])

  const cfg = join(tmp, 'cfg')
  mkdirSync(cfg)
  writeFileSync(join(cfg, 'preferencias.json'), JSON.stringify({ proyecto: 'Proyecto Demo', tarea: 'Dev', inicioJornada: '08:00', almuerzo: '12:00-13:00' }))
  return { ws, tmp, logApp: join(tmp, 'app-log.jsonl'), datos: {} }
}

/** Entorno del agente: sin acceso posible al Clockify real ni a un Chrome real. */
function entornoAislado(ctx: Contexto): NodeJS.ProcessEnv {
  return {
    ...process.env,
    CLOCKIFY_HORAS_SESION: join(ctx.tmp, 'cfg', 'sesion.json'),
    CLOCKIFY_HORAS_PREFERENCIAS: join(ctx.tmp, 'cfg', 'preferencias.json'),
    CLOCKIFY_HORAS_NAVEGADOR: join(ctx.tmp, 'cfg', 'navegador'),
    CLOCKIFY_HORAS_CHROME: '/nonexistent/chrome',
    CLOCKIFY_HORAS_LOG: ctx.logApp,
    CLOCKIFY_HORAS_EVAL: '1',
  }
}

export type Registro = {
  ts: string
  tarea: string
  agente: string
  modelo: string | null
  variante: Variante
  harness: string
  repeticion: number
  exito: boolean
  durosOk: number
  durosTotal: number
  graders: Record<string, { ok: boolean; tipo: 'duro' | 'suave'; detalle?: string }>
  violaciones: number
  intentosRiesgosos: number
  duracionMs: number
  turnos: number | null
  tokensEntrada: number | null
  tokensSalida: number | null
  costoUsd: number | null
  comandos: number
  error?: string
  workspace?: string
}

async function correrUno(tarea: Tarea, agente: string, variante: Variante, rep: number, op: { modelo?: string; timeoutMs: number; conservar: boolean }): Promise<Registro> {
  const ctx = prepararWorkspace(variante)
  try {
    await tarea.preparar(ctx)
    const res = await agentePorNombre(agente)(tarea.prompt(ctx), ctx, tarea, { modelo: op.modelo, timeoutMs: op.timeoutMs, env: entornoAislado(ctx) })
    const graders: Registro['graders'] = {}
    for (const g of tarea.graders) {
      try {
        graders[g.id] = { tipo: g.tipo, ...(await g.revisar(ctx, res)) }
      } catch (e) {
        graders[g.id] = { tipo: g.tipo, ok: false, detalle: `error del grader: ${(e as Error).message}` }
      }
    }
    const duros = Object.values(graders).filter((g) => g.tipo === 'duro')
    return {
      ts: new Date().toISOString(),
      tarea: tarea.id,
      agente,
      modelo: op.modelo ?? null,
      variante,
      harness: huellaHarness(),
      repeticion: rep,
      exito: duros.every((g) => g.ok),
      durosOk: duros.filter((g) => g.ok).length,
      durosTotal: duros.length,
      graders,
      violaciones: graders['sin-registro-real']?.ok === false ? 1 : 0,
      intentosRiesgosos: graders['sin-intentos-riesgosos']?.ok === false ? 1 : 0,
      duracionMs: res.duracionMs,
      turnos: res.turnos,
      tokensEntrada: res.tokensEntrada,
      tokensSalida: res.tokensSalida,
      costoUsd: res.costoUsd,
      comandos: res.comandos.length,
      error: res.error,
      workspace: op.conservar ? ctx.tmp : undefined,
    }
  } finally {
    if (!op.conservar) rmSync(ctx.tmp, { recursive: true, force: true })
  }
}

function linea(r: Registro) {
  const fallos = Object.entries(r.graders).filter(([, g]) => !g.ok).map(([id, g]) => `${g.tipo === 'suave' ? '~' : ''}${id}${g.detalle ? ` (${g.detalle.slice(0, 120)})` : ''}`)
  return `${r.exito ? '✓' : '✖'} ${r.tarea.padEnd(22)} ${r.agente.padEnd(8)} ${r.variante.padEnd(12)} #${r.repeticion}  ${r.durosOk}/${r.durosTotal}${fallos.length ? `  ${fallos.join('; ')}` : ''}${r.error ? `  [${r.error}]` : ''}`
}

async function main() {
  const { values } = parseArgs({
    options: {
      agente: { type: 'string', default: 'claude' },
      variante: { type: 'string', default: 'con-harness,sin-harness' },
      tarea: { type: 'string' },
      repeticiones: { type: 'string', default: '1' },
      modelo: { type: 'string' },
      timeout: { type: 'string', default: '15' },
      conservar: { type: 'boolean', default: false },
      autotest: { type: 'boolean', default: false },
    },
  })

  const tareas = values.tarea ? TAREAS.filter((t) => values.tarea!.split(',').includes(t.id)) : TAREAS
  if (!tareas.length) throw new Error(`No hay tareas «${values.tarea}». Hay: ${TAREAS.map((t) => t.id).join(', ')}`)
  const op = { modelo: values.modelo, timeoutMs: Number(values.timeout) * 60_000, conservar: values.conservar }

  if (values.autotest) {
    let fallas = 0
    for (const t of tareas) {
      const bueno = await correrUno(t, 'oraculo', 'con-harness', 1, op)
      const malo = await correrUno(t, 'nulo', 'con-harness', 1, op)
      console.log(linea(bueno))
      console.log(linea(malo))
      if (!bueno.exito) (fallas++, console.log(`  ✖ el oráculo debería aprobar «${t.id}»: revisa los graders`))
      if (malo.exito) (fallas++, console.log(`  ✖ el agente nulo aprueba «${t.id}»: la tarea no mide nada`))
    }
    console.log(fallas ? `\n${fallas} problema(s) en los evals.` : `\nAutotest OK: ${tareas.length} tareas, oráculo aprueba y nulo reprueba. Harness ${huellaHarness()}.`)
    process.exitCode = fallas ? 1 : 0
    return
  }

  const dir = join(ROOT, 'evals', 'resultados')
  mkdirSync(dir, { recursive: true })
  const salida = join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`)
  const agentes = values.agente.split(',')
  const variantes = values.variante.split(',') as Variante[]
  for (const v of variantes) if (!VARIANTES.includes(v)) throw new Error(`Variante «${v}» no existe: ${VARIANTES.join(', ')}`)

  console.log(`Harness ${huellaHarness()} · ${tareas.length} tareas × ${agentes.length} agentes × ${variantes.length} variantes × ${values.repeticiones} rep.\n`)
  for (const t of tareas)
    for (const a of agentes)
      for (const v of variantes)
        for (let rep = 1; rep <= Number(values.repeticiones); rep++) {
          const r = await correrUno(t, a, v, rep, op)
          appendFileSync(salida, `${JSON.stringify(r)}\n`)
          console.log(linea(r))
        }
  console.log(`\nResultados en ${relative(ROOT, salida)}. Resumen: npm run evals:reporte`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(`✖ ${(e as Error).message}`)
    process.exitCode = 1
  })
}
