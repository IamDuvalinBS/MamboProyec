// .spackprem — igual que .spack (misma búsqueda, mismo historial sin repetidos), pero el paquete va marcado como premium.
// Se manda SIEMPRE un paquete de stickers (nunca sueltos). Cada sticker del paquete lleva el campo premium (campo 7 de
// StickerPackMessage.Sticker; el Baileys de Fer ya lo codifica). Ajustes opcionales por variable de entorno, por si WhatsApp
// no reconoce el valor por defecto:  SPACKPREM_VALOR (1 por defecto) · SPACKPREM_ORIGEN (THIRD_PARTY | FIRST_PARTY | USER_CREATED).
// Nota: spack.ts no exporta el armado del paquete, por eso (para tocar solo este archivo) se copió aquí.
import crypto from 'node:crypto'
import { log, errMsg } from '../../core/logger.js'
import { card } from '../../core/style.js'
import { cargarBaileys, contextoMeta, crearSticker, descargarBuffer, esStickerAnimado, textoDelMensaje } from './s.js'
import { CANTIDAD_BASE, CANTIDAD_MAXIMA, FIRMA, MINIMO_PAQUETE, SIMULTANEOS, aTitulo, elegirStickers, type Seleccion } from './spack.js'
import { VALOR_PREMIUM } from './sprem.js'
import type { Plugin } from '../../core/types.js'

const VALOR = Number(process.env.SPACKPREM_VALOR) || VALOR_PREMIUM
const ORIGEN = String(process.env.SPACKPREM_ORIGEN || 'THIRD_PARTY').toUpperCase()
const EMOJIS_PAQUETE = ['😀', '😂', '😍', '🔥', '👍', '🎉', '😎', '🤩', '💯', '🥳']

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

// Misma marca que usa el makeStickerPack del Baileys de Fer (solo la entienden otros bots Baileys, WhatsApp la ignora)
const etiquetaBaileys = (premium: boolean) =>
  '\u2063BAILEYS_META:' + Buffer.from(JSON.stringify({ premium, description: '', accessibilityLabel: '' })).toString('base64url')

async function enviarPaquetePremium({ sock, from, msg, nombre, publisher, descripcion = '', stickers, valor = VALOR, origen = ORIGEN, etiqueta = false }: {
  sock: any; from: string; msg: any; nombre: string; publisher: string; descripcion?: string; stickers: Buffer[]
  valor?: number; origen?: string; etiqueta?: boolean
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
      accessibilityLabel: etiqueta ? etiquetaBaileys(valor > 0) : '',
      premium: valor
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
    stickerPackOrigin: lib.proto.Message.StickerPackMessage.StickerPackOrigin[origen] ?? lib.proto.Message.StickerPackMessage.StickerPackOrigin.THIRD_PARTY,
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
  // Si el proto de la librería no conoce el campo premium del paquete, se pierde al armar el mensaje: se avisa y se manda suelto.
  const conservado = armado.message?.stickerPackMessage?.stickers?.every((x: any) => Number(x?.premium) > 0)
  if (!conservado) throw new Error('la librería no conserva el campo premium en los paquetes')
  await sock.relayMessage(from, armado.message, { messageId: armado.key.id })
  log.info(`[spackprem] Paquete premium enviado (${stickers.length} stickers, premium=${valor}, origen ${origen}${etiqueta ? ', con etiqueta Baileys' : ''})`)
}


export default {
  name: 'spackprem',
  aliases: ['stickersprem', 'spremium'],
  description: 'Manda stickers premium según tu búsqueda',
  usage: '<búsqueda> [• cantidad] [v=1 o=third e=0]',
  async run(ctx) {
    const { from, sender, msg, sock, reply, account } = ctx
    // Pruebas sin redeploy: v=<número> (valor premium) · o=first|third|user (origen del paquete) · e=1 (etiqueta Baileys)
    const flags: Record<string, string> = {}
    const texto = textoDelMensaje(msg).replace(/(?:^|\s)([voe])=(\S+)/gi, (_, k, v) => { flags[k.toLowerCase()] = v; return '' })
    const [bruto, extra] = texto.split(/\s+/).slice(1).join(' ').split('•').map(p => p.trim())
    const query = bruto || ''
    const valor = flags.v !== undefined && Number.isFinite(Number(flags.v)) ? Number(flags.v) : VALOR
    const origen = ({ first: 'FIRST_PARTY', third: 'THIRD_PARTY', user: 'USER_CREATED' } as Record<string, string>)[(flags.o || '').toLowerCase()] ?? ORIGEN
    const etiqueta = flags.e === '1'
    const probando = Object.keys(flags).length > 0
    if (!query) {
      return reply(card({
        emoji: '💎',
        title: 'SPACK PREMIUM',
        story: 'Manda stickers premium de tu búsqueda.',
        lines: [`• *${ctx.usedPrefix}spackprem <búsqueda>*  (ejemplo: ${ctx.usedPrefix}spackprem Goku)`],
        tip: `Cantidad: *${ctx.usedPrefix}spackprem Goku • 15* (máx. ${CANTIDAD_MAXIMA}). Pruebas: *${ctx.usedPrefix}spackprem Goku v=2 o=first e=1*.`
      }))
    }

    const pedida = parseInt(extra, 10)
    const cantidad = Number.isFinite(pedida) ? Math.min(CANTIDAD_MAXIMA, Math.max(MINIMO_PAQUETE, pedida)) : CANTIDAD_BASE

    let seleccion: Seleccion
    try {
      seleccion = await elegirStickers(query, { cantidad, clave: from })
    } catch (e) {
      return reply('❌ No se pudo buscar stickers: ' + errMsg(e))
    }
    if (!seleccion.urls.length) return reply(`🔎 No encontré resultados para "${query}".`)

    const contexto = await contextoMeta({ sock, from, sender, msg, account })
    const stickers: Buffer[] = []
    const usadas: string[] = []
    for (let i = 0; i < seleccion.urls.length && stickers.length < cantidad; i += SIMULTANEOS) {
      const lote = await Promise.all(
        seleccion.urls.slice(i, i + SIMULTANEOS).map(async url => {
          try {
            return { url, sticker: await crearSticker(await descargarBuffer(url), sender, contexto) }
          } catch (e) {
            log.warn(`❌ Error preparando un sticker de .spackprem (${query}): ` + errMsg(e))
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
    if (!stickers.length) return reply(`❌ No se pudo preparar ningún sticker de "${query}".`)

    if (stickers.length < MINIMO_PAQUETE) return reply(`❌ Solo conseguí ${stickers.length} sticker(s) de "${query}"; hacen falta al menos ${MINIMO_PAQUETE} para el paquete.`)

    try {
      await enviarPaquetePremium({
        sock,
        from,
        msg,
        nombre: `${aTitulo(query)} ≛ ${FIRMA}`,
        publisher: FIRMA,
        descripcion: `Stickers premium de ${aTitulo(query)}` + (probando ? ` · v=${valor} o=${origen.split('_')[0].toLowerCase()}${etiqueta ? ' e=1' : ''}` : ''),
        stickers,
        valor,
        origen,
        etiqueta
      })
    } catch (e: any) {
      log.warn(`[spackprem] No se pudo mandar el paquete: ${e.stack || errMsg(e)}`)
      return reply('❌ No se pudo enviar el paquete premium: ' + errMsg(e))
    }
    await seleccion.marcarEnviados(usadas.slice(0, stickers.length))
  }
} satisfies Plugin
