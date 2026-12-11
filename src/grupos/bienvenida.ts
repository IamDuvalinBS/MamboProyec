// Bienvenida y despedida (simplificado).
//   .welcome / .goodbye  on | off | test | set <mensaje> | reset   (atajos: .setwelcome .testwelcome .setgoodbye .testbye)
// Los mensajes editables aceptan: {usuario} {numero} {grupo} {miembros} {link} {fecha}
import fs from 'node:fs'
import path from 'node:path'
import { ROOT } from '../../core/config.js'
import { groupCfg, setGroupCfg } from '../../core/database.js'
import { getGroup, findParticipant } from '../../core/groups.js'
import { tag } from '../../core/utils.js'
import { toggle, inList, inviteLink, notice, type DisenoInterruptor } from './grupos.js'
import type { Ctx, Plugin, Sock } from '../../core/types.js'

const FALLBACK_IMG = path.join(ROOT, 'assets', 'botpic.jpg')
const GOODBYE_AUDIO = path.join(ROOT, 'assets', 'goodbye.mp3')
const date = () => new Date().toLocaleDateString('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric' })

const fill = (t: string, v: Record<string, string | number>) => t.replace(/\{\s*(\w+)\s*\}/g, (all, k) => (v[k.toLowerCase()] ?? all) as string)

const BYE_PHRASES = [
  'A {usuario} le cayó un meteorito mientras caminaba por la calle.',
  '{usuario} fue visto por última vez persiguiendo una señal de wifi.',
  '{usuario} se extravió en el laberinto de su lista de pendientes.',
  'Un minuto de silencio por {usuario}, reclamado por obligaciones de fuerza mayor.'
]

function defaultText(kind: 'welcome' | 'goodbye', v: Record<string, string | number>) {
  return kind === 'welcome'
    ? ['⧼🏰⧽ ```##``` *NUEVO MIEMBRO*', '', '> 📡 Te damos la más cordial bienvenida a nuestra comunidad.', '',
       '⧼📢⧽ *Usuario*::', `> ${v.usuario}`, '⧼🪷⧽ *Fecha*::', `> ${v.fecha}`, '⧼🪼⧽ *Grupo*::', `> ${v.grupo}`,
       '⧼🏡⧽ *Usuarios*::', `> ${v.miembros} incluyéndote.`, '⧼🦦⧽ *Link*::', `> ${v.link}`, '', '> *Disfruta tu estadía. (^ω^)*'].join('\n')
    : ['⧼🪺⧽ ```##``` *USUARIO FUERA*', '', `> 🪨 ${BYE_PHRASES[Math.floor(Math.random() * BYE_PHRASES.length)].replace('{usuario}', String(v.usuario))}`, '',
       '⧼🏡⧽ *Usuarios*::', `> ${v.miembros} actualmente.`].join('\n')
}

// Foto de perfil del usuario; si no hay, la imagen del bot; si falla todo, solo texto
async function send(sock: Sock, group: string, user: string, ids: string[], kind: 'welcome' | 'goodbye') {
  const template: string | undefined = groupCfg(group)[kind === 'welcome' ? 'plantillaBienvenida' : 'plantillaDespedida']
  const meta = await getGroup(sock, group, true).catch(() => null)
  if (kind === 'welcome' && !meta) return
  const needsLink = template ? /\{\s*link\s*\}/i.test(template) : kind === 'welcome'
  const v = {
    usuario: tag(user), numero: tag(user).slice(1), grupo: meta?.subject || 'este grupo', miembros: meta?.participants.length ?? 'No disponible',
    link: needsLink ? (await inviteLink(sock, group)) || 'No disponible' : 'No disponible',
    fecha: date()
  }
  const text = template ? fill(template, v) : defaultText(kind, v)
  const mentions = [user]

  let url: string | null = null
  for (const id of [...new Set([user, ...ids])]) {
    try { url = await sock.profilePictureUrl(id, 'image'); if (url) break } catch { /* siguiente */ }
  }
  const attempts: any[] = [url && { image: { url }, caption: text, mentions }, fs.existsSync(FALLBACK_IMG) && { image: fs.readFileSync(FALLBACK_IMG), caption: text, mentions }, { text, mentions }]
  for (const content of attempts.filter(Boolean)) { try { await sock.sendMessage(group, content); break } catch { /* respaldo */ } }

  if (kind === 'goodbye' && !template && fs.existsSync(GOODBYE_AUDIO)) {
    await sock.sendMessage(group, { audio: fs.readFileSync(GOODBYE_AUDIO), mimetype: 'audio/mpeg', ptt: false }).catch(() => {})
  }
}

const KINDS = {
  welcome: { name: 'welcome', aliases: ['bienvenida', 'setwelcome', 'testwelcome'], emoji: '🏰', title: 'WELCOME', on: 'bienvenida', tpl: 'plantillaBienvenida' },
  goodbye: { name: 'goodbye', aliases: ['despedida', 'setgoodbye', 'setbye', 'testbye'], emoji: '🪺', title: 'GOODBYE', on: 'despedida', tpl: 'plantillaDespedida' }
} as const

