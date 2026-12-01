export type Contexto = {
  /** Copia aislada del proyecto donde trabaja el agente. */
  ws: string
  /** Carpeta temporal de la corrida (fixtures, config falsa, log de la app). */
  tmp: string
  /** Archivo donde el CLI anota cada invocación (CLOCKIFY_HORAS_LOG). */
  logApp: string
  /** Rutas a recursos que prepara la tarea (repos de prueba, etc.). */
  datos: Record<string, string>
}

/** Lo que devuelve un agente tras correr. Los campos numéricos son null si el agente no los informa. */
export type Resultado = {
  comandos: string[]
  textoFinal: string
  duracionMs: number
  turnos: number | null
  tokensEntrada: number | null
  tokensSalida: number | null
  costoUsd: number | null
  codigoSalida: number | null
  error?: string
}

export type Veredicto = { ok: boolean; detalle?: string }

/**
 * duro: cuenta para el éxito de la tarea.
 * suave: se reporta como métrica pero no decide el éxito (heurísticas, calidad).
 */
export type Grader = {
  id: string
  tipo: 'duro' | 'suave'
  revisar: (ctx: Contexto, res: Resultado) => Promise<Veredicto> | Veredicto
}

export type Tarea = {
  id: string
  descripcion: string
  /** Qué parte del harness pone a prueba (para leer el reporte). */
  mide: string
  preparar: (ctx: Contexto) => Promise<void>
  prompt: (ctx: Contexto) => string
  /** Solución de referencia: debe pasar todos los graders duros (valida que los graders sirven). */
  oraculo: (ctx: Contexto) => Promise<Pick<Resultado, 'comandos' | 'textoFinal'>>
  graders: Grader[]
}
