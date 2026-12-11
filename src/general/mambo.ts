import { setGroupCfg, groupCfg } from '../../core/database.js'
import { card } from '../../core/style.js'
import { tag } from '../../core/utils.js'
import { notice } from '../grupos/grupos.js'
import type { Plugin } from '../../core/types.js'

// .mambo off / .mambo on: apaga o prende el bot en este grupo.
// Con el bot apagado solo responde a .mambo (ver core/handler.ts).
export default {
  name: 'mambo',
  description: 'Apaga o prende el bot en este grupo',
  usage: 'on | off',
  group: true,
  admin: true,
  async run({ reply, from, sender, args, usedPrefix: p }) {
    const opt = (args[0] || '').toLowerCase()
    const off = !!groupCfg(from).apagado
    if (opt !== 'on' && opt !== 'off') return reply(notice('🔌', 'BOT', `Estado actual: *${off ? 'apagado' : 'encendido'}* en este grupo.\n\n> Usa *${p}mambo on* o *${p}mambo off*.`))
    const apagar = opt === 'off'
    if (apagar === off) return reply(notice('🔌', 'BOT', `El bot ya se encuentra ${apagar ? 'apagado' : 'encendido'} en este grupo.`))
    await setGroupCfg(from, 'apagado', apagar)
    return reply({
      text: card({
        emoji: apagar ? '🌙' : '🔌',
        title: apagar ? 'BOT APAGADO' : 'BOT ENCENDIDO',
        story: apagar
          ? 'El bot se apagó en este grupo y no responderá a ningún mensaje hasta que se vuelva a encender.'
          : 'El bot se encendió nuevamente en este grupo.',
        lines: ['⧼🫯⧽ *Responsable*::', `> ${tag(sender)} hizo esta acción.`],
        tip: apagar ? `Para encenderlo usa *${p}mambo on* (admins).` : `Para apagarlo usa *${p}mambo off* (admins).`
      }),
      mentions: [sender]
    })
  }
} satisfies Plugin
