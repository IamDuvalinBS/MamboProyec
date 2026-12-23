// .spack / .stickers — manda un paquete de stickers según tu búsqueda.
// Portado desde MaxiProyec (spack.js + sticker-busqueda.js + enviarPaqueteStickers de sticker.js).
//
// CORRECCIÓN DEL REPETIDO: antes, al buscar dos veces lo mismo ("Gato") podía llegar el mismo contenido porque
//  • solo se recordaba el PAQUETE elegido, no los stickers que de verdad se mandaron (el relleno de otros
//    paquetes no se anotaba),
//  • con Tenor, si quedaban menos stickers nuevos que la cantidad pedida, se borraba TODO el historial y
//    volvía a mandar los mismos,
//  • el historial vivía solo en memoria: si el bot se reiniciaba (Render) se olvidaba todo.
// Ahora se anotan los stickers que realmente se enviaron (por chat + búsqueda), el historial se guarda en Mongo
// (colección `spack_historial`) y solo se reinicia cuando ya no quedan suficientes stickers sin mandar.
import crypto from 'node:crypto'
import { col } from '../../core/database.js'
import { log, errMsg } from '../../core/logger.js'
import { cargarBaileys, contextoMeta, crearSticker, descargarBuffer, esStickerAnimado, textoDelMensaje } from './s.js'
import type { Plugin } from '../../core/types.js'

export const FIRMA = 'ByDuvalinBS'
export const MINIMO_PAQUETE = 3
export const SIMULTANEOS = 3
export const CANTIDAD_BASE = 10
export const CANTIDAD_MAXIMA = 20
const EMOJIS_PAQUETE = ['😀', '😂', '😍', '🔥', '👍', '🎉', '😎', '🤩', '💯', '🥳']

// ───── Búsqueda ─────
const UA_WEB = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36'
const UA_APP = 'androidapp.stickerly/1.17.0 (Redmi 7A; U; Android 29; in-ID; id;)'
const API_STICKERLY = 'https://api.sticker.ly/v4/stickerPack/smartSearch'
const VIDA_HISTORIAL = 3 * 24 * 60 * 60 * 1000
const MAX_HISTORIAL = 400
const MAX_URLS_GUARDADAS = 600
const EXTRA_RESPALDO = 4

interface Paquete { id: string; nombre: string; autor: string; animado: boolean; stickers: string[] }
interface Registro { hora: number; paquetes: Set<string>; urls: Set<string> }
export interface Seleccion {
  urls: string[]
  fuente: string
  titulo: string
  autor: string
  /** Anota los stickers que SÍ se enviaron para no repetirlos en la próxima búsqueda. */
  marcarEnviados: (urls: string[]) => Promise<void>
}

const historial = new Map<string, Registro>()

const mezclar = <T>(lista: T[]): T[] => {
  const copia = [...lista]
  for (let i = copia.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copia[i], copia[j]] = [copia[j], copia[i]]
  }
  return copia
}

async function registroDe(clave: string): Promise<Registro> {
  const ahora = Date.now()
  let registro = historial.get(clave)
  if (!registro) {
    try {
      const doc = await col('spack_historial').findOne({ _id: clave as any })
      if (doc && ahora - Number(doc.hora) <= VIDA_HISTORIAL) {
        registro = { hora: Number(doc.hora), paquetes: new Set<string>(doc.paquetes || []), urls: new Set<string>(doc.urls || []) }
      }
    } catch (e) {
      log.warn(`spack: no pude leer el historial (${errMsg(e)})`)
    }
  }
  if (!registro || ahora - registro.hora > VIDA_HISTORIAL) {
    registro = { hora: ahora, paquetes: new Set(), urls: new Set() }
  }
  registro.hora = ahora
  historial.delete(clave)
  historial.set(clave, registro)
  if (historial.size > MAX_HISTORIAL) historial.delete(historial.keys().next().value as string)
  return registro
}

async function guardarRegistro(clave: string, registro: Registro) {
  try {
    await col('spack_historial').updateOne(
      { _id: clave as any },
      { $set: { hora: Date.now(), paquetes: [...registro.paquetes].slice(-100), urls: [...registro.urls].slice(-MAX_URLS_GUARDADAS) } },
      { upsert: true }
    )
  } catch (e) {
    log.warn(`spack: no pude guardar el historial (${errMsg(e)})`)
  }
}

