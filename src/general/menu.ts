import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { registry, categoryTitle } from '../../core/loader.js'
import { config, ROOT } from '../../core/config.js'
import { formatUptime } from '../../core/utils.js'
import { log, errMsg } from '../../core/logger.js'
import { getFotoBot } from '../../core/foto.js'
import { generateWAMessageFromContent, prepareWAMessageMedia, proto } from '../../core/baileys.js'
import type { Plugin, Sock, Msg } from '../../core/types.js'

// ═════════ Grupos del menú ═════════
// "categorias" = títulos de categoría (carpeta de /src). "titulo" = lo único que se ve. El orden de la lista es el orden del menú.
interface Group { titulo: string; icono: string; descripcion: string; categorias: string[]; alias: string[]; /** Solo se abre con .menu <alias> (no sale repetido en el menú completo, porque ya está dentro de otro grupo) */ aparte?: boolean }

const GRUPOS: Group[] = [
  { titulo: 'INFOBOT', icono: '⚙️', descripcion: 'Información del bot y herramientas generales.', categorias: ['General', 'Utilidad'], alias: ['infobot', 'general', 'utilidad', 'utility'] },
  { titulo: 'ECONOMY', icono: '🪙', descripcion: 'Gana, trabaja, apuesta y administra tus monedas.', categorias: ['Economía', 'Trabajos', 'Pesca', 'Apuestas', 'Negocios'], alias: ['economy', 'economia', 'trabajos', 'trabajo', 'jobs', 'job', 'work', 'apuestas', 'apuesta', 'casino', 'bets', 'betting', 'negocios'] },
  { titulo: 'NIÑERO', icono: '🍼', descripcion: 'Cuida a la bebé de Duva y Sarita: tienda, lore y rangos.', categorias: ['Niñero'], alias: ['niñero', 'ninero', 'bebe', 'nanny'] },
  { titulo: 'SUPERALBAÑIL', icono: '🧱', descripcion: 'Obras con energía, caídas y equipo de seguridad.', categorias: ['Superalbañil'], alias: ['superalbañil', 'superalbanil', 'albañil', 'albanil', 'obra'] },
  { titulo: 'EXPLORAR', icono: '🗺️', descripcion: 'Zonas, peligros, armamento de defensa y tesoros.', categorias: ['Explorar'], alias: ['explorar', 'exploracion', 'explorador'] },
  { titulo: 'PESCA', icono: '🎣', descripcion: 'Cañas, carnada, zonas y peces con precio de mercado.', categorias: ['Pesca'], alias: ['pesca', 'pescar', 'fish'], aparte: true },
  { titulo: 'GACHA', icono: '🎴', descripcion: 'Misiones diarias del gacha.', categorias: ['Gacha'], alias: ['gacha'] },
  { titulo: 'SUPERCELL', icono: '🌟', descripcion: 'Recluta y colecciona personajes de Supercell.', categorias: ['Supercell'], alias: ['supercell', 'sc', 'brawl', 'clash'] },
  { titulo: 'WAIFUS', icono: '💖', descripcion: 'Tira, reclama, colecciona y vota por tus waifus.', categorias: ['Waifu'], alias: ['waifus', 'waifu'] },
  { titulo: 'PETS', icono: '🐾', descripcion: 'Incuba huevos, cuida a tus mascotas y mira cómo crecen.', categorias: ['Pets'], alias: ['pets', 'pet', 'mascotas', 'mascota'] },
  { titulo: 'RACHITA', icono: '🔥', descripcion: 'Cuiden entre dos una mascota de racha.', categorias: ['Rachita'], alias: ['rachita', 'racha'] },
  { titulo: 'CARS', icono: '🏎️', descripcion: 'Compra, colecciona y vende carritos en miniatura.', categorias: ['Cars'], alias: ['cars', 'car', 'carros', 'carro', 'autos'] },
  { titulo: 'GRUPOS', icono: '👥', descripcion: 'Administración y utilidades para tus grupos.', categorias: ['Grupos'], alias: ['grupos', 'grupo', 'groups', 'group'] },
  { titulo: 'PERFIL', icono: '👤', descripcion: 'Personaliza y consulta tu perfil.', categorias: ['Perfil'], alias: ['perfil', 'profile'] },
  { titulo: 'DESCARGAS', icono: '📥', descripcion: 'Descarga audios, videos y más.', categorias: ['Descargas'], alias: ['descargas', 'downloads', 'download'] },
  { titulo: 'TOOLS', icono: '🧰', descripcion: 'Herramientas útiles: buscador, hora, calculadora y más.', categorias: ['Tools'], alias: ['tools', 'tool', 'herramientas', 'herramienta'] },
  { titulo: 'SUBBOTS', icono: '🤖', descripcion: 'Opción para tener tu socket activo.', categorias: ['Subbots'], alias: ['subbots', 'subbot', 'sockets'] },
  { titulo: 'JUEGOS', icono: '🎮', descripcion: 'Juegos para divertirte con tus amigos.', categorias: ['Juegos'], alias: ['juegos', 'juego', 'games', 'game'] },
  { titulo: 'BROMAS', icono: '🤡', descripcion: 'Medidores y shippeos al azar para vacilar con tus amigos.', categorias: ['Bromas'], alias: ['bromas', 'broma', 'jokes', 'joke'] },
  { titulo: 'REACCIONES', icono: '🎭', descripcion: 'Reacciones para interactuar con los demás.', categorias: ['Diversión'], alias: ['reacciones', 'reaccion', 'diversion', 'fun'] },
  { titulo: 'STICKERS', icono: '🌱', descripcion: 'Crea y personaliza tus stickers.', categorias: ['Stickers'], alias: ['stickers', 'sticker'] },
  { titulo: 'NSFW', icono: '🔞', descripcion: 'Fotos y videos de anime +18, cortos o largos.', categorias: ['Nsfw'], alias: ['nsfw', 'anime', 'animes', 'hentai', '+18'] }
]

