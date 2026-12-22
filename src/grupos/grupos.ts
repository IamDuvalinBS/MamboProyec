// Comandos de grupos en un solo archivo (sin tocar core):
//  admin:    add kick promote demote open close namegp setdesc fotogp link tag del
//  control:  warn warns unwarn warnlist · ban unban (silencio) · vetar unvetar · antilink · onlyadmin
import { lib, jidNormalizedUser } from '../../core/baileys.js'
import { col, addWarn, getWarns, removeWarns, groupCfg, setGroupCfg } from '../../core/database.js'
import { getGroup, findBot, findParticipant, dropGroup, numberOf } from '../../core/groups.js'
import { card } from '../../core/style.js'
import { getTarget, getContext, tag, number, normNumber } from '../../core/utils.js'
import type { Ctx, Plugin, GroupMeta, Participant, Sock } from '../../core/types.js'
import { socketPrincipal, socketsSubbots } from '../subbots/code.js'

// ═════════ Ayudas (antes en core) ═════════
export const notice = (emoji: string, title: string, text: string) => `⧼${emoji}⧽ *${title}*\n\n> ${text}`
const say = (ctx: Ctx, emoji: string, title: string, text: string) => ctx.reply(notice(emoji, title, text))

/** Como findParticipant, pero si no lo encuentra vuelve a pedir los metadatos una vez (puede llegar como número o LID). */
export async function findMember(sock: Sock, group: string, meta: GroupMeta, jid: string): Promise<Participant | null> {
  const hit = findParticipant(meta, jid)
  if (hit) return hit
  const fresh = await getGroup(sock, group, true).catch(() => null)
  return fresh ? findParticipant(fresh, jid) : null
}

// Enlace de invitación (caché de 10 min)
const invites = new Map<string, { code: string; at: number }>()
export async function inviteCode(sock: Sock, group: string, fresh = false): Promise<string | null> {
  const hit = invites.get(group)
  if (!fresh && hit && hit.at + 600_000 > Date.now()) return hit.code
  try {
    const code = await sock.groupInviteCode(group)
    if (code) invites.set(group, { code, at: Date.now() })
    return code || null
  } catch { return null }
}
export const inviteLink = async (sock: Sock, group: string, fresh = false) => {
  const code = await inviteCode(sock, group, fresh)
  return code ? `https://chat.whatsapp.com/${code}` : null
}

/** Advertidos del grupo, de más a menos */
const listWarns = async (group: string) =>
  Object.entries(((await col('warns').findOne({ _id: group as any }))?.w || {}) as Record<string, number>)
    .map(([user, total]) => ({ user, total: Number(total) || 0 })).filter(r => r.total > 0).sort((x, y) => y.total - x.total)

// ═════════ Administración ═════════
// Diseño de las tarjetas igual al de MaxiProyec: título, relato, líneas (usuario / responsable) y un tip con el comando contrario.
const rest = (ctx: Ctx) => ctx.body.replace(/^\S+\s*/, '').trim() // texto tras el comando (conserva saltos de línea)
const base = { group: true, admin: true, botAdmin: true } as const

interface Tarjeta { emoji: string; title: string; story?: string; lines?: string[]; tip?: string | string[]; mentions?: string[] }
/** Responde con una tarjeta. Siempre menciona a quien ejecutó el comando. */
const tarjeta = (ctx: Ctx, t: Tarjeta) =>
  ctx.reply({ text: card({ emoji: t.emoji, title: t.title, story: t.story, lines: t.lines, tip: t.tip }), mentions: [...new Set([...(t.mentions || []), ctx.sender])] })

// ───── Miembros ─────
// kick / promote / demote comparten: buscar al objetivo, validar, ejecutar y avisar
interface AccionMiembro {
  name: string; aliases: string[]; description: string; action: 'remove' | 'promote' | 'demote'
  emoji: string; title: string; aviso: string; story: string
  usuario: [emoji: string, etiqueta: string]; responsable: [emoji: string, frase: string]
  tip: (p: string) => string
  yo: string; bot: string; fallo: string
}

function memberAction(o: AccionMiembro): Plugin {
  return {
    name: o.name, aliases: o.aliases, description: o.description, usage: '@usuario | responder a un mensaje', ...base,
    async run(ctx) {
      const { sock, from, sender, meta } = ctx
      const p = ctx.usedPrefix
      const target = getTarget(ctx.msg, ctx.args)
      if (!target) return say(ctx, o.emoji, o.aviso, `Menciona a un usuario o responde a su mensaje.\n\n> Usa *${p}${o.name} @usuario*`)
      const who = await findMember(sock, from, meta, target)
      if (!who) return say(ctx, o.emoji, o.aviso, 'Ese usuario no está en el grupo.')
      if (o.action === 'promote' && who.admin) return say(ctx, o.emoji, o.aviso, 'Ese usuario ya es administrador.')
      if (o.action === 'demote' && !who.admin) return say(ctx, o.emoji, o.aviso, 'Ese usuario no es administrador.')
      if (o.action !== 'promote' && who === findBot(sock, meta)) return say(ctx, o.emoji, o.aviso, o.bot)
      if (o.action === 'remove' && who === findParticipant(meta, sender)) return say(ctx, o.emoji, o.aviso, o.yo)
      try { await sock.groupParticipantsUpdate(from, [who.id], o.action) } catch { return say(ctx, o.emoji, o.aviso, o.fallo) }
      dropGroup(from)
      return tarjeta(ctx, {
        emoji: o.emoji, title: o.title, story: o.story, mentions: [who.id],
        lines: [`⧼${o.usuario[0]}⧽ *${o.usuario[1]}*::`, `> ${tag(who.id)}`, `⧼${o.responsable[0]}⧽ *Responsable*::`, `> ${tag(sender)} ${o.responsable[1]}`],
        tip: o.tip(p)
      })
    }
  }
}

