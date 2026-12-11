import { card } from '../../core/style.js'
import { getAccount } from '../../core/database.js'
import { getTarget, money, moneySigned, tag, formatTime } from '../../core/utils.js'
import type { Plugin } from '../../core/types.js'
import { DIAS, NIVEL_MAX, RANGOS, REP_REQ, barra, estaVencido, misNegocios, nombreDe, pagoSemanalDe, techoCaja } from './negocio.js'

export default {
  name: 'minegocios',
  aliases: ['misnegocios', 'ngmis'],
  description: 'Ver el estado de tus negocios o los de otra persona',
  usage: '[@usuario]',
  async run({ sender, msg, reply, usedPrefix: p }) {
    const objetivo = getTarget(msg) || sender
    const propio = objetivo === sender
    const lista = misNegocios(objetivo, await getAccount(objetivo))
    if (!lista.length) {
      return reply(propio ? `🏪 Aún no posees ningún negocio. Usa *${p}negocios* para ver la tienda.` : { text: `🏪 ${tag(objetivo)} no posee ningún negocio.`, mentions: [objetivo] })
    }

    const ahora = Date.now()
    const lineas: string[] = []
    for (const { def, n } of lista) {
      const vencido = estaVencido(n, ahora)
      lineas.push(`${def.emoji} *${nombreDe(def, n.nivel)}*`)
      lineas.push(`> Nivel *${n.nivel}/${NIVEL_MAX}* · ${RANGOS[n.nivel - 1]}`)
      lineas.push(n.caja < 0
        ? `> 🔻 En rojo: *${moneySigned(n.caja)}* (las próximas ganancias lo cubren primero)`
        : `> Caja: *${money(n.caja)}* de *${money(techoCaja(def, n.nivel))}*`)
      lineas.push(n.nivel >= NIVEL_MAX
        ? `> Reputación: *${n.rep}* · ¡categoría máxima!`
        : `> Reputación: ${barra(n.rep, REP_REQ[n.nivel - 1])} *${n.rep}/${REP_REQ[n.nivel - 1]}*`)
      if (n.hist.length) lineas.push(`> Últimos días: ${n.hist.map(h => DIAS[h.o].emoji).join(' ')}`)
      lineas.push(vencido
        ? `> ⚠️ Mantenimiento vencido (*${money(pagoSemanalDe(def, n.nivel))}*). La producción está detenida.`
        : `> Mantenimiento: *${money(pagoSemanalDe(def, n.nivel))}* en *${formatTime(n.vence - ahora)}*`)
      lineas.push('')
    }

    await reply(card({
      emoji: '🏪',
      title: propio ? 'MIS NEGOCIOS' : `NEGOCIOS DE ${tag(objetivo)}`,
      lines: lineas,
      tip: propio ? [`Cobra con *${p}ngreclamar* · Mantenimiento con *${p}ngpagar*`, `Asciende un negocio con *${p}ngmejorar <número>*`, 'El resultado de cada día se define al cerrar (medianoche, hora de México).'] : undefined
    }), propio ? {} : { mentions: [objetivo] })
  }
} satisfies Plugin