// ═════════ Letras decorativas ═════════
const SILABICO: Record<string, string> = {
  A: 'ᗩ', B: 'ᗷ', C: 'ᑕ', D: 'ᗪ', E: 'ᗴ', F: 'ᖴ', G: 'ᘜ', H: 'ᕼ', I: 'I', J: 'ᒍ', K: 'K', L: 'ᒪ', M: 'ᗰ',
  N: 'ᑎ', O: 'O', P: 'ᑭ', Q: 'ᑫ', R: 'ᖇ', S: 'ᔕ', T: 'T', U: 'ᑌ', V: 'ᐯ', W: 'ᗯ', X: '᙭', Y: 'Y', Z: 'ᘔ'
}
const noTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '')
const silabico = (s: string) => [...noTildes(s).toUpperCase()].map(c => SILABICO[c] || c).join('')
const mono = (s: string) =>
  [...noTildes(s).toUpperCase()].map(c => (c >= 'A' && c <= 'Z' ? String.fromCodePoint(0x1d670 + c.charCodeAt(0) - 65) : c)).join('')

// ═════════ Textos cortos de cada comando ═════════
const MAX_ALIAS = 3
const MAX_ARGS = 32
const MAX_DESC = 70

function cutAt(text: string, max: number): string {
  if (text.length <= max) return text
  const upTo = text.slice(0, max + 1)
  const space = upTo.lastIndexOf(' ')
  const cut = (space > 20 ? upTo.slice(0, space) : text.slice(0, max)).replace(/[\s,;:.\-–—(]+$/, '')
  return cut.replace(/(?:\s+(?:a|al|de|del|el|la|los|las|en|con|y|o|e|un|una|para|por|que|se|tu|tus|su|sus|mi|mis))+$/i, '')
}

function balance(args: string): string {
  const open = (t: string) => (t.match(/\[/g) || []).length !== (t.match(/\]/g) || []).length || (t.match(/</g) || []).length !== (t.match(/>/g) || []).length
  const parts = args.split(' ')
  while (parts.length && open(parts.join(' '))) parts.pop()
  return parts.join(' ').trim()
}

// ".cmd <a> | .cmd2 <b>" -> "<a>"
function argsOf(p: Plugin): string {
  let args = (p.usage || '').replace(/\s*\([^)]*\)/g, '').split(/\s+\|\s+/)[0].trim()
  if (!args || args.startsWith('|')) return ''
  if (args.length > MAX_ARGS) args = cutAt(args, MAX_ARGS)
  return balance(args)
}

function labelOf(p: Plugin): string {
  const names = [p.name!, ...(p.aliases || [])].slice(0, MAX_ALIAS).map(n => config.prefix + n).join(' / ')
  const args = argsOf(p)
  return args ? `${names} ${args}` : names
}

