import crypto from 'node:crypto'
import { config } from '../../core/config.js'
import { log, errMsg } from '../../core/logger.js'
import { warn } from '../../core/style.js'
import { getContext, unwrapMessage } from '../../core/utils.js'
import { generateWAMessageFromContent, proto } from '../../core/baileys.js'
import { socketsSubbots, estadoSubbots } from './code.js'
import type { Ctx, Plugin, Sock } from '../../core/types.js'

// ═════════ .tagsubs ═════════
// Cada subbot conectado menciona a todos en TODOS sus grupos con el mensaje que escribas (con los botones del menú).
// Es lento a propósito: mandar a muchos grupos seguidos es lo que más termina en baneo.
//   .tagsubs <mensaje>   (o responde a un texto)    .tagsubs -v <mensaje> lista las menciones a la vista
//   .tagsubs estado      .tagsubs stop
// Variables: TAGSUBS_PAUSA_MIN / TAGSUBS_PAUSA_MAX (ms entre grupo y grupo de cada subbot)

const PAUSA_MIN_MS = Number(process.env.TAGSUBS_PAUSA_MIN) || 2500
const PAUSA_MAX_MS = Number(process.env.TAGSUBS_PAUSA_MAX) || 6000
const pausa = (min: number, max: number) => new Promise(r => setTimeout(r, min + Math.random() * (max - min)))

interface Estado {
  cancelado: boolean
  inicio: number
  subs: number
  total: number
  enviados: number
  fallidos: number
  errores: string[]
}

// Con HOT_RELOAD este archivo se vuelve a importar: el envío en curso vive en globalThis para no perderlo.
const G: { actual: Estado | null } = ((globalThis as any).__mamboTagsubs ??= { actual: null })

const limpiar = (jid: string) => {
  const [u, d] = String(jid || '').split('@')
  return d ? `${u.split(':')[0]}@${d}` : u
}

// ─── Botones del menú (canal, comunidad, grupo, página) ───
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

const botones = () =>
  ([
    ['📢 CANAL OFICIAL', config.channelLink],
    ['🧸 Comunidad', config.communityLink],
    ['🌺 Grupo oficial', config.groupLink],
    ['⚙️ Nuestra página', config.webLink]
  ] as const)
    .map(([text, url]) => [text, asUrl(url)] as const)
    .filter(([, url]) => url)
    .map(([text, url]) => urlButton(text, url))

const FUERA_DEL_DESPLEGABLE = 1
const parametrosDesplegable = (lista: unknown[]) =>
  lista.length <= FUERA_DEL_DESPLEGABLE + 1
    ? ''
    : JSON.stringify({
        bottom_sheet: {
          in_thread_buttons_limit: FUERA_DEL_DESPLEGABLE + 1,
          divider_indices: [...lista.keys()].slice(FUERA_DEL_DESPLEGABLE).concat(999),
          list_title: 'Redes oficiales',
          button_title: '🔗 Nuestras redes'
        }
      })

/** Texto con los botones del menú (sin imagen). Devuelve false si no se pudo, para mandarlo como texto normal. */
async function textoConBotones(sock: Sock, from: string, texto: string, mentions: string[]): Promise<boolean> {
  try {
    const lista = botones()
    if (!proto || !lista.length) return false
    const interactiveMessage = {
      body: { text: texto },
      footer: { text: config.botNameShort || '' },
      header: { title: '', subtitle: '', hasMediaAttachment: false },
      nativeFlowMessage: { buttons: lista, messageParamsJson: parametrosDesplegable(lista) },
      contextInfo: { mentionedJid: mentions }
    }
    const armado = await generateWAMessageFromContent(
      from,
      {
        viewOnceMessage: {
          message: {
            messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2, messageSecret: crypto.randomBytes(32) },
            interactiveMessage
          }
        }
      },
      { userJid: sock.user?.id }
    )
    await sock.relayMessage(from, armado.message, { messageId: armado.key.id, additionalNodes: [BIZ_NODE] })
    return true
  } catch (e) {
    log.warn('[tagsubs] No se pudo enviar con botones:', errMsg(e))
    return false
  }
}

// ─── Motor de envío ───
async function difundirDesde({ numero, sock }: { numero: string; sock: Sock }, texto: string, visible: boolean, estado: Estado) {
  let grupos: any[]
  try {
    grupos = Object.values(await sock.groupFetchAllParticipating())
  } catch (e) {
    estado.errores.push(`${numero}: no pude leer sus grupos (${errMsg(e)})`)
    return
  }
  estado.total += grupos.length

  for (const g of grupos) {
    if (estado.cancelado) return
    const menciones: string[] = (g.participants || []).map((p: any) => p.id).filter(Boolean)
    let cuerpo = texto
    if (visible) cuerpo = `${texto}\n\n${menciones.map(id => `@${limpiar(id).split('@')[0]}`).join(' ')}`
    try {
      const conBotones = await textoConBotones(sock, g.id, cuerpo, menciones)
      if (!conBotones) await sock.sendMessage(g.id, { text: cuerpo, mentions: menciones })
      estado.enviados++
    } catch (e) {
      estado.fallidos++
      // Lo normal: el grupo está cerrado (solo admins) o el subbot fue expulsado.
      estado.errores.push(`${numero} › ${g.subject || g.id}: ${errMsg(e)}`)
    }
    await pausa(PAUSA_MIN_MS, PAUSA_MAX_MS)
  }
}

