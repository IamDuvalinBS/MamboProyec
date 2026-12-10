import { addCoins, getAccount, groupCfg, isAfk, saveAccount } from '../../core/database.js'
import { jidNormalizedUser } from '../../core/baileys.js'
import { resolve } from '../../core/identity.js'
import { log, errMsg } from '../../core/logger.js'
import { longTime, money, tag } from '../../core/utils.js'
import type { Plugin, Sock } from '../../core/types.js'

const MONEDAS_POR_MINUTO = 5
const MOTIVO_MAX = 60
const encabezado = (emoji: string, titulo: string) => `⧼${emoji}⧽ \`\`\`##\`\`\` *${titulo}*`

// Quita el AFK de la cuenta y paga los minutos; devuelve el texto de salida.
async function salirDeAfk(jid: string): Promise<string | null> {
  const acc = await getAccount(jid)
  if (!acc.afk) return null // otro evento ya lo sacó del AFK un instante antes
  const duracion = Date.now() - acc.afk.desde
  const minutos = Math.floor(duracion / 60_000)
  const ganado = minutos * MONEDAS_POR_MINUTO
  acc.afk = null
  saveAccount(jid)
  if (ganado > 0) await addCoins(jid, ganado)
  return [
    encabezado('☀️', 'AFK DESACTIVADO'),
    '',
    `> ${tag(jid)} ya no se encuentra AFK.`,
    '',
    `ⴵ *Tiempo AFK*:: ${longTime(duracion)}`,
    `🪙 *Ganado*:: +${money(ganado)} (${minutos} ${minutos === 1 ? 'minuto' : 'minutos'})`,
    '',
    '> Usa *.dep* para guardar tu dinero.'
  ].join('\n')
}

// Quita el AFK a quien hizo una acción de grupo. Las que hace el propio bot (por un comando) no cuentan aquí:
// esas ya pasan por el gancho de mensajes, que saca de AFK a quien dio la orden.
async function salirPorAccion(sock: Sock, grupo: string, autorRaw: string, autorPn?: string) {
  if (groupCfg(grupo).apagado) return
  const autor = jidNormalizedUser(autorRaw)
  const propios = [sock.user?.id, sock.user?.lid].filter(Boolean).map((j: string) => jidNormalizedUser(j))
  if (propios.includes(autor)) return
  const sender = await resolve(sock, autor, { group: grupo, alt: autorPn })
  if (!isAfk(sender)) return
  const texto = await salirDeAfk(sender)
  if (texto) await sock.sendMessage(grupo, { text: texto, mentions: [sender] })
}

export default {
  name: 'afk',
  description: 'Activar o desactivar el modo AFK y ganar monedas por minuto',
  usage: '[motivo]',

  // Cualquier mensaje (que no sea .afk) saca a la persona del AFK y le paga
  async before({ cmd, msg, from, sender, reply }) {
    if (cmd?.name === 'afk' || msg.key.fromMe || groupCfg(from).apagado) return
    if (!isAfk(sender)) return // en memoria: no consulta Mongo por cada mensaje
    const texto = await salirDeAfk(sender)
    if (texto) await reply({ text: texto, mentions: [sender] })
  },

  // Acciones de grupo hechas desde WhatsApp (sacar, agregar, promover, degradar, cambiar nombre o ajustes)
  // no llegan como mensajes, así que se escuchan aparte y también sacan del AFK.
  start(sock) {
    sock.ev.on('group-participants.update', (u: any) => {
      if (!u?.id || !u.author) return
      const autor = jidNormalizedUser(u.author)
      const afectados = (u.participants || []).map((p: any) => jidNormalizedUser(typeof p === 'string' ? p : p?.id || p?.phoneNumber || ''))
      if (afectados.includes(autor) || (u.authorPn && afectados.includes(jidNormalizedUser(u.authorPn)))) return // entrar o salir por sí mismo no cuenta
      salirPorAccion(sock, u.id, u.author, u.authorPn).catch(err => log.warn('afk (acción de grupo):', errMsg(err)))
    })
    sock.ev.on('groups.update', (cambios: any[]) => {
      for (const c of cambios || []) {
        if (c?.id && c.author) salirPorAccion(sock, c.id, c.author, c.authorPn).catch(err => log.warn('afk (ajuste de grupo):', errMsg(err)))
      }
    })
  },

  async run({ account, sender, text, reply }) {
    if (account.afk) {
      const texto = await salirDeAfk(sender)
      return texto ? reply({ text: texto, mentions: [sender] }) : undefined
    }

    const motivo = text.trim()
    account.afk = { desde: Date.now(), motivo: motivo.slice(0, MOTIVO_MAX) }
    saveAccount(sender)

    const lineas = [encabezado('🌙', 'MODO AFK ACTIVADO'), '', `> ${tag(sender)} ahora se encuentra AFK.`]
    if (motivo) lineas.push(`> Motivo: *${motivo}*`)
    lineas.push('', `🪙 *Ganancia*:: ${money(MONEDAS_POR_MINUTO)} por minuto`, '', '> Escribe cualquier mensaje o usa *.afk* para salir y recibir tus monedas.')
    await reply({ text: lineas.join('\n'), mentions: [sender] })
  }
} satisfies Plugin