function shortDesc(desc = ''): string {
  let d = desc.replace(/\s+/g, ' ').trim()
  const note = (d.match(/\((?:solo|owners?|admins?)[^)]*\)/i) || [''])[0]
  d = d
    .replace(/\s*\((?:ej|ejemplo|p\. ?ej)[^)]*\)/gi, '')
    .replace(/\s*[:.]?\s*ej(?:emplos?)?\s*[:.].*$/i, '')
    .replace(/\s*:\s*\*?[.!#/][\p{L}\p{N}_]+.*$/u, '')
    .replace(/\s*\([^)]*\)\s*$/g, '')
  if (d.length > MAX_DESC) {
    const cut = [...d.matchAll(/[.;,:]\s|\s\(|\s[—–-]\s/g)].map(m => m.index!).filter(i => i >= 25 && i <= MAX_DESC)[0]
    d = cut ? d.slice(0, cut) : cutAt(d, MAX_DESC)
  }
  d = d.replace(/[\s,;:.\-–—]+$/, '')
  return note && !d.includes(note) ? `${d} ${note}` : d
}

// ═════════ Armado del texto ═════════
let catsCache: { version: number; cats: Record<string, string[]> } | null = null

function commandsByCategory(): Record<string, string[]> {
  if (catsCache?.version === registry.version) return catsCache.cats
  const out: Record<string, string[]> = {}
  for (const p of registry.plugins) {
    if (p.hidden || /uso interno/i.test(p.description || '')) continue
    const title = categoryTitle(p.category!)
    ;(out[title] ||= []).push(`✿ *${labelOf(p)}*\n> ${shortDesc(p.description)}`)
  }
  catsCache = { version: registry.version, cats: out }
  return out
}

/** Menú privado de owners/dueños (.menuowner / .menudueño): lista los comandos que se le pasan, con el mismo estilo del menú. */
export function privateMenu(titulo: string, icono: string, descripcion: string, plugins: Plugin[], vacio: string): string {
  const commands = [...plugins]
    .sort((a, b) => a.name!.localeCompare(b.name!))
    .map(p => `✿ *${labelOf(p)}*\n> ${shortDesc(p.description)}`)
  return groupBlock({ titulo, icono, descripcion, categorias: [], alias: [] }, commands.length ? commands : [`> ${vacio}`])
}

const commandsOf = (g: Group, cats: Record<string, string[]>) => g.categorias.flatMap(c => cats[c] || [])

function findGroup(word: string): Group | null {
  const w = noTildes(word.trim()).toLowerCase()
  return GRUPOS.find(g => g.titulo.toLowerCase() === w || g.alias.includes(w)) || null
}

function groupBlock(g: Group, commands: string[]): string {
  return [
    `╔≈≈≈⧼⨳˒˙ *${silabico(g.titulo)}* ˙˓⨳⧽≈≈≈⧽⧽`,
    `> ⧼${g.icono}⧽ ${g.descripcion}`,
    '︴',
    commands.join('\n'),
    `╚≈≈⧼⨳˒˙ *𝙴𝙽𝙳 ${mono(g.titulo)}* ˙˓⨳⧽≈≈⧽⧽`
  ].join('\n')
}

function fullMenu(cats: Record<string, string[]>): string {
  const header = [
    `> 🐋 *¡Holaa!*, es un gusto tenerte aquí. Soy *${config.botNameShort}*, aquí tienes la lista de comandos. ⬎`,
    '',
    '╔≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈⧽⧽',
    '︴ *⨳⌗۵ : ᥆ᥕᥒᥱr ძᥱᥣ ᑲ᥆𝗍 ::*',
    `> ${config.ownerName}`,
    '︴ *⨳⌗۵ : ᥒ᥆mᑲrᥱ ძᥱᥣ ᑲ᥆𝗍 ::*',
    `> ${config.botNameLong}`,
    '︴ *⨳⌗۵ : 𝗍і⍴᥆ / 𝖿ᥙᥒᥴі᥆́ᥒ ::*',
    '> Multi-Device',
    '︴ *⨳⌗۵ : ᥙ́ᥣ𝗍іmᥲ ᥎ᥱrsі᥆́ᥒ ::*',
    `> ${config.version}`,
    '︴ *⨳⌗۵ : sіs𝗍ᥱmᥲ / ᥣᥱᥒgᥙᥲȷᥱ ::*',
    '> Node.js + TypeScript',
    '︴ *⨳⌗۵ : ᥴ᥆mᥲᥒძ᥆s 𝗍᥆𝗍ᥲᥣᥱs ::*',
    `> ${registry.plugins.filter(p => !p.hidden && !p.owner && !p.dueno).length} comandos`,
    '︴ *⨳⌗۵ : ᥙ⍴𝗍іmᥱ / һ᥆rᥲs ::*',
    `> ${formatUptime()}`,
    '╚≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈⧽⧽'
  ].join('\n')

  const blocks = GRUPOS.filter(g => !g.aparte).map(g => [g, commandsOf(g, cats)] as const).filter(([, c]) => c.length).map(([g, c]) => groupBlock(g, c))
  return `${header}\n\n\n${blocks.join('\n\n')}`
}

function groupMenu(word: string, cats: Record<string, string[]>): string {
  const g = findGroup(word)
  if (!g) {
    const list = GRUPOS.map(x => `- *${x.titulo}*\n> ${x.descripcion}`).join('\n')
    return `✿ No encontré la categoría *${word.toUpperCase()}*.\n\n\n⧼🐋⧽ \`\`\`##\`\`\` *CATEGORIAS DISPONIBLES:*\n\n${list}`
  }
  const commands = commandsOf(g, cats)
  return commands.length ? groupBlock(g, commands) : `✿ Por ahora no hay comandos cargados en *${g.titulo}*.`
}

// ═════════ Imagen, firma, canal y botones ═════════
const SIGNATURE = '~ ⏤͟͟͞͞𝕭𝓎𝕯𝚞𝚟𝚊𝚕𝚒𝚗𝕭𝕮  ˓ˋ🧸ˊ˒ |   🦔*ˑ𓈒𐔌Ⲃⲁⲅ𝖽ⲉⲅⲁ ͡꒱𓈒ˑ*'
// Canal "de adorno": el JID es inventado, arriba sale "Reenviado de <nombre>" pero no hay enlace real.
const CHANNEL_NAME = 'Mambo • Canal Oficial'
const FAKE_CHANNEL_JID = '120363000000000000@newsletter'
// "producto" (tarjeta como el kiss) o "imagen" (foto normal). Si con "producto" desaparecen los botones, cambia a "imagen".
const HEADER_MODE: 'producto' | 'imagen' = 'producto'

const readFile = (...parts: string[]): Buffer | null => {
  try {
    const file = path.join(ROOT, ...parts)
    return fs.existsSync(file) ? fs.readFileSync(file) : null
  } catch {
    return null
  }
}

let menuImage: Buffer | null | undefined
// La foto elegida con .setfoto (guardada en Mongo) manda; si no hay, la de assets/
const getImage = () => getFotoBot() || (menuImage !== undefined ? menuImage : (menuImage = readFile('assets', 'menu.jpg') || readFile('assets', 'botpic.jpg')))

let menuVideo: Buffer | null | undefined
const getVideo = () => (menuVideo !== undefined ? menuVideo : (menuVideo = readFile('assets', 'menu.mp4')))

const BIZ_NODE = {
  tag: 'biz',
  attrs: {},
  content: [{ tag: 'interactive', attrs: { type: 'native_flow', v: '1' }, content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }] }]
}

