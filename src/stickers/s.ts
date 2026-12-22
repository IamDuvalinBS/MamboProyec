// .s / .sticker — convierte imagen, GIF, video, nota de video o previa de link en sticker.
// Este archivo es el "dueño" del código compartido de stickers: setmeta.ts y saudio.ts lo importan.
// Portado desde MaxiProyec (src/nucleo/sticker.js + src/comandos/stickers/s.js) sin cambiar la lógica.
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { col } from '../../core/database.js'
import { config } from '../../core/config.js'
import { resolve } from '../../core/identity.js'
import { log, errMsg } from '../../core/logger.js'
import type { Plugin } from '../../core/types.js'

// ───── Librería de WhatsApp (se busca la que tenga instalada Mambo) ─────
const PAQUETES_BAILEYS = ['@fer2809fl/baileys', 'baileysx', '@whiskeysockets/baileys', 'baileys']
let libCache: any = null

export async function cargarBaileys(): Promise<any> {
  if (libCache) return libCache
  for (const nombre of PAQUETES_BAILEYS) {
    try {
      const mod: any = await import(nombre)
      libCache = mod.default && typeof mod.default === 'object' ? { ...mod, ...mod.default } : mod
      return libCache
    } catch {}
  }
  throw new Error('No encontré la librería de Baileys instalada')
}

// ───── Constantes ─────
const META_PACK = 'MaxiBots'
const META_AUTOR_FIJO = 'MaxiBot'
const UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36'
const SANGRIA = '⠀'
const LIMITE_ANIMADO = 500 * 1024
const LIMITE_MAXIMO = 1024 * 1024

export const MAX_SEGUNDOS_STICKER = 30
export const ERROR_PREMIUM = 'PREMIUM_BLOQUEADO'
export const MENSAJE_PREMIUM = '💎 Este sticker es *premium*. No se puede descargar ni convertir.'

// ───── Limitador de ffmpeg (stickers: 2 a la vez; el resto espera su turno) ─────
const entero = (valor: unknown, defecto: number) => Math.max(1, Number(valor) || defecto)
const carril = { max: entero(process.env.MAX_TRABAJOS_LIGEROS, 2), activos: 0, cola: [] as (() => void)[] }

function siguiente() {
  while (carril.activos < carril.max && carril.cola.length) carril.cola.shift()!()
}

export function conLimite<T>(tarea: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolver, rechazar) => {
    const correr = () => {
      carril.activos++
      Promise.resolve()
        .then(tarea)
        .then(resolver, rechazar)
        .finally(() => {
          carril.activos--
          siguiente()
        })
    }
    if (carril.activos < carril.max && !carril.cola.length) return correr()
    carril.cola.push(correr)
  })
}

// ───── Premium: solo los owners (o el propio bot) descargan stickers premium ─────
const esPremium = (stickerMessage: any) => Number(stickerMessage?.premium) > 0

const idOwner = (jid: string) => {
  const [usuario, dominio] = String(jid || '').split('@')
  const base = usuario.split(':')[0]
  if (dominio === 'lid') return `${base}@lid`
  return base.replace(/\D/g, '').replace(/^521(\d{10})$/, '52$1')
}

async function esOwner(sock: any, sender: string): Promise<boolean> {
  const lista = [...config.duenos, ...config.owners].map(idOwner)
  if (lista.includes(idOwner(sender))) return true
  try {
    return lista.includes(idOwner(await resolve(sock, sender)))
  } catch {
    return false
  }
}

async function exigirAccesoPremium(stickerMessage: any, msg: any, sender: string, sock: any) {
  if (!esPremium(stickerMessage)) return
  if (msg?.key?.fromMe) return
  const quien = sender || msg?.key?.participant || msg?.key?.remoteJid
  if (!(await esOwner(sock, quien))) throw new Error(ERROR_PREMIUM)
}

// ───── Texto crudo del mensaje (equivale al "cleanText" de Maxi: con el comando incluido) ─────
export function textoDelMensaje(msg: any): string {
  const m = desenvolverVistaUnica(msg?.message) || {}
  return m.conversation || m.extendedTextMessage?.text || m.imageMessage?.caption || m.videoMessage?.caption || m.documentMessage?.caption || ''
}

// ───── Meta (pack y autor) guardado en la colección `stickers`, la misma de MaxiProyec ─────
export const claveMeta = (sender: string) => String(sender || '').split('@')[0].split(':')[0]