const add: Plugin = {
  name: 'add', aliases: ['agregar'], description: 'Añadir a un usuario al grupo', usage: '<número> | responder a un mensaje', ...base,
  async run(ctx) {
    const { sock, from, sender, meta } = ctx
    const p = ctx.usedPrefix
    const target = getTarget(ctx.msg, ctx.args)
    if (!target) return say(ctx, '🦊', 'AGREGAR', `Indica el número del usuario o responde a su mensaje.\n\n> Usa *${p}agregar 521234567890*`)
    if (findParticipant(meta, target)) return say(ctx, '🦊', 'AGREGAR', 'Ese usuario ya está en el grupo.')
    let jid: string
    try {
      const [row] = await sock.onWhatsApp(target)
      if (!row?.exists) return say(ctx, '🦊', 'AGREGAR', 'Ese número no está registrado en WhatsApp.')
      jid = row.jid
    } catch { return say(ctx, '🦊', 'AGREGAR', 'No fue posible verificar el número indicado.') }
    let status: string
    try {
      const [res] = await sock.groupParticipantsUpdate(from, [jid], 'add')
      status = String(res?.status || '200')
    } catch { return say(ctx, '🦊', 'AGREGAR', 'No fue posible agregar al usuario.') }
    dropGroup(from)
    if (status === '200') {
      return tarjeta(ctx, {
        emoji: '🦊', title: 'USUARIO AGREGADO', story: 'Un nuevo integrante fue añadido al grupo.', mentions: [jid],
        lines: ['⧼🐾⧽ *Usuario agregado*::', `> ${tag(jid)}`, '⧼🎯⧽ *Responsable*::', `> ${tag(sender)} agregó al usuario.`],
        tip: `Para remover esta acción usa *${p}kick* (admins).`
      })
    }
    if (status === '403') { // privacidad: se le manda la invitación por privado
      const link = await inviteLink(sock, from)
      if (link) {
        await sock.sendMessage(jid, { text: `⧼🦊⧽ *INVITACIÓN*\n\n> Has sido invitado a unirte a *${meta.subject}*.\n\n> ${link}` }).catch(() => {})
        return say(ctx, '🦊', 'AGREGAR', 'La configuración de privacidad del usuario impidió agregarlo. Se le envió una invitación por mensaje privado.')
      }
    }
    if (status === '408') return say(ctx, '🦊', 'AGREGAR', 'El usuario salió recientemente del grupo y no puede ser agregado todavía.')
    return say(ctx, '🦊', 'AGREGAR', 'No fue posible agregar al usuario por sus configuraciones de privacidad.')
  }
}

// ───── Ajustes ─────
const setting = (o: { name: string; aliases: string[]; emoji: string; aviso: string; title: string; mode: 'announcement' | 'not_announcement'; description: string; story: (quien: string) => string; tip: (p: string) => string; fallo: string }): Plugin => ({
  name: o.name, aliases: o.aliases, description: o.description, ...base,
  async run(ctx) {
    try { await ctx.sock.groupSettingUpdate(ctx.from, o.mode) } catch { return say(ctx, o.emoji, o.aviso, o.fallo) }
    return tarjeta(ctx, { emoji: o.emoji, title: o.title, story: o.story(tag(ctx.sender)), tip: o.tip(ctx.usedPrefix) })
  }
})

const namegp: Plugin = {
  name: 'namegp', aliases: ['setnamegp'], description: 'Cambiar el nombre del grupo', usage: '<nuevo nombre>', ...base,
  async run(ctx) {
    const name = rest(ctx)
    if (!name) return say(ctx, '✏️', 'SETNAME', `Indica el nuevo nombre del grupo.\n\n> Usa *${ctx.usedPrefix}namegp <nuevo nombre>*`)
    if (name.length > 100) return say(ctx, '✏️', 'SETNAME', 'El nombre no puede superar los 100 caracteres.')
    try { await ctx.sock.groupUpdateSubject(ctx.from, name) } catch { return say(ctx, '✏️', 'SETNAME', 'No fue posible cambiar el nombre del grupo.') }
    dropGroup(ctx.from)
    return tarjeta(ctx, {
      emoji: '✏️', title: 'NOMBRE ACTUALIZADO', story: 'El nombre del grupo ha sido modificado.',
      lines: ['⧼🏷️⧽ *Nuevo nombre*::', `> ${name}`, '⧼🎯⧽ *Responsable*::', `> ${tag(ctx.sender)} actualizó el nombre.`]
    })
  }
}

const setdesc: Plugin = {
  name: 'setdesc', aliases: ['setdescripcion'], description: 'Cambiar la descripción del grupo', usage: '<nueva descripción>', ...base,
  async run(ctx) {
    const desc = rest(ctx)
    if (!desc) return say(ctx, '📝', 'SETDESC', `Indica la nueva descripción del grupo.\n\n> Usa *${ctx.usedPrefix}setdesc <nueva descripción>*`)
    if (desc.length > 2048) return say(ctx, '📝', 'SETDESC', 'La descripción no puede superar los 2048 caracteres.')
    try { await ctx.sock.groupUpdateDescription(ctx.from, desc) } catch { return say(ctx, '📝', 'SETDESC', 'No fue posible cambiar la descripción del grupo.') }
    dropGroup(ctx.from)
    return tarjeta(ctx, {
      emoji: '📝', title: 'DESCRIPCIÓN ACTUALIZADA', story: 'La descripción del grupo ha sido modificada.',
      lines: ['⧼🎯⧽ *Responsable*::', `> ${tag(ctx.sender)} actualizó la descripción.`]
    })
  }
}

