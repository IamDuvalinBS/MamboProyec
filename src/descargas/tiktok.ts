// TikTok (tt / tiktok): videos y fotos sin marca, por enlace o búsqueda.
// Este archivo también tiene el código que comparten ig y x (descarga a disco, envío con álbum y la fábrica de comandos):
// instagram.ts y twitter.ts lo importan de aquí.
//
// Por enlace: tiktok.com y tikwm (fotos: tikwm primero) → yt-dlp / APIs. Búsqueda: tikwm.
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { Plugin, Ctx } from '../../core/types.js'
import { lib, jidNormalizedUser } from '../../core/baileys.js'
import { card } from '../../core/style.js'
import { tag, sleep } from '../../core/utils.js'
import { log, errMsg } from '../../core/logger.js'

// ───────────────────────────── tipos y constantes ─────────────────────────────

export type Campo = [emoji: string, etiqueta: string, valor: string]

export interface Media {
  type: 'video' | 'image'
  url?: string
  urls?: string[] // variantes del mismo archivo (si una falla se prueba la siguiente)
  ruta?: string // archivo ya descargado
  titulo?: string
  campos?: Campo[]
  referer?: string
  cookie?: string // cookies que TikTok pide para entregar el archivo (viene de la página del video)
}

export const MB = 1024 * 1024
// Termux (Android): ahí yt-dlp sí sirve para YouTube porque sale con la IP del teléfono.
export const ES_TERMUX = !!process.env.TERMUX_VERSION || (process.env.PREFIX || '').includes('com.termux')
const LIMITE_VIDEO_MB = Number(process.env.LIMITE_VIDEO_MB) || 100
const LIMITE_DOCUMENTO_MB = Number(process.env.LIMITE_DOCUMENTO_MB) || 200
const SUBIDA_MAX_MS = 10 * 60 * 1000
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
export const HEADERS = { 'User-Agent': USER_AGENT }

const CANTIDAD_POR_DEFECTO = 5
const CANTIDAD_MAXIMA = 10
const MAX_BUSQUEDAS = Math.max(1, Number(process.env.BUSQUEDAS_SIMULTANEAS) || 2)
let busquedasEnCurso = 0

// ───────────────────────────── utilidades ─────────────────────────────

// Cola para lo pesado (yt-dlp, ffmpeg): por defecto una a la vez, para que varias descargas juntas no gasten toda la memoria del hosting
// y lo apaguen. Se cambia con DESCARGAS_SIMULTANEAS. Si ya hay demasiadas esperando, se avisa en vez de seguir acumulando.
const MAX_PESADAS = Math.max(1, Number(process.env.DESCARGAS_SIMULTANEAS) || 1)
const MAX_EN_COLA = 4
let pesadasActivas = 0
const colaPesadas: Array<() => void> = []
export async function conCupo<T>(trabajo: () => Promise<T>): Promise<T> {
  if (pesadasActivas >= MAX_PESADAS) {
    if (colaPesadas.length >= MAX_EN_COLA) throw new Error('El bot está ocupado con otras descargas, intenta de nuevo en un momento.')
    await new Promise<void>(seguir => colaPesadas.push(seguir))
  } else {
    pesadasActivas++
  }
  try {
    return await trabajo()
  } finally {
    const siguiente = colaPesadas.shift()
    if (siguiente) siguiente() // el cupo pasa directo al que sigue
    else pesadasActivas--
  }
}

export const borrar = (ruta?: string | null) => { try { if (ruta && fs.existsSync(ruta)) fs.unlinkSync(ruta) } catch {} }
export const primeraLinea = (e: unknown) => errMsg(e).split('\n')[0]
const recortar = (t: unknown, max: number) => {
  const s = String(t ?? '').replace(/\s+/g, ' ').trim()
  return s.length > max ? `${s.slice(0, max - 1)}…` : s
}
const compacto = (n: number) => new Intl.NumberFormat('es', { notation: 'compact', maximumFractionDigits: 1 }).format(Number(n) || 0)
const segundosAReloj = (n: unknown) => {
  const t = Math.round(Number(n) || 0)
  return t > 0 ? `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}` : ''
}

class ErrorHttp extends Error {
  constructor(public status: number) { super(`HTTP ${status}`) }
}
const esTransitorio = (e: any) =>
  (e instanceof ErrorHttp && [408, 425, 429, 500, 502, 503, 504].includes(e.status)) ||
  /timeout|timed out|aborted|fetch failed|terminated|econn|socket|network/i.test(errMsg(e))

export async function jsonDe(url: string, init: RequestInit & { ms?: number } = {}): Promise<any> {
  const { ms = 25000, ...resto } = init
  const res = await fetch(url, { headers: HEADERS, ...resto, signal: AbortSignal.timeout(ms) })
  if (!res.ok) throw new ErrorHttp(res.status)
  return res.json()
}

/** Descarga a un archivo temporal (nunca a memoria). Prueba cada URL hasta que una sirva. */
export async function bajarATemporal(urls: string[], ext: string, headers: Record<string, string> = {}): Promise<string> {
  let ultimo: unknown = new Error('No hay enlace para descargar.')
  for (const url of [...new Set(urls.filter(Boolean))]) {
    for (let intento = 1; intento <= 2; intento++) {
      const ruta = path.join(os.tmpdir(), `redes_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`)
      try {
        const res = await fetch(url, { headers: { ...HEADERS, ...headers }, redirect: 'follow', signal: AbortSignal.timeout(5 * 60 * 1000) })
        if (!res.ok || !res.body) throw new ErrorHttp(res.status)
        await pipeline(Readable.fromWeb(res.body as any), fs.createWriteStream(ruta))
        if (fs.statSync(ruta).size < 1024) throw new Error('el archivo descargado está vacío')
        return ruta
      } catch (e) {
        borrar(ruta)
        ultimo = e
        if (!esTransitorio(e)) break
        await sleep(1200 * intento)
      }
    }
    log.warn(`[redes] No se pudo bajar ${url.slice(0, 80)}… (${primeraLinea(ultimo)})`)
  }
  throw ultimo
}

