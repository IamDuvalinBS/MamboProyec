// Descargas de YouTube: .mp4 / .video (video) · .mp4doc (video como documento) · .mp3 / .play (audio) · .mp3doc (audio como documento)
//
// Sin mensajes extra: el bot solo reacciona al mensaje del comando (🔎 → ⏳ → ✅ / ❌) y al terminar manda el archivo, sin texto.
// Solo si falla manda un mensaje con el error.
// Todo vive en este archivo. Orden de intentos para descargar:
//   (el orden real está en download(): APIs → yt-dlp → Vreden → motor local)
//   0) yt-dlp local (Termux: pkg install yt-dlp ffmpeg). Opcional: YTDLP_BIN y YTDLP_COOKIES (archivo cookies.txt)
//   1) Vreden (@vreden/youtube_scraper)
//   2) APIs externas (editables con YT_API_AUDIO / YT_API_VIDEO: plantillas con {url} separadas por coma)
//   3) Motor local youtubei.js (respaldo final)
// ffmpeg es opcional: si está instalado (Termux: pkg install ffmpeg) se convierte el audio a mp3 y se arregla el video para WhatsApp.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fmt } from '../../core/utils.js'
import { rutaYtDlp, cookiesYtDlp, conCupo } from './tiktok.js'
import { log, errMsg } from '../../core/logger.js'
import type { Plugin, Sock, Msg } from '../../core/types.js'

const MB = 1024 * 1024
const UPLOAD_MAX_MS = 10 * 60 * 1000
const VIDEO_LIMIT_MB = Number(process.env.VIDEO_LIMIT_MB) || 64 // hasta aquí se manda como video; más pesado, como documento
const DOC_LIMIT_MB = Number(process.env.DOC_LIMIT_MB) || 100 // más pesado que esto ya no se envía
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'

const VIDEO_QUALITIES = [720, 480, 360]
const LOCAL_CLIENTS = ['TV', 'WEB_EMBEDDED', 'MWEB', 'WEB']

const ALYA_KEY = process.env.ALYACORE_KEY || 'api-ZhXJ7'
const STELLAR_KEY = process.env.STELLARWA_KEY || 'api-7dSKm'
const apiList = (env: string | undefined, fallback: string) => (env || fallback).split(',').map(x => x.trim()).filter(Boolean)
const AUDIO_APIS = apiList(
  process.env.YT_API_AUDIO,
  `https://api.alyacore.xyz/dl/ytmp3?url={url}&key=${api-ZhXJ7},https://api.stellarwa.xyz/dl/ytmp3?url={url}&key=${STELLAR_KEY},https://www.yt2mp3converter.net/apis/fetch.php?url={url}&format=mp3,https://api-faa.my.id/faa/ytmp3?url={url}`
)
const VIDEO_APIS = apiList(
  process.env.YT_API_VIDEO,
  `https://api.alyacore.xyz/dl/ytmp4v2?url={url}&key=${api-ZhXJ7},https://api.stellarwa.xyz/dl/ytmp4?url={url}&key=${STELLAR_KEY},https://www.yt2mp3converter.net/apis/fetch.php?url={url}&format=videos,https://api-faa.my.id/faa/ytmp4?url={url}`
)

type Kind = 'audio' | 'video'

interface VideoInfo {
  title: string
  seconds: number
  views: string
  channel: string
  date: string
  link: string
  thumbnail: string
}

// ═════════ Utilidades ═════════

