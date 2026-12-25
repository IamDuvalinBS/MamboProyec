// Todo lo que el bot le pide a la página (el worker de Cloudflare): archivos de las carpetas de assets, premium y vínculo de cuentas.
// Variables del .env:  MAMBO_ASSETS_KEY=mb_...  (tu API key)  ·  MAMBO_ASSETS_URL=https://...  (opcional, la web)
import './config.js' // carga el .env antes de leer las variables de abajo
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { log, errMsg } from './logger.js'
import { getProfile } from './profile.js'
import { saveAccount } from './database.js'

export const WEB_API = (process.env.MAMBO_ASSETS_URL || 'https://mamboweb.iamduvalin-43c.workers.dev').replace(/\/+$/, '')
export const WEB_KEY = process.env.MAMBO_ASSETS_KEY || 'mb_3gsbwg3hxqfzr7y4vsqqwe66'
export const WEB_HEADERS = { 'User-Agent': 'MamboBot/1.0 (WhatsApp bot, contacto en GitHub IamDuvalinBS)' }

// ═════════ Premium y vínculo de cuentas ═════════
// La página guarda quién es premium (se gana en Misiones, dura 15 días). El bot solo pregunta: número -> ¿premium?
export interface EstadoPremium {
  /** El número está vinculado a una cuenta de la página */
  vinculado: boolean
  premium: boolean
  /** Cuándo vence (ms desde 1970), 0 si nunca tuvo */
  hasta: number
  /** No se pudo preguntar a la página (no se cacheó) */
  error?: boolean
}

const CACHE_SI = 2 * 60_000 // premium confirmado: se recuerda 2 min
const CACHE_NO = 20_000 // no premium: solo 20 s, para que al reclamarlo en la página funcione casi al instante
const cache = new Map<string, { at: number; v: EstadoPremium }>()

export async function estadoPremium(numero: string, forzar = false): Promise<EstadoPremium> {
  const web = await premiumDeLaPagina(numero, forzar)
  // Premium regalado por el bot (canasta navideña): vale aunque la página no responda
  const regalo = Number((await getProfile(cuentaDe(numero))).premiumRegalo) || 0
  if (regalo <= Date.now()) return web
  return { vinculado: web.vinculado, premium: true, hasta: Math.max(regalo, web.premium ? web.hasta : 0) }
}

const cuentaDe = (numero: string) => `${numero.replace(/\D/g, '')}@s.whatsapp.net`

/** Regala premium desde el bot y devuelve hasta cuándo dura. */
export async function regalarPremium(numero: string, ms: number): Promise<number> {
  const p = await getProfile(cuentaDe(numero))
  p.premiumRegalo = Math.max(Date.now(), Number(p.premiumRegalo) || 0) + ms
  saveAccount(cuentaDe(numero))
  return p.premiumRegalo
}

async function premiumDeLaPagina(numero: string, forzar: boolean): Promise<EstadoPremium> {
  const digitos = numero.replace(/\D/g, '')
  const hit = cache.get(digitos)
  if (!forzar && hit && Date.now() - hit.at < (hit.v.premium ? CACHE_SI : CACHE_NO)) return hit.v
  try {
    const res = await fetch(`${WEB_API}/api/bot/premium?key=${encodeURIComponent(WEB_KEY)}&jid=${digitos}`, { headers: WEB_HEADERS, signal: AbortSignal.timeout(8000) })
    const datos: any = await res.json().catch(() => null)
    if (!res.ok || !datos?.ok) throw new Error(`HTTP ${res.status}${datos?.error ? `: ${datos.error}` : ''}`)
    const v: EstadoPremium = { vinculado: !!datos.vinculado, premium: !!datos.premium, hasta: Number(datos.hasta) || 0 }
    cache.set(digitos, { at: Date.now(), v })
    if (cache.size > 2000) cache.delete(cache.keys().next().value as string)
    return v
  } catch (err) {
    log.warn(`premium: no pude preguntar a la página (${errMsg(err)})`)
    return { vinculado: false, premium: false, hasta: 0, error: true }
  }
}

/** ¿Aplican las ventajas premium? Los owners siempre; los demás según la página. `error` = no se pudo comprobar. */
export async function ventajaPremium(numero: string, isOwner = false): Promise<{ premium: boolean; error: boolean; hasta: number }> {
  if (isOwner) return { premium: true, error: false, hasta: Number.MAX_SAFE_INTEGER }
  const e = await estadoPremium(numero)
  return { premium: e.premium, error: !!e.error, hasta: e.hasta }
}

/** Vincula este número con la cuenta de la página usando el código que ahí se genera. */
export async function vincularNumero(numero: string, code: string): Promise<{ ok: boolean; nombre?: string; error?: string }> {
  const digitos = numero.replace(/\D/g, '')
  try {
    const res = await fetch(`${WEB_API}/api/bot/vincular?key=${encodeURIComponent(WEB_KEY)}&jid=${digitos}&code=${encodeURIComponent(code)}`, {
      method: 'POST', headers: WEB_HEADERS, signal: AbortSignal.timeout(10000)
    })
    const datos: any = await res.json().catch(() => null)
    cache.delete(digitos)
    if (!res.ok || !datos?.ok) return { ok: false, error: datos?.error || `HTTP ${res.status}` }
    return { ok: true, nombre: datos.nombre || '' }
  } catch (err) {
    return { ok: false, error: `no pude hablar con la página (${errMsg(err)})` }
  }
}