const unirUrl = (prefijo: string, archivo: string) => (prefijo.endsWith('/') ? prefijo + archivo : prefijo + '/' + archivo)

function normalizarPaquete(pack: any): Paquete | null {
  const prefijo = typeof pack?.resourceUrlPrefix === 'string' ? pack.resourceUrlPrefix : ''
  const archivos: string[] = Array.isArray(pack?.resourceFiles) ? pack.resourceFiles.filter((f: unknown) => typeof f === 'string') : []
  if (!prefijo || !archivos.length) return null
  return {
    id: String(pack.packId || prefijo),
    nombre: String(pack.name || ''),
    autor: String(pack.authorName || ''),
    animado: Boolean(pack.isAnimated),
    stickers: archivos.map(a => unirUrl(prefijo, a))
  }
}

async function buscarPaquetesStickerly(query: string): Promise<Paquete[]> {
  const pedir = async (extender: boolean): Promise<any[]> => {
    const res = await fetch(API_STICKERLY, {
      method: 'POST',
      headers: { 'user-agent': UA_APP, 'content-type': 'application/json' },
      body: JSON.stringify({
        keyword: query,
        enabledKeywordSearch: true,
        filter: {
          extendSearchResult: extender,
          sortBy: 'RECOMMENDED',
          languages: ['ALL'],
          minStickerCount: 5,
          searchBy: 'ALL',
          stickerType: 'ALL'
        }
      }),
      signal: AbortSignal.timeout(15000)
    })
    if (!res.ok) throw new Error(`Sticker.ly respondió HTTP ${res.status}`)
    const datos: any = await res.json()
    return datos?.result?.stickerPacks || []
  }

  const respuestas = await Promise.allSettled([pedir(false), pedir(true)])
  const exitosas = respuestas.filter((r): r is PromiseFulfilledResult<any[]> => r.status === 'fulfilled')
  if (!exitosas.length) throw (respuestas[0] as PromiseRejectedResult).reason

  const unicos = new Map<string, Paquete>()
  for (const { value } of exitosas) {
    for (const crudo of value) {
      const pack = normalizarPaquete(crudo)
      if (pack && pack.stickers.length >= 3 && !unicos.has(pack.id)) unicos.set(pack.id, pack)
    }
  }
  return [...unicos.values()]
}

