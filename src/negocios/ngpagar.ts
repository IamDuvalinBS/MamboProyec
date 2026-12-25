import { anotarGasto } from '../../core/profile.js'
import { card } from '../../core/style.js'
import { saveAccount } from '../../core/database.js'
import { money } from '../../core/utils.js'
import type { Plugin } from '../../core/types.js'
import { SEMANA_MS, VENTANA_PAGO_MS, diaDe, estaVencido, liquidar, misNegocios, nombreDe, pagoSemanalDe } from './negocio.js'

export default {
  name: 'ngpagar',
  aliases: ['pagarnegocios', 'ngmantenimiento'],
  description: 'Pagar el mantenimiento semanal de tus negocios',
  async run({ sender, account, reply, usedPrefix: p }) {
    const ahora = Date.now()
    const todos = misNegocios(sender, account, ahora)
    if (!todos.length) return reply(`🏪 Aún no posees ningún negocio. Usa *${p}negocios* para ver la tienda.`)

    // El pago se habilita 3 días antes del vencimiento (o cuando ya venció)
    const lista = todos.filter(({ n }) => n.vence - ahora <= VENTANA_PAGO_MS)
    if (!lista.length) return reply('✅ Ninguno de tus negocios requiere mantenimiento por ahora. El pago se habilita 3 días antes del vencimiento.')

    const total = lista.reduce((suma, { def, n }) => suma + pagoSemanalDe(def, n.nivel), 0)
    if (account.wallet < total) {
      return reply(`⚠️ Fondos insuficientes. El mantenimiento total es de *${money(total)}* y tienes *${money(account.wallet)}* en mano. Usa *${p}retirar* para sacar dinero del banco.`)
    }

    const tardios: string[] = []
    for (const { def, n } of lista) {
      if (estaVencido(n, ahora)) {
        liquidar(n, def, ahora) // lo que produjo hasta que venció
        n.dia = diaDe(ahora) - 1 // los días sin mantenimiento no cuentan: vuelve a producir desde hoy
        n.vence = ahora + SEMANA_MS
        n.rep = Math.max(0, n.rep - 3) // dejarlo vencer te cuesta reputación
        tardios.push(def.emoji)
      } else {
        n.vence += SEMANA_MS
      }
    }
    account.wallet -= total
    void anotarGasto(sender, total)
    saveAccount(sender)

    await reply(card({
      emoji: '🧾',
      title: 'MANTENIMIENTO PAGADO!',
      story: 'Se pagó el mantenimiento semanal. Tus negocios continúan operando durante *7 días* más.',
      lines: [
        ...lista.map(({ def, n }) => `${def.emoji} *${nombreDe(def, n.nivel)}*`),
        '',
        `💸 *PAGADO::* -${money(total)}`,
        `⛁ *CARTERA::* ${money(account.wallet)}`
      ],
      tip: tardios.length
        ? [`Los negocios que estaban vencidos perdieron 3 puntos de reputación (${tardios.join(' ')}).`, `Usa *${p}minegocios* para consultar el estado de tus negocios.`]
        : `Usa *${p}minegocios* para consultar el estado de tus negocios.`
    }))
  }
} satisfies Plugin