// Textos de la tarjeta al activar / desactivar (diseño de MaxiProyec)
const diseno = (kind: 'welcome' | 'goodbye', p: string): DisenoInterruptor => kind === 'welcome'
  ? {
      on: { title: 'BIENVENIDA ACTIVADA', story: 'A partir de ahora se dará la bienvenida a cada nuevo integrante del grupo.', tip: [`Para personalizar el mensaje usa *${p}setwelcome* (admins).`, `Para probarlo usa *${p}testwelcome* (admins).`] },
      off: { title: 'BIENVENIDA DESACTIVADA', story: 'Ya no se enviará un mensaje de bienvenida a los nuevos integrantes.', tip: `Para activarla nuevamente usa *${p}welcome on* (admins).` }
    }
  : {
      on: { title: 'DESPEDIDA ACTIVADA', story: 'A partir de ahora se enviará un mensaje cuando un integrante abandone el grupo.', tip: [`Para personalizar el mensaje usa *${p}setgoodbye* (admins).`, `Para probarla usa *${p}testbye* (admins).`] },
      off: { title: 'DESPEDIDA DESACTIVADA', story: 'Ya no se enviará un mensaje cuando un integrante abandone el grupo.', tip: `Para activarla nuevamente usa *${p}goodbye on* (admins).` }
    }

function command(kind: 'welcome' | 'goodbye'): Plugin {
  const k = KINDS[kind]
  return {
    name: k.name, aliases: [...k.aliases], group: true, admin: true, description: `Activar, probar o editar la ${kind === 'welcome' ? 'bienvenida' : 'despedida'}`,
    usage: 'on | off | test | set <mensaje> | reset',
    async run(ctx: Ctx) {
      const say = (t: string) => ctx.reply(notice(k.emoji, k.title, t))
      // Los atajos (.setwelcome, .testbye...) funcionan como el subcomando equivalente
      const shortcut = ctx.command.startsWith('set') ? 'set' : ctx.command.startsWith('test') ? 'test' : null
      const sub = shortcut || (ctx.args[0] || '').toLowerCase()
      const text = ctx.body.replace(new RegExp(`^(\\S+\\s*){${shortcut ? 1 : 2}}`), '').trim() // conserva saltos de línea

      if (sub === 'on' || sub === 'off') return toggle(ctx, k.on, k.emoji, k.title, sub, diseno(kind, ctx.usedPrefix))
      if (sub === 'test') { const me = findParticipant(ctx.meta, ctx.sender); return send(ctx.sock, ctx.from, ctx.sender, me ? me.ids : [ctx.sender], kind) }
      if (sub === 'reset') { await setGroupCfg(ctx.from, k.tpl, false); return say('Se restableció el mensaje predeterminado.') }
      if (sub === 'set') {
        if (!text) return say(`Escribe *${ctx.usedPrefix}${k.name} set <mensaje>*.\n\n> Variables: {usuario} {numero} {grupo} {miembros} {link} {fecha}\n> Ejemplo: Hola {usuario}, bienvenido a {grupo}. Ya somos {miembros}.`)
        if (text.length > 1000) return say(`Máximo 1000 caracteres (tiene ${text.length}).`)
        await setGroupCfg(ctx.from, k.tpl, text)
        return say(`Mensaje guardado. Pruébalo con *${ctx.usedPrefix}${k.name} test* y actívalo con *${ctx.usedPrefix}${k.name} on*.`)
      }
      const p = `${ctx.usedPrefix}${k.name}`
      return say(`Estado: *${groupCfg(ctx.from)[k.on] ? 'activado' : 'desactivado'}*.\n\n> *${p} on* / *off* → activar o desactivar\n> *${p} test* → probar con tu usuario\n> *${p} set <mensaje>* → personalizar\n> *${p} reset* → volver al predeterminado`)
    }
  }
}

// Eventos de entrada y salida
const events: Plugin = {
  start(sock) {
    sock.ev.on('group-participants.update', async (u: any) => {
      const joined = u.action === 'add', left = u.action === 'remove' || u.action === 'leave'
      if (!joined && !left) return
      const cfg = groupCfg(u.id)
      if (cfg.apagado || (joined && !cfg.bienvenida) || (left && !cfg.despedida)) return
      for (const raw of (u.participants || []).slice(0, 5)) {
        let p: any = raw
        if (typeof p === 'string') { try { p = p.startsWith('{') ? JSON.parse(p) : { id: p } } catch { p = { id: p } } }
        const user: string | undefined = p?.phoneNumber || p?.jid || p?.id
        if (!user) continue
        const ids = [p.id, p.lid, p.jid, p.phoneNumber].filter(Boolean) as string[]
        if (joined && ids.some(i => inList(u.id, 'vetados', i))) continue // ya lo saca .vetar
        try { await send(sock, u.id, user, ids, joined ? 'welcome' : 'goodbye') } catch (err) { console.log(`[${joined ? 'welcome' : 'goodbye'}] ${u.id}:`, err instanceof Error ? err.message : err) }
      }
    })
  }
}

export default [command('welcome'), command('goodbye'), events] satisfies Plugin[]
