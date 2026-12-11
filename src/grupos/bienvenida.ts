// Bienvenida y despedida (mismo diseño que MaxiProyec).
//   .welcome / .goodbye  on | off | test | set <mensaje> | reset   (atajos: .setwelcome .testwelcome .setgoodbye .testbye)
// Los mensajes editables aceptan "broches": {usuario} {numero} {grupo} {miembros} {creacion} {link} {fecha} {bot}
import fs from 'node:fs'
import path from 'node:path'
import { config, ROOT } from '../../core/config.js'
import { groupCfg, setGroupCfg } from '../../core/database.js'
import { getGroup, findParticipant } from '../../core/groups.js'
import { card } from '../../core/style.js'
import { tag } from '../../core/utils.js'
import { toggle, inList, inviteLink, notice, type DisenoInterruptor } from './grupos.js'
import type { Ctx, Plugin, Sock } from '../../core/types.js'

const FALLBACK_IMG = path.join(ROOT, 'assets', 'botpic.jpg')
const GOODBYE_AUDIO = path.join(ROOT, 'assets', 'goodbye.mp3')
const LIMITE_PLANTILLA = 1000
const date = (d = new Date()) => d.toLocaleDateString('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric' })

// ───── Broches ─────
const BROCHES = [
  { clave: 'usuario', alias: ['user'], desc: 'menciona a la persona que entró o salió' },
  { clave: 'numero', alias: ['number'], desc: 'el número de la persona, sin mención' },
  { clave: 'grupo', alias: ['group', 'asunto'], desc: 'nombre del grupo' },
  { clave: 'miembros', alias: ['members', 'usuarios'], desc: 'cantidad de integrantes del grupo' },
  { clave: 'creacion', alias: ['creation', 'creado'], desc: 'fecha en que se creó el grupo' },
  { clave: 'link', alias: ['enlace'], desc: 'enlace de invitación del grupo' },
  { clave: 'fecha', alias: ['date', 'hoy'], desc: 'fecha de hoy' },
  { clave: 'bot', alias: [] as string[], desc: 'nombre del bot' }
]
const sinAcentos = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
const CLAVE_DE = new Map(BROCHES.flatMap(b => [b.clave, ...b.alias].map(n => [n, b.clave] as const)))
const claveDeBroche = (t: string) => CLAVE_DE.get(sinAcentos(t)) || null
const PATRON = /\{\s*([^{}\s]+)\s*\}/g
const textoBroches = () => BROCHES.map(b => `• *{${b.clave}}* › ${b.desc}`).join('\n')

function revisarBroches(plantilla: string) {
  const usados = new Set<string>(), desconocidos = new Set<string>()
  for (const m of plantilla.matchAll(PATRON)) {
    const clave = claveDeBroche(m[1])
    if (clave) usados.add(clave); else desconocidos.add(`{${m[1]}}`)
  }
  return { usados: [...usados], desconocidos: [...desconocidos] }
}

/** Cambia cada broche por su valor; los que no existan se dejan tal cual para que se note el error al probar. */
const fill = (plantilla: string, v: Record<string, string | number>) =>
  plantilla.replace(PATRON, (todo, nombre: string) => { const k = claveDeBroche(nombre); return k && v[k] != null ? String(v[k]) : todo })

// ───── Mensajes por defecto (diseño de MaxiProyec) ─────
const FRASES_DESPEDIDA = [
  'Es una pena terrible... A {usuario} le cayó un meteorito mientras caminaba por la calle.',
  'Se informa con pesar que {usuario} fue visto por última vez persiguiendo una señal de wifi que nunca encontró.',
  'Lamentamos comunicar que {usuario} decidió emprender una expedición sin fecha de retorno.',
  'Nos enteramos de que {usuario} partió rumbo a una tierra donde no existen las notificaciones.',
  'Un minuto de silencio por {usuario}, quien fue reclamado por obligaciones de fuerza mayor.',
  '{usuario} se extravió en el laberinto de su propia lista de pendientes.',
  'Con profundo pesar, {usuario} fue absorbido por una laguna temporal mientras buscaba un cargador.'
]

function defaultText(kind: 'welcome' | 'goodbye', v: Record<string, string | number>) {
  if (kind === 'welcome') {
    return [
      '⏤͟͟͞͞⁂ ⧼🏰⧽ ```##``` *NUEVO MIEMBRO*', '', '> 📡 Te damos la más cordial bienvenida a nuestra comunidad.', '',
      '  〔📚〕//  *INFORMACIÓN*', '',
      '⧼📢⧽* ⁂❧ *Usuario*::', `> ${v.usuario}`,
      '⧼🪷⧽* ⁂❧ *Fecha*::', `> ${v.fecha}`,
      '⧼🦦⧽* ⁂❧ *Link Grupo*::', `> ${v.link}`, '',
      '  〔📡〕//  *INFO DEL GRUPO*', '',
      '⧼🪼⧽* ⁂❧ *Grupo*::', `> ${v.grupo}`,
      '⧼🏡⧽* ⁂❧ *Usuarios*::', `> ${v.miembros} incluyéndote.`,
      '⧼🦕⧽* ⁂❧ *Creación*::', `> ${v.creacion}`, '',
      '> *Disfruta tu estadía mientras estés en este grupo. (^ω^)*'
    ].join('\n')
  }
  const frase = FRASES_DESPEDIDA[Math.floor(Math.random() * FRASES_DESPEDIDA.length)].replace('{usuario}', String(v.usuario))
  return [
    '⧼🪺⧽ ```##``` *USUARIO FUERA*', '', `> 🪨 ${frase}`, '',
    ' 〔🧠〕  *¿QUIEN ES ESTE TIPO?*', '',
    '⧼📢⧽* ⁂❧ *Usuario*::', `> ${v.usuario}`,
    '⧼🪷⧽* ⁂❧ *Fecha*::', `> ${v.fecha} fue su último resplandor.`,
    '⧼🏡⧽* ⁂❧ *Usuarios*::', `> ${v.miembros} actualmente.`, '',
    '> *Posiblemente nadie lo quiso en este grupo.*'
  ].join('\n')
}

