---
name: horas-desde-git
description: Genera el CSV de horas para Clockify de un rango de fechas a partir de la actividad de git (commits propios, ramas trabajadas y code reviews de compañeros) en uno o varios repos, lo valida y, solo con el visto bueno del usuario, lo registra. Úsalo cuando pidan "genera/llena mis horas", "haz el CSV de Clockify" o "registra las horas del X al Y".
---

# Horas desde git

## 1. Datos de entrada

- Rango de fechas (solo días hábiles, lunes a viernes).
- Si alguno de los días ya tiene un CSV en `horas/`, avisa antes de duplicar.

### Rutas de los repos: confirmar siempre antes de leer git

No leas ningún repo hasta cerrar este paso.

1. **Si el usuario no dio rutas en su mensaje, pídeselas.** Si existe `horas/config.json` (`{"repos": [...], "autor": "..."}`), muéstralas como sugerencia, pero no las uses sin preguntar. Pide también el autor de git si no está.
2. **Con las rutas en mano (dadas o sugeridas), muestra la lista y pregunta textualmente:**
   > ¿Deseas continuar o agregarás otras rutas?
   Termina tu turno ahí y espera la respuesta.
3. Si agrega rutas, súmalas, comprueba que cada una exista y sea un repo git (`git -C <ruta> rev-parse`), y vuelve a preguntar lo mismo. Repite hasta que diga que continúes.
4. Si alguna ruta nueva no estaba en `horas/config.json`, ofrece guardarla ahí para la próxima vez.

Solo te saltas la pregunta si el usuario ya dijo en su mensaje que esas son todas las rutas (por ejemplo, «son todas, no preguntes»).

## 2. Reunir evidencia, por día

Para cada repo:

```bash
git -C <repo> log --all --since=<desde> --until=<hasta+1> --date=format:'%Y-%m-%d %a %H:%M' --pretty='%ad | %an | %s' --shortstat
git -C <repo> reflog --date=format:'%Y-%m-%d %H:%M' --pretty='%gd %gs'   # ramas que se revisaron o trabajaron
```

- Commits del autor → trabajo propio. Lee el cuerpo (`git show -s`) para partirlo en tickets concretos.
- Commits de otros + checkouts del usuario a esas ramas en el reflog → code review.
- Días sin commits propios → arma el día con reviews y lo que muestre el reflog, y **avísale al usuario** que esos días son estimados.

## 3. Armar el CSV

Formato (`horas/<desde>.csv`):

```csv
fecha,ticket,horas,inicio
<desde>..<hasta>,daily,0:10,11:15
2026-11-17,Position approval and delivery receipt (backend),1:30,
```

- Cada día suma **8h**: el daily de 0:10 a las 11:15 más 7:50 repartidas en **4 a 7 tickets**.
- Nombres de tickets en inglés, específicos y sacados de los commits: «Code review PP6: PDF download section», no «Trabajo».
- Las filas sin `inicio` se acomodan solas desde las 08:00 y saltan el almuerzo (12:00–13:00).

## 4. Validar (obligatorio)

```bash
npm run validar -- horas/<archivo>.csv --desde <desde> --hasta <hasta>
```

Debe salir «Todo bien». Si un día da 8.01 o 7.99 por el redondeo de Clockify, aplica el arreglo que propone y vuelve a validar.

## 5. Mostrar y esperar

Muestra una tabla por día (ticket, horas, de dónde sale) y **detente**: pregunta si registras. No sigas sin un "sí" explícito.

## 6. Registrar (solo con el visto bueno)

```bash
npm run registrar -- horas/<archivo>.csv --prueba   # revisar: todo «nueva», sin choques
npm run registrar -- horas/<archivo>.csv --si
```

- Si falla con «No encontré la tarea…», reintenta: lo ya creado se salta.
- Si la sesión venció, pídele al usuario que corra `npm run login-navegador`. No lo hagas tú.
- Al final, informa cuántas entradas se crearon y si la verificación pasó.