export interface MetaGuardado { pack?: string; author?: string }

export async function getStickerMeta(id: string): Promise<MetaGuardado | null> {
  const doc = await col('stickers').findOne({ _id: id as any })
  return doc ? { pack: doc.pack, author: doc.author } : null
}

export async function leerMeta(sender: string): Promise<MetaGuardado | null> {
  return (await getStickerMeta(claveMeta(sender))) || (await getStickerMeta(sender))
}

export async function setStickerMeta(id: string, pack: string, author: string, intentos = 3) {
  for (let i = 1; i <= intentos; i++) {
    try {
      await col('stickers').updateOne({ _id: id as any }, { $set: { pack, author } }, { upsert: true })
      return
    } catch (e) {
      log.warn(`Error guardando metadatos de sticker (intento ${i}/${intentos}): ${errMsg(e)}`)
      if (i < intentos) await new Promise(r => setTimeout(r, 2000))
    }
  }
  log.warn(`No se pudo guardar el metadato del sticker ${id} tras varios intentos.`)
}

// ───── Descarga de media ─────
export async function descargarBuffer(url: string): Promise<Buffer> {
  const res = await fetch(url, { headers: { 'user-agent': UA } })
  if (!res.ok) throw new Error(`HTTP ${res.status} al descargar`)
  return Buffer.from(await res.arrayBuffer())
}

const ENVOLTURAS = ['viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension', 'ephemeralMessage']

export function desenvolverVistaUnica(message: any): any {
  let m = message
  for (let i = 0; i < 4 && m; i++) {
    const clave = ENVOLTURAS.find(k => m[k])
    if (!clave) break
    m = m[clave].message
  }
  return m || null
}

// Media "descargable" de un mensaje: imagen, video, nota de video (ptv) o sticker.
// La nota de video se reenvuelve como videoMessage para que cualquier versión de Baileys la descargue.
function mediaDirecta(m: any): { message: any; contenido: any } | null {
  if (!m) return null
  if (m.imageMessage) return { message: { imageMessage: m.imageMessage }, contenido: m.imageMessage }
  if (m.videoMessage) return { message: { videoMessage: m.videoMessage }, contenido: m.videoMessage }
  if (m.ptvMessage) return { message: { videoMessage: m.ptvMessage }, contenido: m.ptvMessage }
  if (m.stickerMessage) return { message: { stickerMessage: m.stickerMessage }, contenido: m.stickerMessage }
  return null
}

const aBuffer = (v: any): Buffer | null => (v && v.length ? Buffer.from(v) : null)

async function descargarFlujo(flujo: AsyncIterable<Buffer>): Promise<Buffer> {
  const partes: Buffer[] = []
  for await (const trozo of flujo) partes.push(trozo)
  return Buffer.concat(partes)
}

// Previa de un mensaje que no trae foto/video: previa de link, tarjeta del menú/kiss (externalAdReply) o cabecera de producto.
// Devuelve la mejor imagen que encuentre (alta resolución primero, miniatura después) o null.
async function imagenDePrevia(m: any, key: any): Promise<Buffer | null> {
  if (!m) return null
  const lib = await cargarBaileys()

  // 1) Cabecera tipo "producto" (la del menú con botones)
  const producto = m.interactiveMessage?.header?.productMessage?.product?.productImage || m.productMessage?.product?.productImage
  if (producto) {
    try {
      return await lib.downloadMediaMessage({ key, message: { imageMessage: producto } }, 'buffer', {})
    } catch {
      const mini = aBuffer(producto.jpegThumbnail)
      if (mini) return mini
    }
  }

  // 2) Previa de link (texto con enlace)
  const ext = m.extendedTextMessage
  if (ext && (ext.thumbnailDirectPath || ext.jpegThumbnail)) {
    if (ext.thumbnailDirectPath && ext.mediaKey) {
      try {
        const flujo = await lib.downloadContentFromMessage({ mediaKey: ext.mediaKey, directPath: ext.thumbnailDirectPath }, 'thumbnail-link')
        const completa = await descargarFlujo(flujo)
        if (completa.length) return completa
      } catch {}
    }
    const mini = aBuffer(ext.jpegThumbnail)
    if (mini) return mini
  }

  // 3) externalAdReply (previa grande del menú y del kiss), en el contextInfo de cualquier tipo de mensaje
  const ctx = (Object.values(m).find((v: any) => v && typeof v === 'object' && v.contextInfo?.externalAdReply) as any)?.contextInfo
  const ad = ctx?.externalAdReply
  if (ad) {
    const directa = aBuffer(ad.thumbnail)
    if (directa) return directa
    if (ad.thumbnailUrl) {
      try {
        return await descargarBuffer(ad.thumbnailUrl)
      } catch {}
    }
  }
  return null
}

