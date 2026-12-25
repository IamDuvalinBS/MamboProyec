// .repro <nombre o enlace de Spotify> : reproductor HTML en el chat. Busca en Deezer, baja de Spotify y si falla, de YouTube.
// El audio se sirve desde el servidor del bot en /audio/<token> (30 min). Necesita URL pública https
// (RENDER_EXTERNAL_URL o HTML_BASE_URL); si no hay, manda el audio normal.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import crypto from 'node:crypto'
import { react } from './play.js'
import { fetchSong, downloadSpotify } from './spotify.js'
import { gastarDescarga } from '../../core/descargasSub.js'
import { publicarHtml } from '../../core/GachaBase.js'
import * as Gacha from '../../core/GachaBase.js'
import { log, errMsg } from '../../core/logger.js'
import type { Plugin } from '../../core/types.js'

const BASE = (process.env.HTML_BASE_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '')
const VIDA_MS = 30 * 60_000
const MAXIMO = 8 // canciones guardadas a la vez

type Audio = { file: string; mime: string; vence: number }
const g = globalThis as any
const audios: Map<string, Audio> = (g.__reproAudios ??= new Map())

function borrar(token: string) {
  const a = audios.get(token)
  if (a) fs.rm(a.file, { force: true }, () => {})
  audios.delete(token)
}

function atender(req: http.IncomingMessage, res: http.ServerResponse): boolean {
  const m = /^\/audio\/([a-f0-9]{24})$/.exec((req.url || '').split('?')[0])
  if (!m) return false
  const a = audios.get(m[1])
  if (!a || a.vence < Date.now() || !fs.existsSync(a.file)) {
    res.writeHead(410).end('Expirado')
    return true
  }
  const total = fs.statSync(a.file).size
  const headers: Record<string, string | number> = { 'content-type': a.mime, 'accept-ranges': 'bytes', 'access-control-allow-origin': '*' }
  // Peticiones parciales: sin esto no se puede adelantar (y iPhone no reproduce)
  const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '')
  let ini = 0
  let fin = total - 1
  if (r && (r[1] || r[2])) {
    ini = r[1] ? Number(r[1]) : Math.max(0, total - Number(r[2]))
    if (r[1] && r[2]) fin = Math.min(Number(r[2]), total - 1)
    if (ini > fin) { res.writeHead(416, { 'content-range': `bytes */${total}` }).end(); return true }
    headers['content-range'] = `bytes ${ini}-${fin}/${total}`
  }
  res.writeHead(headers['content-range'] ? 206 : 200, { ...headers, 'content-length': fin - ini + 1 })
  fs.createReadStream(a.file, { start: ini, end: fin }).on('error', () => res.destroy()).pipe(res)
  return true
}

// Se engancha al servidor http del bot (una sola vez, aunque se recargue el archivo)
g.__reproAtender = atender
if (!g.__reproMontado) {
  g.__reproMontado = true
  const emit = http.Server.prototype.emit
  http.Server.prototype.emit = function (this: http.Server, ev: any, ...args: any[]) {
    if (ev === 'request' && g.__reproAtender(args[0], args[1])) return true
    return (emit as any).call(this, ev, ...args)
  } as any
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)

