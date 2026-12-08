import crypto from 'node:crypto'
import { formatTime } from './utils.js'
import { generateWAMessageFromContent, prepareWAMessageMedia } from './baileys.js'
import { log, errMsg } from './logger.js'
import type { Msg, Sock } from './types.js'

// Formato de las tarjetas (mismo estilo del bot anterior)
export const SEPARATOR = '╼┉✦┉╍✦┉╍✦┉╍✦┉╍✦╾'

interface CardOptions {
  emoji?: string
  title: string
  subtitle?: string
  story?: string
  lines?: string[]
  tip?: string | string[]
}

export function card({ emoji = '✿', title, subtitle, story, lines = [], tip }: CardOptions): string {
  const out = [`⧼${emoji}⧽ \`\`\`##\`\`\` *${title}*`]
  if (subtitle) out.push(`     ➥ ${subtitle}`)
  out.push('')
  if (story) out.push(`> ${story}`, '')
  out.push(...lines)
  if (tip) out.push('', ...[tip].flat().map(l => `> ${l}`))
  return out.join('\n').trimEnd()
}

export const warn = (text: string) => `⚠️ ${text}`
export const denied = (text: string) => `🚫 ${text}`
/** Mensaje de espera (cooldown) con el tiempo restante en ms */
export const waitText = (ms: number) => `⏳ Este comando se encuentra en espera. Tiempo restante: *${formatTime(ms)}*.`

export const FIRMA = 'Pᴏᴡᴇʀᴇᴅ Bʏ • ItsDuva'
export const FIRMA_TARJETA = '~ ⏤͟͟͞͞𝕭𝓎𝕯𝚞𝚟𝚊𝚕𝚒𝚗𝕭𝕮  ˓ˋ🧸ˊ˒'

// Kaomojis que se agregan al final de cada reacción (la clave es el nombre del comando)
export const DESIGNS: Record<string, string[]> = {
  hug: ['(づ｡◕‿‿◕｡)づ', '(⊃｡•́‿•̀｡)⊃', '૮(˶ᵔᵕᵔ˶)ა', '(つ≧▽≦)つ', 'ʕ•́ᴥ•̀ʔっ'],
  pat: ['(◠‿◠)', '૮(˶ᵔᵕᵔ˶)ა', '(✿◡‿◡)', '(⌒‿⌒)', 'ʕ•́ᴥ•̀ʔっ'],
  slap: ['(ง •̀_•́)ง', '(｀へ´)', '(>_<)', '(✪ω✪)', '(╬ Ò﹏Ó)'],
  cuddle: ['(づ｡◕‿‿◕｡)づ', '૮(˶ᵔᵕᵔ˶)ა', '(⌒‿⌒)', 'ʕ•́ᴥ•̀ʔっ', '(✿◡‿◡)'],
  poke: ['(¬‿¬)', '(✧ω✧)', '(・ω・)', '(꒪⌓꒪)', '(˘ω˘)'],
  bite: ['(✧ω✧)', '(・`ω´・)', 'ʕ•́ᴥ•̀ʔっ', '(꒪⌓꒪)', '(¬‿¬)'],
  cry: ['(╥﹏╥)', '(T_T)', '(；д；)', '(ㅇㅅㅇ❀)', '(∩︵∩)'],
  dance: ['♪(´▽｀)', '(ﾉ◕ヮ◕)ﾉ*:･ﾟ✧', '┏(・o･)┛♪', '(*≧ω≦)', '(✯◕‿◕✯)'],
  blush: ['(⁄ ⁄>⁄ ▽ ⁄<⁄ ⁄)', '(⌒‿⌒)', '(✿◡‿◡)', '૮(˶ᵔᵕᵔ˶)ა', '(*≧ω≦)'],
  happy: ['(◠‿◠)', '(*≧ω≦)', '(✿◡‿◡)', '٩(◕‿◕｡)۶', '(✯◕‿◕✯)'],
  wave: ['(ﾉ◕ヮ◕)ﾉ', '(◠‿◠)', '(✿◡‿◡)', '(*≧ω≦)', '٩(◕‿◕｡)۶']
}

interface ProductCardOptions {
  image: Buffer
  title: string
  description?: string
  text: string
  footer?: string
  link?: string
  mentions?: string[]
  quoted?: Msg
}

/** Tarjeta tipo "producto": imagen grande arriba con el título y el texto debajo. Devuelve false si no se pudo enviar (para usar un respaldo). */
export async function sendProductCard(sock: Sock, jid: string, { image, title, description = '', text, footer = '', link = '', mentions = [], quoted }: ProductCardOptions): Promise<boolean> {
  if (!generateWAMessageFromContent || !prepareWAMessageMedia || !Buffer.isBuffer(image)) return false
  try {
    const media = await prepareWAMessageMedia({ image }, { upload: sock.waUploadToServer })
    const interactiveMessage = {
      body: { text },
      footer: { text: footer },
      header: {
        title,
        hasMediaAttachment: true,
        productMessage: {
          product: {
            productImage: media.imageMessage,
            productId: String(Date.now()),
            title,
            description,
            retailerId: title,
            url: link,
            productImageCount: 1
          },
          businessOwnerJid: '0@s.whatsapp.net'
        }
      },
      nativeFlowMessage: { buttons: [] },
      contextInfo: { mentionedJid: mentions }
    }
    const built = await generateWAMessageFromContent(
      jid,
      {
        viewOnceMessage: {
          message: {
            messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2, messageSecret: crypto.randomBytes(32) },
            interactiveMessage
          }
        }
      },
      { userJid: sock.user?.id, quoted }
    )
    await sock.relayMessage(jid, built.message, { messageId: built.key.id })
    return true
  } catch (err) {
    log.warn('No pude enviar la tarjeta tipo producto:', errMsg(err))
    return false
  }
}
