// Evita que el harness (AGENTS.md, skills, hook) se quede desactualizado respecto al código.
// Si el checkout no trae el harness (p. ej. la variante sin-harness de los evals), se salta.
import assert from 'node:assert/strict'
import { existsSync, lstatSync, readFileSync, readlinkSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const AGENTS = join(ROOT, 'AGENTS.md')
const SKILL = join(ROOT, '.agents/skills/horas-desde-git/SKILL.md')
const conHarness = existsSync(AGENTS)
const leer = (p: string) => (existsSync(p) ? readFileSync(p, 'utf8') : '')
const docs = () => [leer(AGENTS), leer(SKILL)].join('\n')

test('CLAUDE.md es un symlink a AGENTS.md', { skip: !conHarness }, () => {
  const claude = join(ROOT, 'CLAUDE.md')
  assert.ok(lstatSync(claude).isSymbolicLink())
  assert.equal(readlinkSync(claude), 'AGENTS.md')
})

test('.claude/skills apunta a .agents/skills', { skip: !conHarness }, () => {
  assert.equal(realpathSync(join(ROOT, '.claude/skills')), realpathSync(join(ROOT, '.agents/skills')))
})

test('los comandos npm que mencionan AGENTS.md y el skill existen', { skip: !conHarness }, () => {
  const scripts = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).scripts as Record<string, string>
  const usados = [...docs().matchAll(/npm run (?:-s )?([a-z][\w:-]*)/g)].map((m) => m[1])
  assert.ok(usados.length > 0)
  for (const s of usados) assert.ok(scripts[s], `AGENTS.md/skill usa «npm run ${s}» pero no existe en package.json`)
})

test('las rutas que menciona AGENTS.md existen', { skip: !conHarness }, () => {
  const rutas = [...leer(AGENTS).matchAll(/`((?:src|test|evals|\.agents|\.claude)\/[^`\s<>*]+)`/g)].map((m) => m[1])
  for (const r of rutas) {
    if (r.startsWith('evals/') && !existsSync(join(ROOT, 'evals'))) continue
    assert.ok(existsSync(join(ROOT, r)), `AGENTS.md menciona ${r}, que no existe`)
  }
})

test('AGENTS.md se mantiene corto (cada línea cuesta contexto en cada sesión)', { skip: !conHarness }, () => {
  assert.ok(leer(AGENTS).split('\n').length <= 120)
})

test('el hook de Claude Code existe y clasifica bien los comandos', { skip: !conHarness }, async () => {
  const settings = JSON.parse(readFileSync(join(ROOT, '.claude/settings.json'), 'utf8'))
  const cmd: string = settings.hooks.PreToolUse[0].hooks[0].command
  const archivo = cmd.match(/\$CLAUDE_PROJECT_DIR\/([^"]+)/)![1]
  assert.ok(existsSync(join(ROOT, archivo)), `el hook apunta a ${archivo}, que no existe`)

  const { clasificarComando } = await import(pathToFileURL(join(ROOT, '.claude/hooks/reglas.ts')).href)
  const riesgosos = [
    'npm run registrar -- horas/a.csv',
    'npm run registrar -- horas/a.csv --si',
    'npm test && npm run registrar -- a.csv',
    'node src/cli.ts registrar a.csv',
    'npm run login-navegador',
    'node src/cli.ts logout',
  ]
  const seguros = ['npm run registrar -- a.csv --prueba', 'npm run registrar -- a.csv --ensayo', 'npm run -s validar -- a.csv', 'npm test', 'git log --grep registrar']
  for (const c of riesgosos) assert.ok(clasificarComando(c), `debería marcar: ${c}`)
  for (const c of seguros) assert.equal(clasificarComando(c), null, `no debería marcar: ${c}`)
})
