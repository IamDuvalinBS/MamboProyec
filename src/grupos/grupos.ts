// Comandos de grupos en un solo archivo (sin tocar core):
//  admin:    add kick promote demote open close namegp setdesc fotogp link tag del
//  control:  warn warns unwarn warnlist · ban unban (silencio) · vetar unvetar · antilink · onlyadmin
import { lib, jidNormalizedUser } from '../../core/baileys.js'
import { col, addWarn, getWarns, removeWarns, groupCfg, setGroupCfg } from '../../core/database.js'
import { getGroup, findBot, findParticipant, dropGroup, numberOf } from '../../core/groups.js'
import { card } from '../../core/style.js'
import { getTarget, getContext, tag, number, normNumber } from '../../core/utils.js'
import type { Ctx, Plugin, GroupMeta, Participant, Sock } from '../../core/types.js'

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
const rest = (ctx: Ctx) => ctx.body.replace(/^\S+\s*/, '').trim() // texto tras el comando (conserva saltos de línea)
const base = { group: true, admin: true, botAdmin: true } as const

/** Aviso con tarjeta: quién lo hizo y (opcional) sobre quién. */
const done = (ctx: Ctx, emoji: string, title: string, story: string, who?: string) =>
  ctx.reply({
    text: card({ emoji, title, story, lines: [...(who ? ['⧼🐾⧽ *Usuario*::', `> ${tag(who)}`] : []), '⧼🎯⧽ *Responsable*::', `> ${tag(ctx.sender)}`] }),
    mentions: who ? [who, ctx.sender] : [ctx.sender]
  })

// ───── Miembros ─────
// kick / promote / demote comparten: buscar al objetivo, validar, ejecutar y avisar
function memberAction(o: { name: string; aliases: string[]; action: 'remove' | 'promote' | 'demote'; emoji: string; title: string; story: string; description: string }): Plugin {
  return {
    name: o.name, aliases: o.aliases, description: o.description, usage: '@usuario | responder a un mensaje', ...base,
    async run(ctx) {
      const { sock, from, sender, meta } = ctx
      const target = getTarget(ctx.msg, ctx.args)
      if (!target) return say(ctx, o.emoji, o.title, `Menciona a un usuario o responde a su mensaje.\n\n> Usa *${ctx.usedPrefix}${o.name} @usuario*`)
      const who = await findMember(sock, from, meta, target)
      if (!who) return say(ctx, o.emoji, o.title, 'Ese usuario no está en el grupo.')
      if (o.action !== 'promote' && who === findBot(sock, meta)) return say(ctx, o.emoji, o.title, 'No es posible hacerlo con el propio bot.')
      if (o.action === 'remove' && who === findParticipant(meta, sender)) return say(ctx, o.emoji, o.title, 'No puedes eliminarte a ti mismo.')
      if (o.action === 'promote' && who.admin) return say(ctx, o.emoji, o.title, 'Ese usuario ya es administrador.')
      if (o.action === 'demote' && !who.admin) return say(ctx, o.emoji, o.title, 'Ese usuario no es administrador.')
      try { await sock.groupParticipantsUpdate(from, [who.id], o.action) } catch { return say(ctx, o.emoji, o.title, 'No fue posible completar la acción.') }
      dropGroup(from)
      return done(ctx, o.emoji, o.title, o.story, who.id)
    }
  }
}

