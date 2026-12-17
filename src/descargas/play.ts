// Descargas de YouTube: .mp4 / .video (video) · .mp4doc (video como documento) · .mp3 / .play (audio) · .mp3doc (audio como documento)
//
// El bot solo reacciona al mensaje del comando (🔎 → ⏳ → ✅ / ❌) y manda el archivo sin texto; si falla, manda el error.
// Motores, en este orden (descargar()):
//   1) Star API (no necesita cookies). Variables: STAR_APIKEY y STAR_API_URL (opcionales, ya trae valores por defecto)
//   2) yt-dlp local (Termux: pkg install yt-dlp ffmpeg). Opcional: YTDLP_BIN, YTDLP_COOKIES, PROXY_URL
// ffmpeg es opcional: si está instalado se convierte el audio a mp3 y se arregla el video para WhatsApp.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { rutaYtDlp, cookiesYtDlp, conCupo } from './tiktok.js'
import { log, errMsg } from '../../core/logger.js'
import type { Plugin, Sock, Msg } from '../../core/types.js'

// Cookies de YouTube (cuenta secundaria) para yt-dlp. Si defines YTDLP_COOKIES o YTDLP_COOKIES_B64 en el entorno, esas mandan.
// OJO: este archivo trae una sesión de Google; no lo subas a un repo público.
if (!process.env.YTDLP_COOKIES && !process.env.YTDLP_COOKIES_B64) process.env.YTDLP_COOKIES_B64 = 'IyBOZXRzY2FwZSBIVFRQIENvb2tpZSBGaWxlCgojSHR0cE9ubHlfLnlvdXR1YmUuY29tCVRSVUUJLwlUUlVFCTE4MTMwMDY2NDMJVklTSVRPUl9QUklWQUNZX01FVEFEQVRBCUNnSk5XQklFR2dBZ2FnJTNEJTNECiNIdHRwT25seV8ueW91dHViZS5jb20JVFJVRQkvCVRSVUUJMTgzMjAxNDY0MwlfX1NlY3VyZS0zUFNJRAlnLmEwMDBGd2x0MjZhM3p0Y0FXVE5aVi1USFlXT2RLMzRud1NOOTJRd2hSeTBjdmtFVVIwRUlZUEVqUTktYWtSYUlYUE5TSHAzQmV3QUNnWUtBU1FTQVJBU0ZRSEdYMk1peVFBUFEzMHhDTWlGU3d5NzBuVnNDaG9WQVVGOHlLb0NEUUdmVk5mM0lRbkRPSzJTV0FONDAwNzYKI0h0dHBPbmx5Xy55b3V0dWJlLmNvbQlUUlVFCS8JVFJVRQkxNzk3NDU2MjQ2CUdQUwkxCi55b3V0dWJlLmNvbQlUUlVFCS8JRkFMU0UJMTgyODk5MDY0NQlTSURDQwlBUERfU0tHeVdTSnlhcEM0Q20yRHR4OHZ4X1NaNTYtS2EwMi0zN0VOa25HVDJtUlNqN3R6eVZUYVVSWl8yY1gtOXlkelNQMEx1ZwojSHR0cE9ubHlfLnlvdXR1YmUuY29tCVRSVUUJLwlUUlVFCTAJWVNDCVJ5Skh6b3VVT2xrCi55b3V0dWJlLmNvbQlUUlVFCS8JRkFMU0UJMTgzMjAxNDY0MwlTSUQJZy5hMDAwRndsdDI2YTN6dGNBV1ROWlYtVEhZV09kSzM0bndTTjkyUXdoUnkwY3ZrRVVSMEVJNVhlM0JVVmhlY2hkRUtrVUtSRGg0UUFDZ1lLQVUwU0FSQVNGUUhHWDJNaUc1NjZ2STNNV3prbTlFbEtWdlZsSHhvVkFVRjh5S3FqLXBqWE03aFBlX3BoV0owNnJCdXIwMDc2CiNIdHRwT25seV8ueW91dHViZS5jb20JVFJVRQkvCVRSVUUJMTgyODk5MDY0MwlfX1NlY3VyZS0xUFNJRFRTCXNpZHRzLUNqUUJIZTc4Z2RDSHo5TWhCTEQ2ZlFTbjNzZjJ2MUVOMlBFSktKcnN3bzREeHczTEF4V1d4aXRpZTNUWVB6dXB2cGVjOG9YbEVBQQoueW91dHViZS5jb20JVFJVRQkvCVRSVUUJMTgzMjAxNDY0MwlTQVBJU0lECW9jc1ZTbkdzMzRwNWNEREEvQW5aeXdFQ001VDcwWW5iTTEKI0h0dHBPbmx5Xy55b3V0dWJlLmNvbQlUUlVFCS8JVFJVRQkxODI4OTkwNjQ1CV9fU2VjdXJlLTFQU0lEQ0MJQVBEX1NLSFMtNEE2WXNLMzdodFF6RGxSRXZhcGlPYlVkcnJlV01JTlcxN19ETFpFUkpSN0Q5R1NWLTV1LXZ4ajRLOUxvMW1VCiNIdHRwT25seV8ueW91dHViZS5jb20JVFJVRQkvCVRSVUUJMTgzMjAxNDY0MwlTU0lECUEwVXdOM3llc2R1R1NZQU9XCi55b3V0dWJlLmNvbQlUUlVFCS8JVFJVRQkxODMyMDE0NjQzCV9fU2VjdXJlLTFQQVBJU0lECW9jc1ZTbkdzMzRwNWNEREEvQW5aeXdFQ001VDcwWW5iTTEKI0h0dHBPbmx5Xy55b3V0dWJlLmNvbQlUUlVFCS8JVFJVRQkxODMyMDE0NjQzCV9fU2VjdXJlLTFQU0lECWcuYTAwMEZ3bHQyNmEzenRjQVdUTlpWLVRIWVdPZEszNG53U045MlF3aFJ5MGN2a0VVUjBFSVdxdE5yMEJIMVc1SzdfTnRGN2l5ZkFBQ2dZS0FjVVNBUkFTRlFIR1gyTWluT0pxRmUybUNPOFljVl9FcjgxRE1ob1ZBVUY4eUtvSUhSWXB5YXplNFk3SU1Jby1EQVF4MDA3NgoueW91dHViZS5jb20JVFJVRQkvCVRSVUUJMTgzMjAxNDY0MwlfX1NlY3VyZS0zUEFQSVNJRAlvY3NWU25HczM0cDVjRERBL0FuWnl3RUNNNVQ3MFluYk0xCiNIdHRwT25seV8ueW91dHViZS5jb20JVFJVRQkvCVRSVUUJMTgyODk5MDY0NQlfX1NlY3VyZS0zUFNJRENDCUFQRF9TS0ZvSkZmZUhtZGxuSGowazlVRDZQaXFqVHh1UlFzNzBNWUE0X2dpSVp4V2pjWjVCQzFMQmpYVHlmR2dXdW01Sl9fXwojSHR0cE9ubHlfLnlvdXR1YmUuY29tCVRSVUUJLwlUUlVFCTE4Mjg5OTA2NDMJX19TZWN1cmUtM1BTSURUUwlzaWR0cy1DalFCSGU3OGdkQ0h6OU1oQkxENmZRU24zc2YydjFFTjJQRUpLSnJzd280RHh3M0xBeFdXeGl0aWUzVFlQenVwdnBlYzhvWGxFQUEKI0h0dHBPbmx5Xy55b3V0dWJlLmNvbQlUUlVFCS8JVFJVRQkxODEzMDA2NDQ2CV9fU2VjdXJlLVlOSUQJQ3RzQkNBVVNqUUVCcmRwT0NYM3lPRjVyN1VJVkdVNXFrS01RZGpERE02cEU4OXVUUXpKZEVnTjEteFh5MDItZ1NHOFh2RW1kSUJsTnlGTkN2MHJFRTFOOEFPZENxdUFweHZoUjJCOXlrMk52NVhlYkNvN2ZxNElqZ3Q1cUl4a25lYnhHcnpDWkFJZjNEYVIzN3VvSG1CTUhBTlpvWXlRbjlwOEgwTTVtWk11bFJzaXYyZElldWN0NFgzTTdzWlRjbEJ2dXE0a29CVEpGQWM4Zk1PcG5qZUJIUkJuSnVEZ2hXendKSTd3MWlQMUhQOFFDVWgySExBTTdneVdKOUtJdmpQdVdCUGFocTduVDhZNGpjdVJSUnJkOWgyaGxlQUZrREFBb0VXNEgKLnlvdXR1YmUuY29tCVRSVUUJLwlGQUxTRQkxODMyMDE0NjQzCUFQSVNJRAlkOUdDNDVCU1hnbUdFVW9XL0EtVE9pWVo4RTJvVTNzbTdkCiNIdHRwT25seV8ueW91dHViZS5jb20JVFJVRQkvCUZBTFNFCTE4MzIwMTQ2NDMJSFNJRAlBWnlHNF8wRkFJTkZPWFBPQgojSHR0cE9ubHlfLnlvdXR1YmUuY29tCVRSVUUJLwlUUlVFCTE4MzIwMTQ2NDMJTE9HSU5fSU5GTwlBT0JMOVZNd1JnSWhBTEtfVkQ2MHJZTzF5dHd3UXYtQVRaMHBRVXBzbFBqV1F2OXFwSWZQcEZyWUFpRUF4NjZDb2p0NkF0OTBhMGxkaWhqc3pWaXhxckZ3eFMwa0IyRFliY3hqbVVnOlFVTTRPR3hOWVZaWFpUVlBhVTlZVjNWUVdFcHFXRk4yTVRjMGNqVmlNM0Z0WnkxU2RHbHhSRXN0ZGxkWFpVdzRNemszZEV4NVgxQnlPRTF4TmxKM1YwRnZWMUIyWTJJMVZrRTVaVFZGVmpoM1puQjVTMUZDVEZWcVdURk9aVlJxZDBWZldrMXdjbkZOZVdKM1NtVkpUM0ZUWkZvelduWlJSbEEwYzNWZmNXTldVa2w0YTFCU1FWTXlTVFZMT0d0Zk5VcGxUM0k0V1RSeVIySktNVlU1ZHpWbgoueW91dHViZS5jb20JVFJVRQkvCVRSVUUJMTgzMjAxNDY0NAlQUkVGCWY2PTQwMDAwMDAwJnR6PUFtZXJpY2EuTWV4aWNvX0NpdHkKI0h0dHBPbmx5Xy55b3V0dWJlLmNvbQlUUlVFCS8JVFJVRQkxODEzMDA2NjQzCVZJU0lUT1JfSU5GTzFfTElWRQlDNDRLb0M2aTY4bwo='