/** Mira los primeros bytes para saber qué es de verdad el archivo (las APIs a veces dan audio o una imagen en vez del video). */
function tipoDeArchivo(ruta: string): 'video' | 'imagen' | 'audio' | 'desconocido' {
  try {
    const fd = fs.openSync(ruta, 'r')
    const b = Buffer.alloc(16)
    fs.readSync(fd, b, 0, 16, 0)
    fs.closeSync(fd)
    if (b.toString('latin1', 4, 8) === 'ftyp') {
      const marca = b.toString('latin1', 8, 12)
      return marca === 'heic' || marca === 'mif1' ? 'imagen' : 'video'
    }
    if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'video' // webm/mkv
    if (b[0] === 0xff && b[1] === 0xd8) return 'imagen'
    if (b.toString('latin1', 1, 4) === 'PNG') return 'imagen'
    if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'imagen'
    if (b.toString('latin1', 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'audio'
  } catch {}
  return 'desconocido'
}

/** Revisa que el mp4 esté completo: sus "cajas" deben llegar hasta el final y tener moov. Si no, WhatsApp dice "problema con el archivo de video". */
function mp4Completo(ruta: string): boolean {
  try {
    const total = fs.statSync(ruta).size
    const fd = fs.openSync(ruta, 'r')
    try {
      const cab = Buffer.alloc(16)
      let pos = 0
      let moov = false
      while (pos < total) {
        if (fs.readSync(fd, cab, 0, 16, pos) < 8) break
        if (pos === 0 && cab.toString('latin1', 4, 8) !== 'ftyp') return true // no es mp4 (webm/mkv): no se revisa
        let tam = cab.readUInt32BE(0)
        if (tam === 1) tam = Number(cab.readBigUInt64BE(8))
        else if (tam === 0) tam = total - pos
        if (tam < 8) break
        if (cab.toString('latin1', 4, 8) === 'moov') moov = true
        pos += tam
      }
      return moov && pos <= total
    } finally {
      fs.closeSync(fd)
    }
  } catch {
    return false
  }
}

/** ¿Es un mp4 "fragmentado" (cajas moof)? WhatsApp en Android suele rechazarlos: "problema con el archivo de video". */
function mp4Fragmentado(ruta: string): boolean {
  try {
    const total = fs.statSync(ruta).size
    const fd = fs.openSync(ruta, 'r')
    try {
      const cab = Buffer.alloc(16)
      let pos = 0
      while (pos < total) {
        if (fs.readSync(fd, cab, 0, 16, pos) < 8) break
        let tam = cab.readUInt32BE(0)
        if (tam === 1) tam = Number(cab.readBigUInt64BE(8))
        else if (tam === 0) tam = total - pos
        if (tam < 8) break
        if (cab.toString('latin1', 4, 8) === 'moof') return true
        pos += tam
      }
    } finally {
      fs.closeSync(fd)
    }
  } catch {}
  return false
}

// Ejecuta un programa SIN congelar el bot mientras termina (antes era spawnSync: nadie recibía respuesta hasta que acababa).
function correr(bin: string, args: string[], timeout = 20000): Promise<{ ok: boolean; stderr: string }> {
  return new Promise(resolve => {
    let stderr = ''
    try {
      const p = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'], timeout, killSignal: 'SIGKILL' })
      p.stderr.setEncoding('utf8')
      p.stderr.on('data', (d: string) => { if (stderr.length < 1_000_000) stderr += d })
      p.on('error', () => resolve({ ok: false, stderr }))
      p.on('close', c => resolve({ ok: c === 0, stderr }))
    } catch {
      resolve({ ok: false, stderr })
    }
  })
}

// ffmpeg: el del sistema o, si no hay, el que trae el paquete @ffmpeg-installer/ffmpeg (se instala con npm install).
let ffmpegListo: Promise<string | null> | null = null
export function rutaFfmpeg(): Promise<string | null> {
  return (ffmpegListo ??= (async () => {
    if ((await correr('ffmpeg', ['-version'])).ok) return 'ffmpeg'
    try {
      const m: any = await import('@ffmpeg-installer/ffmpeg')
      const bin: string | undefined = m.default?.path || m.path
      if (bin && (await correr(bin, ['-version'])).ok) return bin
    } catch {}
    return null
  })())
}

/** Resumen de un video para el diagnóstico: peso, formato, si está completo/fragmentado y sus códecs. */
export async function inspeccionarVideo(ruta: string): Promise<string> {
  let marca = '?'
  try {
    const fd = fs.openSync(ruta, 'r')
    const b = Buffer.alloc(12)
    fs.readSync(fd, b, 0, 12, 0)
    fs.closeSync(fd)
    marca = b.toString('latin1', 8, 12)
  } catch {}
  const partes = [`${Math.round(fs.statSync(ruta).size / 1024)} kB`, `tipo ${tipoDeArchivo(ruta)}`, `marca ${marca}`, mp4Fragmentado(ruta) ? 'FRAGMENTADO' : 'normal', mp4Completo(ruta) ? 'completo' : 'INCOMPLETO']
  const bin = await rutaFfmpeg()
  if (bin) {
    const salida = (await correr(bin, ['-hide_banner', '-i', ruta])).stderr
    partes.push(`video ${salida.match(/Video: (.*?\d{2,5}x\d{2,5})/)?.[1]?.replace(/\s*\([^)]*0x[0-9a-f]+\)/i, '') || 'ninguno'}`, `audio ${salida.match(/Audio: ([^,\n]+)/)?.[1] || 'ninguno'}`)
  } else {
    partes.push('sin ffmpeg (no se ven los códecs)')
  }
  return partes.join(' · ')
}

/** Códec y formato de color del video. null = no se puede saber (sin ffmpeg). codec '' = el archivo no trae imagen (solo audio). */
export async function datosVideo(ruta: string): Promise<{ codec: string; pix: string } | null> {
  const bin = await rutaFfmpeg()
  if (!bin) return null
  const salida = (await correr(bin, ['-hide_banner', '-i', ruta])).stderr
  if (!/Input #0/.test(salida)) return null
  const linea = salida.split('\n').find(l => /Stream #.*Video:/.test(l) && !/attached pic/.test(l)) || ''
  return { codec: linea.match(/Video: (\w+)/)?.[1] || '', pix: linea.match(/Video: [^,]+, (\w+)/)?.[1] || '' }
}

/** Deja el mp4 como WhatsApp lo reproduce (H.264 8 bits, sin fragmentar). Los HEVC de TikTok se convierten. Si algo falla, devuelve el original. */
export async function repararMp4(ruta: string): Promise<string> {
  const datos = await datosVideo(ruta)
  const convertir = !!datos?.codec && (datos.codec !== 'h264' || !/^(yuvj?420p)?$/.test(datos.pix))
  if (!convertir && !mp4Fragmentado(ruta)) return ruta
  const bin = await rutaFfmpeg()
  if (!bin) { log.warn('[redes] El video viene fragmentado y no hay ffmpeg para repararlo'); return ruta }
  const salida = `${ruta}.ok.mp4`
  const codecs = convertir
    ? ['-c:v', 'libx264', '-preset', 'veryfast', '-threads', '2', '-crf', '26', '-pix_fmt', 'yuv420p', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:a', 'aac', '-b:a', '128k']
    : ['-c', 'copy']
  try {
    await conCupo(() => new Promise<void>((resolve, reject) => {
      const p = spawn(bin, ['-y', '-loglevel', 'error', '-i', ruta, ...codecs, '-movflags', '+faststart', salida], { stdio: 'ignore' })
      const reloj = setTimeout(() => { p.kill('SIGKILL'); reject(new Error('ffmpeg tardó demasiado')) }, convertir ? 5 * 60_000 : 90_000)
      p.on('error', e => { clearTimeout(reloj); reject(e) })
      p.on('exit', c => { clearTimeout(reloj); c === 0 ? resolve() : reject(new Error(`ffmpeg salió con código ${c}`)) })
    }))
    if (fs.statSync(salida).size < 1024) throw new Error('ffmpeg dejó el archivo vacío')
    borrar(ruta)
    return salida
  } catch (e) {
    borrar(salida)
    log.warn(`[redes] No se pudo reparar el video (${primeraLinea(e)}); se envía tal cual`)
    return ruta
  }
}

export function enlacesDe(valor: any, salida: string[] = []): string[] {
  if (!valor) return salida
  if (typeof valor === 'string') { if (/^https?:\/\//i.test(valor)) salida.push(valor) }
  else if (Array.isArray(valor)) valor.forEach(x => enlacesDe(x, salida))
  else if (typeof valor === 'object') Object.values(valor).forEach(x => enlacesDe(x, salida))
  return salida
}

const campo = (emoji: string, etiqueta: string, valor: string) => `${emoji} *${etiqueta}::*\n> ${valor}`

// ───────────────────────────── TikTok ─────────────────────────────

const TIKWM = 'https://www.tikwm.com'
const absoluta = (u: any) => (!u ? '' : String(u).startsWith('/') ? `${TIKWM}${u}` : String(u))

function camposTikTok(v: any, enlace: string): Campo[] {
  const autor = String(v.author?.unique_id || v.author?.nickname || '').replace(/\s+/g, ' ').trim().slice(0, 30)
  const fecha = v.create_time
    ? new Date(Number(v.create_time) * 1000).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' })
    : ''
  return [
    ['💭', 'Título', recortar(v.title, 120)],
    ['👤', 'Autor', autor ? `@${autor}` : ''],
    ['⏳', 'Duración', segundosAReloj(v.duration)],
    ['👁️', 'Vistas', v.play_count ? compacto(v.play_count) : ''],
    ['❤️', 'Likes', v.digg_count ? compacto(v.digg_count) : ''],
    ['📆', 'Fecha - publicación', fecha],
    ['🔗', 'Link del video', enlace]
  ]
}

const tituloTikTok = (v: any, id?: string) =>
  recortar(v.title, 50) || (v.author?.unique_id ? `tiktok-${v.author.unique_id}` : `tiktok-${id || Date.now()}`)
/** Baja el video ya (si el enlace está muerto falla AQUÍ y la cadena sigue con el siguiente método). */
export async function bajarVideoTikTok(m: Media): Promise<Media> {
  const urls = (m.urls?.length ? m.urls : [m.url]).filter(Boolean) as string[]
  let ultimo: unknown = null
  for (const u of urls) {
    let temporal: string | null = null
    try {
      temporal = await bajarATemporal([u], 'mp4', { Referer: m.referer || 'https://www.tiktok.com/', ...(m.cookie ? { Cookie: m.cookie } : {}) })
      const tipo = tipoDeArchivo(temporal)
      if (tipo === 'video') {
        if (!mp4Completo(temporal)) throw new Error('el video bajó incompleto')
        if ((await datosVideo(temporal))?.codec === '') throw new Error('el archivo solo trae audio, sin imagen')
        const { url: _u, urls: _us, ...resto } = m
        return { ...resto, ruta: temporal }
      }
      throw new Error(`lo descargado no es un video (es ${tipo})`)
    } catch (e) {
      ultimo = e
      borrar(temporal)
    }
  }
  throw ultimo || new Error('no se pudo bajar el video')
}

// Enlaces cortos (vm./vt.tiktok.com, tiktok.com/t/...) → enlace largo con el id.
async function resolverEnlaceTikTok(link: string): Promise<string> {
  if (/\/(?:video|photo)\/\d+/.test(link)) return link
  try {
    const r = await fetch(link, { headers: { ...HEADERS, Accept: 'text/html,*/*;q=0.8' }, redirect: 'follow', signal: AbortSignal.timeout(15000) })
    const largo = r.url.match(/https?:\/\/[^?#]*\/(?:video|photo)\/\d+/)?.[0]
    if (largo) return largo
    const corto = r.url.match(/\/v\/(\d+)/)?.[1]
    if (corto) return `https://www.tiktok.com/@_/video/${corto}`
    const html = await r.text()
    const enHtml = html.match(/https?:\/\/www\.tiktok\.com\/@[\w.\-]+\/(?:video|photo)\/\d+/)?.[0]
    if (enHtml) return enHtml
  } catch {}
  return link
}

// ───────────── yt-dlp: lo usan YouTube, TikTok, X e Instagram ─────────────
// Se instala solo: si no está en el sistema (ni en YTDLP_BIN), se baja el binario oficial a ./bin (o a /tmp) y se renueva cada 3 días.
const probarBin = async (bin: string) => (await correr(bin, ['--version'])).ok
let ytdlpListo: Promise<string> | null = null

export function rutaYtDlp(): Promise<string> {
  return (ytdlpListo ??= resolverYtDlp().catch(e => { ytdlpListo = null; throw e }))
}

async function resolverYtDlp(): Promise<string> {
  const pedido = process.env.YTDLP_BIN
  if (pedido && await probarBin(pedido)) return pedido
  if (await probarBin('yt-dlp')) return 'yt-dlp'
  if (process.platform !== 'linux') throw new Error('yt-dlp no está instalado')

  const url = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${process.arch === 'arm64' ? 'yt-dlp_linux_aarch64' : 'yt-dlp_linux'}`
  let ultimo: unknown = new Error('sin carpeta donde guardarlo')
  for (const dir of [path.join(process.cwd(), 'bin'), path.join(os.tmpdir(), 'yt-dlp')]) {
    const destino = path.join(dir, 'yt-dlp')
    try {
      const existe = fs.existsSync(destino)
      if (!existe || Date.now() - fs.statSync(destino).mtimeMs > 3 * 24 * 3600 * 1000) {
        try {
          fs.mkdirSync(dir, { recursive: true })
          const parcial = `${destino}.descarga`
          const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(2 * 60 * 1000) })
          if (!res.ok || !res.body) throw new ErrorHttp(res.status)
          await pipeline(Readable.fromWeb(res.body as any), fs.createWriteStream(parcial))
          fs.chmodSync(parcial, 0o755)
          fs.renameSync(parcial, destino)
          log.ok(`[redes] yt-dlp descargado en ${dir}`)
        } catch (e) {
          if (!existe) throw e // si ya había uno viejo, se usa ese
        }
      }
      if (await probarBin(destino)) return destino
      throw new Error('el yt-dlp descargado no se pudo ejecutar aquí')
    } catch (e) {
      ultimo = e
      log.warn(`[redes] No se pudo preparar yt-dlp en ${dir}: ${primeraLinea(e)}`)
    }
  }
  throw new Error(`No se pudo instalar yt-dlp (${primeraLinea(ultimo)})`)
}

// Cookies para YouTube: YTDLP_COOKIES (ruta a un cookies.txt) o YTDLP_COOKIES_B64 (el contenido del cookies.txt en base64, para hostings sin archivos).
let cookiesTmp = ''
export function cookiesYtDlp(): string {
  if (process.env.YTDLP_COOKIES) return process.env.YTDLP_COOKIES
  const b64 = process.env.YTDLP_COOKIES_B64
  if (!b64) return ''
  if (!cookiesTmp || !fs.existsSync(cookiesTmp)) {
    cookiesTmp = path.join(os.tmpdir(), 'yt_cookies.txt')
    fs.writeFileSync(cookiesTmp, Buffer.from(b64, 'base64'), { mode: 0o600 })
  }
  return cookiesTmp
}

export const bajarConYtDlp = (link: string): Promise<string> => conCupo(() => bajarConYtDlpDirecto(link))

async function bajarConYtDlpDirecto(link: string): Promise<string> {
  const base = path.join(os.tmpdir(), `ytdlp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`)
  const args = [
    '--no-playlist', '--no-warnings', '--no-progress', '--socket-timeout', '20', '--max-filesize', `${LIMITE_DOCUMENTO_MB}M`,
    '-f', 'b[ext=mp4][format_id!^=download]/b[format_id!^=download]',
    ...(/tiktok\.com|tt\.site/i.test(link) ? ['-S', 'vcodec:h264'] : []),
    ...(cookiesYtDlp() ? ['--cookies', cookiesYtDlp()] : []),
    ...(process.env.PROXY_URL ? ['--proxy', process.env.PROXY_URL] : []),
    '-o', `${base}.%(ext)s`, '--print', 'after_move:filepath', '--no-simulate', link
  ]
  const bin = await rutaYtDlp()
  return new Promise<string>((resolve, reject) => {
    const hijo = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let salida = ''
    let errores = ''
    const reloj = setTimeout(() => { hijo.kill('SIGKILL'); reject(new Error('yt-dlp no terminó en 3 minutos')) }, 3 * 60 * 1000)
    hijo.stdout.on('data', d => { salida += d })
    hijo.stderr.on('data', d => { errores = (errores + d).slice(-3000) })
    hijo.on('error', e => {
      clearTimeout(reloj)
      reject((e as NodeJS.ErrnoException).code === 'ENOENT' ? new Error('yt-dlp no está instalado') : e)
    })
    hijo.on('close', codigo => {
      clearTimeout(reloj)
      const ruta = salida.trim().split('\n').pop()?.trim() || ''
      if (codigo === 0 && ruta && fs.existsSync(ruta)) return resolve(ruta)
      const lineas = errores.split('\n').map(l => l.trim()).filter(Boolean)
      const linea = [...lineas].reverse().find(l => /error/i.test(l)) || lineas.pop() || `código ${codigo}`
      reject(new Error(`yt-dlp: ${linea.replace(/^ERROR:\s*/i, '').slice(0, 200)}`))
    })
  })
}

export async function mediaConYtDlp(link: string): Promise<Media[]> {
  const ruta = await bajarConYtDlp(link)
  const tipo = tipoDeArchivo(ruta)
  if (tipo !== 'video') { borrar(ruta); throw new Error(`yt-dlp no entregó un video (es ${tipo})`) }
  return [{ type: 'video', ruta, titulo: 'video', campos: [['🔗', 'Link del video', link]] }]
}

// ───────────── publicaciones de fotos (igual que en Maxi) ─────────────
// Las fotos se convierten en un video con la música de fondo. Sin ffmpeg (o si falla) se mandan sueltas.
const SEGUNDOS_POR_FOTO = Number(process.env.TIKTOK_SEG_FOTO) || 3
const REFERER_TIKTOK = { Referer: 'https://www.tiktok.com/' }

const ffmpeg = (bin: string, args: string[]) => new Promise<void>((resolve, reject) => {
  const p = spawn(bin, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', ...args], { stdio: 'ignore' })
  const reloj = setTimeout(() => { p.kill('SIGKILL'); reject(new Error('ffmpeg tardó demasiado')) }, 3 * 60_000)
  p.on('error', e => { clearTimeout(reloj); reject(e) })
  p.on('exit', c => { clearTimeout(reloj); c === 0 ? resolve() : reject(new Error(`ffmpeg salió con código ${c}`)) })
})

async function fotosAVideoTikTok(o: { fotos: string[]; audioUrl?: string; campos: Campo[]; titulo: string }): Promise<Media[]> {
  const rutas: string[] = []
  for (const u of o.fotos.slice(0, 20)) {
    let ruta: string | null = null
    try {
      ruta = await bajarATemporal([u], 'img', REFERER_TIKTOK)
      if (tipoDeArchivo(ruta) !== 'imagen') throw new Error('no es imagen')
      rutas.push(ruta)
    } catch { borrar(ruta) }
  }
  if (!rutas.length) throw new Error('no pude bajar las fotos de esa publicación')

  const sueltas = () => rutas.map((ruta, i): Media => ({ type: 'image', ruta, ...(i === 0 ? { campos: o.campos } : {}) }))
  const bin = await rutaFfmpeg()
  if (!bin) return sueltas()

  const salida = path.join(os.tmpdir(), `ttf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.mp4`)
  const lista = `${salida}.txt`
  const normalizadas: string[] = []
  let audio: string | null = null
  try {
    if (o.audioUrl) {
      try {
        audio = await bajarATemporal([o.audioUrl], 'mp3', REFERER_TIKTOK)
        if (!['audio', 'video'].includes(tipoDeArchivo(audio))) { borrar(audio); audio = null }
      } catch { audio = null }
    }
    await conCupo(async () => {
      // Cada foto se normaliza a un jpg de 720x1280 (vienen en jpg/png/webp mezclados).
      for (const [i, r] of rutas.entries()) {
        const jpg = `${salida}-${i}.jpg`
        normalizadas.push(jpg)
        await ffmpeg(bin, ['-i', r, '-vf', 'scale=720:1280:force_original_aspect_ratio=decrease,pad=720:1280:(ow-iw)/2:(oh-ih)/2:black,setsar=1', '-frames:v', '1', '-q:v', '3', jpg])
      }
      // La última foto se repite para que "concat" cuente su duración.
      const lineas = normalizadas.flatMap(r => [`file '${r}'`, `duration ${SEGUNDOS_POR_FOTO}`])
      lineas.push(`file '${normalizadas[normalizadas.length - 1]}'`)
      fs.writeFileSync(lista, lineas.join('\n'))
      await ffmpeg(bin, [
        '-f', 'concat', '-safe', '0', '-i', lista,
        ...(audio ? ['-stream_loop', '-1', '-i', audio] : ['-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo']),
        '-vf', 'fps=30,format=yuv420p', '-map', '0:v:0', '-map', '1:a:0',
        '-c:v', 'libx264', '-preset', 'veryfast', '-threads', '2', '-crf', '26', '-profile:v', 'main',
        '-c:a', 'aac', '-b:a', '128k', '-t', String(rutas.length * SEGUNDOS_POR_FOTO), '-movflags', '+faststart', salida
      ])
    })
    if (fs.statSync(salida).size < 2048) throw new Error('ffmpeg generó un archivo vacío')
    rutas.forEach(borrar)
    return [{ type: 'video', ruta: salida, titulo: o.titulo, campos: o.campos }]
  } catch (e) {
    log.warn(`[redes] No pude armar el video de fotos (${primeraLinea(e)}); se mandan sueltas`)
    borrar(salida)
    return sueltas()
  } finally {
    normalizadas.forEach(borrar)
    borrar(lista)
    borrar(audio)
  }
}

// tikwm entrega video y fotos. Se prueban método y dominio porque a veces responde 403.
async function tiktokConTikwm(link: string): Promise<Media[]> {
  let ultimo: unknown = new Error('tikwm no respondió')
  for (const [method, base] of [['GET', TIKWM], ['POST', TIKWM], ['GET', 'https://tikwm.com'], ['POST', 'https://tikwm.com']]) {
    try {
      const params = new URLSearchParams({ url: link, hd: '1' })
      const headers = { ...HEADERS, Accept: 'application/json', Origin: base, Referer: `${base}/`, 'X-Requested-With': 'XMLHttpRequest' }
      const data = method === 'GET'
        ? await jsonDe(`${base}/api/?${params}`, { headers })
        : await jsonDe(`${base}/api/`, { method, body: params, headers })
      const info = data?.code === 0 ? data.data : null
      if (!info) throw new Error(data?.msg || 'tikwm no devolvió datos')
      const campos = camposTikTok(info, link)
      const titulo = tituloTikTok(info, info.id)
      if (info.images?.length) {
        return await fotosAVideoTikTok({ fotos: info.images.map(absoluta), audioUrl: absoluta(info.music || info.music_info?.play), campos, titulo })
      }
      const urls = [...new Set([info.play, info.hdplay].filter(Boolean).map(absoluta))]
      if (!urls.length) throw new Error('tikwm no dio video ni fotos')
      return [await bajarVideoTikTok({ type: 'video', url: urls[0], urls, titulo, campos, referer: REFERER_TIKTOK.Referer })]
    } catch (e) {
      ultimo = e
      log.warn(`[redes] tikwm ${method} (${base}) falló: ${primeraLinea(e)}`)
      await sleep(1200) // límite de 1 petición por segundo
    }
  }
  throw ultimo
}

// APIs de respaldo para fotos (se cambian con TIKTOK_APIS: plantillas con {url} separadas por coma).
const APIS_TIKTOK = (process.env.TIKTOK_APIS || 'https://api.delirius.store/download/tiktok?url={url},https://api-faa.my.id/faa/tiktok?url={url}')
  .split(',').map(x => x.trim()).filter(Boolean)

async function fotosConApis(link: string): Promise<Media[]> {
  for (const plantilla of APIS_TIKTOK) {
    try {
      const data = await jsonDe(plantilla.replace('{url}', encodeURIComponent(link)))
      const info = data?.data || data?.result || data
      const lista: any[] = [info?.images, info?.photos, info?.slides].find(x => Array.isArray(x) && x.length) || []
      const fotos = lista.map(x => (typeof x === 'string' ? x : enlacesDe(x)[0])).filter(Boolean)
      if (!fotos.length) continue
      const titulo = recortar(info?.title || info?.desc, 50) || 'tiktok'
      const audioUrl = enlacesDe(info?.music || info?.music_info || info?.audio).find(u => !/\.(jpe?g|png|webp|heic)(\?|$)/i.test(u))
      return await fotosAVideoTikTok({ fotos, audioUrl, titulo, campos: [['💭', 'Título', titulo], ['🔗', 'Link', link]] })
    } catch (e) {
      log.warn(`[redes] API de fotos falló: ${primeraLinea(e)}`)
    }
  }
  throw new Error('No pude obtener las fotos de esa publicación. Intenta de nuevo en unos minutos.')
}

// Página pública del video en tiktok.com: de ahí salen el video y las fotos sin pasar por servicios de terceros.
async function tiktokDirecto(link: string): Promise<Media[]> {
  const res = await fetch(link.replace(/\/photo\/(\d+)/, '/video/$1'), { // las fotos solo traen datos en la ruta /video/
    headers: { ...HEADERS, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'en-US,en;q=0.9' },
    redirect: 'follow',
    signal: AbortSignal.timeout(20000)
  })
  if (!res.ok) throw new ErrorHttp(res.status)
  const cookie = (res.headers.getSetCookie?.() || []).map(c => c.split(';')[0]).join('; ')
  const html = await res.text()
  const json = html.match(/<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/)?.[1]
  if (!json) throw new Error('TikTok no entregó la página del video (captcha o bloqueo)')
  const item = JSON.parse(json)?.__DEFAULT_SCOPE__?.['webapp.video-detail']?.itemInfo?.itemStruct
  if (!item) throw new Error('TikTok no entregó los datos del video')

  const v = {
    id: item.id,
    title: item.desc,
    author: { unique_id: item.author?.uniqueId },
    duration: item.video?.duration,
    play_count: item.stats?.playCount,
    digg_count: item.stats?.diggCount,
    create_time: item.createTime
  }
  const campos = camposTikTok(v, link)
  const referer = 'https://www.tiktok.com/'

  const fotos: string[] = (item.imagePost?.images || []).map((i: any) => i?.imageURL?.urlList?.[0]).filter(Boolean)
  if (fotos.length) return fotosAVideoTikTok({ fotos, audioUrl: item.music?.playUrl, campos, titulo: tituloTikTok(v, item.id) })

  // downloadAddr NO se usa: es la copia con marca de agua. Primero las variantes H.264.
  const variantesVideo: any[] = item.video?.bitrateInfo || []
  const esH264 = (b: any) => /h264|avc/i.test(`${b?.CodecType} ${b?.GearName}`)
  const enlacesDeVariantes = (lista: any[]): string[] => lista.flatMap((b: any) => b?.PlayAddr?.UrlList?.slice(0, 2) || [])
  const urls = [
    ...enlacesDeVariantes(variantesVideo.filter(esH264)),
    item.video?.playAddr,
    ...enlacesDeVariantes(variantesVideo.filter(b => !esH264(b)))
  ].filter(Boolean)
  if (!urls.length) throw new Error('TikTok no dio enlace de video')
  return [await bajarVideoTikTok({ type: 'video', url: urls[0], urls: [...new Set<string>(urls)].slice(0, 4), titulo: tituloTikTok(v, item.id), campos, referer, cookie })]
}

export async function obtenerMediaTikTok(linkOriginal: string): Promise<Media[]> {
  const link = await resolverEnlaceTikTok(linkOriginal)
  const esFoto = /\/photo\/\d+/.test(link)
  // Fotos: tikwm primero (como Maxi). Videos: tiktok.com primero, como siempre.
  let error: unknown
  for (const metodo of esFoto ? [tiktokConTikwm, tiktokDirecto] : [tiktokDirecto, tiktokConTikwm]) {
    try {
      return await metodo(link)
    } catch (e) {
      error = e
      log.warn(`[redes] ${metodo.name} falló para ${link}: ${primeraLinea(e)}`)
    }
  }
  if (esFoto) return fotosConApis(link) // yt-dlp no soporta publicaciones de fotos
  try {
    return await mediaConYtDlp(link)
  } catch (e) {
    log.warn(`[redes] yt-dlp falló: ${primeraLinea(e)}`)
    return fotosConApis(link).catch(() => { throw e ?? error }) // enlace /video/ que en realidad era de fotos
  }
}

// La búsqueda usa tikwm: tiktok.com no deja buscar sin sesión.
async function buscarTikTok(consulta: string, cantidad: number): Promise<Media[]> {
  const params = new URLSearchParams({ keywords: consulta, count: String(Math.min(30, cantidad + 5)), cursor: '0', web: '1', hd: '1' })
  const data = await jsonDe(`${TIKWM}/api/feed/search`, { method: 'POST', body: params }).catch(() => null)
  const lista = ((data?.data?.videos || []) as any[]).filter(v => v.play || v.hdplay).slice(0, cantidad + 3)
  if (!lista.length) throw new Error('La búsqueda no está disponible ahora. Envía el enlace del video con el comando.')
  return lista.map((v): Media => {
    const urls = [...new Set([v.play, v.hdplay].filter(Boolean).map(absoluta))]
    const usuario = v.author?.unique_id || v.author?.id
    const id = v.video_id || v.aweme_id || v.id
    const enlace = usuario && id ? `https://www.tiktok.com/@${usuario}/video/${id}` : ''
    return { type: 'video', url: urls[0], urls, titulo: tituloTikTok(v, id), campos: camposTikTok(v, enlace), referer: 'https://www.tiktok.com/' }
  })
}

// ───────────────────────────── envío ─────────────────────────────

interface Listo { type: 'video' | 'image'; ruta: string; caption?: string; titulo?: string }

function tarjetaMedia(emoji: string, titulo: string, sender: string, campos: Campo[]) {
  return card({
    emoji,
    title: titulo,
    story: `Petición solicitada por ${tag(sender)}.`,
    lines: campos.filter(x => x[2]).map(x => campo(...x))
  })
}

/** Deja un archivo en disco (si todavía es un enlace) y confirma qué es de verdad. */
async function dejarEnDisco(m: Media): Promise<Listo> {
  let ruta = m.ruta
  if (!ruta) {
    const urls = (m.urls?.length ? m.urls : [m.url]).filter(Boolean) as string[]
    const headers = { ...(m.referer ? { Referer: m.referer } : {}), ...(m.cookie ? { Cookie: m.cookie } : {}) }
    ruta = await bajarATemporal(urls, m.type === 'video' ? 'mp4' : 'jpg', headers)
  }
  const real = tipoDeArchivo(ruta)
  if (m.type === 'video' && real !== 'video' && real !== 'imagen') { borrar(ruta); throw new Error(`lo descargado no es un video (es ${real})`) }
  if (real === 'video' && !mp4Completo(ruta)) { borrar(ruta); throw new Error('el video bajó incompleto') }
  if (real === 'video') ruta = await repararMp4(ruta)
  const type: 'video' | 'image' = real === 'imagen' ? 'image' : real === 'video' ? 'video' : m.type
  return { type, ruta, titulo: m.titulo }
}

const contenidoAlbum = (p: Listo, mentions: string[]) =>
  p.type === 'image'
    ? { image: { url: p.ruta }, caption: p.caption, mentions }
    : { video: { url: p.ruta }, mimetype: 'video/mp4', caption: p.caption, mentions }

// Álbum de WhatsApp: un mensaje "álbum" y cada archivo asociado a él (llegan agrupados, como al mandarlos a mano).
async function mandarAlbum(sock: any, from: string, contenidos: any[], msg: any) {
  if (typeof sock?.sendAlbumMessage === 'function') return sock.sendAlbumMessage(from, contenidos, { quoted: msg })

  const userJid = jidNormalizedUser(sock.user?.id || sock.authState?.creds?.me?.id || '')
  const album = await lib.generateWAMessageFromContent(from, {
    messageContextInfo: { messageSecret: crypto.randomBytes(32) },
    albumMessage: {
      expectedImageCount: contenidos.filter(a => 'image' in a).length,
      expectedVideoCount: contenidos.filter(a => 'video' in a).length
    }
  }, { quoted: msg, userJid })
  await sock.relayMessage(from, album.message, { messageId: album.key.id })

  for (const item of contenidos) {
    const hijo = await lib.generateWAMessage(from, item, { upload: sock.waUploadToServer, userJid })
    hijo.message.messageContextInfo = {
      messageSecret: crypto.randomBytes(32),
      messageAssociation: { associationType: 1, parentMessageKey: album.key }
    }
    await sock.relayMessage(from, hijo.message, { messageId: hijo.key.id })
  }
  return album
}

async function enviarUno(ctx: Ctx, p: Listo) {
  const enviar = (c: any) => ctx.sock.sendMessage(ctx.from, c, { quoted: ctx.msg, mediaUploadTimeoutMs: SUBIDA_MAX_MS })
  const mentions = [ctx.sender]
  const pesoMB = fs.statSync(p.ruta).size / MB
  const comoDocumento = () =>
    enviar({
      document: { url: p.ruta },
      mimetype: p.type === 'video' ? 'video/mp4' : 'image/jpeg',
      fileName: `${(p.titulo || 'archivo').replace(/[\\/:*?"<>|\n\r]+/g, ' ').trim().slice(0, 60) || 'archivo'}.${p.type === 'video' ? 'mp4' : 'jpg'}`,
      caption: p.caption,
      mentions
    })

  if (p.type === 'video' && pesoMB > LIMITE_VIDEO_MB) return comoDocumento()
  try {
    return await enviar(contenidoAlbum(p, mentions))
  } catch (e) {
    if (p.type !== 'video') throw e
    log.warn(`[redes] El video no subió (${primeraLinea(e)}); se prueba como documento`)
    return comoDocumento()
  }
}

/**
 * Descarga y envía. Con 2 o más archivos va como álbum (si falla, uno por uno con pausas cortas).
 * `objetivo`: cuántos archivos se quieren; los que fallen al bajarse se saltan y se usan los extra.
 */
async function enviarMedias(ctx: Ctx, medias: Media[], opts: { emoji: string; titulo: string; enlace?: string; objetivo?: number }) {
  const { emoji, titulo, enlace, objetivo = Infinity } = opts
  const res = { enviados: 0, omitidos: 0, fallidos: 0, ultimoError: '' }
  const listos: Listo[] = []

  try {
    for (const [i, m] of medias.entries()) {
      if (listos.length >= objetivo) break
      try {
        if (listos.length > 0 && m.campos) await sleep(1200) // tikwm gratis: 1 petición por segundo
        const p = await dejarEnDisco(m)
        if (fs.statSync(p.ruta).size / MB > LIMITE_DOCUMENTO_MB) { borrar(p.ruta); res.omitidos++; continue }
        const campos = m.campos || (i === 0 && enlace ? ([['🔗', 'Link', enlace]] as Campo[]) : null)
        if (campos) p.caption = tarjetaMedia(emoji, titulo, ctx.sender, campos)
        listos.push(p)
      } catch (e) {
        res.fallidos++
        res.ultimoError = primeraLinea(e)
        log.warn(`[${titulo}] No se pudo bajar un archivo: ${primeraLinea(e)}`)
      }
    }

    const visuales = listos
    let hechoAlbum = false
    if (visuales.length >= 2) {
      try {
        await mandarAlbum(ctx.sock, ctx.from, visuales.map(p => contenidoAlbum(p, [ctx.sender])), ctx.msg)
        res.enviados += visuales.length
        hechoAlbum = true
      } catch (e) {
        log.warn(`[${titulo}] El álbum falló (${primeraLinea(e)}); se envían uno por uno`)
      }
    }
    if (!hechoAlbum) {
      for (const [i, p] of visuales.entries()) {
        if (i > 0) await sleep(500 + Math.random() * 900)
        try {
          await enviarUno(ctx, p)
          res.enviados++
        } catch (e) {
          res.fallidos++
          res.ultimoError = primeraLinea(e)
          log.warn(`[${titulo}] No se pudo enviar un archivo: ${primeraLinea(e)}`)
        }
      }
    }
  } finally {
    for (const p of listos) borrar(p.ruta)
    for (const m of medias) if (m.ruta) borrar(m.ruta)
  }
  return res
}

// ───────────────────────────── comandos ─────────────────────────────

interface OpcionesRed {
  name: string
  aliases: string[]
  description: string
  emoji: string
  titulo: string
  regexLink: { test: (s: string) => boolean }
  ejemploLink: string
  ejemploBusqueda?: string
  obtenerPorLink: (link: string) => Promise<Media[]>
  buscar?: (consulta: string, cantidad: number) => Promise<Media[]>
  notaSinArgumentos?: string
}

export function crearComandoRed(o: OpcionesRed): Plugin {
  const etiquetaUso = `${o.name} ${o.buscar ? '<enlace o búsqueda>' : '<enlace>'}`
  const URL_GENERICA = /^https?:\/\//i

  return {
    name: o.name,
    aliases: o.aliases,
    description: o.description,
    usage: o.buscar ? '<enlace o búsqueda>' : '<enlace>',
    category: 'descargas',

    async run(ctx) {
      const { reply, sender, args } = ctx
      const mostrarUso = (nota?: string) =>
        reply({
          text: card({
            emoji: '📌',
            title: 'MODO DE USO',
            lines: [
              campo('⌨️', 'Comando', `${ctx.usedPrefix}${etiquetaUso}`),
              campo('💡', 'Ejemplo', o.buscar && o.ejemploBusqueda ? `${o.ejemploLink}\n${o.ejemploBusqueda}` : o.ejemploLink),
              ...(nota ? ['', `> ${nota}`] : [])
            ]
          }),
          mentions: [sender]
        })
      const tarjetaError = (motivo: string, detalle?: string) =>
        card({ emoji: '❌', title: 'ERROR DE DESCARGA', story: motivo, lines: detalle ? [campo('💭', 'Motivo', detalle)] : [] })
      const aviso = (campos: Campo[], nota: string) =>
        reply({
          text: card({ emoji: o.emoji, title: o.titulo, story: `Petición solicitada por ${tag(sender)}.`, lines: campos.map(x => campo(...x)), tip: nota }),
          mentions: [sender]
        }).catch(() => {})

      if (!args.length) {
        return mostrarUso(o.notaSinArgumentos || (o.buscar ? 'Envía un enlace o escribe lo que quieres buscar.' : 'Envía un enlace válido.'))
      }

      const primero = args[0]
      const esDeEstaRed = o.regexLink.test(primero)
      if (!esDeEstaRed && URL_GENERICA.test(primero)) return mostrarUso('Ese enlace no es de esta plataforma.')
      if (!esDeEstaRed && !o.buscar) return mostrarUso('Envía un enlace válido.')

      // ───────────── Por enlace ─────────────
      if (esDeEstaRed) {
        const link = URL_GENERICA.test(primero) ? primero : `https://${primero}`
        const esperando = aviso([['🔗', 'Enlace', link]], 'Descargando el contenido. Esto puede tardar unos segundos.')

        let medias: Media[]
        try {
          medias = await o.obtenerPorLink(link)
        } catch (e) {
          await esperando
          return reply({ text: tarjetaError('No se pudo obtener el contenido de ese enlace.', errMsg(e)) })
        }
        await esperando

        const r = await enviarMedias(ctx, medias, { emoji: o.emoji, titulo: o.titulo, enlace: link })
        if (r.enviados === 0) {
          return reply({
            text: r.omitidos > 0
              ? card({ emoji: '⚠️', title: 'ARCHIVO MUY PESADO', story: `El contenido pesa más de lo que WhatsApp admite como archivo (${LIMITE_DOCUMENTO_MB} MB). Se omitió.` })
              : tarjetaError('No se pudo enviar el contenido.', r.ultimoError)
          })
        }
        return
      }

      // ───────────── Por búsqueda ─────────────
      const palabras = [...args]
      let cantidad = CANTIDAD_POR_DEFECTO
      if (palabras.length > 1 && /^\d{1,2}$/.test(palabras[0])) {
        cantidad = Math.min(CANTIDAD_MAXIMA, Math.max(1, Number(palabras.shift())))
      }
      const consulta = palabras.join(' ')

      if (busquedasEnCurso >= MAX_BUSQUEDAS) {
        return reply({
          text: card({ emoji: '⚠️', title: 'BÚSQUEDA EN CURSO', story: 'Ya hay una búsqueda enviándose. Espera a que termine e inténtalo de nuevo.' }),
          mentions: [sender]
        })
      }

      busquedasEnCurso++
      try {
        const esperando = aviso(
          [['💭', 'Búsqueda', consulta], ['🎞️', 'Resultados a enviar', String(cantidad)]],
          'Buscando y descargando. Esto puede tardar un poco.'
        )
        let medias: Media[]
        try {
          medias = await o.buscar!(consulta, cantidad)
        } catch (e) {
          await esperando
          return reply({ text: tarjetaError('No se pudo completar la búsqueda.', errMsg(e)) })
        }
        await esperando

        if (!medias.length) return reply({ text: tarjetaError('No encontré resultados descargables para esa búsqueda. Prueba con otras palabras.') })

        const r = await enviarMedias(ctx, medias, { emoji: o.emoji, titulo: o.titulo, objetivo: cantidad })
        log.info(`[${o.titulo}] búsqueda "${consulta}": ${r.enviados} enviados, ${r.fallidos} fallidos, ${r.omitidos} omitidos`)

        if (r.enviados === 0) {
          return reply({ text: tarjetaError('Encontré resultados, pero no se pudo descargar ninguno. Intenta de nuevo en unos minutos.', r.ultimoError) })
        }
        if (r.enviados < cantidad) {
          await reply({
            text: card({ emoji: '⚠️', title: 'RESULTADOS', story: `Solo se pudieron enviar ${r.enviados} de ${cantidad} (algunos no estaban disponibles o fallaron al descargarse).` })
          }).catch(() => {})
        }
      } finally {
        busquedasEnCurso--
      }
    }
  }
}

const REGEX_TIKTOK_ANTIGUO = /tiktok\.com/i
const REGEX_TIKTOK_NUEVO = /(^|\/\/|\.)tt\.site\//i

export default crearComandoRed({
  name: 'tiktok',
  aliases: ['tt'],
  description: 'Descarga videos y fotos de TikTok sin marca',
  emoji: '🎵',
  titulo: 'TIKTOK DOWNLOAD',
  regexLink: { test: (s: string) => REGEX_TIKTOK_ANTIGUO.test(s) || REGEX_TIKTOK_NUEVO.test(s) },
  ejemploLink: '.tt https://www.tiktok.com/@usuario/video/123456789',
  ejemploBusqueda: '.tt corte clásico   |   .tt 8 corte clásico',
  obtenerPorLink: obtenerMediaTikTok,
  buscar: buscarTikTok
}) satisfies Plugin