const asUrl = (url: string) => {
  const clean = String(url || '').trim()
  if (!clean) return ''
  return /^https?:\/\//i.test(clean) ? clean : `https://${clean.replace(/^\/+/, '')}`
}

const urlButton = (text: string, url: string) => ({
  name: 'cta_url',
  buttonParamsJson: JSON.stringify({ display_text: text, url, merchant_url: url })
})

// Botón que manda un comando (al tocarlo entra como si lo escribieran)
const replyButton = (text: string, id: string) => ({
  name: 'quick_reply',
  buttonParamsJson: JSON.stringify({ display_text: text, id })
})

function menuButtons() {
  return [
    // Va afuera del desplegable y abre la página de avisos (.avisos), que ya trae el botón del canal oficial
    replyButton('📣 UPDATES - AVISOS', `${config.prefix}avisos`),
    ...([
      ['🧸 Comunidad', config.communityLink],
      ['🌺 Grupo oficial', config.groupLink],
      ['⚙️ Nuestra página', config.webLink]
    ] as const)
      .map(([text, url]) => [text, asUrl(url)] as const)
      .filter(([, url]) => url)
      .map(([text, url]) => urlButton(text, url))
  ]
}

const OUTSIDE_SHEET = 1
function sheetParams(buttons: unknown[]): string {
  if (buttons.length <= OUTSIDE_SHEET + 1) return ''
  return JSON.stringify({
    bottom_sheet: {
      in_thread_buttons_limit: OUTSIDE_SHEET + 1,
      divider_indices: [...buttons.keys()].slice(OUTSIDE_SHEET).concat(999),
      list_title: 'Redes oficiales',
      button_title: '🔗 Nuestras redes'
    }
  })
}