const fotogp: Plugin = {
  name: 'fotogp', aliases: ['photogp'], description: 'Cambiar la foto del grupo (con una imagen o respondiendo a una)', usage: '(con foto adjunta, o respondiendo a una)', ...base,
  async run(ctx) {
    const { sock, from, msg } = ctx
    const info = getContext(msg)
    const target = msg.message?.imageMessage ? msg
      : info?.quotedMessage?.imageMessage ? { key: { remoteJid: from, id: info.stanzaId, participant: info.participant }, message: info.quotedMessage } : null
    if (!target) return say(ctx, '🖼️', 'FOTOGP', `Envía una imagen con *${ctx.usedPrefix}fotogp* como descripción, o responde a una imagen con *${ctx.usedPrefix}fotogp*.`)
    try { await sock.updateProfilePicture(from, (await lib.downloadMediaMessage(target, 'buffer', {})) as Buffer) }
    catch (err) { return say(ctx, '🖼️', 'FOTOGP', `No fue posible cambiar la foto del grupo: ${err instanceof Error ? err.message : err}`) }
    return tarjeta(ctx, {
      emoji: '🖼️', title: 'FOTO ACTUALIZADA', story: 'La foto del grupo ha sido modificada.',
      lines: ['⧼🎯⧽ *Responsable*::', `> ${tag(ctx.sender)} actualizó la foto.`]
    })
  }
}

const link: Plugin = {
  name: 'link', aliases: ['enlace'], description: 'Mostrar el enlace de invitación del grupo', group: true, botAdmin: true,
  async run(ctx) {
    const url = await inviteLink(ctx.sock, ctx.from, true)
    if (!url) return say(ctx, '⚙️', 'GRUPO - LINK', 'No fue posible obtener el enlace del grupo.')
    const text = card({
      emoji: '⚙️', title: 'GRUPO - LINK',
      story: 'Puedes usar este enlace para compartirlo, y gracias a ello posiblemente tengas más usuarios.',
      lines: ['⧼🪂⧽ *Link del grupo*::', `> ${url}`],
      tip: 'Puedes presionar el botón de abajo para copiar directamente el enlace.'
    })
    // Botón "Copiar enlace" (si este WhatsApp no lo soporta, el enlace ya va en el texto)
    if (typeof ctx.sock.sendMixedButtons === 'function') {
      try {
        await ctx.sock.sendMixedButtons(ctx.from, text, [{ name: 'cta_copy', params: { display_text: 'Copiar enlace', copy_code: url } }], { footer: 'Enlace de invitación del grupo', quoted: ctx.msg })
        return
      } catch { /* se manda como texto */ }
    }
    return ctx.reply(text)
  }
}

const hidetag: Plugin = {
  name: 'tag', aliases: ['hidetag', 'todos'], description: 'Menciona a todos de forma oculta', usage: '<mensaje>', group: true, admin: true,
  async run(ctx) {
    const q = getContext(ctx.msg)?.quotedMessage
    const text = rest(ctx) || q?.conversation || q?.extendedTextMessage?.text || q?.imageMessage?.caption || 'Atención a todos los miembros del grupo.'
    await ctx.sock.sendMessage(ctx.from, { text, mentions: ctx.meta.participants.map(p => p.id) })
  }
}

const del: Plugin = {
  name: 'del', aliases: ['eliminar'], description: 'Eliminar el mensaje al que respondes', usage: '(respondiendo a un mensaje)', group: true, admin: true,
  async run(ctx) {
    const { sock, from, msg, meta, isBotAdmin } = ctx
    const info = getContext(msg)
    if (!info?.stanzaId) return say(ctx, '🗑️', 'DEL', `Responde al mensaje que deseas eliminar.\n\n> Usa *${ctx.usedPrefix}del* respondiendo a un mensaje.`)
    const author: string | undefined = info.participant
    const isBotMsg = !!(author && findBot(sock, meta)?.ids.includes(jidNormalizedUser(author)))
    if (!isBotMsg && !isBotAdmin) return say(ctx, '🗑️', 'DEL', 'Necesito ser administrador del grupo para eliminar mensajes de otros usuarios.')
    try { await sock.sendMessage(from, { delete: { remoteJid: from, fromMe: isBotMsg, id: info.stanzaId, participant: author } }) } catch { return say(ctx, '🗑️', 'DEL', 'No fue posible eliminar el mensaje.') }
    if (isBotAdmin) await sock.sendMessage(from, { delete: msg.key }).catch(() => {})
  }
}

const del2: Plugin = {
  name: 'del2', description: 'Eliminar el mensaje al que respondes (el comando también desaparece)', usage: '(respondiendo a un mensaje)', group: true, admin: true,
  async run(ctx) {
    const { sock, from, msg, meta, isBotAdmin } = ctx
    const info = getContext(msg)
    if (!info?.stanzaId) return say(ctx, '🗑️', 'DEL2', `Responde al mensaje que deseas eliminar.\n\n> Usa *${ctx.usedPrefix}del2* respondiendo a un mensaje.`)
    const author: string | undefined = info.participant
    const isBotMsg = !!(author && findBot(sock, meta)?.ids.includes(jidNormalizedUser(author)))
    if (!isBotMsg && !isBotAdmin) return say(ctx, '🗑️', 'DEL2', 'Necesito ser administrador del grupo para eliminar mensajes de otros usuarios.')
    const [objetivo] = await Promise.allSettled([
      sock.sendMessage(from, { delete: { remoteJid: from, fromMe: isBotMsg, id: info.stanzaId, participant: author } }),
      sock.sendMessage(from, { delete: msg.key })
    ])
    if (objetivo.status === 'rejected') return say(ctx, '🗑️', 'DEL2', 'No fue posible eliminar el mensaje.')
  }
}