const add: Plugin = {
  name: 'add', aliases: ['agregar'], description: 'Añadir a un usuario al grupo', usage: '<número> | responder a un mensaje', ...base,
  async run(ctx) {
    const { sock, from, meta } = ctx
    const target = getTarget(ctx.msg, ctx.args)
    if (!target) return say(ctx, '🦊', 'AGREGAR', `Indica el número del usuario.\n\n> Usa *${ctx.usedPrefix}add 521234567890*`)
    if (findParticipant(meta, target)) return say(ctx, '🦊', 'AGREGAR', 'Ese usuario ya está en el grupo.')
    try {
      const [row] = await sock.onWhatsApp(target)
      if (!row?.exists) return say(ctx, '🦊', 'AGREGAR', 'Ese número no está registrado en WhatsApp.')
      const [res] = await sock.groupParticipantsUpdate(from, [row.jid], 'add')
      const status = String(res?.status || '200')
      dropGroup(from)
      if (status === '200') return done(ctx, '🦊', 'USUARIO AGREGADO', 'Un nuevo integrante fue añadido al grupo.', row.jid)
      if (status === '403') { // privacidad: se le manda la invitación por privado
        const link = await inviteLink(sock, from)
        if (link) {
          await sock.sendMessage(row.jid, { text: `⧼🦊⧽ *INVITACIÓN*\n\n> Has sido invitado a unirte a *${meta.subject}*.\n\n> ${link}` }).catch(() => {})
          return say(ctx, '🦊', 'AGREGAR', 'Por su privacidad no pude agregarlo; le envié una invitación por mensaje privado.')
        }
      }
      return say(ctx, '🦊', 'AGREGAR', status === '408' ? 'Salió hace poco del grupo y no puede ser agregado todavía.' : 'No fue posible agregarlo por sus configuraciones de privacidad.')
    } catch { return say(ctx, '🦊', 'AGREGAR', 'No fue posible agregar al usuario.') }
  }
}

// ───── Ajustes ─────
const setting = (name: string, aliases: string[], emoji: string, title: string, mode: 'announcement' | 'not_announcement', story: string): Plugin => ({
  name, aliases, description: mode === 'announcement' ? 'Cerrar el grupo: solo escriben los admins' : 'Abrir el grupo: todos pueden escribir', ...base,
  async run(ctx) {
    try { await ctx.sock.groupSettingUpdate(ctx.from, mode) } catch { return say(ctx, emoji, title, 'No fue posible cambiar el grupo.') }
    return done(ctx, emoji, title, story)
  }
})

const namegp: Plugin = {
  name: 'namegp', aliases: ['setnamegp'], description: 'Cambiar el nombre del grupo', usage: '<nuevo nombre>', ...base,
  async run(ctx) {
    const name = rest(ctx)
    if (!name || name.length > 100) return say(ctx, '✏️', 'NOMBRE', 'Indica el nuevo nombre (máximo 100 caracteres).')
    try { await ctx.sock.groupUpdateSubject(ctx.from, name) } catch { return say(ctx, '✏️', 'NOMBRE', 'No fue posible cambiarlo.') }
    dropGroup(ctx.from)
    return done(ctx, '✏️', 'NOMBRE ACTUALIZADO', `Nuevo nombre: *${name}*`)
  }
}

const setdesc: Plugin = {
  name: 'setdesc', aliases: ['setdescripcion'], description: 'Cambiar la descripción del grupo', usage: '<nueva descripción>', ...base,
  async run(ctx) {
    const desc = rest(ctx)
    if (!desc || desc.length > 2048) return say(ctx, '📝', 'DESCRIPCIÓN', 'Indica la nueva descripción (máximo 2048 caracteres).')
    try { await ctx.sock.groupUpdateDescription(ctx.from, desc) } catch { return say(ctx, '📝', 'DESCRIPCIÓN', 'No fue posible cambiarla.') }
    return done(ctx, '📝', 'DESCRIPCIÓN ACTUALIZADA', 'La descripción del grupo fue modificada.')
  }
}

const fotogp: Plugin = {
  name: 'fotogp', aliases: ['photogp'], description: 'Cambiar la foto del grupo (con una imagen o respondiendo a una)', ...base,
  async run(ctx) {
    const { sock, from, msg } = ctx
    const info = getContext(msg)
    const target = msg.message?.imageMessage ? msg
      : info?.quotedMessage?.imageMessage ? { key: { remoteJid: from, id: info.stanzaId, participant: info.participant }, message: info.quotedMessage } : null
    if (!target) return say(ctx, '🖼️', 'FOTO', 'Envía una imagen con *.fotogp* o responde a una imagen con *.fotogp*.')
    try { await sock.updateProfilePicture(from, (await lib.downloadMediaMessage(target, 'buffer', {})) as Buffer) }
    catch (err) { return say(ctx, '🖼️', 'FOTO', `No fue posible cambiar la foto: ${err instanceof Error ? err.message : err}`) }
    return done(ctx, '🖼️', 'FOTO ACTUALIZADA', 'La foto del grupo fue modificada.')
  }
}

