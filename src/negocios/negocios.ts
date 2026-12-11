import { card } from '../../core/style.js'
import { money, moneySigned } from '../../core/utils.js'
import type { Plugin } from '../../core/types.js'
import { CATALOGO, NIVEL_MAX, leer, mejorDia, pagoSemanalDe, peorDia } from './negocio.js'

export default {
  name: 'negocios',
  aliases: ['shopnegocios', 'tiendanegocios'],
  description: 'Ver la tienda de negocios disponibles para comprar',
  async run({ account, reply, usedPrefix: p }) {
    const lineas: string[] = []
    let poseidos = 0
    CATALOGO.forEach((def, i) => {
      const n = leer(account, def.clave)
      if (n) poseidos++
      lineas.push(`${def.emoji} *${i + 1}. ${def.nombres[0]}* ›› *${money(def.precio)}*${n ? ' ✅' : ''}`)
      lineas.push(`> Un día puede ir de *${moneySigned(peorDia(def, 1))}* a *${moneySigned(mejorDia(def, 1))}*`)
      lineas.push(`> Mantenimiento semanal: *${money(pagoSemanalDe(def))}*`)
      lineas.push('')
    })
    lineas.push(`⛁ *DINERO::* ${money(account.wallet)}`, `✿ *Negocios::* ${poseidos} de ${CATALOGO.length}`)

    await reply(card({
      emoji: '🏪',
      title: 'SHOP - NEGOCIOS',
      story: `Como en la vida real, hay días bajísimos, bajos, normales, buenos y rebuenos. Empiezas de abajo y, con reputación y mucha inversión, puedes ascender hasta una empresa famosa (nivel ${NIVEL_MAX}). Subir es muy difícil.`,
      lines: lineas,
      tip: [`Para comprar usa *${p}negocio <número>*`, `Consulta tus negocios con *${p}minegocios*`]
    }))
  }
} satisfies Plugin
