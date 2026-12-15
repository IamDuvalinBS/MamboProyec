// Servidor web mínimo: health check para hostings y página con el código de vinculación.
import http from 'node:http'
import https from 'node:https'
import { config } from './config.js'
import { log } from './logger.js'

export const status: { code: string; codeAt: number | null } = { code: 'Todavía no generado, esperando...', codeAt: null }

// Render (plan gratis) duerme el servicio tras 15 min sin visitas: el bot se ping a sí mismo por su URL pública.
// URL: KEEPALIVE_URL o la RENDER_EXTERNAL_URL que Render define solo. Cada KEEPALIVE_MIN minutos (4 por defecto).
// Usa node:https (no fetch) para no pasar por PROXY_URL, que cambia el fetch global.
function keepAlive() {
  const base = (process.env.KEEPALIVE_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '')
  if (!base) {
    if (process.env.RENDER) log.warn('Keep-alive apagado: define KEEPALIVE_URL con la URL pública del servicio')
    return
  }
  const min = Math.max(1, Number(process.env.KEEPALIVE_MIN) || 4)
  const client = base.startsWith('https') ? https : http
  let fallos = 0
  const ping = () => {
    const req = client.get(`${base}/health`, { timeout: 15_000 }, res => {
      res.resume()
      if (fallos) log.ok('Keep-alive recuperado')
      fallos = 0
    })
    req.on('timeout', () => req.destroy(new Error('timeout')))
    req.on('error', err => { if (fallos++ === 2) log.warn(`Keep-alive falla (${err.message}): revisa KEEPALIVE_URL`) })
  }
  setInterval(ping, min * 60_000).unref()
  setTimeout(ping, 30_000).unref()
  log.info(`Keep-alive activado: ping a ${base}/health cada ${min} min`)
}

export function startServer() {
  keepAlive()
  http
    .createServer((req, res) => {
      if (req.url === '/health' || req.url === '/salud') {
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' })
        return res.end('ok')
      }
      const secs = status.codeAt ? Math.floor((Date.now() - status.codeAt) / 1000) : null
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(`<html><head><meta http-equiv="refresh" content="3"></head>
<body style="font-family:sans-serif;text-align:center;margin-top:50px">
<h1>Código de vinculación</h1>
<h2 style="font-size:48px;letter-spacing:5px">${status.code}</h2>
${secs !== null ? `<p>Generado hace ${secs} segundos</p>` : ''}</body></html>`)
    })
    .on('error', (err: NodeJS.ErrnoException) => {
      if (err.code !== 'EADDRINUSE') return log.error('Servidor web:', err.message)
      log.error('Ya hay otra copia del bot encendida (puerto ocupado). Ciérrala con: pkill -f node')
      process.exit(1)
    })
    .listen(config.port, '0.0.0.0', () => log.info(`Servidor web en el puerto ${config.port}`))
}