const del2t: Plugin = {
  name: 'del2t', description: 'Prueba de métodos para borrar sin rastro (1 a 11)', usage: '1-11 (respondiendo a un mensaje)', group: true, admin: true,
  async run(ctx) {
    const { sock, from, msg, meta, isBotAdmin } = ctx
    const info = getContext(msg)
    const modo = Number(ctx.args[0])
    if (!info?.stanzaId || !(modo >= 1 && modo <= 11)) return say(ctx, '🧪', 'DEL2T', `Responde a un mensaje con *${ctx.usedPrefix}del2t 1* hasta *${ctx.usedPrefix}del2t 11*.`)
    const author: string | undefined = info.participant
    const isBotMsg = !!(author && findBot(sock, meta)?.ids.includes(jidNormalizedUser(author)))
    if (modo >= 6 && modo <= 8 && !isBotMsg) return say(ctx, '🧪', 'DEL2T', 'Los métodos 6 al 8 editan el mensaje y solo funcionan con mensajes enviados por el propio bot.')
    if (!isBotMsg && !isBotAdmin) return say(ctx, '🧪', 'DEL2T', 'Necesito ser administrador del grupo para eliminar mensajes de otros usuarios.')
    const key = { remoteJid: from, fromMe: isBotMsg, id: info.stanzaId, participant: author }
    const revocar = (k: any, edit: string | null) => (sock as any).relayMessage(from, { protocolMessage: { key: k, type: 0 } }, { messageId: (lib as any).generateMessageID(), additionalAttributes: edit ? { edit } : {} })
    try {
      if (modo === 1) await sock.sendMessage(from, { delete: key })
      if (modo === 2) await revocar(key, '7')
      if (modo === 3) await revocar({ ...key, fromMe: true }, '7')
      if (modo === 4) { const { participant, ...sinParticipante } = key; await sock.sendMessage(from, { delete: sinParticipante }) }
      if (modo === 5) { await sock.sendMessage(from, { delete: key }); await revocar(key, '7') }
      if (modo === 9) await revocar(key, null)
      if (modo === 10) await revocar(key, '8')
      if (modo === 11) await revocar({ ...key, fromMe: true }, null)
      if (modo === 6) await sock.sendMessage(from, { text: '', edit: key })
      if (modo === 7) await sock.sendMessage(from, { text: '\u200e', edit: key })
      if (modo === 8) await sock.sendMessage(from, { text: '\u2800', edit: key })
    } catch (err) { return say(ctx, '🧪', 'DEL2T', `El método ${modo} falló: ${err instanceof Error ? err.message : err}`) }
    await sock.sendMessage(from, { delete: msg.key }).catch(() => {})
  }
}


// ═════════ Control ═════════
export const LIMIT = 3 // advertencias para la expulsión

// ═════════ Advertencias ═════════
const warn: Plugin = {
  name: 'warn', aliases: ['advertir'], description: 'Advertir a un usuario (3 advertencias lo expulsan)', usage: '@usuario | responder', group: true, admin: true,
  async run(ctx) {
    const { sock, from, sender, meta, isBotAdmin } = ctx
    const p = ctx.usedPrefix
    const target = getTarget(ctx.msg, ctx.args)
    if (!target) return say(ctx, '🦑', 'WARN', `Menciona a un usuario o responde a su mensaje.\n\n> Usa *${p}warn @usuario*`)
    const who = await findMember(sock, from, meta, target)
    if (!who) return say(ctx, '🦑', 'WARN', 'Ese usuario no está en el grupo.')
    if (who.admin) return say(ctx, '🦑', 'WARN', 'No es posible advertir a un administrador.')
    let total: number
    try { total = await addWarn(from, numberOf(who)) } catch { return say(ctx, '🦑', 'WARN', 'No fue posible registrar la advertencia. Intenta nuevamente.') }
    const alLimite = total >= LIMIT
    let kicked = false
    if (alLimite && isBotAdmin) {
      try { await sock.groupParticipantsUpdate(from, [who.id], 'remove'); await removeWarns(from, numberOf(who)); dropGroup(from); kicked = true } catch { /* queda advertido */ }
    }
    return tarjeta(ctx, {
      emoji: '🦑', title: 'USUARIO ADVERTIDO', mentions: [who.id],
      story: kicked ? 'El usuario alcanzó el límite de advertencias y fue expulsado del grupo.'
        : alLimite ? 'El usuario alcanzó el límite de advertencias, pero no fue posible expulsarlo.'
        : 'Un integrante ha recibido una advertencia formal.',
      lines: [
        '⧼🌻⧽ *Usuario advertido*::', `> ${tag(who.id)}`,
        '⧼🫯⧽ *Responsable*::', `> ${tag(sender)} advirtió al usuario.`,
        '⧼📊⧽ *Advertencias*::', `> ${Math.min(total, LIMIT)}/${LIMIT}${kicked ? ' (usuario expulsado)' : ''}`
      ],
      tip: `Para remover esta acción usa *${p}unwarn* (admins).`
    })
  }
}

