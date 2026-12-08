// .reacsticker / .rs — guarda stickers para reaccionar a mensajes, individualmente o en ráfaga.
// Adaptado desde el otro bot (formato `execute`) al formato de plugins de Mambo sin cambiar la lógica.
import fs from 'node:fs'
import path from 'node:path'
import { config } from '../../core/config.js'
import { log, errMsg } from '../../core/logger.js'
import { cargarBaileys } from './s.js'
import type { Plugin } from '../../core/types.js'

const CACHE_DIR = path.resolve(process.cwd(), 'data', 'reacsticker_cache')
const DEFAULT_BOOM_COUNT = 15
const MAX_BOOM_LIMIT = 50
const BURST_DELAY_MS = 110

if (!fs.existsSync(CACHE_DIR)) fs.mkdirSync(CACHE_DIR, { recursive: true })

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

// Librería de WhatsApp (BufferJSON, jidNormalizedUser, areJidsSameUser); se carga al usar el comando.
let B: any = null

// (El original traía `[^a-z0--]`, que es un regex inválido en JS; aquí va el rango correcto.)
function sanitizeKey(name: string) {
  return name.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40)
}

function unwrapMessage(message: any): any {
  if (!message || typeof message !== 'object') return null
  const nested =
    message.ephemeralMessage?.message ||
    message.viewOnceMessage?.message ||
    message.viewOnceMessageV2?.message ||
    message.viewOnceMessageV2Extension?.message ||
    message.documentWithCaptionMessage?.message ||
    message.editedMessage?.message
  return nested ? unwrapMessage(nested) : message
}

function extractContextInfo(msg: any): any {
  const root = unwrapMessage(msg?.message)
  if (!root) return null
  const preferred = ['extendedTextMessage', 'imageMessage', 'videoMessage', 'stickerMessage', 'documentMessage', 'audioMessage']
  for (const key of preferred) {
    if (root[key]?.contextInfo?.stanzaId) return root[key].contextInfo
  }
  for (const key of Object.keys(root)) {
    if (key === 'messageContextInfo') continue
    const context = root[key]?.contextInfo
    if (context?.stanzaId) return context
  }
  return null
}

function cleanStickerPayload(sticker: any): any {
  const cloned = JSON.parse(JSON.stringify(sticker, B.BufferJSON.replacer), B.BufferJSON.reviver)
  delete cloned.contextInfo
  if (!cloned.url && typeof cloned.directPath === 'string' && cloned.directPath.startsWith('/')) {
    cloned.url = `https://mmg.whatsapp.net${cloned.directPath}`
  }
  return cloned
}

function saveSticker(name: string, sticker: any) {
  fs.writeFileSync(path.join(CACHE_DIR, `${name}.json`), JSON.stringify(sticker, B.BufferJSON.replacer), 'utf8')
}

function parseSticker(file: string): any {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'), B.BufferJSON.reviver)
    delete parsed.contextInfo
    if (!parsed.url && typeof parsed.directPath === 'string' && parsed.directPath.startsWith('/')) {
      parsed.url = `https://mmg.whatsapp.net${parsed.directPath}`
    }
    return parsed
  } catch {
    return null
  }
}

const sinJson = (file: string) => file.replace(/\.json$/i, '')

function loadSticker(query: string): { name: string; stickerMessage: any } | null {
  const clean = sanitizeKey(query)
  if (!clean) return null
  const exact = path.join(CACHE_DIR, `${clean}.json`)
  if (fs.existsSync(exact)) {
    const parsed = parseSticker(exact)
    if (parsed) return { name: clean, stickerMessage: parsed }
  }
  for (const file of fs.readdirSync(CACHE_DIR).filter(item => item.endsWith('.json'))) {
    const base = sinJson(file)
    if (base.includes(clean) || clean.includes(base)) {
      const parsed = parseSticker(path.join(CACHE_DIR, file))
      if (parsed) return { name: base, stickerMessage: parsed }
    }
  }
  return null
}

