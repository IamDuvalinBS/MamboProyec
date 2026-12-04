import { card } from '../../core/style.js'
import { config } from '../../core/config.js'
import { fmt, getTarget, longTime, tag } from '../../core/utils.js'
import { getAccount } from '../../core/database.js'
import type { Plugin } from '../../core/types.js'
import { nombreDe, trabajosRegistrados } from './oficios.js'

const HORA = 3_600_000

const BASE = [
  { nombre: 'Daily', clave: 'daily', ms: 24 * HORA },
  { nombre: 'Semanal', clave: 'semanal', ms: 7 * 24 * HORA },
  { nombre: 'Cofre', clave: 'cofre', ms: 24 * HORA },
  { nombre: 'Misiones', clave: 'misioneseco', ms: 24 * HORA },
  { nombre: 'Trivia', clave: 'trivia', ms: 15 * 60_000 }
]

export default {
  name: 'winfo',
  aliases: ['cooldowns', 'esperas'],
  description: 'Ver el tiempo de espera de todos los comandos de economía',
  usage: '| .winfo @usuario',
  async run({ sender, msg, args, reply }) {
    const objetivo = getTarget(msg, args) || sender
    const cuenta = await getAccount(objetivo)
    const ahora = Date.now()
    const comandos = [...BASE, ...[...trabajosRegistrados.values()].map(t => ({ nombre: nombreDe(t), clave: t.clave, ms: t.cooldownMs }))]
    const partes = [
      card({ emoji: '⏳', title: 'Cooldown de Economía' }), '',
      `> El tiempo de recarga que falta para utilizar cada comando de economía. ${tag(objetivo)}`, ''
    ]

    for (const c of comandos) {
      const restante = (cuenta.cooldowns[c.clave] || 0) + c.ms - ahora
      partes.push(`ⴵ ${c.nombre} » `, restante > 0 ? `> *En cooldown, ${longTime(restante)}.*` : '> *Puedes usarlo*')
    }

    partes.push('', `> ⛁ ${config.currency} » ${fmt(cuenta.wallet)}`, '> Usa .allw para reclamar todos los comandos de economía.')
    await reply(partes.join('\n'), { mentions: [objetivo] })
  }
} satisfies Plugin