/** Resumen de la rachita para la página y la burbuja de la app (solo llega si ese número está vinculado). */
export interface ResumenRachita { racha: number; record: number; nombre: string; etapa: string; estado: 'viva' | 'revivible' | 'muerta'; hoyListo: boolean; dibujo?: string; usuarios?: string }
export async function publicarRachita(numero: string, resumen: ResumenRachita): Promise<void> {
  const digitos = numero.replace(/\D/g, '')
  if (!/^\d{8,16}$/.test(digitos)) return
  try {
    await fetch(`${WEB_API}/api/bot/racha?key=${encodeURIComponent(WEB_KEY)}&jid=${digitos}`, {
      method: 'POST', headers: { ...WEB_HEADERS, 'Content-Type': 'application/json' }, body: JSON.stringify(resumen), signal: AbortSignal.timeout(8000)
    })
  } catch (err) {
    log.warn(`rachita: no pude avisar a la página (${errMsg(err)})`)
  }
}

// ═════════ Archivos de las carpetas de la página (GIFs, fotos, videos) ═════════
export interface Archivo { buffer: Buffer; tipo: string }

async function bajar(url: string): Promise<Archivo> {
  const res = await fetch(url, { headers: WEB_HEADERS, signal: AbortSignal.timeout(15000) })
  if (!res.ok) throw new Error(`HTTP ${res.status} al bajar el archivo`)
  return { buffer: Buffer.from(await res.arrayBuffer()), tipo: (res.headers.get('content-type') || '').split(';')[0].trim() }
}

/** Un archivo al azar de la carpeta. `recientes` (se va llenando solo) evita repetir el de hace un momento. */
export async function traerDeCarpeta(carpeta: string, recientes: string[], recuerda = 15): Promise<Archivo> {
  for (let intento = 0; intento < 4; intento++) {
    const res = await fetch(`${WEB_API}/api/assets/${carpeta}?key=${encodeURIComponent(WEB_KEY)}&json=1&_=${Date.now()}`, { headers: WEB_HEADERS, signal: AbortSignal.timeout(8000) })
    if (!res.ok) {
      const detalle = ((await res.json().catch(() => null)) as any)?.error
      throw new Error(`HTTP ${res.status} en la página${detalle ? `: ${detalle}` : ''}`)
    }
    const datos: any = await res.json()
    if (!datos?.ok || !datos.url) throw new Error(`la carpeta no devolvió archivo (${datos?.error || 'sin detalle'})`)
    const url = new URL(datos.url, WEB_API).href
    const id = url.split('?')[0]
    if (recientes.includes(id) && intento < 3) continue // otro distinto al de hace un momento
    const bajado = await bajar(url)
    recientes.push(id)
    if (recientes.length > recuerda) recientes.shift()
    return { buffer: bajado.buffer, tipo: datos.tipo || bajado.tipo }
  }
  throw new Error('no pude conseguir un archivo distinto')
}

// WhatsApp reproduce los GIFs como mp4: se convierten con ffmpeg (Termux: pkg install ffmpeg)
let ffmpegOk: boolean | null = null

function convertirAMp4(entrada: string, salida: string): Promise<boolean> {
  if (ffmpegOk === false) return Promise.resolve(false)
  const args = ['-y', '-loglevel', 'error', '-i', entrada, '-vf', 'scale=400:-2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '24', '-preset', 'veryfast', '-movflags', 'faststart', '-an', salida]
  return new Promise(done => {
    execFile('ffmpeg', args, { timeout: 20000 }, err => {
      if (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
          ffmpegOk = false
          log.warn('Los GIFs no se pueden convertir: falta ffmpeg (Termux: pkg install ffmpeg)')
        }
        return done(false)
      }
      ffmpegOk = true
      done(true)
    })
  })
}

async function aMp4(archivo: Archivo): Promise<Buffer | undefined> {
  const base = path.join(os.tmpdir(), `mambo-web-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
  const ext = archivo.tipo.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'gif'
  try {
    await fs.promises.writeFile(`${base}.${ext}`, archivo.buffer)
    if (await convertirAMp4(`${base}.${ext}`, `${base}.mp4`)) return await fs.promises.readFile(`${base}.mp4`)
  } catch (err) {
    log.warn(`no pude convertir el GIF (${errMsg(err)})`)
  } finally {
    await Promise.all([`${base}.${ext}`, `${base}.mp4`].map(f => fs.promises.rm(f, { force: true })))
  }
  return undefined
}

export interface Listo { video?: Buffer; imagen?: Buffer }

export async function prepararArchivo(archivo: Archivo): Promise<Listo | undefined> {
  const { tipo, buffer } = archivo
  if (tipo === 'video/mp4') return { video: buffer }
  if (tipo.startsWith('video/') || /gif|webp/.test(tipo)) {
    const mp4 = await aMp4(archivo)
    if (mp4) return { video: mp4 }
  }
  return tipo.startsWith('image/') ? { imagen: buffer } : undefined // imagen fija (o GIF sin ffmpeg)
}

export const armarMensaje = (l: Listo, caption: string, mentions: string[] = []): Record<string, any> =>
  l.video ? { video: l.video, mimetype: 'video/mp4', gifPlayback: true, caption, mentions } : { image: l.imagen, caption, mentions }