function loadAllStickers(): { name: string; stickerMessage: any }[] {
  return fs
    .readdirSync(CACHE_DIR)
    .filter(file => file.endsWith('.json'))
    .flatMap(file => {
      const stickerMessage = parseSticker(path.join(CACHE_DIR, file))
      return stickerMessage ? [{ name: sinJson(file), stickerMessage }] : []
    })
}

function getSha256Hex(sticker: any): string {
  const sha = sticker?.fileSha256
  if (Buffer.isBuffer(sha)) return sha.toString('hex')
  if (sha instanceof Uint8Array) return Buffer.from(sha).toString('hex')
  return ''
}

function findDuplicate(hash: string): string | null {
  if (!hash) return null
  for (const file of fs.readdirSync(CACHE_DIR).filter(item => item.endsWith('.json'))) {
    const parsed = parseSticker(path.join(CACHE_DIR, file))
    if (parsed && getSha256Hex(parsed) === hash) return sinJson(file)
  }
  return null
}

function buildParentKey(sock: any, from: string, msg: any, context: any): any {
  if (!context?.stanzaId) return msg.key
  const participant = context.participant ? B.jidNormalizedUser(String(context.participant)) : ''
  const botId = sock?.user?.id ? B.jidNormalizedUser(sock.user.id) : ''
  const botLid = sock?.user?.lid ? B.jidNormalizedUser(sock.user.lid) : ''
  const fromMe = Boolean(participant && ((botId && B.areJidsSameUser(participant, botId)) || (botLid && B.areJidsSameUser(participant, botLid))))
  const key: any = {
    remoteJid: from,
    fromMe,
    id: String(context.stanzaId)
  }
  if (from.endsWith('@g.us') && participant) key.participant = participant
  return key
}

async function sendAssociation(sock: any, from: string, parentKey: any, sticker: any) {
  if (typeof sock.relayMessage !== 'function') {
    throw new Error('La conexión de WhatsApp no permite enviar asociaciones de stickers.')
  }
  await sock.relayMessage(
    from,
    {
      messageContextInfo: {
        messageAssociation: {
          associationType: 11,
          parentMessageKey: parentKey
        }
      },
      stickerMessage: cleanStickerPayload(sticker)
    },
    {}
  )
}

function clampCount(value: string, fallback: number) {
  const parsed = Number.parseInt(value, 10)
  return Number.isFinite(parsed) ? Math.min(MAX_BOOM_LIMIT, Math.max(2, parsed)) : fallback
}

