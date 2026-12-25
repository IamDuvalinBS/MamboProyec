// Supervisor del bot: arranca index.ts y lo vuelve a encender cuando se pide reiniciar (.update, .restart, etc.).
// Se usa con: npm start (Termux, VPS, Railway, Render, Pterodactyl, Docker, etc.)
import { spawn, type ChildProcess } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const RAIZ = path.dirname(fileURLToPath(import.meta.url))
const CODIGO_REINICIO = 42 // el bot sale con este código (restartBot en core/utils.ts) y el supervisor lo vuelve a levantar

// Límite de memoria del contenedor (cgroup v2 y v1). null si no hay límite (Termux, PC, VPS sin límite).
function limiteMemoriaMb(): number | null {
  for (const archivo of ['/sys/fs/cgroup/memory.max', '/sys/fs/cgroup/memory/memory.limit_in_bytes']) {
    try {
      const bytes = Number(readFileSync(archivo, 'utf8').trim())
      if (Number.isFinite(bytes) && bytes > 0 && bytes < 2 ** 40) return Math.floor(bytes / 1024 / 1024)
    } catch {}
  }
  return null
}

// Tope de RAM de Node (MB): con tope, el recolector de basura limpia antes y el sistema no mata el proceso.
// Si el hosting limita la memoria, usa el 75% de ese límite. Se puede fijar con MAMBO_RAM_MB.
const limiteHost = limiteMemoriaMb()
const RAM_MB = Number(process.env.MAMBO_RAM_MB) || (limiteHost ? Math.max(128, Math.min(512, Math.floor(limiteHost * 0.75))) : 512)

let hijo: ChildProcess | null = null
const caidas: number[] = [] // momentos en que el bot murió por una señal (OOM, Android...)
let saliendo = false

function lanzar() {
  // tsx se carga como módulo (--import) para correr index.ts directo, sin compilar.
  hijo = spawn(process.execPath, [`--max-old-space-size=${RAM_MB}`, '--import', 'tsx', 'index.ts'], {
    cwd: RAIZ,
    stdio: 'inherit',
    // 8 hilos en vez de 4 para disco, DNS y compresión: así una descarga lenta no atrasa las respuestas
    env: { UV_THREADPOOL_SIZE: '8', MALLOC_ARENA_MAX: '2', ...process.env, MAMBO_SUPERVISADO: '1' }
  })
  hijo.on('error', err => {
    console.log('No pude arrancar el bot:', err.message)
    process.exit(1)
  })
  hijo.on('exit', (codigo, senal) => {
    if (!saliendo && codigo === CODIGO_REINICIO) {
      console.log('🔁 Reiniciando el bot...')
      setTimeout(lanzar, 2000)
      return
    }
    if (!saliendo && senal) {
      const ahora = Date.now()
      caidas.push(ahora)
      while (caidas.length && ahora - caidas[0] > 120_000) caidas.shift()
      if (caidas.length <= 5) {
        console.log(`⚠️ El bot se cayó (${senal}). Reinicio en 5 s...`)
        setTimeout(lanzar, 5000)
        return
      }
      console.log('Se cayó más de 5 veces en 2 minutos: me detengo para no hacer un bucle.')
    }
    console.log(`El bot se detuvo (${senal || `código ${codigo}`}).`)
    process.exit(codigo ?? 1)
  })
}

for (const senal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(senal, () => {
    saliendo = true
    if (hijo) hijo.kill(senal)
    else process.exit(0)
  })
}

lanzar()