const link: Plugin = {
  name: 'link', aliases: ['enlace'], description: 'Mostrar el enlace de invitación del grupo', group: true, botAdmin: true,
  async run(ctx) {
    const url = await inviteLink(ctx.sock, ctx.from, true)
    return url ? ctx.reply(card({ emoji: '⚙️', title: 'GRUPO - LINK', lines: ['⧼🪂⧽ *Link del grupo*::', `> ${url}`] })) : say(ctx, '⚙️', 'LINK', 'No fue posible obtener el enlace.')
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
    if (!info?.stanzaId) return say(ctx, '🗑️', 'DEL', 'Responde al mensaje que quieres eliminar.')
    const author: string | undefined = info.participant
    const isBotMsg = !!(author && findBot(sock, meta)?.ids.includes(jidNormalizedUser(author)))
    if (!isBotMsg && !isBotAdmin) return say(ctx, '🗑️', 'DEL', 'Necesito ser admin para borrar mensajes de otros.')
    try { await sock.sendMessage(from, { delete: { remoteJid: from, fromMe: isBotMsg, id: info.stanzaId, participant: author } }) } catch { return say(ctx, '🗑️', 'DEL', 'No fue posible eliminarlo.') }
    if (isBotAdmin) await sock.sendMessage(from, { delete: msg.key }).catch(() => {})
  }
}


// ═════════ Control ═════════
const LIMIT = 3 // advertencias para la expulsión