export default {
  name: 'reacsticker',
  aliases: ['rs', 'reacticker', 'reactsticker', 'rsticker'],
  description: 'Guarda stickers para reaccionar a mensajes, individualmente o en ráfaga.',
  usage: 'save <nombre> | <nombre> | boom <nombre> <cantidad> | boom2 <rondas> | list | del <nombre>',
  async run(ctx) {
    const { sock, msg } = ctx
    const args: string[] = ctx.args || []
    const prefix = config.prefix || '.'
    const from = msg.key?.remoteJid || ctx.from
    if (!from) return

    B = await cargarBaileys()

    const reply = async (text: string) => ctx.reply(text)
    const react = async (emoji: string) => {
      try {
        if (msg.key) await sock.sendMessage(from, { react: { text: emoji, key: msg.key } })
      } catch {}
    }

    const sub = String(args[0] || '').toLowerCase()
    const context = extractContextInfo(msg)
    const quotedRoot = unwrapMessage(context?.quotedMessage)
    const quotedSticker = quotedRoot?.stickerMessage

    try {
      if (sub === 'list' || sub === 'lista') {
        const names = loadAllStickers().map(item => item.name)
        if (!names.length) {
          return reply(
            `「📂」 STICKERS GUARDADOS\n\n` +
              `No tienes stickers guardados.\n\n` +
              `📌 Para guardar uno:\n` +
              `• Responde a un sticker con ${prefix}rs save <nombre>`
          )
        }
        return reply(
          `「🎯」 STICKERS DE REACCIÓN\n\n` +
            `📂 Stickers guardados: ${names.length}\n` +
            names.map((name, index) => `• ${index + 1}. ${name}`).join('\n') +
            `\n\n📌 Comandos:\n` +
            `• ${prefix}rs <nombre> — Reaccionar con un sticker\n` +
            `• ${prefix}rs boom <nombre> <cantidad> — Enviar ráfaga\n` +
            `• ${prefix}rs boom2 <rondas> — Usar todos los stickers\n` +
            `• ${prefix}rs del <nombre> — Eliminar sticker`
        )
      }

      if (['del', 'delete', 'rm', 'eliminar'].includes(sub)) {
        const name = sanitizeKey(args.slice(1).join(''))
        if (!name) {
          return reply(`「⚠️」 NOMBRE REQUERIDO\n\n` + `Indica el nombre del sticker.\n\n` + `📌 Ejemplo:\n` + `• ${prefix}rs del gatoxd`)
        }
        const file = path.join(CACHE_DIR, `${name}.json`)
        if (!fs.existsSync(file)) {
          return reply(`「❌」 STICKER NO ENCONTRADO\n\n` + `No existe el sticker: ${name}`)
        }
        fs.unlinkSync(file)
        await react('🗑️')
        return reply(`「🗑️」 STICKER ELIMINADO\n\n` + `📂 Sticker: ${name}\n` + `✅ Se eliminó correctamente.`)
      }

      if (sub === 'save' || sub === 'guardar') {
        const name = sanitizeKey(args.slice(1).join(''))
        if (!name) {
          return reply(
            `「⚠️」 NOMBRE REQUERIDO\n\n` + `Escribe el nombre para guardar el sticker.\n\n` + `📌 Ejemplo:\n` + `• ${prefix}rs save gatoxd`
          )
        }
        if (!quotedSticker) {
          return reply(
            `「⚠️」 STICKER NO DETECTADO\n\n` +
              `Responde directamente a un sticker para guardarlo.\n\n` +
              `📌 Ejemplo:\n` +
              `• ${prefix}rs save ${name}`
          )
        }
        const payload = cleanStickerPayload(quotedSticker)
        if (!payload.mediaKey || (!payload.directPath && !payload.url)) {
          return reply(`「❌」 NO SE PUDO GUARDAR\n\n` + `El sticker no contiene los metadatos necesarios.`)
        }
        const duplicate = findDuplicate(getSha256Hex(payload))
        saveSticker(name, payload)
        await react('💾')
        return reply(
          duplicate && duplicate !== name
            ? `「💾」 STICKER GUARDADO\n\n` + `📂 Nombre: ${name}\n` + `⚠️ El mismo sticker también existe como: ${duplicate}`
            : `「💾」 STICKER GUARDADO\n\n` +
                `📂 Nombre: ${name}\n` +
                `✅ Ya puedes usarlo para reaccionar.\n\n` +
                `📌 Comando:\n` +
                `• ${prefix}rs ${name}`
        )
      }

      if (sub === 'boom' || sub === 'boom2') {
        if (!context?.stanzaId) {
          return reply(
            `「⚠️」 MENSAJE REQUERIDO\n\n` +
              `Responde al mensaje al que quieres enviar las reacciones.\n\n` +
              `📌 Comando:\n` +
              `• ${prefix}rs ${sub}`
          )
        }
        const parentKey = buildParentKey(sock, from, msg, context)
        const saved = loadAllStickers()
        let stickers: any[] = []
        let count = DEFAULT_BOOM_COUNT

        if (sub === 'boom') {
          const nameArg = String(args[1] || '').trim()
          if (/^\d+/.test(nameArg)) {
            count = clampCount(nameArg, DEFAULT_BOOM_COUNT)
          } else if (nameArg) {
            const found = loadSticker(nameArg)
            if (!found) {
              return reply(
                `「❌」 STICKER NO ENCONTRADO\n\n` + `No se encontró: ${sanitizeKey(nameArg)}\n\n` + `📌 Usa ${prefix}rs list para ver los guardados.`
              )
            }
            stickers = [found.stickerMessage]
            count = clampCount(String(args[2] || DEFAULT_BOOM_COUNT), DEFAULT_BOOM_COUNT)
          } else if (quotedSticker) {
            stickers = [cleanStickerPayload(quotedSticker)]
          } else if (saved.length) {
            stickers = [saved[0].stickerMessage]
          } else {
            return reply(`「📂」 SIN STICKERS GUARDADOS\n\n` + `Guarda primero un sticker.\n\n` + `📌 Comando:\n` + `• ${prefix}rs save <nombre>`)
          }
          // Corrección: en el original, "boom <número>" sin nombre dejaba la lista vacía y fallaba; ahora usa el sticker citado o el primero guardado.
          if (!stickers.length) {
            if (quotedSticker) stickers = [cleanStickerPayload(quotedSticker)]
            else if (saved.length) stickers = [saved[0].stickerMessage]
            else {
              return reply(`「📂」 SIN STICKERS GUARDADOS\n\n` + `Guarda primero un sticker.\n\n` + `📌 Comando:\n` + `• ${prefix}rs save <nombre>`)
            }
          }
        } else {
          if (!saved.length) {
            return reply(`「📂」 SIN STICKERS GUARDADOS\n\n` + `No hay stickers para enviar.\n\n` + `📌 Comando:\n` + `• ${prefix}rs save <nombre>`)
          }
          const roundsRaw = Number.parseInt(String(args[1] || '1'), 10)
          const rounds = Number.isFinite(roundsRaw) && roundsRaw > 0 ? Math.min(MAX_BOOM_LIMIT, roundsRaw) : 1
          stickers = saved.map(item => item.stickerMessage)
          count = Math.min(MAX_BOOM_LIMIT, stickers.length * rounds)
        }

        await react('💥')
        for (let index = 0; index < count; index++) {
          await sendAssociation(sock, from, parentKey, stickers[index % stickers.length])
          if (index + 1 < count) await sleep(BURST_DELAY_MS)
        }
        await react('✅')
        return
      }

      const requested = sanitizeKey(args.join(''))
      if (requested) {
        const found = loadSticker(requested)
        if (!found) {
          return reply(`「❌」 STICKER NO ENCONTRADO\n\n` + `No se encontró: ${requested}\n\n` + `📌 Usa ${prefix}rs list para ver los stickers guardados.`)
        }
        const parentKey = buildParentKey(sock, from, msg, context)
        await sendAssociation(sock, from, parentKey, found.stickerMessage)
        await react('✅')
        return
      }

      if (quotedSticker) {
        const parentKey = buildParentKey(sock, from, msg, context)
        await sendAssociation(sock, from, parentKey, cleanStickerPayload(quotedSticker))
        await react('✅')
        return
      }

      return reply(
        `「🎯」 REACSTICKER\n\n` +
          `📌 Comandos:\n` +
          `• ${prefix}rs save <nombre> — Guardar sticker\n` +
          `• ${prefix}rs <nombre> — Reaccionar con un sticker\n` +
          `• ${prefix}rs boom <nombre> <cantidad> — Enviar ráfaga\n` +
          `• ${prefix}rs boom2 <rondas> — Usar todos los stickers\n` +
          `• ${prefix}rs list — Ver stickers guardados\n` +
          `• ${prefix}rs del <nombre> — Eliminar sticker`
      )
    } catch (error: any) {
      await react('❌')
      log.warn(`[reacsticker] Error: ${errMsg(error)}`)
      return reply(`「❌」 ERROR EN REACSTICKER\n\n` + `📌 Detalle: ${error?.message || String(error)}`)
    }
  }
} satisfies Plugin
