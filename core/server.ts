// Servidor web mínimo: health check para hostings y página con el código de vinculación.
import http from 'node:http'
import { config } from './config.js'
import { log } from './logger.js'

export const status: { code: string; codeAt: number | null } = { code: 'Todavía no generado, esperando...', codeAt: null }

// Render (plan gratis) duerme el servicio tras 15 min sin visitas: el bot se ping a sí mismo
function keepAlive() {
  const url = process.env.RENDER_EXTERNAL_URL
  if (!url) return
  setInterval(() => fetch(`${url}/health`).catch(() => {}), 10 * 60_000).unref()
  log.info('Keep-alive de Render activado')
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