export interface MediaSticker { buffer: Buffer; segundos: number }

export async function extraerMediaDeMensaje(msg: any, sender: string, sock?: any): Promise<MediaSticker | null> {
  const lib = await cargarBaileys()
  const m = desenvolverVistaUnica(msg.message) || {}
  const ctx = m.extendedTextMessage?.contextInfo || m.imageMessage?.contextInfo || m.videoMessage?.contextInfo || m.ptvMessage?.contextInfo
  const citado = desenvolverVistaUnica(ctx?.quotedMessage)
  const claveCitado = ctx ? { remoteJid: msg.key.remoteJid, id: ctx.stanzaId, participant: ctx.participant } : null

  // Archivo en el propio mensaje, o en el mensaje citado
  const propia = mediaDirecta(m)
  const citada = mediaDirecta(citado)
  const origen = propia || citada
  if (origen) {
    const objetivo = { key: propia ? msg.key : claveCitado, message: origen.message }
    if (!propia) await exigirAccesoPremium(citado?.stickerMessage, msg, sender, sock)
    const buffer = await lib.downloadMediaMessage(objetivo, 'buffer', {})
    return { buffer, segundos: Number(origen.contenido.seconds) || 0 }
  }

  // Sin archivo: previa de link / tarjeta del menú del mensaje citado
  if (citado) {
    const buffer = await imagenDePrevia(citado, claveCitado)
    if (buffer) return { buffer, segundos: 0 }
  }
  return null
}

// ───── Meta predeterminada ─────
const recortar = (texto: unknown, max: number) => {
  const limpio = String(texto || '').replace(/\s+/g, ' ').trim()
  const letras = [...limpio]
  return letras.length > max ? letras.slice(0, max - 1).join('') + '…' : limpio
}

export function metaPredeterminada({ nombre = '', grupo = null, miembros = null, bot = '' }: { nombre?: string; grupo?: string | null; miembros?: number | null; bot?: string } = {}) {
  const sg = (n: number) => SANGRIA.repeat(n)
  const pack = [
    '📡 𝗕𝘆 𝗠𝗮𝗺𝗯𝗼 P𝗿𝗼𝘆𝗲𝗰.',
    `${sg(2)}⤷  🐋 𝗨𝘀𝗲𝗿:@${nombre}`
  ].join('\n')
  const autor = [
    '✨ IᑎᖴO ᘜᖇᑌᑭO ✨:',
    '',
    `⭈⚡ ᑎᥲmᥱ: ${grupo || 'Chat privado'}`,
    `${sg(3)}⤷ 🧸 ᑌsᥱrs: ${miembros ?? 2}`,
    `${sg(6)}⤷ 📌 ᗷ᥆𝗍 ᑭrіᥒᥴі⍴ᥲᥣ: ${bot || config.botNameShort}`,
    '',
    '❤マンボ ❤'
  ].join('\n')
  return { pack, autor }
}

// Datos del grupo con caché de 5 minutos (nombre y cantidad de miembros).
const cacheGrupos = new Map<string, { t: number; asunto: string; miembros: number }>()

async function infoGrupo(sock: any, grupo: string) {
  const guardado = cacheGrupos.get(grupo)
  if (guardado && Date.now() - guardado.t < 5 * 60 * 1000) return guardado
  const meta = await sock.groupMetadata(grupo)
  const info = { t: Date.now(), asunto: String(meta?.subject || ''), miembros: (meta?.participants || []).length }
  cacheGrupos.set(grupo, info)
  return info
}

export interface ContextoMeta { nombre: string; bot: string; grupo: string | null; miembros: number | null }

