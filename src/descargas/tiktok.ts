// TikTok (tt / tiktok): videos y fotos sin marca, por enlace o búsqueda.
// Este archivo también tiene el código que comparten ig y x (descarga a disco, envío con álbum y la fábrica de comandos):
// instagram.ts y twitter.ts lo importan de aquí.
//
// Motores: tikwm (4 variantes) → APIs (alyacore, stellarwa...) → tiktok.com directo → yt-dlp → btch-downloader
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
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

// ffmpeg: el del sistema o, si no hay, el que trae el paquete @ffmpeg-installer/ffmpeg (se instala con npm install).
let ffmpegListo: Promise<string | null> | null = null
export function rutaFfmpeg(): Promise<string | null> {
  return (ffmpegListo ??= (async () => {
    if (spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0) return 'ffmpeg'
    try {
      const m: any = await import('@ffmpeg-installer/ffmpeg')
      const bin: string | undefined = m.default?.path || m.path
      if (bin && spawnSync(bin, ['-version'], { stdio: 'ignore' }).status === 0) return bin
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
    const salida = String(spawnSync(bin, ['-hide_banner', '-i', ruta], { encoding: 'utf8', timeout: 20000 }).stderr || '')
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
  const salida = String(spawnSync(bin, ['-hide_banner', '-i', ruta], { encoding: 'utf8', timeout: 20000 }).stderr || '')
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
    ? ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-pix_fmt', 'yuv420p', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:a', 'aac', '-b:a', '128k']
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

function buscarClaveJson(nodo: any, clave: string, profundidad = 0): any {
  if (!nodo || typeof nodo !== 'object' || profundidad > 6) return undefined
  if (clave in nodo) return nodo[clave]
  for (const v of Object.values(nodo)) {
    const r = buscarClaveJson(v, clave, profundidad + 1)
    if (r !== undefined) return r
  }
  return undefined
}

const campo = (emoji: string, etiqueta: string, valor: string) => `${emoji} *${etiqueta}::*\n> ${valor}`

// ───────────────────────────── TikTok ─────────────────────────────

const TIKWM = 'https://www.tikwm.com'
const absoluta = (u: any) => (!u ? '' : String(u).startsWith('/') ? `${TIKWM}${u}` : String(u))
const cabecerasTikwm = (base: string) => ({
  ...HEADERS,
  Accept: 'application/json, text/javascript, */*; q=0.01',
  Origin: base,
  Referer: `${base}/`,
  'X-Requested-With': 'XMLHttpRequest'
})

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

// Pide algo a tikwm. Reintenta si responde 408/429/5xx, se corta la conexión o dice que va muy rápido (1 petición por segundo).
async function pedirTikwm(ruta: string, params: Record<string, string>, metodo: 'GET' | 'POST', base = TIKWM): Promise<any> {
  let ultimo: unknown = null
  for (let intento = 0; intento < 3; intento++) {
    try {
      const data = metodo === 'POST'
        ? await jsonDe(`${base}${ruta}`, {
            method: 'POST',
            headers: { ...cabecerasTikwm(base), 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
            body: new URLSearchParams(params).toString()
          })
        : await jsonDe(`${base}${ruta}?${new URLSearchParams(params)}`, { headers: cabecerasTikwm(base) })

      if (data?.code === 0 && data.data) return data.data
      if (/limit/i.test(String(data?.msg))) {
        ultimo = new Error('TikTok limitó las peticiones, intenta de nuevo en unos segundos.')
        await sleep(1400)
        continue
      }
      throw new Error(data?.msg || 'TikTok no devolvió datos.') // privado, borrado...: no tiene caso reintentar
    } catch (e) {
      ultimo = e
      if (!esTransitorio(e)) throw e
      log.warn(`[redes] tikwm ${ruta} (${base.replace('https://', '')}) falló: ${primeraLinea(e)}; reintento ${intento + 1}/2`)
      await sleep(1200 * (intento + 1))
    }
  }
  throw ultimo || new Error('TikTok no respondió.')
}

const enlacesVideoTikTok = (v: any) => [...new Set([v.play, v.hdplay].filter(Boolean).map(absoluta))]
const tituloTikTok = (v: any, id?: string) =>
  recortar(v.title, 50) || (v.author?.unique_id ? `tiktok-${v.author.unique_id}` : `tiktok-${id || Date.now()}`)
const videoTikTok = (v: any, enlace: string): Media => {
  const urls = enlacesVideoTikTok(v)
  return { type: 'video', url: urls[0], urls, titulo: tituloTikTok(v, v.id || v.video_id), campos: camposTikTok(v, enlace), referer: 'https://www.tiktok.com/' }
}
const fotosTikTok = (info: any, enlace: string): Media[] =>
  (info.images as any[]).map((u, i): Media => ({
    type: 'image',
    url: absoluta(u),
    ...(i === 0 ? { campos: camposTikTok(info, enlace) } : {})
  }))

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

// btch-downloader (dependencia opcional)
async function tiktokConBtch(link: string): Promise<Media[]> {
  const modulo: any = await import('btch-downloader')
  const ttdl = modulo.ttdl || modulo.default?.ttdl
  if (typeof ttdl !== 'function') throw new Error('btch-downloader no incluye ttdl')
  const r = await Promise.race([ttdl(link), sleep(30000).then(() => { throw new Error('btch-downloader no respondió en 30s') })])
  const urls = enlacesDe(r?.video ?? r?.result?.video ?? r?.data?.video).filter(u => !/\.(jpe?g|png|webp)(\?|$)/i.test(u))
  if (!urls.length) throw new Error('btch-downloader no devolvió video')
  return [{
    type: 'video',
    url: urls[0],
    urls: [...new Set(urls)].slice(0, 3),
    titulo: recortar(r?.title, 50) || 'tiktok',
    campos: [['💭', 'Título', recortar(r?.title, 120)], ['🔗', 'Link del video', link]]
  }]
}

// APIs de terceros (fotos y videos). Se pueden cambiar con TIKTOK_APIS (plantillas con {url} separadas por coma).
const APIS_TIKTOK = (process.env.TIKTOK_APIS || `https://api.alyacore.xyz/dl/tiktok?url={url}&key=${process.env.ALYACORE_KEY || 'api-ZhXJ7'},https://api.stellarwa.xyz/dl/tiktok?url={url}&key=${process.env.STELLARWA_KEY || 'api-7dSKm'},https://api-faa.my.id/faa/tiktok?url={url},https://api.siputzx.my.id/api/d/tiktok?url={url}`)
  .split(',').map(x => x.trim()).filter(Boolean)
const EXT_FOTO = /\.(jpe?g|png|webp|heic)(\?|$)/i

// Enlaces que las APIs marcan como "con marca de agua" (wm, wmplay, watermark, download_addr).
const CLAVE_CON_MARCA = /^(wm|wmplay|wm_?video(_url)?(_hq)?|watermark(ed)?(_url)?|video_?watermark|download_?addr)$/i
function enlacesConMarca(nodo: any, salida: string[] = [], profundidad = 0): string[] {
  if (!nodo || typeof nodo !== 'object' || profundidad > 6) return salida
  for (const [clave, v] of Object.entries(nodo)) {
    if (CLAVE_CON_MARCA.test(clave)) enlacesDe(v, salida)
    else enlacesConMarca(v, salida, profundidad + 1)
  }
  return salida
}

async fun
