import { config } from './core/config.js'
import { log, errMsg } from './core/logger.js'
import { connectDB, flushAll } from './core/database.js'
import { loadFunados } from './core/funados.js'
import { loadFoto } from './core/foto.js'
import { loadPlugins, watchPlugins } from './core/loader.js'
import { startServer } from './core/server.js'
import { connect } from './core/connection.js'

process.on('unhandledRejection', err => log.error('unhandledRejection:', errMsg(err)))
process.on('uncaughtException', err => log.error('uncaughtException:', errMsg(err)))

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    await flushAll().catch(() => {}) // guarda lo pendiente antes de cerrar
    process.exit(0)
  })
}

if (!config.mongoUri) {
  log.error('Falta MONGO_URI (core/config.ts o .env)')
  process.exit(1)
}

// Si el hosting tiene la IP bloqueada (403 en tikwm, etc.), PROXY_URL manda por un proxy todas las peticiones fetch del bot
// (descargas, APIs). No toca la conexión de WhatsApp. Formato: http://usuario:clave@host:puerto
if (process.env.PROXY_URL) {
  const { ProxyAgent, setGlobalDispatcher } = await import('undici')
  setGlobalDispatcher(new ProxyAgent(process.env.PROXY_URL))
  log.ok('Proxy activo para las descargas.')
}

startServer()
await connectDB()
await Promise.all([loadFunados(), loadFoto()])
await loadPlugins()
import('./src/descargas/tiktok.js').then(m => m.rutaYtDlp()).catch(() => {}) // deja yt-dlp listo desde el arranque (si falta, se descarga solo)
if (config.hotReload) watchPlugins()
await connect()
