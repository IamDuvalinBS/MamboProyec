import { addCoins, getAccount, groupCfg, isAfk, saveAccount } from '../../core/database.js'
import { longTime, money, tag } from '../../core/utils.js'
import type { Plugin } from '../../core/types.js'

const MONEDAS_POR_MINUTO = 5
const MOTIVO_MAX = 60
const encabezado = (emoji: string, titulo: string) => `⧼${emoji}⧽ \`\`\`##\`\`\` *${titulo}*`

// Quita el AFK de la cuenta y paga los minutos; devuelve el texto de salida.
async function salirDeAfk(jid: string) {
  const acc = await getAccount(jid)
  const duracion = acc.afk ? Date.now() - acc.afk.desde : 0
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

export default {
  name: 'afk',
  description: 'Activar o desactivar el modo AFK y ganar monedas por minuto',
  usage: '[motivo]',

  // Cualquier mensaje (que no sea .afk) saca a la persona del AFK y le paga
  async before({ cmd, msg, from, sender, reply }) {
    if (cmd?.name === 'afk' || msg.key.fromMe || groupCfg(from).apagado) return
    if (!isAfk(sender)) return // en memoria: no consulta Mongo por cada mensaje
    await reply({ text: await salirDeAfk(sender), mentions: [sender] })
  },

  async run({ account, sender, text, reply }) {
    if (account.afk) return reply({ text: await salirDeAfk(sender), mentions: [sender] })

    const motivo = text.trim()
    account.afk = { desde: Date.now(), motivo: motivo.slice(0, MOTIVO_MAX) }
    saveAccount(sender)

    const lineas = [encabezado('🌙', 'MODO AFK ACTIVADO'), '', `> ${tag(sender)} ahora se encuentra AFK.`]
    if (motivo) lineas.push(`> Motivo: *${motivo}*`)
    lineas.push('', `🪙 *Ganancia*:: ${money(MONEDAS_POR_MINUTO)} por minuto`, '', '> Escribe cualquier mensaje o usa *.afk* para salir y recibir tus monedas.')
    await reply({ text: lineas.join('\n'), mentions: [sender] })
  }
} satisfies Plugin