export async function contextoMeta({ sock, from, sender, msg, account }: { sock: any; from: string; sender: string; msg: any; account?: any }): Promise<ContextoMeta> {
  const contexto: ContextoMeta = {
    nombre: recortar(account?.profile?.name || msg?.pushName, 24) || claveMeta(sender),
    bot: recortar(config.botNameShort, 24),
    grupo: null,
    miembros: null
  }
  if (from.endsWith('@g.us')) {
    try {
      const info = await infoGrupo(sock, from)
      contexto.grupo = recortar(info.asunto, 28) || null
      contexto.miembros = info.miembros
    } catch {}
  }
  return contexto
}

// ───── WebP + EXIF ─────
function esWebp(buffer: Buffer) {
  return buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP'
}

function esWebpAnimado(buffer: Buffer) {
  if (!esWebp(buffer)) return false
  let o = 12
  while (o + 8 <= buffer.length) {
    const tipo = buffer.toString('ascii', o, o + 4)
    const tam = buffer.readUInt32LE(o + 4)
    if (tipo === 'VP8X' && buffer[o + 8] & 0x02) return true
    if (tipo === 'ANIM' || tipo === 'ANMF') return true
    o += 8 + tam + (tam % 2)
  }
  return false
}

export const esStickerAnimado = esWebpAnimado

function tipoDeMedia(buffer: Buffer) {
  if (buffer.length < 12) return 'imagen'
  if (esWebp(buffer)) return esWebpAnimado(buffer) ? 'webp-animado' : 'imagen'
  if (buffer.toString('ascii', 0, 4) === 'GIF8') return 'gif'
  const esMp4 = buffer.toString('ascii', 4, 8) === 'ftyp'
  const esWebm = buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3
  return esMp4 || esWebm ? 'video' : 'imagen'
}

function exifSticker(pack: string, autor: string) {
  const json = Buffer.from(
    JSON.stringify({
      'sticker-pack-id': crypto.randomBytes(16).toString('hex'),
      'sticker-pack-name': pack,
      'sticker-pack-publisher': autor,
      emojis: ['🌱']
    }),
    'utf8'
  )
  const cabecera = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00
  ])
  const exif = Buffer.concat([cabecera, json])
  exif.writeUInt32LE(json.length, 14)
  return exif
}

function chunk(tipo: string, datos: Buffer) {
  const cab = Buffer.alloc(8)
  cab.write(tipo, 0, 'ascii')
  cab.writeUInt32LE(datos.length, 4)
  return Buffer.concat([cab, datos, datos.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)])
}

function sinMetadatos(cuerpo: Buffer) {
  const partes: Buffer[] = []
  let o = 0
  while (o + 8 <= cuerpo.length) {
    const tipo = cuerpo.toString('ascii', o, o + 4)
    const tam = cuerpo.readUInt32LE(o + 4)
    const fin = Math.min(o + 8 + tam + (tam % 2), cuerpo.length)
    if (tipo !== 'EXIF' && tipo !== 'XMP ') partes.push(cuerpo.subarray(o, fin))
    o = fin
  }
  return Buffer.concat(partes)
}

function conExif(webp: Buffer, pack: string, autor: string) {
  if (!esWebp(webp)) {
    throw new Error('El resultado no es un WebP valido')
  }
  let cuerpo = sinMetadatos(webp.subarray(12))
  if (cuerpo.toString('ascii', 0, 4) === 'VP8X') {
    cuerpo[8] |= 0x08
    cuerpo[8] &= ~0x04
  } else {
    const vp8x = Buffer.alloc(10)
    vp8x[0] = 0x18
    vp8x.writeUIntLE(511, 4, 3)
    vp8x.writeUIntLE(511, 7, 3)
    cuerpo = Buffer.concat([chunk('VP8X', vp8x), cuerpo])
  }
  const todo = Buffer.concat([cuerpo, chunk('EXIF', exifSticker(pack, autor))])
  const cab = Buffer.alloc(12)
  cab.write('RIFF', 0, 'ascii')
  cab.writeUInt32LE(todo.length + 4, 4)
  cab.write('WEBP', 8, 'ascii')
  return Buffer.concat([cab, todo])
}

// ───── Conversión ─────
const NOMBRE_CANVAS = '@napi-rs/canvas'

export function correrFfmpeg(args: string[]): Promise<void> {
  return conLimite(
    () =>
      new Promise<void>((resolver, rechazar) => {
        execFile('ffmpeg', args, { timeout: 180000 }, (error, _salida, errores) => {
          if (!error) return resolver()
          if ((error as NodeJS.ErrnoException).code === 'ENOENT') return rechazar(new Error('ffmpeg no está instalado'))
          const detalle = String(errores || error.message).trim().split('\n').slice(-2).join(' ')
          rechazar(new Error(detalle))
        })
      })
  )
}

