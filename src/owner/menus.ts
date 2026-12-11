import { registry } from '../../core/loader.js'
import { config } from '../../core/config.js'
import { privateMenu } from '../general/menu.js'
import type { Plugin, Ctx } from '../../core/types.js'

// Los comandos de owners y dueños NO salen en .menu: solo en estos dos menús.
//   .menuowner  → comandos que pueden usar los owners (los dueños también pueden con todos ellos).
//   .menudueño  → comandos exclusivos de dueños (los owners no pueden usarlos).
// El nivel de cada comando se elige en su propio archivo con `owner: true` o `dueno: true`.

async function enviar({ sock, from, msg, sender }: Ctx, texto: string) {
  const cuerpo = `> Hola @${sender.split('@')[0].split(':')[0]}, este menú solo es para ti.\n\n${texto}`
  await sock.sendMessage(from, { text: cuerpo, mentions: [sender] }, { quoted: msg })
}

const menuownerCmd = {
  name: 'menuowner',
  aliases: ['ownermenu', 'menuowners'],
  description: 'Ver los comandos de owners',
  owner: true,
  async run(ctx) {
    const lista = registry.plugins.filter(p => p.owner && !p.dueno)
    await enviar(ctx, privateMenu('OWNERS', '👑', `Administración de ${config.botNameShort}. Los dueños también pueden usarlos.`, lista, 'Todavía no hay comandos asignados a owners.')
      + `\n\n> Los comandos exclusivos de dueños están en *${ctx.usedPrefix}menudueño*.`)
  }
} satisfies Plugin

const menuduenoCmd = {
  name: 'menudueno',
  aliases: ['menudueño', 'menuduenos', 'menudueños', 'duenomenu'],
  description: 'Ver los comandos exclusivos de dueños',
  dueno: true,
  async run(ctx) {
    const lista = registry.plugins.filter(p => p.dueno)
    await enviar(ctx, privateMenu('DUEÑOS', '💎', 'Comandos riesgosos: solo los dueños pueden usarlos.', lista, 'Todavía no hay comandos asignados a dueños.')
      + `\n\n> Además puedes usar todos los comandos de owners: *${ctx.usedPrefix}menuowner*.`)
  }
} satisfies Plugin

export default [menuownerCmd, menuduenoCmd] satisfies Plugin[]