async function send(sock: Sock, group: string, user: string, ids: string[], kind: 'welcome' | 'goodbye') {
  const template: string | undefined = groupCfg(group)[kind === 'welcome' ? 'plantillaBienvenida' : 'plantillaDespedida']
  const meta = await getGroup(sock, group, true).catch(() => null)
  if (kind === 'welcome' && !meta) return
  // El enlace solo se pide si el mensaje lo usa (o si es la bienvenida por defecto, que siempre lo muestra)
  const needsLink = template ? revisarBroches(template).usados.includes('link') : kind === 'welcome'
  const v = {
    usuario: tag(user), numero: tag(user).slice(1), grupo: meta?.subject || 'este grupo', miembros: meta?.participants.length ?? 'No disponible',
    creacion: meta?.creation ? date(new Date(meta.creation * 1000)) : 'No disponible',
    link: needsLink ? (await inviteLink(sock, group)) || 'No disponible' : 'No disponible',
    fecha: date(), bot: config.botNameShort || 'Bot'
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

const MENSAJES = {
  welcome: { nombre: 'mensaje de bienvenida', guardado: 'BIENVENIDA ACTUALIZADA', prueba: 'testwelcome', ejemplo: 'Hola {usuario} bienvenido al {grupo}, ahora formas parte de {miembros} amiguitos. El grupo fue creado {creacion}\n\nComparte el link del grupo:\n{link}' },
  goodbye: { nombre: 'mensaje de despedida', guardado: 'DESPEDIDA ACTUALIZADA', prueba: 'testbye', ejemplo: 'Adiós {usuario}, te fuiste del {grupo}. Ahora quedamos {miembros} integrantes.' }
} as const

function command(kind: 'welcome' | 'goodbye'): Plugin {
  const k = KINDS[kind]
  const m = MENSAJES[kind]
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
      if (sub === 'reset' || (sub === 'set' && text.toLowerCase() === 'reset')) { await setGroupCfg(ctx.from, k.tpl, false); return say(`Se restableció el ${m.nombre} predeterminado.`) }
      if (sub === 'set') {
        const actual: string | undefined = groupCfg(ctx.from)[k.tpl]
        const cmd = `${ctx.usedPrefix}${shortcut ? ctx.command : `${k.name} set`}`
        if (!text) {
          return ctx.reply(card({
            emoji: k.emoji, title: shortcut ? ctx.command.toUpperCase() : `${k.title} SET`,
            story: actual ? 'Este es el mensaje que está guardado ahora:' : `Ahora mismo se usa el ${m.nombre} predeterminado.`,
            lines: [...(actual ? [actual, ''] : []), '*Broches disponibles* (usa solo los que quieras):', textoBroches(), '', '*Ejemplo:*', m.ejemplo],
            tip: [`Escribe *${cmd} <mensaje>* para guardarlo.`, `Usa *${cmd} reset* para volver al predeterminado.`]
          }))
        }
        if (text.length > LIMITE_PLANTILLA) return say(`El mensaje supera el máximo permitido. Tiene ${text.length} de ${LIMITE_PLANTILLA} caracteres.`)
        const { usados, desconocidos } = revisarBroches(text)
        await setGroupCfg(ctx.from, k.tpl, text)
        const lines = [
          '⧼🎯⧽ *Responsable*::', `> ${tag(ctx.sender)} actualizó el mensaje.`,
          '⧼🧷⧽ *Broches usados*::', `> ${usados.length ? usados.map(c => `{${c}}`).join(' ') : 'ninguno (texto fijo)'}`
        ]
        if (desconocidos.length) lines.push('⧼⚠️⧽ *Broches no reconocidos*::', `> ${desconocidos.join(' ')} (se enviarán tal cual)`)
        return ctx.reply({
          text: card({
            emoji: k.emoji, title: m.guardado, story: 'Mensaje guardado. Así quedó escrito:', lines: [text, '', ...lines],
            tip: [`Para probarlo usa *${ctx.usedPrefix}${m.prueba}* (admins).`, `Para restablecerlo usa *${cmd} reset* (admins).`, `Recuerda activarlo con *${ctx.usedPrefix}${k.name} on*.`]
          }),
          mentions: [ctx.sender]
        })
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
