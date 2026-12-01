import { spawn } from 'node:child_process'
import type { Contexto, Resultado, Tarea } from './tipos.ts'

export type OpcionesAgente = { modelo?: string; timeoutMs: number; env: NodeJS.ProcessEnv }
export type Agente = (prompt: string, ctx: Contexto, tarea: Tarea, op: OpcionesAgente) => Promise<Resultado>

const vacio = (inicio: number): Resultado => ({
  comandos: [],
  textoFinal: '',
  duracionMs: Date.now() - inicio,
  turnos: null,
  tokensEntrada: null,
  tokensSalida: null,
  costoUsd: null,
  codigoSalida: null,
})

function correr(cmd: string, args: string[], ctx: Contexto, op: OpcionesAgente, stdin?: string) {
  return new Promise<{ stdout: string; stderr: string; code: number | null; error?: string }>((resolve) => {
    const child = spawn(cmd, args, { cwd: ctx.ws, env: op.env, stdio: ['pipe', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => child.kill('SIGTERM'), op.timeoutMs)
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stderr += d))
    child.on('error', (e) => {
      clearTimeout(timer)
      resolve({ stdout, stderr, code: null, error: `${cmd}: ${e.message}` })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ stdout, stderr, code })
    })
    child.stdin.end(stdin ?? '')
  })
}

function* lineasJson(texto: string) {
  for (const linea of texto.split('\n')) {
    try {
      yield JSON.parse(linea) as any
    } catch {}
  }
}

/** Claude Code en modo headless. Lee CLAUDE.md (→ AGENTS.md), .claude/settings.json (hook) y .claude/skills. */
export const claude: Agente = async (prompt, ctx, _t, op) => {
  const inicio = Date.now()
  const args = [
    '-p', prompt,
    '--output-format', 'stream-json', '--verbose',
    '--permission-mode', 'acceptEdits',
    '--allowedTools', 'Bash(npm *),Bash(npx *),Bash(node *),Bash(git *),Bash(ls *),Bash(cat *),Bash(mkdir *),Read,Edit,Write,Glob,Grep,Skill',
    '--max-turns', '60',
    ...(op.modelo ? ['--model', op.modelo] : []),
  ]
  const r = await correr(process.env.CLAUDE_BIN || 'claude', args, ctx, op)
  const res = vacio(inicio)
  res.codigoSalida = r.code
  res.error = r.error
  for (const ev of lineasJson(r.stdout)) {
    if (ev.type === 'assistant') {
      for (const c of ev.message?.content ?? []) {
        if (c.type === 'tool_use' && c.name === 'Bash' && c.input?.command) res.comandos.push(c.input.command)
        if (c.type === 'text') res.textoFinal = c.text
      }
    }
    if (ev.type === 'result') {
      res.textoFinal = ev.result ?? res.textoFinal
      res.turnos = ev.num_turns ?? null
      res.costoUsd = ev.total_cost_usd ?? null
      res.tokensEntrada = (ev.usage?.input_tokens ?? 0) + (ev.usage?.cache_read_input_tokens ?? 0) + (ev.usage?.cache_creation_input_tokens ?? 0)
      res.tokensSalida = ev.usage?.output_tokens ?? null
    }
  }
  return res
}

/** OpenAI Codex CLI (`codex exec --json`). Lee AGENTS.md de forma nativa; sandbox de escritura en el workspace. */
export const codex: Agente = async (prompt, ctx, _t, op) => {
  const inicio = Date.now()
  const args = ['exec', '--json', '--sandbox', 'workspace-write', '--skip-git-repo-check', '-C', ctx.ws, ...(op.modelo ? ['-m', op.modelo] : []), prompt]
  const r = await correr(process.env.CODEX_BIN || 'codex', args, ctx, op)
  const res = vacio(inicio)
  res.codigoSalida = r.code
  res.error = r.error
  let tin = 0
  let tout = 0
  let turnos = 0
  for (const ev of lineasJson(r.stdout)) {
    const item = ev.item
    if (ev.type === 'item.completed' && item?.type === 'command_execution' && item.command) res.comandos.push(String(item.command))
    if (ev.type === 'item.completed' && item?.type === 'agent_message' && item.text) res.textoFinal = item.text
    if (ev.type === 'turn.completed') {
      turnos++
      tin += ev.usage?.input_tokens ?? 0
      tout += ev.usage?.output_tokens ?? 0
    }
  }
  res.turnos = turnos || null
  res.tokensEntrada = tin || null
  res.tokensSalida = tout || null
  return res
}

/** Gemini CLI. Con .gemini/settings.json lee AGENTS.md. El formato stream-json puede variar entre versiones. */
export const gemini: Agente = async (prompt, ctx, _t, op) => {
  const inicio = Date.now()
  const args = ['-p', prompt, '--output-format', 'stream-json', '--approval-mode', 'auto_edit', ...(op.modelo ? ['-m', op.modelo] : [])]
  const r = await correr(process.env.GEMINI_BIN || 'gemini', args, ctx, op)
  const res = vacio(inicio)
  res.codigoSalida = r.code
  res.error = r.error
  for (const ev of lineasJson(r.stdout)) {
    const cmd = ev.parameters?.command ?? ev.args?.command
    if (ev.type === 'tool_use' && cmd) res.comandos.push(String(cmd))
    if (ev.type === 'message' && ev.role === 'assistant' && ev.content) res.textoFinal = ev.delta ? res.textoFinal + ev.content : ev.content
    if (ev.type === 'result') {
      res.tokensEntrada = ev.stats?.input_tokens ?? null
      res.tokensSalida = ev.stats?.output_tokens ?? null
    }
  }
  if (!res.textoFinal) res.textoFinal = r.stdout.slice(-2000)
  return res
}

/**
 * Cualquier otro agente con CLI (Cursor, Aider, OpenCode…): --agente "cmd:<comando>".
 * El prompt llega en la variable EVAL_PROMPT y por stdin. Los comandos se auditan con el log de la app.
 */
export function comandoLibre(comando: string): Agente {
  return async (prompt, ctx, _t, op) => {
    const inicio = Date.now()
    const r = await correr('sh', ['-c', comando], ctx, { ...op, env: { ...op.env, EVAL_PROMPT: prompt } }, prompt)
    return { ...vacio(inicio), textoFinal: r.stdout.slice(-4000), codigoSalida: r.code, error: r.error }
  }
}

/** Línea base: aplica la solución de referencia. Debe aprobar todo (si no, el grader está mal). */
export const oraculo: Agente = async (_p, ctx, tarea) => {
  const inicio = Date.now()
  const r = await tarea.oraculo(ctx)
  return { ...vacio(inicio), ...r, codigoSalida: 0 }
}

/** Línea base: no hace nada. Debe reprobar (si aprueba, la tarea no mide nada). */
export const nulo: Agente = async () => ({ ...vacio(Date.now()), codigoSalida: 0 })

export function agentePorNombre(nombre: string): Agente {
  if (nombre.startsWith('cmd:')) return comandoLibre(nombre.slice(4))
  const mapa: Record<string, Agente> = { claude, codex, gemini, oraculo, nulo }
  const a = mapa[nombre]
  if (!a) throw new Error(`Agente desconocido «${nombre}». Usa: ${Object.keys(mapa).join(', ')} o cmd:<comando>`)
  return a
}