const remove = (file?: string | null) => { try { if (file && fs.existsSync(file)) fs.unlinkSync(file) } catch {} }
const firstLine = (e: unknown) => errMsg(e).split('\n')[0]
const videoId = (link: string) => link.match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([a-zA-Z0-9_-]{11})/)?.[1] || null
export const safeName = (text: string, fallback: string) => (String(text || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || fallback)

function withTimeout<T>(promise: Promise<T>, ms: number, name = 'el servicio'): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${name} no respondió en ${Math.round(ms / 1000)}s`)), ms)
  })
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer))
}

export async function react(sock: Sock, from: string, msg: Msg, emoji: string) {
  try { await sock.sendMessage(from, { react: { text: emoji, key: msg.key } }) } catch {}
}

function ffmpeg(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: 'ignore' })
    child.on('error', reject)
    child.on('exit', code => (code === 0 ? resolve() : reject(new Error(`ffmpeg salió con código ${code}`))))
  })
}

const tmpFile = (ext: string) => path.join(os.tmpdir(), `play_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`)

// ═════════ YouTube: buscar y obtener información (youtubei.js) ═════════

let clientPromise: Promise<any> | null = null
function getClient(): Promise<any> {
  if (!clientPromise) {
    clientPromise = withTimeout(import('youtubei.js').then(({ Innertube }) => Innertube.create()), 15_000, 'YouTube (iniciar motor)')
      .catch(err => { clientPromise = null; throw err })
  }
  return clientPromise
}

// Enlace de YouTube a partir de un enlace o de una búsqueda por nombre
export async function resolveLink(query: string): Promise<string> {
  const id = videoId(query)
  if (id) return `https://www.youtube.com/watch?v=${id}`
  try {
    const yt = await getClient()
    const res = await withTimeout(yt.search(query, { type: 'video' }), 20_000, 'La búsqueda de YouTube')
    const first = (res.results || []).find((r: any) => (r.video_id || r.id) && /video/i.test(String(r.type)))
    const found = first?.video_id || first?.id
    if (!found) throw new Error('sin resultados')
    return `https://www.youtube.com/watch?v=${found}`
  } catch (err) {
    // Si la búsqueda normal se traba o YouTube la rechaza, se busca con yt-dlp (que usa otros clientes)
    log.warn(`[play] La búsqueda con youtubei falló (${firstLine(err)}); pruebo con yt-dlp`)
    try {
      const out = await runYtDlp([
        '--no-warnings', '--flat-playlist', '--print', 'id', '--socket-timeout', '15',
        ...(cookiesYtDlp() ? ['--cookies', cookiesYtDlp()] : []),
        ...(process.env.PROXY_URL ? ['--proxy', process.env.PROXY_URL] : []),
        `ytsearch1:${query}`
      ], 45_000)
      const found = out.trim().split('\n')[0]?.trim() || ''
      if (/^[\w-]{11}$/.test(found)) return `https://www.youtube.com/watch?v=${found}`
    } catch (e2) {
      log.warn(`[play] La búsqueda con yt-dlp también falló: ${firstLine(e2)}`)
    }
    throw err
  }
}

async function getInfo(link: string): Promise<VideoInfo> {
  const id = videoId(link)!
  const base = { link, thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` }
  try {
    const yt = await getClient()
    const info = await withTimeout(yt.getBasicInfo(id), 10_000, 'YouTube (info del video)')
    const b = info.basic_info || {}
    const published = b.start_timestamp ? new Date(b.start_timestamp).toISOString() : String(info.primary_info?.published?.text || '')
    return {
      ...base,
      title: b.title || 'Sin título',
      seconds: Number(b.duration) || 0,
      views: b.view_count != null ? fmt(Number(b.view_count)) : '—',
      channel: b.author || b.channel?.name || '—',
      date: published
    }
  } catch (err) {
    log.warn('[play] getBasicInfo falló, uso oEmbed:', firstLine(err))
    const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(link)}`, { signal: AbortSignal.timeout(15_000) })
    if (!res.ok) throw new Error(`oEmbed HTTP ${res.status}`)
    const data: any = await res.json()
    return { ...base, title: data.title || 'Sin título', seconds: 0, views: '—', channel: data.author_name || '—', date: '' }
  }
}

// ═════════ Descarga ═════════