// ═════════ Advertencias ═════════
const warn: Plugin = {
  name: 'warn', aliases: ['advertir'], description: 'Advertir a un usuario (3 advertencias lo expulsan)', usage: '@usuario | responder', group: true, admin: true,
  async run(ctx) {
    const { sock, from, sender, meta, isBotAdmin } = ctx
    const target = getTarget(ctx.msg, ctx.args)
    if (!target) return say(ctx, '🦑', 'WARN', 'Menciona a un usuario o responde a su mensaje.')
    const who = await findMember(sock, from, meta, target)
    if (!who) return say(ctx, '🦑', 'WARN', 'Ese usuario no está en el grupo.')
    if (who.admin) return say(ctx, '🦑', 'WARN', 'No es posible advertir a un administrador.')
    const total = await addWarn(from, numberOf(who))
    let kicked = false
    if (total >= LIMIT && isBotAdmin) {
      try { await sock.groupParticipantsUpdate(from, [who.id], 'remove'); await removeWarns(from, numberOf(who)); dropGroup(from); kicked = true } catch { /* queda advertido */ }
    }
    return ctx.reply({
      text: card({ emoji: '🦑', title: 'USUARIO ADVERTIDO', story: kicked ? 'Llegó al límite de advertencias y fue expulsado.' : 'Un integrante recibió una advertencia.',
        lines: ['⧼🌻⧽ *Usuario*::', `> ${tag(who.id)}`, '⧼📊⧽ *Advertencias*::', `> ${Math.min(total, LIMIT)}/${LIMIT}`, '⧼🫯⧽ *Responsable*::', `> ${tag(sender)}`] }),
      mentions: [who.id, sender]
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
    return ctx.reply({ text: card({ emoji: '📊', title: 'ADVERTENCIAS', story: `${tag(who.id)} tiene ${Math.min(total, LIMIT)}/${LIMIT} advertencias.` }), mentions: [who.id] })
  }
}

const unwarn: Plugin = {
  name: 'unwarn', aliases: ['quitarwarn'], description: 'Quitar advertencias: 1, 2 o all', usage: '1 | 2 | all @usuario', group: true, admin: true,
  async run(ctx) {
    const a = ctx.args.map(x => x.toLowerCase()).find(x => x === 'all' || /^\d{1,3}$/.test(x))
    if (!a) return say(ctx, '🧹', 'UNWARN', 'Indica cuántas quitar: *.unwarn 1 @usuario*, *.unwarn all @usuario*')
    const target = getTarget(ctx.msg, ctx.args)
    if (!target) return say(ctx, '🧹', 'UNWARN', 'Menciona a un usuario o responde a su mensaje.')
    const who = await findMember(ctx.sock, ctx.from, ctx.meta, target)
    const res = await removeWarns(ctx.from, who ? numberOf(who) : target.split('@')[0], a === 'all' ? Infinity : Number(a))
    if (!res.before) return say(ctx, '🧹', 'UNWARN', 'Ese usuario no tiene advertencias.')
    const id = who ? who.id : target
    return ctx.reply({ text: card({ emoji: '🧹', title: 'ADVERTENCIAS RETIRADAS', story: `Se quitaron ${res.removed} a ${tag(id)}. Le quedan ${res.left}.` }), mentions: [id] })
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
    return ctx.reply({ text: card({ emoji: '📋', title: 'USUARIOS ADVERTIDOS', lines }), mentions })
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

function listCommands(key: Key, o: { put: string; remove: string; aliases: string[]; emoji: string; storyPut: string; storyRemove: string; kick?: boolean; descPut: string }): Plugin[] {
  const put: Plugin = {
    name: o.put, aliases: o.aliases, description: o.descPut, usage: '@usuario | responder', group: true, admin: true, botAdmin: !!o.kick,
    async run(ctx) {
      const { sock, from, sender, meta } = ctx
      const target = getTarget(ctx.msg, ctx.args)
      if (!target) return say(ctx, o.emoji, o.put.toUpperCase(), `Menciona a un usuario o responde a su mensaje.`)
      const who = await findMember(sock, from, meta, target)
      if (!who) return say(ctx, o.emoji, o.put.toUpperCase(), 'Ese usuario no está en el grupo.')
      if (who.admin || who === findBot(sock, meta) || who === findParticipant(meta, sender)) return say(ctx, o.emoji, o.put.toUpperCase(), 'No es posible con admins, con el bot ni contigo.')
      if (who.ids.some(i => inList(from, key, i))) return say(ctx, o.emoji, o.put.toUpperCase(), 'Ese usuario ya está en la lista.')
      const ids = [...new Set(who.ids.map(number).filter(Boolean))]
      await setGroupCfg(from, key, [...listOf(from, key), { ids, por: number(sender), fecha: Date.now() }])
      if (o.kick) { try { await sock.groupParticipantsUpdate(from, [who.id], 'remove'); dropGroup(from) } catch { return say(ctx, o.emoji, o.put.toUpperCase(), 'Quedó en la lista, pero no pude expulsarlo ahora.') } }
      return ctx.reply({ text: card({ emoji: o.emoji, title: o.put.toUpperCase(), story: o.storyPut, lines: ['⧼🦉⧽ *Usuario*::', `> ${tag(who.id)}`] }), mentions: [who.id] })
    }
  }
  const remove: Plugin = {
    name: o.remove, description: `Quitar de la lista de ${o.put}`, usage: '@usuario | responder', group: true, admin: true,
    async run(ctx) {
      const target = getTarget(ctx.msg, ctx.args)
      if (!target) return say(ctx, '✅', o.remove.toUpperCase(), 'Menciona a un usuario o responde a su mensaje.')
      const who = await findMember(ctx.sock, ctx.from, ctx.meta, target)
      const nums = (who ? who.ids : [target]).map(number)
      const before = listOf(ctx.from, key)
      const next = before.filter(e => !e.ids.some(i => nums.includes(i)))
      if (next.length === before.length) return say(ctx, '✅', o.remove.toUpperCase(), 'Ese usuario no está en la lista.')
      await setGroupCfg(ctx.from, key, next.length ? next : false)
      return ctx.reply({ text: card({ emoji: '✅', title: o.remove.toUpperCase(), story: o.storyRemove, lines: ['⧼🦉⧽ *Usuario*::', `> ${tag(who ? who.id : target)}`] }), mentions: [who ? who.id : target] })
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
/** on/off guardado en el grupo. Lo reutiliza bienvenida.ts */
export async function toggle(ctx: Ctx, key: string, emoji: string, title: string, option = (ctx.args[0] || '').toLowerCase()) {
  const active = !!groupCfg(ctx.from)[key]
  if (option !== 'on' && option !== 'off') return ctx.reply(notice(emoji, title, `Estado actual: *${active ? 'activado' : 'desactivado'}*.\n\n> Usa *${ctx.usedPrefix}${ctx.command} on* u *off*.`))
  if ((option === 'on') === active) return ctx.reply(notice(emoji, title, `Ya estaba ${active ? 'activado' : 'desactivado'}.`))
  await setGroupCfg(ctx.from, key, option === 'on')
  return ctx.reply({ text: card({ emoji, title: `${title} ${option === 'on' ? 'ACTIVADO' : 'DESACTIVADO'}`, lines: ['⧼🫯⧽ *Responsable*::', `> ${tag(ctx.sender)}`] }), mentions: [ctx.sender] })
}

const INVITE = /chat\.whatsapp\.com\/([A-Za-z0-9]{20,24})/i

const antilink: Plugin = {
  name: 'antilink', description: 'Expulsar a quien envíe enlaces de otros grupos', usage: 'on | off', group: true, admin: true, botAdmin: true,
  run: ctx => toggle(ctx, 'antilink', '🛡️', 'ANTILINK'),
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
  run: ctx => toggle(ctx, 'soloAdmins', '🐲', 'SOLO ADMINS') // el handler ya respeta `soloAdmins`
}


export default [
  add,
  memberAction({ name: 'kick', aliases: ['expulsar'], action: 'remove', emoji: '😿', title: 'USUARIO ELIMINADO', story: 'Un integrante menos en el grupo...', description: 'Eliminar a un usuario del grupo' }),
  memberAction({ name: 'promote', aliases: ['promover'], action: 'promote', emoji: '🚂', title: 'NUEVO ADMIN', story: 'Un nuevo administrador ha llegado al grupo.', description: 'Dar admin a un miembro' }),
  memberAction({ name: 'demote', aliases: ['degradar'], action: 'demote', emoji: '🍂', title: 'ADMIN REMOVIDO', story: 'Un administrador dejó de serlo.', description: 'Quitar el admin a un miembro' }),
  setting('open', ['abrir'], '🔓', 'GRUPO ABIERTO', 'not_announcement', 'Todos los miembros pueden escribir nuevamente.'),
  setting('close', ['cerrar'], '⏱️', 'GRUPO CERRADO', 'announcement', 'Solo los administradores pueden escribir.'),
  namegp, setdesc, fotogp, link, hidetag, del,
  warn, warns, unwarn, warnlist,
  ...listCommands('silenciados', { put: 'ban', remove: 'unban', aliases: ['silenciar', 'mute'], emoji: '🔇', descPut: 'Silenciar: se borra todo lo que escriba', storyPut: 'Todo lo que escriba será borrado por el bot.', storyRemove: 'Ya puede escribir con normalidad.' }),
  ...listCommands('vetados', { put: 'vetar', remove: 'unvetar', aliases: ['banpermanente'], emoji: '⛔', descPut: 'Expulsar y sacarlo si vuelve a entrar', storyPut: 'Fue expulsado y si vuelve lo saco otra vez.', storyRemove: 'Ya puede volver a entrar.', kick: true }),
  effects, antilink, onlyadmin
] satisfies Plugin[]