const MB = 1024 * 1024
const UPLOAD_MAX_MS = 10 * 60 * 1000
const VIDEO_LIMIT_MB = Number(process.env.VIDEO_LIMIT_MB) || 64 // hasta aquí se manda como video; más pesado, como documento
const DOC_LIMIT_MB = Number(process.env.DOC_LIMIT_MB) || 100 // más pesado que esto ya no se envía
// Poca memoria (Render gratis = 512 MB): video en un solo archivo de hasta 480p, sin juntar con ffmpeg. YT_LOW_MEM=1 lo fuerza, =0 lo apaga.
const LOW_MEM = process.env.YT_LOW_MEM === '1' || (!!process.env.RENDER && process.env.YT_LOW_MEM !== '0')
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'

const STAR_URL = (process.env.STAR_API_URL || 'https://starapi-mocha.vercel.app').replace(/\/+$/, '')
const STAR_KEY = process.env.STAR_APIKEY || 'star-40957a3aff539128808cd5b4daf8d3ba'
const STAR_TYPES = { audio: ['audio'], video: ['video'] } // la API solo acepta ?type=video o ?type=audio

type Kind = 'audio' | 'video'
interface VideoInfo { title: string; channel: string; seconds: number }

// ═════════ Utilidades ═════════

const remove = (file?: string | null) => { try { if (file && fs.existsSync(file)) fs.unlinkSync(file) } catch {} }
const firstLine = (e: unknown) => errMsg(e).split('\n')[0]
const videoId = (link: string) => link.match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([a-zA-Z0-9_-]{11})/)?.[1] || null
const watchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`
const tmpFile = (ext: string) => path.join(os.tmpdir(), `play_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`)
export const safeName = (text: string, fallback: string) => (String(text || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || fallback)

export async function react(sock: Sock, from: string, msg: Msg, emoji: string) {
  try { await sock.sendMessage(from, { react: { text: emoji, key: msg.key } }) } catch {}
}

async function fetchJson(url: string, ms: number): Promise<any> {
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(ms) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

function ffmpeg(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: 'ignore' })
    child.on('error', reject)
    child.on('exit', code => (code === 0 ? resolve() : reject(new Error(`ffmpeg salió con código ${code}`))))
  })
}

let ffmpegOk: boolean | null = null
const hasFfmpeg = () => (ffmpegOk ??= spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0)

// ═════════ yt-dlp local ═════════

// Solo corre un yt-dlp a la vez (es lo que más memoria gasta).
const runYtDlp = (args: string[], timeoutMs: number): Promise<string> => conCupo(() => runYtDlpDirecto(args, timeoutMs))

const ytDlpExtras = () => [
  ...(cookiesYtDlp() ? ['--cookies', cookiesYtDlp()] : []),
  ...(process.env.PROXY_URL ? ['--proxy', process.env.PROXY_URL] : [])
]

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
    : LOW_MEM
      ? 'b[height<=480][ext=mp4]/b[height<=360][ext=mp4]/b[ext=mp4]/b' // un solo archivo ya completo: no junta video y audio (gasta mucha menos memoria)
      : ffmpegReady
        ? 'bv*[height<=720][ext=mp4]+ba[ext=m4a]/b[height<=720][ext=mp4]/b[height<=720]/b'
        : 'b[height<=720][ext=mp4]/b[height<=720]/b[ext=mp4]/b'
  const common = [
    '--no-playlist', '--no-warnings', '--no-progress', '--socket-timeout', '20', '--max-filesize', `${DOC_LIMIT_MB}M`,
    '-f', format,
    ...(kind === 'video' && ffmpegReady && !LOW_MEM ? ['--merge-output-format', 'mp4'] : []),
    ...ytDlpExtras(),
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
        // Sin reproductor con los clientes normales: se prueba con otros (algunos no piden login ni PO token)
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

// ═════════ Buscar y obtener información ═════════

// Enlace de YouTube a partir de un enlace o de una búsqueda por nombre (Star API → yt-dlp)
export async function resolveLink(query: string): Promise<string> {
  const id = videoId(query)
  if (id) return watchUrl(id)

  if (STAR_KEY) {
    try {
      const data = await fetchJson(`${STAR_URL}/search/youtube?q=${encodeURIComponent(query)}&apikey=${STAR_KEY}`, 20_000)
      // Cada API nombra distinto los campos: se toma el primer enlace o id de video que aparezca
      const found = JSON.stringify(data).match(/(?:youtu\.be\/|[?&]v=|"(?:videoId|video_id|id)":")([\w-]{11})(?![\w-])/)?.[1]
      if (found) return watchUrl(found)
      throw new Error('sin resultados')
    } catch (err) {
      log.warn(`[play] La búsqueda con Star API falló (${firstLine(err)}); pruebo con yt-dlp`)
    }
  }

  const out = await runYtDlp(['--no-warnings', '--flat-playlist', '--print', 'id', '--socket-timeout', '15', ...ytDlpExtras(), `ytsearch1:${query}`], 45_000)
  const found = out.trim().split('\n')[0]?.trim() || ''
  if (!/^[\w-]{11}$/.test(found)) throw new Error('sin resultados')
  return watchUrl(found)
}

// Título y canal por oEmbed (no falla: si no responde se usan valores genéricos)
async function getInfo(link: string, kind: Kind): Promise<VideoInfo> {
  try {
    const data = await fetchJson(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(link)}`, 15_000)
    return { title: data.title || 'Sin título', channel: data.author_name || '', seconds: 0 }
  } catch (err) {
    log.warn('[play] oEmbed falló:', firstLine(err))
    return { title: kind === 'audio' ? 'audio' : 'video', channel: '', seconds: 0 }
  }
}