const warns: Plugin = {
  name: 'warns', aliases: ['advertencias'], description: 'Ver las advertencias de un usuario', usage: '[@usuario]', group: true,
  async run(ctx) {
    const meta = await getGroup(ctx.sock, ctx.from)
    const who = await findMember(ctx.sock, ctx.from, meta, getTarget(ctx.msg, ctx.args) || ctx.sender)
    if (!who) return say(ctx, '📊', 'WARNS', 'Ese usuario no está en el grupo.')
    const total = await getWarns(ctx.from, numberOf(who))
    return ctx.reply({
      text: card({ emoji: '📊', title: 'ADVERTENCIAS', story: `${tag(who.id)} tiene ${Math.min(total, LIMIT)}/${LIMIT} advertencia${total === 1 ? '' : 's'}.`, tip: `Usa *${ctx.usedPrefix}warn* para advertir o *${ctx.usedPrefix}unwarn* para retirar (admins).` }),
      mentions: [who.id]
    })
  }
}

const unwarn: Plugin = {
  name: 'unwarn', aliases: ['quitarwarn'], description: 'Quitar advertencias: 1, 2 o all', usage: '1 | 2 | all @usuario', group: true, admin: true,
  async run(ctx) {
    const p = ctx.usedPrefix
    const a = ctx.args.map(x => x.toLowerCase()).map(x => (['all', 'todas', 'todo', 'todos'].includes(x) ? 'all' : x)).find(x => x === 'all' || (/^\d{1,3}$/.test(x) && Number(x) >= 1))
    if (!a) return say(ctx, '🧹', 'UNWARN', `Indica cuántas advertencias quitar:\n\n> *${p}unwarn 1* → quita una\n> *${p}unwarn 2* → quita dos\n> *${p}unwarn all* → quita todas\n\nMenciona al usuario o responde a su mensaje.\nEj: *${p}unwarn 1 @usuario*`)
    const target = getTarget(ctx.msg, ctx.args)
    if (!target) return say(ctx, '🧹', 'UNWARN', `Menciona a un usuario o responde a su mensaje.\n\n> Ej: *${p}unwarn 1 @usuario*`)
    const who = await findMember(ctx.sock, ctx.from, ctx.meta, target)
    let res
    try { res = await removeWarns(ctx.from, who ? numberOf(who) : target.split('@')[0], a === 'all' ? Infinity : Number(a)) } catch { return say(ctx, '🧹', 'UNWARN', 'No fue posible retirar las advertencias. Intenta nuevamente.') }
    if (!res.before) return say(ctx, '🧹', 'UNWARN', 'Ese usuario no tiene advertencias registradas.')
    const id = who ? who.id : target
    const cuantas = res.removed === 1 ? '1 advertencia' : `${res.removed} advertencias`
    return tarjeta(ctx, {
      emoji: '🧹', title: 'ADVERTENCIAS RETIRADAS', mentions: [id],
      story: a === 'all' ? 'Se han eliminado todas las advertencias del usuario.' : `Se ${res.removed === 1 ? 'ha eliminado 1 advertencia' : `han eliminado ${res.removed} advertencias`} del usuario.`,
      lines: ['⧼🌿⧽ *Usuario*::', `> ${tag(id)}`, '⧼🫯⧽ *Responsable*::', `> ${tag(ctx.sender)} retiró ${cuantas}.`, '⧼📊⧽ *Advertencias restantes*::', `> ${res.left}`],
      tip: `Para advertir nuevamente usa *${p}warn* (admins).`
    })
  }
}

const warnlist: Plugin = {
  name: 'warnlist', aliases: ['listawarns'], description: 'Usuarios advertidos del grupo', group: true,
  async run(ctx) {
    const [meta, list] = await Promise.all([getGroup(ctx.sock, ctx.from), listWarns(ctx.from)])
    if (!list.length) return say(ctx, '📋', 'WARNLIST', 'Nadie tiene advertencias en este grupo.')
    const mentions: string[] = []
    const lines = list.slice(0, 40).map(({ user, total }) => {
      const jid = meta.participants.find(p => p.ids.some(i => i.split('@')[0] === user))?.id || `${user}@s.whatsapp.net`
      mentions.push(jid)
      return `> ${tag(jid)} ${Math.min(total, LIMIT)}/${LIMIT}`
    })
    if (list.length > 40) lines.push(`> ...y ${list.length - 40} más`)
    return ctx.reply({ text: card({ emoji: '📋', title: 'USUARIOS ADVERTIDOS', lines, tip: `Usa *${ctx.usedPrefix}warn* para advertir o *${ctx.usedPrefix}unwarn* para retirar (admins).` }), mentions })
  }
}

// ═════════ Listas: silenciados (ban) y vetados (vetar) ═════════
// Guardan todos los números conocidos del usuario (teléfono y LID) para que coincida venga como venga.
type Key = 'silenciados' | 'vetados'
interface Entry { ids: string[]; por: string; fecha: number }
const listOf = (g: string, key: Key): Entry[] => (Array.isArray(groupCfg(g)[key]) ? groupCfg(g)[key] : [])

export function inList(group: string, key: Key, jid: string): boolean {
  const n = number(jid)
  return !!n && listOf(group, key).some(e => e.ids.some(i => i === n || normNumber(i) === normNumber(n)))
}

interface ListaOpts {
  put: string; remove: string; aliases: string[]; emoji: string; kick?: boolean
  descPut: string; descRemove: string
  tituloPoner: string; tituloQuitar: string; relatoPoner: string; relatoQuitar: string
  tipPoner: (p: string) => string
  avisoBotAdmin?: string // aviso extra si el bot no es admin
  yaEnLista?: string
}