async function difundirSubbots(texto: string, visible: boolean, alProgresar?: (e: Estado) => Promise<unknown> | unknown) {
  if (G.actual) throw new Error('ya_en_curso')
  const enLinea = new Set(estadoSubbots().lista.filter(s => s.enLinea).map(s => s.numero))
  const subs = socketsSubbots().filter(s => enLinea.has(s.numero))
  if (!subs.length) throw new Error('sin_subbots')

  const estado: Estado = (G.actual = { cancelado: false, inicio: Date.now(), subs: subs.length, total: 0, enviados: 0, fallidos: 0, errores: [] })
  let ultimoAviso = 0
  const vigilante = alProgresar
    ? setInterval(() => {
        const hecho = estado.enviados + estado.fallidos
        if (hecho - ultimoAviso >= 25) {
          ultimoAviso = hecho
          Promise.resolve(alProgresar(estado)).catch(() => {})
        }
      }, 5000)
    : null

  try {
    // Cada subbot es una cuenta distinta, así que van en paralelo; dentro de cada uno, grupo por grupo.
    await Promise.all(subs.map(s => difundirDesde(s, texto, visible, estado)))
  } finally {
    if (vigilante) clearInterval(vigilante)
    G.actual = null
  }
  return { ...estado, duracionMs: Date.now() - estado.inicio }
}

const textoDe = (m: any) => m?.conversation || m?.extendedTextMessage?.text || m?.imageMessage?.caption || m?.videoMessage?.caption || ''

// ─── Comando ───
async function tagsubs({ args, msg, reply }: Ctx) {
  let resto = args.join(' ').trim()

  if (/^(stop|cancelar|parar)$/i.test(resto)) {
    if (!G.actual) return reply(warn('No hay ningún envío en curso.'))
    G.actual.cancelado = true
    return reply('🛑 Cancelando: cada subbot se detiene al terminar el grupo en curso.')
  }
  if (/^(estado|status)$/i.test(resto)) {
    const e = G.actual
    return reply(e ? `📊 En curso › enviados *${e.enviados}*, fallidos *${e.fallidos}*, grupos encontrados *${e.total}*.` : '📊 No hay ningún envío en curso.')
  }

  const visible = /^-v\b/i.test(resto)
  if (visible) resto = resto.replace(/^-v\s*/i, '')

  const citado = unwrapMessage(getContext(msg)?.quotedMessage)
  const texto = resto || textoDe(citado)
  if (!texto) return reply('⚙️ Uso: *.tagsubs <mensaje>* (o responde a un mensaje de texto).\nAñade *-v* para mostrar la lista de menciones.')
  if (G.actual) return reply('⏳ Ya hay un envío en curso. Usa *.tagsubs estado* o *.tagsubs stop*.')

  await reply('📣 Enviando el aviso desde todos los subbots conectados... Te aviso cuando termine (es lento a propósito para evitar baneos).')

  try {
    const r = await difundirSubbots(texto, visible, e => reply(`⏳ Progreso › enviados *${e.enviados}*, fallidos *${e.fallidos}*.`))
    const min = Math.max(1, Math.round(r.duracionMs / 60000))
    const lineas = [
      `${r.cancelado ? '🛑' : '✅'} *AVISO ${r.cancelado ? 'CANCELADO' : 'ENVIADO'}*`,
      '',
      `Subbots:: *${r.subs}*`,
      `Enviados:: *${r.enviados}* de *${r.total}* grupos`,
      `Fallidos:: *${r.fallidos}*`,
      `Duración:: *${min} min*`
    ]
    if (r.errores.length) lineas.push('', '⚠️ *Primeros errores*', ...r.errores.slice(0, 5).map(x => `• ${x}`))
    await reply(lineas.join('\n'))
  } catch (e: any) {
    if (e?.message === 'sin_subbots') return reply(warn('No hay subbots conectados ahora mismo.'))
    if (e?.message === 'ya_en_curso') return reply('⏳ Ya hay un envío en curso.')
    throw e
  }
}

export default {
  name: 'tagsubs',
  aliases: ['avisosubs', 'tagallsubs'],
  description: 'Los subbots mencionan a todos en sus grupos',
  usage: '<mensaje>',
  category: 'Subbots',
  owner: true,
  run: tagsubs
} satisfies Plugin
