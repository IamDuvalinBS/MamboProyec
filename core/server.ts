// Servidor web mínimo: health check para hostings y página con el código de vinculación.
import crypto from 'node:crypto'
import fs from 'node:fs'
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

// Descargas temporales por enlace (.codigo zip): el navegador guarda el archivo en Descargas.
const DESCARGA_MS = 10 * 60_000
// Solo existe UNA descarga a la vez: cada ZIP nuevo reemplaza al anterior
let descarga: { token: string; file: string; name: string; timer: ReturnType<typeof setTimeout> } | null = null

/** Publica un archivo 10 minutos y devuelve su enlace. Al vencer, el archivo se borra. */
export function publicarDescarga(file: string, name: string): string {
  if (descarga) clearTimeout(descarga.timer)
  const token = crypto.randomBytes(24).toString('hex')
  const timer = setTimeout(() => {
    descarga = null
    fs.rm(file, { force: true }, () => {})
  }, DESCARGA_MS)
  timer.unref()
  descarga = { token, file, name, timer }
  const base = process.env.URL_PUBLICA || process.env.KEEPALIVE_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${config.port}`
  return `${base.replace(/\/+$/, '')}/zip/${token}`
}

function servirDescarga(token: string, res: http.ServerResponse) {
  const d = descarga?.token === token ? descarga : null
  if (!d || !fs.existsSync(d.file)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
    return res.end('Este enlace ya venció. Pide otro con .codigo zip')
  }
  res.writeHead(200, {
    'Content-Type': 'application/zip',
    'Content-Disposition': `attachment; filename="${d.name}"`,
    'Content-Length': fs.statSync(d.file).size,
    'Cache-Control': 'no-store'
  })
  fs.createReadStream(d.file).on('error', () => res.destroy()).pipe(res)
}

export function startServer() {
  keepAlive()
  http
    .createServer((req, res) => {
      if (req.url?.startsWith('/zip/')) return servirDescarga(req.url.slice(5), res)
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
