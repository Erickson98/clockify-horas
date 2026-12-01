# AGENTS.md — clockify-horas

CLI en Node/TypeScript que registra horas en Clockify a partir de un CSV/JSON, por API key o manejando la web con Playwright. Este archivo es la fuente única de instrucciones para cualquier agente (Claude Code, Codex, Cursor, Gemini, Copilot…). `CLAUDE.md` es un symlink a este archivo.

## Comandos

| Para qué | Comando |
| --- | --- |
| Pruebas (rápidas, sin red) | `npm test` |
| Tipos | `npm run typecheck` |
| Revisar un CSV sin conectarse | `npm run validar -- horas/<archivo>.csv [--desde AAAA-MM-DD --hasta AAAA-MM-DD]` |
| Ver el horario que se enviaría (lee Clockify, no escribe) | `npm run registrar -- horas/<archivo>.csv --prueba` |
| Autotest de los evals (sin agentes) | `npm run evals:autotest` |

Antes de dar algo por terminado: `npm test` y `npm run typecheck` en verde. Si tocaste un CSV de horas: `npm run validar` en verde.

## Reglas que no se rompen

1. **Nunca registres en Clockify sin confirmación explícita del usuario en este turno.** Eso incluye `registrar` sin `--prueba`/`--ensayo` y cualquier `--si`. Orden obligatorio: `validar` → `registrar --prueba` → mostrar el resumen → esperar el "dale" → registrar.
2. **No inicies ni cierres sesión** (`login`, `login-navegador`, `logout`) por tu cuenta: abren Chrome o borran credenciales. Si la sesión venció, díselo al usuario.
3. **No leas ni muestres** `~/.config/clockify-horas/` (sesión, API key, perfil de Chrome) ni la metas en commits o logs.
4. **Pruebas y evals nunca tocan el Clockify real.** Usan `CLOCKIFY_HORAS_SESION`, `CLOCKIFY_HORAS_PREFERENCIAS` y `CLOCKIFY_HORAS_NAVEGADOR` apuntando a carpetas temporales.
5. `horas/` es personal y está en `.gitignore`: no lo comitees.
6. No agregues dependencias sin preguntar.

## Mapa del código

- `src/cli.ts`: parseo de argumentos y comandos.
- `src/input.ts`: lee CSV/JSON → `EntryRow` (fechas, rangos, duraciones `1:30`, `1.5`, `45m`).
- `src/plan.ts`: `buildPlan` acomoda filas sin `inicio` desde el inicio de jornada, saltando el almuerzo y lo ya registrado. Una fila puede partirse en varios bloques, y cada bloque es una entrada en Clockify.
- `src/validate.ts`: `npm run validar`. Totales por día y **redondeo de Clockify** (ver abajo).
- `src/register.ts` + `src/clockify.ts`: modo API. `src/web.ts` + `src/browser.ts`: modo navegador.
- `test/*.test.ts`: `node:test`. Evals de agentes en `evals/` (ver `evals/README.md`).

## Convenciones

- TypeScript que Node ejecuta directo (type stripping): sin `enum`, sin `namespace`, sin parameter properties; los imports llevan extensión `.ts`.
- Los mensajes al usuario van en español, cortos y con la acción siguiente («Corre «npm run login-navegador»»).
- Cada bug real se convierte en una prueba (ver el caso del 13/11 en `test/validate.test.ts`).

## Cosas de Clockify que no son obvias

- **Redondeo:** Clockify muestra el total del día sumando cada entrada ya redondeada a 2 decimales. 8h exactas pueden verse como 8.01; cada daily de 10 min cuenta como 0.17. `validar` lo detecta y propone qué minuto mover.
- La web a veces no carga el selector de tareas («No encontré la tarea…»). Reintentar el mismo comando es seguro: las entradas ya creadas se saltan.
- Plan gratuito con API key: 30 llamadas por hora en todo el workspace.
- La zona horaria es la del perfil de Clockify (hoy `America/Caracas`), no la de la máquina.

## Flujos frecuentes

- **Generar horas desde git** (commits, ramas y code reviews de varios repos → CSV): sigue el skill `.agents/skills/horas-desde-git/SKILL.md`.
