// .reacsticker / .rs — guarda stickers para reaccionar a mensajes, individualmente o en ráfaga.
// Adaptado desde el otro bot (formato `execute`) al formato de plugins de Mambo sin cambiar la lógica.
import fs from 'node:fs'
import path from 'node:path'
import { config } from '../../core/config.js'
import { log, errMsg } from '../../core/logger.js'
import { card } from '../../core/style.js'
import { cargarBaileys } from './s.js'
import type { Plugin } from '../../core/types.js'

const CACHE_DIR = path.resolve(process.cwd(), 'data', 'reacsticker_cache')
const DEFAULT_BOOM_COUNT = 15
const MAX_BOOM_LIMIT = 50
const BURST_DELAY_MS = 110

if (!fs.existsSync(CACHE_DIR)) fs.mkdirSync(CACHE_DIR, { recursive: true })

// Estilo principal del bot: las tarjetas de core/style.ts (⧼emoji⧽ ```##``` *TÍTULO*, relato y tips en cita).
const tarjeta = ({ emoji, titulo, relato, lineas, tip }: { emoji: string; titulo: string; relato?: string; lineas?: string[]; tip?: string | string[] }) =>
  card({ emoji, title: titulo, story: relato, lines: lineas, tip })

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

    const ayudaComandos = [
      `• *${prefix}rs save <nombre>* — Guardar sticker`,
      `• *${prefix}rs <nombre>* — Reaccionar con un sticker`,
      `• *${prefix}rs boom <nombre> <cantidad>* — Enviar ráfaga`,
      `• *${prefix}rs boom2 <rondas>* — Usar todos los stickers`,
      `• *${prefix}rs list* — Ver stickers guardados`,
      `• *${prefix}rs del <nombre>* — Eliminar sticker`
    ]

    try {
      if (sub === 'list' || sub === 'lista') {
        const names = loadAllStickers().map(item => item.name)
        if (!names.length) {
          return reply(
            tarjeta({
              emoji: '📂',
              titulo: 'STICKERS GUARDADOS',
              relato: 'No tienes stickers guardados.',
              tip: `Para guardar uno responde a un sticker con *${prefix}rs save <nombre>*.`
            })
          )
        }
        return reply(
          tarjeta({
            emoji: '🎯',
            titulo: 'STICKERS DE REACCIÓN',
            relato: `Stickers guardados: ${names.length}`,
            lineas: names.map((name, index) => `• ${index + 1}. ${name}`),
            tip: [
              `*${prefix}rs <nombre>* — Reaccionar con un sticker`,
              `*${prefix}rs boom <nombre> <cantidad>* — Enviar ráfaga`,
              `*${prefix}rs boom2 <rondas>* — Usar todos los stickers`,
              `*${prefix}rs del <nombre>* — Eliminar sticker`
            ]
          })
        )
      }

      if (['del', 'delete', 'rm', 'eliminar'].includes(sub)) {
        const name = sanitizeKey(args.slice(1).join(''))
        if (!name) {
          return reply(tarjeta({ emoji: '⚠️', titulo: 'NOMBRE REQUERIDO', relato: 'Indica el nombre del sticker.', tip: `Ejemplo: *${prefix}rs del gatoxd*` }))
        }
        const file = path.join(CACHE_DIR, `${name}.json`)
        if (!fs.existsSync(file)) {
          return reply(tarjeta({ emoji: '❌', titulo: 'STICKER NO ENCONTRADO', relato: `No existe el sticker: ${name}` }))
        }
        fs.unlinkSync(file)
        await react('🗑️')
        return reply(tarjeta({ emoji: '🗑️', titulo: 'STICKER ELIMINADO', lineas: [`• *Sticker:* ${name}`], tip: 'Se eliminó correctamente.' }))
      }

      if (sub === 'save' || sub === 'guardar') {
        const name = sanitizeKey(args.slice(1).join(''))
        if (!name) {
          return reply(
            tarjeta({ emoji: '⚠️', titulo: 'NOMBRE REQUERIDO', relato: 'Escribe el nombre para guardar el sticker.', tip: `Ejemplo: *${prefix}rs save gatoxd*` })
          )
        }
        if (!quotedSticker) {
          return reply(
            tarjeta({
              emoji: '⚠️',
              titulo: 'STICKER NO DETECTADO',
              relato: 'Responde directamente a un sticker para guardarlo.',
              tip: `Ejemplo: *${prefix}rs save ${name}*`
            })
          )
        }
        const payload = cleanStickerPayload(quotedSticker)
        if (!payload.mediaKey || (!payload.directPath && !payload.url)) {
          return reply(tarjeta({ emoji: '❌', titulo: 'NO SE PUDO GUARDAR', relato: 'El sticker no contiene los metadatos necesarios.' }))
        }
        const duplicate = findDuplicate(getSha256Hex(payload))
        saveSticker(name, payload)
        await react('💾')
        return reply(
          duplicate && duplicate !== name
            ? tarjeta({
                emoji: '💾',
                titulo: 'STICKER GUARDADO',
                lineas: [`• *Nombre:* ${name}`],
                tip: `El mismo sticker también existe como: ${duplicate}`
              })
            : tarjeta({
                emoji: '💾',
                titulo: 'STICKER GUARDADO',
                lineas: [`• *Nombre:* ${name}`],
                tip: [`Ya puedes usarlo para reaccionar.`, `Comando: *${prefix}rs ${name}*`]
              })
        )
      }

      if (sub === 'boom' || sub === 'boom2') {
        if (!context?.stanzaId) {
          return reply(
            tarjeta({
              emoji: '⚠️',
              titulo: 'MENSAJE REQUERIDO',
              relato: 'Responde al mensaje al que quieres enviar las reacciones.',
              tip: `Comando: *${prefix}rs ${sub}*`
            })
          )
        }
        const parentKey = buildParentKey(sock, from, msg, context)
        const saved = loadAllStickers()
        let stickers: any[] = []
        let count = DEFAULT_BOOM_COUNT

        const sinStickers = (relato: string) =>
          tarjeta({ emoji: '📂', titulo: 'SIN STICKERS GUARDADOS', relato, tip: `Comando: *${prefix}rs save <nombre>*` })

        if (sub === 'boom') {
          const nameArg = String(args[1] || '').trim()
          if (/^\d+/.test(nameArg)) {
            count = clampCount(nameArg, DEFAULT_BOOM_COUNT)
          } else if (nameArg) {
            const found = loadSticker(nameArg)
            if (!found) {
              return reply(
                tarjeta({
                  emoji: '❌',
                  titulo: 'STICKER NO ENCONTRADO',
                  relato: `No se encontró: ${sanitizeKey(nameArg)}`,
                  tip: `Usa *${prefix}rs list* para ver los guardados.`
                })
              )
            }
            stickers = [found.stickerMessage]
            count = clampCount(String(args[2] || DEFAULT_BOOM_COUNT), DEFAULT_BOOM_COUNT)
          } else if (quotedSticker) {
            stickers = [cleanStickerPayload(quotedSticker)]
          } else if (saved.length) {
            stickers = [saved[0].stickerMessage]
          } else {
            return reply(sinStickers('Guarda primero un sticker.'))
          }
          // Corrección: en el original, "boom <número>" sin nombre dejaba la lista vacía y fallaba; ahora usa el sticker citado o el primero guardado.
          if (!stickers.length) {
            if (quotedSticker) stickers = [cleanStickerPayload(quotedSticker)]
            else if (saved.length) stickers = [saved[0].stickerMessage]
            else return reply(sinStickers('Guarda primero un sticker.'))
          }
        } else {
          if (!saved.length) {
            return reply(sinStickers('No hay stickers para enviar.'))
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
          return reply(
            tarjeta({
              emoji: '❌',
              titulo: 'STICKER NO ENCONTRADO',
              relato: `No se encontró: ${requested}`,
              tip: `Usa *${prefix}rs list* para ver los stickers guardados.`
            })
          )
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

      return reply(tarjeta({ emoji: '🎯', titulo: 'REACSTICKER', lineas: ayudaComandos }))
    } catch (error: any) {
      await react('❌')
      log.warn(`[reacsticker] Error: ${errMsg(error)}`)
      return reply(tarjeta({ emoji: '❌', titulo: 'ERROR EN REACSTICKER', relato: `Detalle: ${error?.message || String(error)}` }))
    }
  }
} satisfies Plugin