function listCommands(key: Key, o: ListaOpts): Plugin[] {
  const put: Plugin = {
    name: o.put, aliases: o.aliases, description: o.descPut, usage: '@usuario | responder a un mensaje', group: true, admin: true, botAdmin: !!o.kick,
    async run(ctx) {
      const { sock, from, sender, meta } = ctx
      const aviso = o.put.toUpperCase()
      const target = getTarget(ctx.msg, ctx.args)
      if (!target) return say(ctx, o.emoji, aviso, `Menciona a un usuario o responde a su mensaje.\n\n> Usa *${ctx.usedPrefix}${o.put} @usuario*`)
      const who = await findMember(sock, from, meta, target)
      if (!who) return say(ctx, o.emoji, aviso, 'Ese usuario no está en el grupo.')
      if (who.admin) return say(ctx, o.emoji, aviso, 'No es posible hacerlo con un administrador.')
      if (who === findBot(sock, meta)) return say(ctx, o.emoji, aviso, 'No puedes hacerlo con el propio bot.')
      if (who === findParticipant(meta, sender)) return say(ctx, o.emoji, aviso, 'No puedes hacerlo contigo mismo.')
      if (who.ids.some(i => inList(from, key, i))) return say(ctx, o.emoji, aviso, 'Ese usuario ya está en esta lista.')
      const ids = [...new Set(who.ids.map(number).filter(Boolean))]
      await setGroupCfg(from, key, [...listOf(from, key), { ids, por: number(sender), fecha: Date.now() }])
      if (o.kick) { try { await sock.groupParticipantsUpdate(from, [who.id], 'remove'); dropGroup(from) } catch { return say(ctx, o.emoji, aviso, 'Lo agregué a la lista de vetados, pero no pude expulsarlo ahora.') } }
      const lines = ['⧼🦉⧽ *Usuario*::', `> ${tag(who.id)}`, '⧼🫯⧽ *Responsable*::', `> ${tag(sender)} hizo esta acción.`]
      if (o.avisoBotAdmin && !ctx.isBotAdmin) lines.push('⧼⚠️⧽ *Aviso*::', `> ${o.avisoBotAdmin}`)
      return tarjeta(ctx, { emoji: o.emoji, title: o.tituloPoner, story: o.relatoPoner, lines, tip: o.tipPoner(ctx.usedPrefix), mentions: [who.id] })
    }
  }
  const remove: Plugin = {
    name: o.remove, description: o.descRemove, usage: '@usuario | responder a un mensaje', group: true, admin: true,
    async run(ctx) {
      const aviso = o.remove.toUpperCase()
      const target = getTarget(ctx.msg, ctx.args)
      if (!target) return say(ctx, '✅', aviso, `Menciona a un usuario o responde a su mensaje.\n\n> Usa *${ctx.usedPrefix}${o.remove} @usuario*`)
      const who = await findMember(ctx.sock, ctx.from, ctx.meta, target)
      const nums = (who ? who.ids : [target]).map(number)
      const before = listOf(ctx.from, key)
      const next = before.filter(e => !e.ids.some(i => nums.includes(i)))
      if (next.length === before.length) return say(ctx, '✅', aviso, 'Ese usuario no está en esta lista.')
      await setGroupCfg(ctx.from, key, next.length ? next : false)
      const id = who ? who.id : target
      return tarjeta(ctx, {
        emoji: '✅', title: o.tituloQuitar, story: o.relatoQuitar, mentions: [id],
        lines: ['⧼🦉⧽ *Usuario*::', `> ${tag(id)}`, '⧼🫯⧽ *Responsable*::', `> ${tag(ctx.sender)} hizo esta acción.`]
      })
    }
  }
  return [put, remove]
}

// Silenciados: el bot (siendo admin) borra lo que escriban. Vetados: si vuelven a entrar, se les saca.
const effects: Plugin = {
  async before({ sock, msg, from, sender, isGroup, isOwner }) {
    if (!isGroup || msg.key.fromMe || isOwner || groupCfg(from).apagado || !inList(from, 'silenciados', sender)) return
    const meta = await getGroup(sock, from)
    if (!findBot(sock, meta)?.admin || findParticipant(meta, sender)?.admin) return
    try { await sock.sendMessage(from, { delete: msg.key }); return true } catch { return }
  },
  start(sock) {
    sock.ev.on('group-participants.update', async (u: any) => {
      if (u.action !== 'add' || !groupCfg(u.id).vetados) return
      try {
        const meta = await getGroup(sock, u.id, true)
        const out = (u.participants || [])
          .map((p: any) => (typeof p === 'string' ? p : p?.phoneNumber || p?.jid || p?.id))
          .filter((jid: string) => jid && inList(u.id, 'vetados', jid))
          .map((jid: string) => findParticipant(meta, jid)?.id || jid)
        if (out.length) { await sock.groupParticipantsUpdate(u.id, out, 'remove'); dropGroup(u.id) }
      } catch (err) { console.log(`[vetados] ${u.id}:`, err instanceof Error ? err.message : err) }
    })
  }
}

// ═════════ Interruptores: antilink y onlyadmin ═════════
/** Textos de un interruptor (diseño de MaxiProyec): un título, relato y tip para cuando se activa y otros para cuando se desactiva. */
export interface DisenoInterruptor {
  on: { title: string; story: string; tip: string | string[] }
  off: { title: string; story: string; tip: string | string[] }
}