export async function conTemporal<T>(prefijo: string, fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), prefijo))
  try {
    return await fn(dir)
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

// Imagen → WebP 512x512 con @napi-rs/canvas (igual que Maxi). Si el paquete no está instalado, usa ffmpeg.
async function aWebp512(buffer: Buffer): Promise<Buffer> {
  let canvas: any = null
  try {
    canvas = await import(NOMBRE_CANVAS)
  } catch {}
  if (!canvas) return aWebp512ConFfmpeg(buffer)

  const img = await canvas.loadImage(buffer)
  const lienzo = canvas.createCanvas(512, 512)
  const ctx = lienzo.getContext('2d')
  const escala = Math.min(512 / img.width, 512 / img.height)
  const w = Math.max(1, Math.round(img.width * escala))
  const h = Math.max(1, Math.round(img.height * escala))
  ctx.drawImage(img, Math.round((512 - w) / 2), Math.round((512 - h) / 2), w, h)
  return Buffer.from(await lienzo.encode('webp', 80))
}

function aWebp512ConFfmpeg(buffer: Buffer): Promise<Buffer> {
  return conTemporal('sticker-img-', async dir => {
    const entrada = path.join(dir, 'entrada')
    const salida = path.join(dir, 'salida.webp')
    await fs.promises.writeFile(entrada, buffer)
    await correrFfmpeg([
      '-nostdin', '-y', '-v', 'error',
      '-i', entrada,
      '-frames:v', '1',
      '-vf', 'scale=512:512:force_original_aspect_ratio=decrease:flags=bicubic,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=black@0',
      '-c:v', 'libwebp', '-lossless', '0', '-q:v', '80',
      salida
    ])
    return fs.promises.readFile(salida)
  })
}

// Nunca se acorta el video para que quepa: se baja fps y calidad, la duración siempre es la completa.
const AJUSTES_ANIMADO = [
  { fps: 15, calidad: 60 },
  { fps: 12, calidad: 45 },
  { fps: 10, calidad: 35 },
  { fps: 8, calidad: 25 },
  { fps: 6, calidad: 18 },
  { fps: 5, calidad: 12 }
]
const ENCODERS_WEBP = ['libwebp_anim', 'libwebp']
let encoderWebp: string | null = null

function convertirAnimado(entrada: string, salida: string, ajuste: { fps: number; calidad: number }, encoder: string) {
  const filtro = [
    `fps=${ajuste.fps}`,
    'scale=512:512:force_original_aspect_ratio=decrease:flags=bicubic',
    'format=rgba',
    'pad=512:512:(ow-iw)/2:(oh-ih)/2:color=black@0'
  ].join(',')
  return correrFfmpeg([
    '-nostdin', '-y', '-v', 'error',
    '-t', String(MAX_SEGUNDOS_STICKER),
    '-i', entrada,
    '-vf', filtro,
    '-an',
    '-c:v', encoder,
    '-lossless', '0',
    '-q:v', String(ajuste.calidad),
    '-compression_level', '2',
    '-loop', '0',
    salida
  ])
}

function duracionVideo(archivo: string): Promise<number> {
  return new Promise(resolver => {
    execFile(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', archivo],
      { timeout: 20000 },
      (error, salida) => resolver(error ? 0 : Number.parseFloat(String(salida)) || 0)
    )
  })
}

async function aWebpAnimado(buffer: Buffer): Promise<Buffer> {
  return conTemporal('sticker-', async dir => {
    const entrada = path.join(dir, 'entrada')
    const salida = path.join(dir, 'salida.webp')
    await fs.promises.writeFile(entrada, buffer)

    let resultado: Buffer = Buffer.alloc(0)
    // Videos largos: se empieza con menos calidad para no codificar varias veces algo que no va a caber.
    const duracion = Math.min(await duracionVideo(entrada), MAX_SEGUNDOS_STICKER)
    const inicio = duracion <= 8 ? 0 : duracion <= 15 ? 1 : duracion <= 22 ? 2 : 3
    for (let i = inicio; i < AJUSTES_ANIMADO.length; i++) {
      const ajuste = AJUSTES_ANIMADO[i]
      let convertido = false
      let ultimoError: unknown = null
      for (const encoder of encoderWebp ? [encoderWebp] : ENCODERS_WEBP) {
        try {
          await convertirAnimado(entrada, salida, ajuste, encoder)
          encoderWebp = encoder
          convertido = true
          break
        } catch (e) {
          ultimoError = e
        }
      }
      if (!convertido) throw ultimoError

      resultado = await fs.promises.readFile(salida)
      if (resultado.length <= LIMITE_ANIMADO) break
      // Si quedó muy pesado, salta un escalón para no gastar tiempo en intentos que no van a alcanzar.
      if (resultado.length > LIMITE_ANIMADO * 2.2 && i + 2 < AJUSTES_ANIMADO.length) i++
    }

    if (resultado.length > LIMITE_MAXIMO) {
      throw new Error('El sticker animado pesa demasiado, prueba con uno más corto')
    }
    return resultado
  })
}

export async function crearStickerConMeta(buffer: Buffer, pack: string, autor: string): Promise<Buffer> {
  const tipo = tipoDeMedia(buffer)

  if (tipo === 'gif' || tipo === 'video') {
    return conExif(await aWebpAnimado(buffer), pack, autor)
  }
  if (tipo === 'webp-animado') {
    if (buffer.length > LIMITE_MAXIMO) throw new Error('El sticker animado pesa más de 1MB')
    return conExif(buffer, pack, autor)
  }
  return conExif(await aWebp512(buffer), pack, autor)
}

export async function crearSticker(buffer: Buffer, sender: string, contexto: Partial<ContextoMeta> = {}): Promise<Buffer> {
  const meta = await leerMeta(sender)
  const predeterminado = metaPredeterminada({ ...contexto, nombre: contexto.nombre || claveMeta(sender) })
  return crearStickerConMeta(buffer, meta?.pack || predeterminado.pack, meta?.author || predeterminado.autor)
}

export async function crearStickerConMetaFijo(buffer: Buffer): Promise<Buffer> {
  return crearStickerConMeta(buffer, META_PACK, META_AUTOR_FIJO)
}

// ───── Comando ─────
export default {
  name: 's',
  aliases: ['sticker'],
  description: 'Convierte una imagen, GIF, video, nota de video o previa de link en sticker (.saudio = con sonido)',
  usage: '',
  async run(ctx) {
    const { msg, sender, from, sock, reply, account } = ctx

    // .s cerrar / abrir / kick / lista / eliminar / ayuda... → stickers de acción (si no es ninguno, sigue el .s normal)
    const { subcomandoS } = await import('./acciones.js')
    if (await subcomandoS(ctx)) return

    // .s audio → sticker con audio (función beta de WhatsApp)
    const { esSubcomandoAudio, stickerConAudio } = await import('./saudio.js')
    if (esSubcomandoAudio(textoDelMensaje(msg))) {
      await stickerConAudio({ sock, from, sender, msg, reply, account })
      return
    }

    let media: MediaSticker | null = null
    try {
      media = await extraerMediaDeMensaje(msg, sender, sock)
    } catch (e: any) {
      if (e.message === ERROR_PREMIUM) {
        await reply({ text: MENSAJE_PREMIUM })
        return
      }
      log.warn('❌ Error descargando el archivo para sticker: ' + errMsg(e))
      await reply({ text: '❌ No se pudo descargar el archivo. Intenta enviarlo nuevamente.' })
      return
    }

    if (!media) {
      await reply({ text: '🖼️ Responde a una imagen, GIF, video, nota de video o previa de link con *.s* para convertirlo en sticker.' })
      return
    }

    if (media.segundos > MAX_SEGUNDOS_STICKER) {
      await reply({ text: `❌ El video dura ${media.segundos} segundos. Máximo ${MAX_SEGUNDOS_STICKER} segundos.` })
      return
    }

    try {
      const contexto = await contextoMeta({ sock, from, sender, msg, account })
      const stickerBuffer = await crearSticker(media.buffer, sender, contexto)
      await sock.sendMessage(from, { sticker: stickerBuffer, isAnimated: esStickerAnimado(stickerBuffer) }, { quoted: msg })
    } catch (e) {
      log.warn('❌ Error creando sticker: ' + errMsg(e))
      await reply({ text: '❌ No se pudo convertir ese archivo en sticker.' })
    }
  }
} satisfies Plugin