async function buscarTenor(query: string, limite = 60): Promise<string[]> {
  const slug = encodeURIComponent(String(query).trim().toLowerCase().replace(/\s+/g, '-'))
  const res = await fetch(`https://tenor.com/search/${slug}-stickers`, {
    headers: { 'user-agent': UA_WEB, 'accept-language': 'es,en;q=0.8' },
    signal: AbortSignal.timeout(15000)
  })
  if (!res.ok) throw new Error(`Tenor respondió HTTP ${res.status}`)
  const html = (await res.text()).replace(/\\u002F/g, '/').replace(/\\\//g, '/')

  const vistos = new Set<string>()
  for (const m of html.matchAll(/https:\/\/media\.tenor\.com\/[^"'\s\\<>)]+?\.(?:gif|webp)/g)) {
    if (/\/(?:tinygif|nanogif|mini|preview)/i.test(m[0])) continue
    vistos.add(m[0])
    if (vistos.size >= limite) break
  }
  return [...vistos]
}

function desdePaquetes(paquetes: Paquete[], cantidad: number, registro: Registro): Omit<Seleccion, 'marcarEnviados'> & { paqueteId: string } {
  const total = cantidad + EXTRA_RESPALDO

  const armar = () => {
    const sinUsar = paquetes.filter(p => !registro.paquetes.has(p.id))
    const grandes = sinUsar.filter(p => p.stickers.length >= cantidad)
    const elegido = mezclar(grandes.length ? grandes : sinUsar.length ? sinUsar : paquetes)[0]
    // Orden: el paquete elegido, luego los demás paquetes sin usar y al final los ya usados.
    const orden = [
      ...mezclar(elegido.stickers),
      ...mezclar(sinUsar.filter(p => p.id !== elegido.id).flatMap(p => p.stickers)),
      ...mezclar(paquetes.filter(p => p.id !== elegido.id && registro.paquetes.has(p.id)).flatMap(p => p.stickers))
    ]
    const libres = [...new Set(orden)].filter(u => !registro.urls.has(u))
    return { elegido, libres }
  }

  let { elegido, libres } = armar()
  if (libres.length < cantidad) {
    // Ya casi no queda nada sin mandar de esta búsqueda: ahora sí se reinicia el historial.
    registro.paquetes.clear()
    registro.urls.clear()
    ;({ elegido, libres } = armar())
  }
  return { urls: libres.slice(0, total), fuente: 'Sticker.ly', titulo: elegido.nombre, autor: elegido.autor, paqueteId: elegido.id }
}

function desdeTenor(urlsTenor: string[], cantidad: number, registro: Registro) {
  let nuevas = urlsTenor.filter(u => !registro.urls.has(u))
  if (nuevas.length < Math.min(cantidad, urlsTenor.length)) {
    registro.urls.clear()
    nuevas = urlsTenor
  }
  return { urls: mezclar(nuevas).slice(0, cantidad + EXTRA_RESPALDO), fuente: 'Tenor', titulo: '', autor: '' }
}

export async function elegirStickers(query: string, { cantidad = 10, clave = '' } = {}): Promise<Seleccion> {
  const claveRegistro = `${clave}|${String(query).trim().toLowerCase()}`
  const registro = await registroDe(claveRegistro)
  const errores: string[] = []

  const armar = (base: { urls: string[]; fuente: string; titulo: string; autor: string; paqueteId?: string }): Seleccion => ({
    urls: base.urls,
    fuente: base.fuente,
    titulo: base.titulo,
    autor: base.autor,
    marcarEnviados: async enviados => {
      for (const u of enviados) registro.urls.add(u)
      if (base.paqueteId) registro.paquetes.add(base.paqueteId)
      await guardarRegistro(claveRegistro, registro)
    }
  })

  try {
    const paquetes = await buscarPaquetesStickerly(query)
    if (paquetes.length) return armar(desdePaquetes(paquetes, cantidad, registro))
  } catch (e) {
    errores.push(errMsg(e))
  }

  try {
    const urls = await buscarTenor(query)
    if (urls.length) return armar(desdeTenor(urls, cantidad, registro))
  } catch (e) {
    errores.push(errMsg(e))
  }

  if (errores.length) throw new Error(errores.join(' | '))
  return armar({ urls: [], fuente: '', titulo: '', autor: '' })
}

// ───── Paquete de stickers de WhatsApp ─────
const TABLA_CRC = (() => {
  const tabla = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    tabla[n] = c >>> 0
  }
  return tabla
})()

function crc32(datos: Buffer) {
  let c = 0xffffffff
  for (let i = 0; i < datos.length; i++) c = TABLA_CRC[(c ^ datos[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function crearZip(entradas: { nombre: string; datos: Buffer }[]) {
  const locales: Buffer[] = []
  const centrales: Buffer[] = []
  let desplazamiento = 0

  for (const { nombre, datos } of entradas) {
    const nombreBuf = Buffer.from(nombre, 'utf8')
    const crc = crc32(datos)

    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6)
    local.writeUInt16LE(0, 8)
    local.writeUInt16LE(0, 10)
    local.writeUInt16LE(0x21, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(datos.length, 18)
    local.writeUInt32LE(datos.length, 22)
    local.writeUInt16LE(nombreBuf.length, 26)
    local.writeUInt16LE(0, 28)
    locales.push(local, nombreBuf, datos)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x0800, 8)
    central.writeUInt16LE(0, 10)
    central.writeUInt16LE(0, 12)
    central.writeUInt16LE(0x21, 14)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(datos.length, 20)
    central.writeUInt32LE(datos.length, 24)
    central.writeUInt16LE(nombreBuf.length, 28)
    central.writeUInt16LE(0, 30)
    central.writeUInt16LE(0, 32)
    central.writeUInt16LE(0, 34)
    central.writeUInt16LE(0, 36)
    central.writeUInt32LE(0, 38)
    central.writeUInt32LE(desplazamiento, 42)
    centrales.push(central, nombreBuf)

    desplazamiento += 30 + nombreBuf.length + datos.length
  }

  const directorio = Buffer.concat(centrales)
  const fin = Buffer.alloc(22)
  fin.writeUInt32LE(0x06054b50, 0)
  fin.writeUInt16LE(0, 4)
  fin.writeUInt16LE(0, 6)
  fin.writeUInt16LE(entradas.length, 8)
  fin.writeUInt16LE(entradas.length, 10)
  fin.writeUInt32LE(directorio.length, 12)
  fin.writeUInt32LE(desplazamiento, 16)
  fin.writeUInt16LE(0, 20)
  return Buffer.concat([...locales, directorio, fin])
}

async function miniaturaPaquete(stickers: Buffer[]): Promise<Buffer> {
  const canvas: any = await import('@napi-rs/canvas' as string)
  const lienzo = canvas.createCanvas(252, 252)
  const ctx = lienzo.getContext('2d')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, 252, 252)

  const celda = 120
  const hueco = 4
  const muestra = stickers.slice(0, 4)
  for (let i = 0; i < muestra.length; i++) {
    const img = await canvas.loadImage(muestra[i])
    const x = hueco + (i % 2) * (celda + hueco)
    const y = hueco + Math.floor(i / 2) * (celda + hueco)
    const escala = Math.min(celda / img.width, celda / img.height)
    const w = img.width * escala
    const h = img.height * escala
    ctx.drawImage(img, x + (celda - w) / 2, y + (celda - h) / 2, w, h)
  }
  return Buffer.from(await lienzo.encode('jpeg', 85))
}

export async function enviarPaqueteStickers({ sock, from, msg, nombre, publisher, descripcion = '', stickers }: {
  sock: any; from: string; msg: any; nombre: string; publisher: string; descripcion?: string; stickers: Buffer[]
}) {
  const lib = await cargarBaileys()
  const faltan = ['encryptedStream', 'generateWAMessageFromContent', 'generateMessageIDV2'].filter(n => typeof lib?.[n] !== 'function')
  if (faltan.length || !lib.proto?.Message?.StickerPackMessage) {
    throw new Error('La librería instalada no soporta paquetes de stickers')
  }
  if (typeof sock.waUploadToServer !== 'function') {
    throw new Error('El socket no puede subir archivos')
  }

  const idPaquete = lib.generateMessageIDV2()
  const entradas: { nombre: string; datos: Buffer }[] = []
  const nombresUsados = new Set<string>()
  const lista = stickers.map((datos, i) => {
    const hash = crypto.createHash('sha256').update(datos).digest('base64').replace(/\//g, '-')
    const fileName = `${hash}.webp`
    if (!nombresUsados.has(fileName)) {
      nombresUsados.add(fileName)
      entradas.push({ nombre: fileName, datos })
    }
    return {
      fileName,
      mimetype: 'image/webp',
      isAnimated: esStickerAnimado(datos),
      emojis: [EMOJIS_PAQUETE[i % EMOJIS_PAQUETE.length]],
      accessibilityLabel: ''
    }
  })

  const icono = `${idPaquete}.webp`
  entradas.push({ nombre: icono, datos: stickers[0] })
  const zip = crearZip(entradas)

  const subida = await lib.encryptedStream(zip, 'sticker-pack', {})
  const resultado = await sock.waUploadToServer(subida.encWriteStream, {
    fileEncSha256B64: subida.fileEncSha256.toString('base64'),
    mediaType: 'sticker-pack',
    timeoutMs: 120000
  })
  if (!resultado?.directPath) throw new Error('WhatsApp no devolvió la ruta del paquete')

  const paquete: any = {
    name: nombre,
    publisher,
    stickerPackId: idPaquete,
    packDescription: descripcion,
    stickerPackOrigin: lib.proto.Message.StickerPackMessage.StickerPackOrigin.THIRD_PARTY,
    stickerPackSize: zip.length,
    stickers: lista,
    fileSha256: subida.fileSha256,
    fileEncSha256: subida.fileEncSha256,
    mediaKey: subida.mediaKey,
    directPath: resultado.directPath,
    fileLength: subida.fileLength,
    mediaKeyTimestamp: Math.floor(Date.now() / 1000),
    trayIconFileName: icono
  }

  try {
    const miniatura = await miniaturaPaquete(stickers)
    const subidaMini = await lib.encryptedStream(miniatura, 'thumbnail-sticker-pack', { mediaKey: subida.mediaKey })
    if (Buffer.compare(Buffer.from(subidaMini.mediaKey), Buffer.from(subida.mediaKey)) !== 0) {
      throw new Error('la librería no reutilizó la clave del paquete')
    }
    const resultadoMini = await sock.waUploadToServer(subidaMini.encWriteStream, {
      fileEncSha256B64: subidaMini.fileEncSha256.toString('base64'),
      mediaType: 'thumbnail-sticker-pack',
      timeoutMs: 60000
    })
    if (!resultadoMini?.directPath) throw new Error('sin ruta de miniatura')
    Object.assign(paquete, {
      thumbnailDirectPath: resultadoMini.directPath,
      thumbnailSha256: subidaMini.fileSha256,
      thumbnailEncSha256: subidaMini.fileEncSha256,
      thumbnailHeight: 252,
      thumbnailWidth: 252,
      imageDataHash: crypto.createHash('sha256').update(miniatura).digest('base64')
    })
  } catch (e) {
    log.warn('[spack] El paquete se manda sin miniatura: ' + errMsg(e))
  }

  const armado = lib.generateWAMessageFromContent(from, { stickerPackMessage: paquete }, { userJid: sock.user?.id || sock.user?.jid, quoted: msg })
  await sock.relayMessage(from, armado.message, { messageId: armado.key.id })
}

// ───── Comando ─────
export const aTitulo = (texto: string) =>
  texto
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 30)
    .split(' ')
    .map(p => p.charAt(0).toUpperCase() + p.slice(1))
    .join(' ')

export const delayAleatorio = (min: number, max: number) => new Promise(r => setTimeout(r, min + Math.random() * (max - min)))

export default {
  name: 'spack',
  aliases: ['stickers'],
  description: 'Manda un paquete de stickers según tu búsqueda',
  usage: '<búsqueda> [• cantidad]',
  async run(ctx) {
    const { from, sender, msg, sock, reply, account } = ctx
    const cleanText = textoDelMensaje(msg)
    const [bruto, extra] = cleanText.split(/\s+/).slice(1).join(' ').split('•').map(p => p.trim())
    const query = bruto || ''
    if (!query) {
      await reply({ text: '✏️ Usa: *.spack <búsqueda>* (ejemplo: .spack Goku)\nPuedes indicar la cantidad así: *.spack Goku • 15*' })
      return
    }

    const pedida = parseInt(extra, 10)
    const cantidad = Number.isFinite(pedida) ? Math.min(CANTIDAD_MAXIMA, Math.max(MINIMO_PAQUETE, pedida)) : CANTIDAD_BASE

    let seleccion: Seleccion
    try {
      seleccion = await elegirStickers(query, { cantidad, clave: from })
    } catch (e) {
      await reply({ text: '❌ No se pudo buscar stickers: ' + errMsg(e) })
      return
    }

    if (!seleccion.urls.length) {
      await reply({ text: `🔎 No encontré resultados para "${query}".` })
      return
    }

    const contexto = await contextoMeta({ sock, from, sender, msg, account })
    const stickers: Buffer[] = []
    const usadas: string[] = []
    for (let i = 0; i < seleccion.urls.length && stickers.length < cantidad; i += SIMULTANEOS) {
      const lote = await Promise.all(
        seleccion.urls.slice(i, i + SIMULTANEOS).map(async url => {
          try {
            return { url, sticker: await crearSticker(await descargarBuffer(url), sender, contexto) }
          } catch (e) {
            log.warn(`❌ Error preparando un sticker de .spack (${query}): ` + errMsg(e))
            return null
          }
        })
      )
      for (const item of lote) {
        if (!item || stickers.length >= cantidad) continue
        stickers.push(item.sticker)
        usadas.push(item.url)
      }
    }

    if (!stickers.length) {
      await reply({ text: `❌ No se pudo preparar ningún sticker de "${query}".` })
      return
    }

    // Se anotan SOLO los stickers que se van a mandar, para que la próxima búsqueda igual traiga otros.
    await seleccion.marcarEnviados(usadas)

    if (stickers.length >= MINIMO_PAQUETE) {
      try {
        await enviarPaqueteStickers({
          sock,
          from,
          msg,
          nombre: `${aTitulo(query)} ≛ ${FIRMA}`,
          publisher: FIRMA,
          descripcion: `Stickers de ${aTitulo(query)}`,
          stickers
        })
        return
      } catch (e: any) {
        log.warn(`[spack] No se pudo mandar como paquete, se mandan sueltos: ${e.stack || errMsg(e)}`)
      }
    }

    for (const sticker of stickers) {
      try {
        await sock.sendMessage(from, { sticker })
        await delayAleatorio(500, 1200)
      } catch (e) {
        log.warn(`❌ Error mandando un sticker de .spack (${query}): ` + errMsg(e))
      }
    }
  }
} satisfies Plugin
