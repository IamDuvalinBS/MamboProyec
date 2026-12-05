import { setGroupCfg, groupCfg } from '../../core/database.js'
import type { Plugin } from '../../core/types.js'

// .mambo off / .mambo on: apaga o prende el bot en este grupo.
// Con el bot apagado solo responde a .mambo (ver core/handler.ts).
export default {
  name: 'mambo',
  description: 'Apaga o prende el bot en este grupo',
  usage: 'on | off',
  group: true,
  admin: true,
  async run({ reply, from, args }) {
    const opt = (args[0] || '').toLowerCase()
    const off = !!groupCfg(from).apagado
    if (opt !== 'on' && opt !== 'off') return reply(`🤖 El bot está *${off ? 'apagado' : 'prendido'}* en este grupo.\nUsa *.mambo on* o *.mambo off*.`)
    await setGroupCfg(from, 'apagado', opt === 'off')
    return reply(opt === 'off' ? '🔕 Bot apagado en este grupo. Usa *.mambo on* para prenderlo.' : '🔔 Bot prendido en este grupo.')
  }
} satisfies Plugin