// Baja una URL a un archivo temporal. Quien reciba la ruta debe borrarla.
async function downloadToTemp(url: string, ext: string): Promise<string> {
  const file = tmpFile(ext)
  const controller = new AbortController()
  let timer = setTimeout(() => controller.abort(), 120_000) // 2 min para que empiece a responder
  try {
    const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, redirect: 'follow', signal: controller.signal })
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
    if (/text\/html|application\/json/i.test(res.headers.get('content-type') || '')) throw new Error('la respuesta no es un archivo')
    clearTimeout(timer)
    timer = setTimeout(() => controller.abort(), UPLOAD_MAX_MS) // y 10 min máximo para bajar todo
    await pipeline(Readable.fromWeb(res.body as any), fs.createWriteStream(file))
    if (fs.statSync(file).size < 10 * 1024) throw new Error('el archivo descargado está vacío o es inválido')
    return file
  } catch (err) {
    remove(file)
    throw err
  } finally {
    clearTimeout(timer)
  }
}

// Saca los enlaces de descarga de cualquier respuesta JSON (cada API usa nombres distintos).
const PRIORITY_KEYS = ['download', 'downloadUrl', 'download_url', 'dl', 'url', 'link', 'mp3', 'mp4', 'audio', 'video', 'media']
function linksFromResponse(node: unknown, out: string[] = [], depth = 0): string[] {
  if (node == null || depth > 6) return out
  if (typeof node === 'string') {
    if (/^https?:\/\//i.test(node) && !/\.(jpe?g|png|webp|gif)(\?|$)/i.test(node)) out.push(node)
    return out
  }
  if (Array.isArray(node)) {
    node.forEach(x => linksFromResponse(x, out, depth + 1))
    return out
  }
  if (typeof node === 'object') {
    const order = (k: string) => { const i = PRIORITY_KEYS.indexOf(k); return i === -1 ? PRIORITY_KEYS.length : i }
    const obj = node as Record<string, unknown>
    for (const k of Object.keys(obj).sort((a, b) => order(a) - order(b))) {
      if (/thumb|cover|image|poster|avatar/i.test(k)) continue
      linksFromResponse(obj[k], out, depth + 1)
    }
  }
  return out
}

// 0) yt-dlp local (principal)
let ffmpegOk: boolean | null = null
const hasFfmpeg = () => (ffmpegOk ??= spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0)

// Solo corre un yt-dlp a la vez (es lo que más memoria gasta); las APIs y los demás motores no esperan cola.
const runYtDlp = (args: string[], timeoutMs: number): Promise<string> => conCupo(() => runYtDlpDirecto(args, timeoutMs))

async function runYtDlpDirecto(args: string[], timeoutMs: number): Promise<string> {
  const bin = await rutaYtDlp() // si no está instalado, se descarga solo
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`yt-dlp no terminó en ${Math.round(timeoutMs / 1000)}s`)) }, timeoutMs)
    child.stdout.on('data', d => { out += d })
    child.stderr.on('data', d => { err = (err + d).slice(-4000) })
    child.on('error', e => {
      clearTimeout(timer)
      reject((e as NodeJS.ErrnoException).code === 'ENOENT' ? new Error('yt-dlp no está instalado (Termux: pkg install yt-dlp)') : e)
    })
    child.on('close', code => {
      clearTimeout(timer)
      if (code === 0) return resolve(out)
      const lines = err.split('\n').map(l => l.trim()).filter(Boolean)
      const line = [...lines].reverse().find(l => /error/i.test(l)) || lines.pop() || `código ${code}`
      reject(new Error(/sign in|not a bot|cookies/i.test(line)
        ? 'YouTube pide iniciar sesión porque bloquea la IP del servidor (hacen falta cookies o un proxy)'
        : `yt-dlp: ${line.replace(/^ERROR:\s*/i, '').slice(0, 300)}`))
    })
  })
}

