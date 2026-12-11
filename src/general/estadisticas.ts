import { col, flushAccounts } from '../../core/database.js'
import { getGroup } from '../../core/groups.js'
import { getContext } from '../../core/utils.js'
import { contarComando, contarMensajeGrupo, estadisticasGrupo, topComandos, claveUsuario } from '../../core/estadisticas.js'
import type { Plugin } from '../../core/types.js'

// .contador (mensajes y comandos del grupo) y .topcomandos (los 10 más usados). El conteo es automático (before + hooks).
const IGNORADOS = new Set([
  'protocolMessage', 'reactionMessage', 'encReactionMessage', 'senderKeyDistributionMessage', 'pollUpdateMessage',
  'messageContextInfo', 'keepInChatMessage', 'editedMessage', 'requestPhoneNumberMessage', 'peerDataOperationRequestMessage',
  'call', 'bcallMessage'
])

const MEDALLAS = ['🥇', '🥈', '🥉']
const POR_PAGINA = 15
const fmt = (n: number) => n.toLocaleString('es-MX')
const limpiarNombre = (n: string) => String(n || '').replace(/[*_~`]/g, '').replace(/\s+/g, ' ').trim()
const seccion = (emoji: string, titulo: string) => `⧼${emoji}⧽ \`\`\`##\`\`\` *${titulo}*`

const conteo = {
  // Cuenta mensajes reales de personas en grupos (sin reacciones, ediciones ni mensajes del sistema)
  before({ msg, isGroup, sender }) {
    if (!isGroup || msg.key?.fromMe || msg.messageStubType || !msg.message) return
    const tipos = Object.keys(msg.message).filter(k => k !== 'messageContextInfo')
    if (tipos.length && !tipos.every(k => IGNORADOS.has(k))) contarMensajeGrupo(msg.key.remoteJid, sender)
  },
  hooks: {
    beforeCommand({ cmd, isGroup, from, sender }) {
      if (cmd?.name) contarComando(cmd.name, isGroup ? from : null, sender)
    }
  }
} satisfies Plugin

const contadorCmd = {
  name: 'contador',
  aliases: ['statsgrupo', 'actividad'],
  description: 'Mensajes y comandos del grupo o de un usuario',
  usage: '[@usuario | página]',
  group: true,
  async run({ sock, from, msg, args, reply }) {
    const d = await estadisticasGrupo(from)
    const meta = await getGroup(sock, from)
    if (!meta) return reply('⚠️ No pude leer los miembros del grupo, intenta de nuevo.')

    const propios = [sock.user?.id, sock.user?.lid].filter(Boolean).map((j: string) => claveUsuario(j))
    await flushAccounts()
    const nombres = new Map<string, string>()
    const todos = meta.participants.flatMap(p => p.ids)
    for (const doc of await col('accounts').find({ _id: { $in: todos as any[] } }, { projection: { 'profile.name': 1 } }).toArray()) {
      if (doc.profile?.name) nombres.set(String(doc._id), doc.profile.name)
    }

    const miembros = meta.participants
      .filter(p => !p.ids.some(id => propios.includes(claveUsuario(id))))
      .map(p => {
        const claves = [...new Set(p.ids.map(claveUsuario))]
        let mensajes = 0, comandos = 0
        for (const k of claves) { const x = d.usuarios.get(k); if (x) { mensajes += x.m; comandos += x.c } }
        const nombre = p.ids.map(id => nombres.get(id)).find(Boolean) || `+${claveUsuario(p.id).replace('_lid', '')}`
        return { ids: p.ids, nombre: limpiarNombre(nombre), mensajes, comandos }
      })
      .sort((a, b) => b.mensajes - a.mensajes || b.comandos - a.comandos || a.nombre.localeCompare(b.nombre))

    // ¿preguntan por alguien en concreto? (mención o respuesta)
    const ci = getContext(msg)
    const objetivo: string | undefined = ci.mentionedJid?.[0] || ci.participant
    if (objetivo) {
      const k = claveUsuario(objetivo)
      const pos = miembros.findIndex(u => u.ids.some(id => claveUsuario(id) === k))
      if (pos < 0) return reply('⚠️ Esa persona no está en el grupo.')
      const u = miembros[pos]
      return reply(`${seccion('👤', 'ACTIVIDAD DE USUARIO')}\n\n> Usuario: *${u.nombre}*\n> Mensajes: *${fmt(u.mensajes)}*\n> Comandos ejecutados: *${fmt(u.comandos)}*\n> Puesto: *${pos + 1}/${miembros.length}*`)
    }

    const paginas = Math.max(1, Math.ceil(miembros.length / POR_PAGINA))
    const pedida = parseInt(args[0], 10)
    const pagina = Math.min(Math.max(Number.isFinite(pedida) ? pedida : 1, 1), paginas)
    const inicio = (pagina - 1) * POR_PAGINA
    const filas = miembros.slice(inicio, inicio + POR_PAGINA)
      .map((u, i) => `${MEDALLAS[inicio + i] || `*${inicio + i + 1}*`} *${u.nombre}* ››\n> ${fmt(u.mensajes)} msm • ${fmt(u.comandos)} cmd`)
    const ranking = `${seccion('🐋', 'RANKING - MENSAJES')}\n\n${filas.join('\n')}\n\n> Ranking *${pagina}/${paginas}*${pagina < paginas ? `\n> Siguiente: *.contador ${pagina + 1}*` : ''}`
    if (pagina > 1) return reply(ranking)
    return reply(`${seccion('📚', 'ACTIVIDAD DEL GRUPO')}\n\n> Mensajes en el grupo: *${fmt(d.mensajes)}*\n> Comandos ejecutados: *${fmt(d.comandos)}*\n\n${ranking}`)
  }
} satisfies Plugin

const ICONOS = ['🥇', '🥈', '🥉', '✨', '🌟', '💫', '🔥', '⚡', '💎', '🎯']

const TITULO = '📊 Top 10 Comandos Más Usados'

const topcomandosCmd = {
  name: 'topcomandos',
  aliases: ['topcmd'],
  description: 'Ver los 10 comandos más usados del bot',
  async run({ sock, from, reply }) {
    const { top, total } = await topComandos(10)
    if (!top.length) return reply('⚠️ Todavía no hay comandos registrados.')
    const porcentaje = (usos: number) => Math.round((usos / total) * 100)

    // Se muestra como el resultado de una encuesta (gráfica de barras de WhatsApp), igual que en Maxi
    try {
      await sock.relayMessage(from, {
        pollResultSnapshotMessage: {
          name: TITULO,
          pollVotes: top.map((c, i) => ({ optionName: `${ICONOS[i]} ${c._id} — ${porcentaje(c.usos)}%`, optionVoteCount: c.usos }))
        }
      }, {})
    } catch {
      // Si esta versión de WhatsApp o de Baileys no lo soporta, cae a texto con barras
      const maximo = top[0].usos
      const lineas = top.map((c, i) => {
        const llenos = Math.max(1, Math.round((c.usos / maximo) * 10))
        return `${ICONOS[i]} *${c._id}* — ${porcentaje(c.usos)}% (${fmt(c.usos)})\n${'█'.repeat(llenos)}${'░'.repeat(10 - llenos)}`
      })
      await reply(`${TITULO}\n\n${lineas.join('\n\n')}`)
    }
  }
} satisfies Plugin

export default [conteo, contadorCmd, topcomandosCmd] satisfies Plugin[]