function pagina(titulo: string, canal: string, portada: string, audio: string) {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{margin:0;padding:20px;background:linear-gradient(#0a3270,#031535);color:#fff;font-family:sans-serif;text-align:center}
img{width:80%;max-width:320px;aspect-ratio:1;object-fit:cover;border-radius:20px}p{color:#9cc8ff}
input{width:100%}button{width:47%;margin:1%;padding:14px;border:0;border-radius:14px;background:#14407a;color:#fff;font-size:15px}
.t{display:flex;justify-content:space-between;color:#9cc8ff}</style></head><body>
<img src="${portada}" alt=""><h3>${esc(titulo)}</h3><p>${esc(canal)}</p>
<audio id="a" preload="metadata" src="${audio}"></audio>
<input id="s" type="range" min="0" max="100" value="0">
<div class="t"><span id="c">0:00</span><span id="d">0:00</span></div>
<button id="p">▶ Reproducir</button><button id="q">⏸ Pausar</button><button id="r">↺ Reiniciar</button><button id="l">⟲ Repetir: OFF</button>
<p id="e">Listo para reproducir</p>
<script>
var $=function(i){return document.getElementById(i)},a=$('a'),s=$('s');
function f(t){t=Math.floor(t||0);return Math.floor(t/60)+':'+('0'+t%60).slice(-2)}
function err(){$('e').textContent='No se pudo cargar el audio'}
$('p').onclick=function(){a.play().catch(err)};
$('q').onclick=function(){a.pause()};
$('r').onclick=function(){a.currentTime=0;a.play().catch(err)};
$('l').onclick=function(){a.loop=!a.loop;this.textContent='⟲ Repetir: '+(a.loop?'ON':'OFF')};
a.onloadedmetadata=function(){$('d').textContent=f(a.duration)};
a.ontimeupdate=function(){$('c').textContent=f(a.currentTime);if(a.duration)s.value=a.currentTime/a.duration*100};
s.oninput=function(){if(a.duration)a.currentTime=s.value/100*a.duration};
a.onplay=function(){$('e').textContent='Reproduciendo'};
a.onpause=function(){$('e').textContent='En pausa'};
a.onerror=err;
</script></body></html>`
}

export default {
  name: 'repro',
  aliases: ['reproductor'],
  description: 'Busca una canción y la abre en un reproductor',
  usage: '<nombre o enlace de Spotify>',
  async run({ sock, from, msg, text, reply, isOwner }) {
    const query = text.trim()
    if (!query) return reply('Uso: .repro <nombre o enlace de Spotify>')
    const aviso = await gastarDescarga(sock, isOwner)
    if (aviso) return reply(aviso)
    await react(sock, from, msg, '🔎')
    try {
      const id = query.match(/open\.spotify\.com\/(?:intl-[a-z-]+\/)?track\/([A-Za-z0-9]{22})/i)?.[1]
      const json = (url: string) => fetch(url, { signal: AbortSignal.timeout(15_000) }).then(r => r.json() as Promise<any>)
      let titulo = '', canal = '', portada = ''
      let song: { audio: Buffer; title: string; mimetype?: string }

      if (id) {
        const link = `https://open.spotify.com/track/${id}`
        const info: any = await json(`https://open.spotify.com/oembed?url=${encodeURIComponent(link)}`).catch(() => ({}))
        await react(sock, from, msg, '⏳')
        song = await downloadSpotify(link)
        titulo = info.title || song.title
        portada = info.thumbnail_url || ''
      } else {
        const t = (await json(`https://api.deezer.com/search/track?limit=1&q=${encodeURIComponent(query)}`))?.data?.[0]
        if (!t) throw new Error('No encontré esa canción')
        titulo = t.title
        canal = t.artist.name
        portada = t.album?.cover_big || ''
        await react(sock, from, msg, '⏳')
        song = await fetchSong(canal, titulo, t.duration)
      }
      const audio = song.audio
      const mimetype = song.mimetype || 'audio/mpeg'

      if (!BASE.startsWith('https://')) {
        await sock.sendMessage(from, { audio, mimetype }, { quoted: msg })
        return react(sock, from, msg, '✅')
      }

      const token = crypto.randomBytes(12).toString('hex')
      const file = path.join(os.tmpdir(), `repro_${token}`)
      await fs.promises.writeFile(file, audio)
      audios.set(token, { file, mime: mimetype, vence: Date.now() + VIDA_MS })
      while (audios.size > MAXIMO) borrar(audios.keys().next().value!)
      setTimeout(() => borrar(token), VIDA_MS).unref()

      const html = pagina(titulo, canal, portada, `${BASE}/audio/${token}`)

      // 1) reproductor dentro del chat
      const dentro = await (Gacha as any).enviarHtmlEmbebido({
        sock, from, msg, titulo: '🎵 Reproductor', html, pestana: 'ESCUCHAR',
        fuentes: [new URL(BASE).host, ...(portada ? [new URL(portada).host] : [])]
      })
      // 2) botón que abre la misma página en el navegador (respaldo si dentro del chat no suena)
      const boton = await (Gacha as any).enviarBotonHtml({
        sock, from, msg, texto: `🎵 ${titulo}`, url: publicarHtml(html), boton: 'Abrir reproductor'
      })
      if (!dentro && !boton) await sock.sendMessage(from, { audio, mimetype }, { quoted: msg })
      await react(sock, from, msg, '✅')
    } catch (err) {
      log.error('[repro]', errMsg(err))
      await react(sock, from, msg, '❌')
      await reply(`❌ No pude preparar el reproductor: ${errMsg(err).split('\n')[0].slice(0, 300)}`)
    }
  }
} satisfies Plugin