// Reenviado muchas veces + cabecera de canal + previa grande con nombre en mayúsculas y firma
function menuContext(mentions: string[], image?: Buffer | null) {
  const context: Record<string, any> = {
    mentionedJid: mentions,
    forwardingScore: 999,
    isForwarded: true,
    forwardedNewsletterMessageInfo: { newsletterJid: FAKE_CHANNEL_JID, newsletterName: CHANNEL_NAME, serverMessageId: 100 }
  }
  if (image) {
    context.externalAdReply = {
      title: config.botNameShort.toUpperCase(),
      body: SIGNATURE,
      mediaType: 1,
      thumbnail: image,
      renderLargerThumbnail: true,
      showAdAttribution: false
    }
  }
  return context
}

interface MenuSend { sock: Sock; from: string; msg: Msg; text: string; image: Buffer | null; mentions: string[] }

async function sendWithButtons({ sock, from, msg, text, image, mentions }: MenuSend): Promise<boolean> {
  try {
    const buttons = menuButtons()
    if (!proto || !buttons.length) return false

    // WhatsApp ignora externalAdReply dentro de mensajes con botones: la previa va en la cabecera
    let header: Record<string, any> = { title: '', subtitle: '', hasMediaAttachment: false }
    if (image) {
      try {
        const media = await prepareWAMessageMedia({ image }, { upload: sock.waUploadToServer })
        if (HEADER_MODE === 'producto') {
          const name = config.botNameShort.toUpperCase()
          header = {
            title: `${name}\n${SIGNATURE}`,
            hasMediaAttachment: true,
            productMessage: {
              product: {
                productImage: media.imageMessage,
                productId: String(Date.now()),
                title: `${name}\n${SIGNATURE}`,
                description: SIGNATURE,
                retailerId: name,
                url: '',
                productImageCount: 1
              },
              businessOwnerJid: '0@s.whatsapp.net'
            }
          }
        } else {
          header = { title: '', subtitle: '', hasMediaAttachment: true, ...media }
        }
      } catch (err) {
        log.warn('[menu] No se pudo subir la foto:', errMsg(err))
      }
    }

    const interactiveMessage = {
      body: { text },
      footer: { text: config.botNameShort },
      header,
      nativeFlowMessage: { buttons, messageParamsJson: sheetParams(buttons) },
      contextInfo: menuContext(mentions)
    }

    const built = await generateWAMessageFromContent(
      from,
      {
        viewOnceMessage: {
          message: {
            messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2, messageSecret: crypto.randomBytes(32) },
            interactiveMessage
          }
        }
      },
      { userJid: sock.user?.id, quoted: msg }
    )
    await sock.relayMessage(from, built.message, { messageId: built.key.id, additionalNodes: [BIZ_NODE] })
    return true
  } catch (err) {
    log.warn('[menu] No se pudo enviar el desplegable:', errMsg(err))
    return false
  }
}

async function sendVideoNote(sock: Sock, from: string) {
  const video = getVideo()
  if (!video) return
  try {
    await sock.sendMessage(from, { video, ptv: true, mimetype: 'video/mp4' })
  } catch (err) {
    log.warn('No se pudo enviar la nota de video del menú:', errMsg(err))
  }
}

export default {
  name: 'menu',
  aliases: ['help'],
  description: 'Ver todos los comandos disponibles',
  category: 'General',
  async run({ sock, from, sender, msg, text }) {
    const cats = commandsByCategory()
    const body = text ? groupMenu(text, cats) : fullMenu(cats)
    const image = getImage()

    const sent = await sendWithButtons({ sock, from, msg, text: body, image, mentions: [sender] })
    if (!sent) await sock.sendMessage(from, { text: body, mentions: [sender], contextInfo: menuContext([sender], image) }, { quoted: msg })
    if (!text) await sendVideoNote(sock, from)
  }
} satisfies Plugin
