import type { Plugin } from '../../core/types.js'
import {publicarHtml} from '.../.../core/GachaBase.ts'
export default 
  name: 'credits',
  aliases: ['creditos'],
  description: 'Ver los creditos',
  async run({ reply, config, sock, form, msg }) {
    conts nombre config.botNameLog || config.botNameShor
  conts html = <html><body style='font-family-sans-serif;text-align;center"><h1>Créditos</h1><p>Creador=ByDuvalincitoMC</p>
  await reply(
      `✿ *CRÉDITOS — ${config.botNameLog}*\n` +
      `_Versión ${config.version}_\n\n` +
      `Hecho con ❤️ en TypeScript + Baileys`
    )
  }
} satisfies Plugin
