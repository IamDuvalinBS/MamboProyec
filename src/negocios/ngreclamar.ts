import { card } from '../../core/style.js'
import { saveAccount } from '../../core/database.js'
import { money, moneySigned } from '../../core/utils.js'
import type { Def } from './negocio.js'
import type { Plugin } from '../../core/types.js'
import { DIAS, estaVencido, misNegocios, nombreDe, noticiaDe } from './negocio.js'

// El comando se tiene que llamar "ngreclamar": las misiones y logros de economía lo buscan por ese nombre.
export default {
  name: 'ngreclamar',
  aliases: ['ngcobrar', 'ngclaim', 'reclamarnegocios', 'cobrarnegocios'],
  description: 'Cobrar las ganancias de tus negocios (cada día puede ser bueno o malo)',
  async run({ sender, account, reply, usedPrefix: p }) {
    const ahora = Date.now()
    const lista = misNegocios(sender, account, ahora)
    if (!lista.length) return reply(`🏪 Aún no posees ningún negocio. Usa *${p}negocios* para ver la tienda.`)
    const detalle: { def: Def; nombre: string; monto: number; dias: { d: number; o: number; m: number }[] }[] = []
    const vencidos: Def[] = []
    const enRojo: number[] = []
    let total = 0

    for (const { def, n } of lista) {
      if (estaVencido(n, ahora)) vencidos.push(def)
      if (n.caja < 0) enRojo.push(n.caja)
      if (n.caja <= 0) continue
      detalle.push({ def, nombre: nombreDe(def, n.nivel), monto: n.caja, dias: n.hist.filter(h => h.d > n.cobrado) })
      total += n.caja
      n.caja = 0
      n.cobrado = n.dia
    }

    if (total <= 0) {
      const motivo = enRojo.length
        ? `🔻 Tus negocios están *en rojo* (${moneySigned(enRojo.reduce((a, b) => a + b, 0))}): los próximos días buenos cubren primero ese hueco.`
        : '⏳ Todavía no hay días cerrados con ganancias. El resultado de cada día se define al cerrar (medianoche, hora de México).'
      return reply(`${motivo}${vencidos.length ? `\n\n⚠️ Algunos negocios tienen el mantenimiento vencido; usa *${p}ngpagar* para reactivarlos.` : ''}`)
    }

    account.wallet += total
    saveAccount(sender)

    const lineas: string[] = []
    let mejor: { o: number; d: number } | null = null
    let peor: { o: number; d: number } | null = null
    for (const { def, nombre, monto, dias } of detalle) {
      lineas.push(`${def.emoji} *${nombre}* ›› +${money(monto)}`)
      for (const h of dias.slice(-3)) lineas.push(`> ${DIAS[h.o].emoji} ${DIAS[h.o].nombre}: ${moneySigned(h.m)}`)
      if (dias.length > 3) lineas.push(`> …y ${dias.length - 3} día${dias.length - 3 === 1 ? '' : 's'} más`)
      for (const h of dias) {
        if (!mejor || h.o > mejor.o) mejor = h
        if (!peor || h.o < peor.o) peor = h
      }
    }
    lineas.push('', `🪙 *TOTAL::* +${money(total)}`, `⛁ *CARTERA::* ${money(account.wallet)}`)

    const tip = ['Usa *' + p + 'dep* para guardar tu dinero.']
    if (mejor && mejor.o >= 3) tip.unshift(`${DIAS[mejor.o].emoji} ${noticiaDe(mejor.o, mejor.d)}`)
    else if (peor && peor.o <= 1) tip.unshift(`${DIAS[peor.o].emoji} ${noticiaDe(peor.o, peor.d)}`)
    if (vencidos.length) tip.push(`Tienes negocios con el mantenimiento vencido. Usa *${p}ngpagar*.`)

    await reply(card({ emoji: '💰', title: 'GANANCIAS RECLAMADAS!', story: 'Cobraste el dinero que dejaron tus negocios en los últimos días.', lines: lineas, tip }))
  }
} satisfies Plugin