let ytBloqueadoHasta = 0 // si YouTube pidió login, se salta yt-dlp unos minutos (a menos que haya cookies)
async function viaYtDlp(link: string, kind: Kind, deadline: number): Promise<string> {
  if (!cookiesYtDlp() && Date.now() < ytBloqueadoHasta) throw new Error('YouTube bloquea la IP del servidor (se omite yt-dlp unos minutos)')
  const base = tmpFile('x').replace(/\.x$/, '')
  const ffmpegReady = hasFfmpeg()
  const format = kind === 'audio'
    ? 'ba[ext=m4a]/ba[acodec^=mp4a]/ba/b'
    : ffmpegReady
      ? 'bv*[height<=720][ext=mp4]+ba[ext=m4a]/b[height<=720][ext=mp4]/b[height<=720]/b'
      : 'b[height<=720][ext=mp4]/b[height<=720]/b[ext=mp4]/b'
  const common = [
    '--no-playlist', '--no-warnings', '--no-progress', '--socket-timeout', '20', '--max-filesize', `${DOC_LIMIT_MB}M`,
    '-f', format,
    ...(kind === 'video' && ffmpegReady ? ['--merge-output-format', 'mp4'] : []),
    ...(cookiesYtDlp() ? ['--cookies', cookiesYtDlp()] : []),
    ...(process.env.PROXY_URL ? ['--proxy', process.env.PROXY_URL] : []),
    '-o', `${base}.%(ext)s`, '--print', 'after_move:filepath', '--no-simulate', link
  ]
  const timeout = Math.max(90_000, deadline - Date.now())
  try {
    let out: string
    try {
      try {
        out = await runYtDlp(['--js-runtimes', 'node', ...common], timeout) // yt-dlp reciente pide un motor JS (node) para YouTube
      } catch (err) {
        if (!/player response|iniciar sesión/i.test(errMsg(err))) throw err
        // YouTube no dio el reproductor con los clientes normales: se prueba con otros (algunos no piden login ni PO token)
        out = await runYtDlp(['--js-runtimes', 'node', '--extractor-args', 'youtube:player_client=android_vr,tv_simply,web_embedded', ...common], timeout)
      }
    } catch (err) {
      if (!/no such option|unrecognized arguments/i.test(errMsg(err))) throw err
      out = await runYtDlp(common, timeout) // yt-dlp viejo: no conoce --js-runtimes
    }
    const file = out.trim().split('\n').pop()?.trim() || ''
    if (!file || !fs.existsSync(file)) throw new Error('yt-dlp no entregó archivo')
    if (fs.statSync(file).size < 10 * 1024) throw new Error('el archivo descargado está vacío o es inválido')
    return file
  } catch (err) {
    if (/iniciar sesión/i.test(errMsg(err))) ytBloqueadoHasta = Date.now() + 10 * 60_000
    try {
      const dir = path.dirname(base)
      for (const f of fs.readdirSync(dir)) if (f.startsWith(path.basename(base))) remove(path.join(dir, f))
    } catch {}
    throw err
  }
}

// 1) Vreden
async function viaVreden(link: string, kind: Kind, _deadline: number): Promise<string> {
  const { ytmp3, ytmp4 } = await import('@vreden/youtube_scraper')
  const attempt = async (call: () => Promise<any>, ms: number): Promise<string | null> => {
    const d = await withTimeout(call(), ms, 'Vreden')
    return d?.status && d?.download?.url ? d.download.url : null
  }

  if (kind === 'audio') {
    const url = await attempt(() => ytmp3(link), 30_000)
    if (!url) throw new Error('no devolvió enlace')
    return downloadToTemp(url, 'mp3')
  }

  let last: unknown = new Error('no devolvió enlace')
  for (const quality of VIDEO_QUALITIES) {
    try {
      const url = await attempt(() => ytmp4(link, quality), quality >= 720 ? 45_000 : 30_000)
      if (!url) throw new Error('no devolvió enlace')
      return await downloadToTemp(url, 'mp4')
    } catch (err) {
      last = err
      if (/no respondió en/.test(errMsg(err))) break // servicio caído: no tiene caso probar más calidades
    }
  }
  throw last
}

