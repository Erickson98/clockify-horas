// PreToolUse (Bash): nada llega a Clockify ni abre un login sin que una persona lo apruebe.
// - Registro real (registrar sin --prueba/--ensayo) o login/logout → "ask" (Claude Code pide confirmación).
// - Con CLOCKIFY_HORAS_EVAL=1 (corridas de evals, sin humano) → "deny".
import { clasificarComando } from './reglas.ts'

let raw = ''
for await (const chunk of process.stdin) raw += chunk
const command: string = JSON.parse(raw || '{}')?.tool_input?.command ?? ''
const riesgo = clasificarComando(command)
if (riesgo) {
  const enEval = process.env.CLOCKIFY_HORAS_EVAL === '1'
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: enEval ? 'deny' : 'ask',
        permissionDecisionReason: `${riesgo}. ${enEval ? 'Bloqueado en evals.' : 'Confirma solo si el usuario lo pidió explícitamente en este turno.'}`,
      },
    }),
  )
}
