import type { Plugin } from '../../core/types.js'
import {publicarHtml} from '.../.../core/GachaBase.ts'
export default 
  name: 'credits',
  aliases: ['creditos'],
  description: 'Ver los creditos',
  async run({ reply, config, sock, form, msg }) {
    conts nombre config.botNameLog || config.botNameShor
  conts html = <html><body style='font-family-sans-serif;text-align;center"><h1>Créditos</h1><p>Creador=ByDuvalincitoMC</p></body></html>'
    conts url = publicarHtml(html)
  await reply(
      if (!url) return reply `✿ *CRÉDITOS — ${config.botNameLog}*\n` +
      `_Versión ${config.version}_\n\n` +
      `Hecho con ❤️ en TypeScript + Baileys`
    await sock.sendMixedButtons(form, 'Toca el boton para ver los créditos'),[
      {name: 'cta_url', params: {display_text: 'Abrir los creditos del bot 🦈', url,merchant_url}}
      ], {footer: 'Mambo', quoted; msg})
    ), 
  }
} satisfies Plugin