// ═════════ Star API ═════════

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

// Saca los enlaces de descarga de la respuesta JSON (no se sabe el nombre exacto del campo, así que se recorre todo).
const PRIORITY_KEYS = ['download', 'downloadUrl', 'download_url', 'dl', 'url', 'link', 'mp3', 'mp4', 'audio', 'video', 'media']
function linksFromResponse(node: unknown, out: string[] = [], depth = 0): string[] {
  if (node == null || depth > 6) return out
  if (typeof node === 'string') {
    if (/^https?:\/\//i.test(node) && !/\.(jpe?g|png|webp|gif)(\?|$)/i.test(node)) out.push(node)
  } else if (Array.isArray(node)) {
    node.forEach(x => linksFromResponse(x, out, depth + 1))
  } else if (typeof node === 'object') {
    const order = (k: string) => { const i = PRIORITY_KEYS.indexOf(k); return i === -1 ? PRIORITY_KEYS.length : i }
    const obj = node as Record<string, unknown>
    for (const k of Object.keys(obj).sort((a, b) => order(a) - order(b))) {
      if (!/thumb|cover|image|poster|avatar/i.test(k)) linksFromResponse(obj[k], out, depth + 1)
    }
  }
  return out
}

async function viaStarApi(link: string, kind: Kind, deadline: number): Promise<string> {
  if (!STAR_KEY) throw new Error('falta STAR_APIKEY')
  const fallos: string[] = []
  for (const type of STAR_TYPES[kind]) {
    if (Date.now() > deadline) break
    try {
      const data = await fetchJson(`${STAR_URL}/download/youtube?url=${encodeURIComponent(link)}&type=${type}&apikey=${STAR_KEY}`, 45_000)
      if (data?.status === false || data?.success === false) throw new Error(data?.message || data?.msg || 'la API respondió con error')
      const links = [...new Set(linksFromResponse(data))].filter(u => !/^https?:\/\/(www\.|m\.|music\.)?(youtube\.com|youtu\.be)\//i.test(u)).slice(0, 3)
      if (!links.length) throw new Error('no devolvió enlace de descarga')
      for (const url of links) {
        try { return await downloadToTemp(url, kind === 'audio' ? 'mp3' : 'mp4') } catch (err) { fallos.push(`type=${type}: ${firstLine(err).slice(0, 60)}`) }
      }
    } catch (err) {
      fallos.push(`type=${type}: ${firstLine(err).slice(0, 80)}`)
    }
  }
  throw new Error(fallos.join(', ') || 'sin respuesta')
}

// Devuelve la ruta del archivo descargado (quien la reciba debe borrarla).
export async function download(link: string, kind: Kind): Promise<string> {
  const deadline = Date.now() + 150_000 // tope total entre los dos motores
  const errores: string[] = []
  const providers: [string, (link: string, kind: Kind, deadline: number) => Promise<string>][] = [
    ['Star API', viaStarApi],
    ['yt-dlp', viaYtDlp]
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

const sender = ({ sock, from, msg }: SendArgs) => (content: Record<string, any>) => sock.sendMessage(from, content, { quoted: msg, mediaUploadTimeoutMs: UPLOAD_MAX_MS })

async function sendVideo(args: SendArgs) {
  const { link, info, asDocument } = args
  const send = sender(args)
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
      audio = await fs.promises.readFile(file)
    } else {
      const converted = tmpFile('mp3')
      try {
        await ffmpeg(['-i', file, '-vn', '-c:a', 'libmp3lame', '-b:a', '128k', '-metadata', `title=${meta.title || ''}`, '-metadata', `artist=${meta.channel || ''}`, converted])
        audio = await fs.promises.readFile(converted)
      } catch (err) {
        log.warn(`[play] No se pudo convertir el audio (${firstLine(err)}); se envía tal cual`)
        audio = await fs.promises.readFile(file)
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

async function sendAudio(args: SendArgs) {
  const { link, info, asDocument } = args
  const file = await download(link, 'audio')
  log.info('[play] enviando audio a WhatsApp...')

  const { audio, mimetype, ext } = await toWhatsAppAudio(file, { title: info.title, channel: info.channel })
  const fileName = `${safeName(info.title, 'audio')}.${ext}`

  // Solo el audio, sin texto ni tarjeta (si es muy pesado, como documento)
  if (asDocument || audio.length / MB > VIDEO_LIMIT_MB) return sender(args)({ document: audio, mimetype, fileName })
  return sender(args)({ audio, mimetype, ptt: false, fileName, seconds: Math.round(info.seconds) || undefined })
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
        const info = await getInfo(link, kind)
        log.info(`[play] ${link} · ${info.title}`)

        const cacheKey = `${kind}${asDocument ? 'doc' : ''}:${link}`
        if (await resendCached(sock, from, cacheKey, msg)) return react(sock, from, msg, '✅')

        await react(sock, from, msg, '⏳')
        const args = { sock, from, msg, link, info, asDocument }
        remember(cacheKey, kind === 'audio' ? await sendAudio(args) : await sendVideo(args))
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