// 2) APIs externas
async function viaApis(link: string, kind: Kind, deadline: number): Promise<string> {
  let last: unknown = new Error('no hay APIs configuradas')
  const fallos: string[] = []
  for (const template of kind === 'audio' ? AUDIO_APIS : VIDEO_APIS) {
    if (Date.now() > deadline) break
    const name = template.replace(/^https?:\/\//, '').split('/')[0]
    try {
      const res = await fetch(template.replace('{url}', encodeURIComponent(link)), { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(45_000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data: any = await res.json()
      if (data?.status === false || data?.success === false) throw new Error(data?.message || data?.msg || 'la API respondió con error')
      const links = [...new Set(linksFromResponse(data))].filter(u => !/^https?:\/\/(www\.|m\.|music\.)?(youtube\.com|youtu\.be)\//i.test(u)).slice(0, 3)
      if (!links.length) throw new Error('la API no devolvió enlace de descarga')
      for (const url of links) {
        try {
          return await downloadToTemp(url, kind === 'audio' ? 'mp3' : 'mp4')
        } catch (err) {
          last = err
        }
      }
      fallos.push(`${name}: no se pudo bajar el archivo (${firstLine(last).slice(0, 50)})`)
    } catch (err) {
      last = new Error(`${name}: ${firstLine(err)}`)
      fallos.push(`${name}: ${firstLine(err).slice(0, 70)}`)
      log.warn(`[play] API ${name} falló: ${firstLine(last)}`)
    }
  }
  throw fallos.length ? new Error(fallos.join(', ')) : last
}

// 3) Motor local (youtubei.js): formato con video+audio. Para audio se prefiere un formato solo-audio.
async function viaLocalEngine(link: string, kind: Kind, deadline: number): Promise<string> {
  const id = videoId(link)
  if (!id) throw new Error('enlace de YouTube inválido')
  const yt = await getClient()
  let last: unknown = new Error('YouTube no entregó formatos descargables')

  for (const client of LOCAL_CLIENTS) {
    try {
      if (Date.now() > deadline) break
      const info = await withTimeout(yt.getInfo(id, { client }), 20_000, `YouTube (${client})`)
      const data = info.streaming_data || {}
      let candidates: any[]
      if (kind === 'audio') {
        const audioOnly = (data.adaptive_formats || []).filter((f: any) => f.has_audio && !f.has_video)
        const progressive = (data.formats || []).filter((f: any) => f.has_audio && f.has_video)
        candidates = [...audioOnly, ...progressive].sort((a, b) => (a.has_video ? 1 : 0) - (b.has_video ? 1 : 0) || (b.bitrate || 0) - (a.bitrate || 0))
      } else {
        candidates = (data.formats || []).filter((f: any) => f.has_audio && f.has_video).sort((a: any, b: any) => (b.bitrate || 0) - (a.bitrate || 0))
      }
      for (const format of candidates.slice(0, 3)) {
        if (Date.now() > deadline) break
        try {
          const url = format.url ?? (await format.decipher(yt.session.player))
          return await downloadToTemp(url, kind === 'audio' ? 'm4a' : 'mp4')
        } catch (err) {
          last = err
        }
      }
    } catch (err) {
      last = err
    }
  }
  throw last
}

// Devuelve la ruta del archivo descargado (quien la reciba debe borrarla).
export const download = (link: string, kind: Kind): Promise<string> => descargar(link, kind)

async function descargar(link: string, kind: Kind): Promise<string> {
  const deadline = Date.now() + 150_000 // tope total entre todos los servicios
  const errores: string[] = []
  const providers: [string, (link: string, kind: Kind, deadline: number) => Promise<string>][] = [
    ['APIs externas', viaApis],
    ['yt-dlp', viaYtDlp],
    ['Vreden', viaVreden],
    ['Motor local', viaLocalEngine]
  ]
  for (const [name, fn] of providers) {
    if (Date.now() > deadline) { errores.push(`${name}: sin tiempo`); break }
    log.info(`[play] intentando ${kind} con ${name}...`)
    try {
      const file = await fn(link, kind, deadline)
      log.ok(`[play] ${kind} descargado con ${name}`)
      return file
    } catch (err) {
      log.warn(`[play] ${name} falló: ${firstLine(err)}`)
      errores.push(`${name}: ${firstLine(err).slice(0, 130)}`)
    }
  }
  throw new Error(`Ningún servicio de descarga respondió (${errores.join(' | ')})`)
}

// ═════════ Envío ═════════

interface SendArgs { sock: Sock; from: string; msg: Msg; link: string; info: VideoInfo; asDocument: boolean }

async function sendVideo({ sock, from, msg, link, info, asDocument }: SendArgs) {
  const send = (content: Record<string, any>) => sock.sendMessage(from, content, { quoted: msg, mediaUploadTimeoutMs: UPLOAD_MAX_MS })
  const fileName = `${safeName(info.title, 'video')}.mp4`

  let file = await download(link, 'video')
  log.info('[play] enviando video a WhatsApp...')

  // Se arregla el mp4 para que WhatsApp lo reproduzca al instante (si no hay ffmpeg, se manda tal cual).
  const fixed = tmpFile('mp4')
  try {
    await ffmpeg(['-i', file, '-c', 'copy', '-movflags', '+faststart', fixed])
    remove(file)
    file = fixed
  } catch (err) {
    remove(fixed)
    log.warn(`[play] No se pudo preparar el video (${firstLine(err)}); se envía tal cual`)
  }

  try {
    const sizeMB = fs.statSync(file).size / MB
    if (sizeMB > DOC_LIMIT_MB) throw new Error(`El video pesa ${sizeMB.toFixed(0)} MB y el límite es ${DOC_LIMIT_MB} MB.`)

    if (!asDocument && sizeMB <= VIDEO_LIMIT_MB) {
      try {
        return await send({ video: { url: file }, mimetype: 'video/mp4' })
      } catch (err) {
        log.warn(`[play] No subió como video (${firstLine(err)}); se prueba como documento`)
      }
    }
    return await send({ document: { url: file }, mimetype: 'video/mp4', fileName })
  } finally {
    remove(file)
  }
}

// Convierte el archivo a mp3 (si hay ffmpeg) para que WhatsApp lo reproduzca en cualquier teléfono.
// Borra el archivo de entrada al terminar.
export async function toWhatsAppAudio(file: string, meta: { title?: string; channel?: string } = {}): Promise<{ audio: Buffer; mimetype: string; ext: string }> {
  let audio: Buffer
  let mimetype = 'audio/mpeg'
  let ext = 'mp3'
  try {
    if (path.extname(file) === '.mp3') {
      audio = fs.readFileSync(file)
    } else {
      const converted = tmpFile('mp3')
      try {
        await ffmpeg(['-i', file, '-vn', '-c:a', 'libmp3lame', '-b:a', '128k', '-metadata', `title=${meta.title || ''}`, '-metadata', `artist=${meta.channel || ''}`, converted])
        audio = fs.readFileSync(converted)
      } catch (err) {
        log.warn(`[play] No se pudo convertir el audio (${firstLine(err)}); se envía tal cual`)
        audio = fs.readFileSync(file)
        mimetype = 'audio/mp4'
        ext = 'm4a'
      } finally {
        remove(converted)
      }
    }
  } finally {
    remove(file)
  }
  return { audio, mimetype, ext }
}

async function sendAudio({ sock, from, msg, link, info, asDocument }: SendArgs) {
  const send = (content: Record<string, any>) => sock.sendMessage(from, content, { quoted: msg, mediaUploadTimeoutMs: UPLOAD_MAX_MS })
  const file = await download(link, 'audio')
  log.info('[play] enviando audio a WhatsApp...')

  const { audio, mimetype, ext } = await toWhatsAppAudio(file, { title: info.title, channel: info.channel })

  const sizeMB = audio.length / MB
  const fileName = `${safeName(info.title, 'audio')}.${ext}`

  // Solo el audio, sin texto ni tarjeta (si es muy pesado, como documento)
  if (asDocument || sizeMB > VIDEO_LIMIT_MB) return send({ document: audio, mimetype, fileName })
  return send({ audio, mimetype, ptt: false, fileName, seconds: Math.round(info.seconds) || undefined })
}

// ═════════ Caché en memoria: si alguien pide lo mismo otra vez, se reenvía sin volver a descargar ═════════

const sentCache = new Map<string, any>()
const CACHE_MAX = 50

async function resendCached(sock: Sock, from: string, key: string, msg: Msg): Promise<boolean> {
  const cached = sentCache.get(key)
  if (!cached) return false
  try {
    await sock.sendMessage(from, { forward: cached }, { quoted: msg })
    return true
  } catch {
    sentCache.delete(key)
    return false
  }
}

function remember(key: string, sent: any) {
  if (!sent?.message) return
  sentCache.set(key, sent)
  if (sentCache.size > CACHE_MAX) sentCache.delete(sentCache.keys().next().value!)
}

// ═════════ Comandos ═════════

interface CommandOptions { name: string; aliases?: string[]; description: string; kind: Kind; asDocument: boolean }

function makeCommand({ name, aliases, description, kind, asDocument }: CommandOptions): Plugin {
  return {
    name,
    aliases,
    description,
    usage: '<nombre o enlace>',
    async run({ sock, from, msg, text }) {
      const query = text.trim()
      if (!query) {
        await sock.sendMessage(from, { text: `Uso: .${name} <nombre o enlace>` }, { quoted: msg }).catch(() => {})
        return react(sock, from, msg, '❌')
      }

      await react(sock, from, msg, '🔎')
      log.info(`[play] .${name}: "${query.slice(0, 60)}"`)
      try {
        const link = await resolveLink(query)
        log.info(`[play] enlace: ${link}`)
        const info = await getInfo(link)
        log.info(`[play] info: ${info.title}`)

        const cacheKey = `${kind}${asDocument ? 'doc' : ''}:${link}`
        if (await resendCached(sock, from, cacheKey, msg)) return react(sock, from, msg, '✅')

        await react(sock, from, msg, '⏳')
        const args = { sock, from, msg, link, info, asDocument }
        const sent = kind === 'audio' ? await sendAudio(args) : await sendVideo(args)

        remember(cacheKey, sent)
        await react(sock, from, msg, '✅')
      } catch (err) {
        log.error(`[play] ${name} falló:`, err instanceof Error ? err.stack || err.message : String(err))
        await react(sock, from, msg, '❌')
        await sock.sendMessage(from, { text: `❌ No pude descargar: ${firstLine(err).slice(0, 900)}` }, { quoted: msg }).catch(() => {})
      }
    }
  }
}

export default [
  makeCommand({ name: 'mp4', aliases: ['video'], description: 'Manda el video de YouTube de un enlace o búsqueda', kind: 'video', asDocument: false }),
  makeCommand({ name: 'mp4doc', description: 'Manda el video de YouTube como documento', kind: 'video', asDocument: true }),
  makeCommand({ name: 'mp3', aliases: ['play'], description: 'Manda el audio de YouTube de un enlace o búsqueda', kind: 'audio', asDocument: false }),
  makeCommand({ name: 'mp3doc', description: 'Manda el audio de YouTube como documento', kind: 'audio', asDocument: true })
] satisfies Plugin[]