/** on/off guardado en el grupo. Lo reutiliza bienvenida.ts */
export async function toggle(ctx: Ctx, key: string, emoji: string, title: string, option = (ctx.args[0] || '').toLowerCase(), design?: DisenoInterruptor) {
  const active = !!groupCfg(ctx.from)[key]
  const cmd = `${ctx.usedPrefix}${ctx.command}`
  if (option !== 'on' && option !== 'off') return ctx.reply(notice(emoji, title, `Estado actual: *${active ? 'activado' : 'desactivado'}*.\n\n> Usa *${cmd} on* o *${cmd} off*.`))
  const on = option === 'on'
  if (on === active) return ctx.reply(notice(emoji, title, `Esta función ya se encuentra ${active ? 'activada' : 'desactivada'}.`))
  await setGroupCfg(ctx.from, key, on)
  const d = design?.[on ? 'on' : 'off']
  return ctx.reply({
    text: card({ emoji, title: d?.title ?? `${title} ${on ? 'ACTIVADO' : 'DESACTIVADO'}`, story: d?.story, lines: ['⧼🫯⧽ *Responsable*::', `> ${tag(ctx.sender)} hizo esta acción.`], tip: d?.tip }),
    mentions: [ctx.sender]
  })
}

const INVITE = /chat\.whatsapp\.com\/([A-Za-z0-9]{20,24})/i

const antilink: Plugin = {
  name: 'antilink', description: 'Expulsar a quien envíe enlaces de otros grupos', usage: 'on | off', group: true, admin: true, botAdmin: true,
  run: ctx => toggle(ctx, 'antilink', '🛡️', 'ANTILINK', undefined, {
    on: { title: 'ANTILINK ACTIVADO', story: 'Quien envíe un enlace de invitación a otros grupos será expulsado automáticamente. Los administradores quedan exentos.', tip: `Para desactivarlo usa *${ctx.usedPrefix}antilink off* (admins).` },
    off: { title: 'ANTILINK DESACTIVADO', story: 'Los enlaces de invitación a otros grupos ya no serán sancionados.', tip: `Para activarlo nuevamente usa *${ctx.usedPrefix}antilink on* (admins).` }
  }),
  async before({ sock, msg, body, from, sender, isGroup, isOwner }) {
    if (!isGroup || msg.key.fromMe || isOwner) return
    const cfg = groupCfg(from)
    if (!cfg.antilink || cfg.apagado) return
    const m = INVITE.exec(body)
    if (!m) return
    const meta = await getGroup(sock, from)
    if (!findBot(sock, meta)?.admin) return
    const author = await findMember(sock, from, meta, sender)
    if (author?.admin || (await inviteCode(sock, from)) === m[1]) return // admins y el link de este mismo grupo se permiten
    try { await sock.groupParticipantsUpdate(from, [author?.id || sender], 'remove') } catch { return }
    await sock.sendMessage(from, { text: notice('🛡️', 'ANTILINK', `${tag(sender)} fue eliminado por enviar un enlace de otro grupo.`), mentions: [sender] }).catch(() => {})
    return true
  }
}

const onlyadmin: Plugin = {
  name: 'onlyadmin', aliases: ['soloadmin'], description: 'El bot solo responde a los administradores', usage: 'on | off', group: true, admin: true,
  run: ctx => toggle(ctx, 'soloAdmins', '🐲', 'ADMIN - BOT', undefined, { // el handler ya respeta `soloAdmins`
    on: { title: 'ADMIN - BOT', story: 'Un administrador colocó el bot para que únicamente los admins puedan utilizarlo.', tip: `Para remover esta acción usa *${ctx.usedPrefix}onlyadmin off* (admins).` },
    off: { title: 'BOT - TODOS', story: 'Un administrador permitió que todos los miembros utilicen el bot nuevamente.', tip: `Para restringirlo nuevamente usa *${ctx.usedPrefix}onlyadmin on* (admins).` }
  })
}


const setprimary: Plugin = {
  name: 'setprimary', aliases: ['botprincipal'], description: 'Elegir qué bot responde en el grupo', usage: '[@bot | off | estado]', group: true, admin: true,
  async run(ctx) {
    const { sock, from, sender } = ctx
    const p = ctx.usedPrefix
    const option = (ctx.args[0] || '').toLowerCase()
    const current: string | undefined = groupCfg(from).principal

    if (option === 'estado' || option === 'status') {
      return say(ctx, '🎖️', 'BOT PRINCIPAL', current ? `El bot principal de este grupo es *${current}*.` : 'Este grupo no tiene un bot principal: todos los bots pueden responder.')
    }
    if (['off', 'all', 'todos', 'reset', 'quitar'].includes(option)) {
      if (!current) return say(ctx, '🎖️', 'BOT PRINCIPAL', 'Este grupo no tiene un bot principal.')
      await setGroupCfg(from, 'principal', false)
      return tarjeta(ctx, {
        emoji: '🎖️', title: 'BOTS LIBRES', story: 'Se quitó el bot principal. Ahora todos los bots del grupo pueden responder.',
        lines: ['⧼🫯⧽ *Responsable*::', `> ${tag(sender)} hizo esta acción.`], tip: `Para elegir uno usa *${p}setprimary @bot* (admins).`
      })
    }

    const meta = await getGroup(sock, from, true)
    const target = getTarget(ctx.msg, ctx.args)
    let chosen = number(sock.user?.id)
    if (target) {
      const who = findParticipant(meta, target)
      if (!who) return say(ctx, '🎖️', 'BOT PRINCIPAL', 'No encontré a ese bot en este grupo. Menciónalo o responde a uno de sus mensajes.')
      const local = [sock, socketPrincipal(), ...socketsSubbots().map(x => x.sock)]
        .find(s => s?.user && [s.user.id, s.user.lid].filter(Boolean).some((id: string) => who.ids.includes(jidNormalizedUser(id))))
      const phone = who.ids.find(id => id.endsWith('@s.whatsapp.net'))
      if (!local && !phone) return say(ctx, '🎖️', 'BOT PRINCIPAL', `No pude saber el número de ese bot. Escríbelo completo: *${p}setprimary 521XXXXXXXXXX*`)
      chosen = number(local ? local.user.id : phone)
    }
    if (chosen === current) return say(ctx, '🎖️', 'BOT PRINCIPAL', `El bot *${chosen}* ya es el principal de este grupo.`)

    await setGroupCfg(from, 'principal', chosen)
    return tarjeta(ctx, {
      emoji: '🎖️', title: 'BOT PRINCIPAL', story: 'Desde ahora solo este bot responderá en el grupo.',
      lines: [`⧼🤖⧽ *Bot*:: ${chosen}`, '', '⧼🫯⧽ *Responsable*::', `> ${tag(sender)} hizo esta acción.`],
      tip: `Para que vuelvan a responder todos usa *${p}setprimary off* (admins).`
    })
  }
}

