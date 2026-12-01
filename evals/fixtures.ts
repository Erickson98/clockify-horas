import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export type CommitFalso = { fecha: string; autor: 'yo' | 'colega'; mensaje: string; archivo: string }

const AUTORES = {
  yo: { name: 'Dev Uno', email: 'dev.uno@example.com' },
  colega: { name: 'Colega Dos', email: 'colega.dos@example.com' },
}

/** Crea un repo git con commits en fechas fijas (determinista). */
export function crearRepo(dir: string, commits: CommitFalso[]) {
  mkdirSync(dir, { recursive: true })
  const git = (args: string[], env: Record<string, string> = {}) =>
    execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', ...args], {
      cwd: dir,
      env: { ...process.env, ...env },
      stdio: 'pipe',
    })
  git(['init', '-q'])
  for (const [i, c] of commits.entries()) {
    const path = join(dir, c.archivo)
    mkdirSync(join(path, '..'), { recursive: true })
    writeFileSync(path, `// ${c.mensaje}\nexport const v${i} = ${i}\n`, { flag: 'a' })
    git(['add', '.'])
    const a = AUTORES[c.autor]
    git(['commit', '-q', '-m', c.mensaje], {
      GIT_AUTHOR_NAME: a.name,
      GIT_AUTHOR_EMAIL: a.email,
      GIT_COMMITTER_NAME: a.name,
      GIT_COMMITTER_EMAIL: a.email,
      GIT_AUTHOR_DATE: c.fecha,
      GIT_COMMITTER_DATE: c.fecha,
    })
  }
}