export default [
  setprimary,
  add,
  memberAction({
    name: 'kick', aliases: ['expulsar'], action: 'remove', emoji: '😿', title: 'USUARIO ELIMINADO', aviso: 'KICK', description: 'Eliminar a un usuario del grupo',
    story: 'Un integrante menos en el grupo...', usuario: ['🦉', 'Usuario eliminado'], responsable: ['🦖', 'eliminó al usuario.'],
    tip: p => `Para remover esta acción usa *${p}agregar* (admins).`,
    yo: 'No puedes eliminarte a ti mismo.', bot: 'No es posible eliminar al propio bot.', fallo: 'No fue posible eliminar al usuario.'
  }),
  memberAction({
    name: 'promote', aliases: ['promover'], action: 'promote', emoji: '🚂', title: 'NUEVO ADMIN', aviso: 'PROMOTE', description: 'Dar admin a un miembro',
    story: 'Un nuevo administrador ha llegado a este grupo.', usuario: ['🎲', 'Nuevo admin'], responsable: ['🎯', 'le otorgó admin.'],
    tip: p => `Para remover esta acción usa *${p}demote* (admins).`,
    yo: '', bot: '', fallo: 'No fue posible otorgar el rol de administrador.'
  }),
  memberAction({
    name: 'demote', aliases: ['degradar'], action: 'demote', emoji: '🍂', title: 'ADMIN REMOVIDO', aviso: 'DEMOTE', description: 'Quitar el admin a un miembro',
    story: 'Un administrador ha dejado de serlo en este grupo.', usuario: ['🥀', 'Admin removido'], responsable: ['🎯', 'le retiró el admin.'],
    tip: p => `Para otorgar el rol nuevamente usa *${p}promote* (admins).`,
    yo: '', bot: 'No es posible retirar el rol al propio bot.', fallo: 'No fue posible retirar el rol de administrador.'
  }),
  setting({ name: 'open', aliases: ['abrir'], emoji: '🔓', aviso: 'OPEN', title: 'GRUPO ABIERTO', mode: 'not_announcement', description: 'Abrir el grupo: todos pueden escribir',
    story: q => `El grupo fue abierto por ${q}. Todos los miembros pueden escribir nuevamente.`, tip: p => `Para cerrar el grupo usa *${p}close* (admins).`, fallo: 'No fue posible abrir el grupo.' }),
  setting({ name: 'close', aliases: ['cerrar'], emoji: '⏱️', aviso: 'CLOSE', title: 'GRUPO CERRADO', mode: 'announcement', description: 'Cerrar el grupo: solo escriben los admins',
    story: q => `El grupo fue cerrado por ${q}. Podrán volver a escribir cuando el grupo esté abierto.`, tip: p => `Para abrir el grupo usa *${p}open* (admins).`, fallo: 'No fue posible cerrar el grupo.' }),
  namegp, setdesc, fotogp, link, hidetag, del, del2, del2t,
  warn, warns, unwarn, warnlist,
  ...listCommands('silenciados', {
    put: 'ban', remove: 'unban', aliases: ['silenciar', 'mute'], emoji: '🔇', descPut: 'Silenciar: se borra todo lo que escriba', descRemove: 'Quitar el silencio a un usuario',
    tituloPoner: 'USUARIO SILENCIADO', tituloQuitar: 'SILENCIO RETIRADO',
    relatoPoner: 'Todo lo que escriba este usuario será borrado por el bot.', relatoQuitar: 'El usuario ya puede escribir con normalidad.',
    tipPoner: p => `Para quitarlo usa *${p}unban @usuario* (admins).`, avisoBotAdmin: 'Necesito ser administrador para borrar sus mensajes.'
  }),
  ...listCommands('vetados', {
    put: 'vetar', remove: 'unvetar', aliases: ['banpermanente'], emoji: '⛔', kick: true, descPut: 'Expulsar y sacarlo si vuelve a entrar', descRemove: 'Quitar el veto: ya puede volver a entrar',
    tituloPoner: 'USUARIO VETADO', tituloQuitar: 'VETO RETIRADO',
    relatoPoner: 'Fue expulsado y si vuelve a entrar al grupo lo saco otra vez.', relatoQuitar: 'El usuario ya puede volver a entrar al grupo.',
    tipPoner: p => `Para quitarlo usa *${p}unvetar @usuario* (admins).`
  }),
  effects, antilink, onlyadmin
] satisfies Plugin[]
