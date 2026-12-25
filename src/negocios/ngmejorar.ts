import { anotarGasto } from '../../core/profile.js'
import { card } from '../../core/style.js'
import { saveAccount } from '../../core/database.js'
import { money, formatTime } from '../../core/utils.js'
import type { Plugin } from '../../core/types.js'
import { NIVEL_MAX, PROB_MEJORA, RANGOS, REP_REQ, costoMejora, definicionPorNumero, estaVencido, liquidar, leer, nombreDe } from './negocio.js'

const ESPERA_FALLO_MS = 3 * 24 * 60 * 60 * 1000

export default {
  name: 'ngmejorar',
  aliases: ['ngascender', 'ngsubir', 'ascendernegocio'],
  description: 'Ascender un negocio de nivel hasta ser una empresa famosa (muy difícil)',
  usage: '<número> [confirmar]',
  async run({ sender, args, account, reply, usedPrefix: p }) {
    const numero = parseInt(args[0], 10)
    const def = definicionPorNumero(numero)
    if (!def) return reply(`🏪 Indica el número del negocio. Ejemplo: *${p}ngmejorar 1*. Mira los números en *${p}minegocios* o *${p}negocios*.`)
    const n = leer(account, def.clave)
    if (!n) return reply(`🏪 Todavía no tienes *${def.nombres[0]}*. Cómpralo con *${p}negocio ${numero}*.`)

    const ahora = Date.now()
    liquidar(n, def, ahora)
    if (n.nivel >= NIVEL_MAX) {
      return reply(card({ emoji: '⭐', title: 'EMPRESA FAMOSA', story: `*${nombreDe(def, n.nivel)}* ya llegó a lo más alto. Aun así, sigue habiendo días malos: la fama no te libra de las pérdidas.` }))
    }

    const idx = n.nivel - 1
    const costo = costoMejora(def, n.nivel)
    const prob = Math.round(PROB_MEJORA[idx] * 100)
    const repReq = REP_REQ[idx]
    const espera = n.fallo ? n.fallo + ESPERA_FALLO_MS - ahora : 0
    const faltas: string[] = []
    if (estaVencido(n, ahora)) faltas.push(`Paga el mantenimiento primero (*${p}ngpagar*).`)
    if (n.rep < repReq) faltas.push(`Te faltan *${repReq - n.rep}* puntos de reputación.`)
    if (account.wallet < costo) faltas.push(`Te faltan *${money(costo - account.wallet)}* en mano.`)
    if (espera > 0) faltas.push(`Tu última expansión fracasó: espera *${formatTime(espera)}* para reintentar.`)

    if (args[1]?.toLowerCase() !== 'confirmar' || faltas.length) {
      return reply(card({
        emoji: def.emoji,
        title: 'ASCENDER NEGOCIO',
        subtitle: `${nombreDe(def, n.nivel)} ➜ ${nombreDe(def, n.nivel + 1)}`,
        lines: [
          `⧼📈⧽ *NIVEL::* ${n.nivel} ➜ ${n.nivel + 1} (${RANGOS[n.nivel]})`,
          `⧼⭐⧽ *REPUTACIÓN::* ${n.rep}/${repReq} ${n.rep >= repReq ? '✅' : '❌'}`,
          `⧼💰⧽ *INVERSIÓN::* ${money(costo)} ${account.wallet >= costo ? '✅' : '❌'}`,
          `⧼🎲⧽ *PROBABILIDAD DE ÉXITO::* ${prob}%`,
          '',
          '> Si la expansión fracasa pierdes la mitad de la inversión y parte de tu reputación, y debes esperar 3 días para reintentar.',
          ...(faltas.length ? ['', ...faltas.map(f => `❌ ${f}`)] : [])
        ],
        tip: faltas.length ? `Tu reputación sube con los días buenos y baja con los días bajísimos.` : `Para intentarlo usa *${p}ngmejorar ${numero} confirmar*`
      }))
    }

    account.wallet -= costo
    void anotarGasto(sender, costo)
    if (Math.random() < PROB_MEJORA[idx]) {
      n.nivel++
      saveAccount(sender)
      const famosa = n.nivel === NIVEL_MAX
      return reply(card({
        emoji: famosa ? '⭐' : '🎉',
        title: famosa ? '¡EMPRESA FAMOSA!' : '¡NEGOCIO ASCENDIDO!',
        story: famosa
          ? `Después de muchísimo esfuerzo, *${nombreDe(def, n.nivel)}* es ahora una empresa famosa. Tendrás días espectaculares… pero también perderás dinero algunos días.`
          : `La expansión salió bien: ahora tienes *${nombreDe(def, n.nivel)}*. Produce más, pero también cuesta más mantenerlo.`,
        lines: [`⧼📈⧽ *NIVEL::* ${n.nivel}/${NIVEL_MAX} · ${RANGOS[n.nivel - 1]}`, `💸 *INVERSIÓN::* -${money(costo)}`, `⛁ *CARTERA::* ${money(account.wallet)}`]
      }))
    }

    const perdido = Math.round(costo / 2)
    account.wallet += costo - perdido // se devuelve la mitad
    const repPerdida = Math.min(n.rep, Math.max(3, Math.round(n.rep * 0.2)))
    n.rep -= repPerdida
    n.fallo = ahora
    saveAccount(sender)
    await reply(card({
      emoji: '📉',
      title: 'EXPANSIÓN FRACASADA',
      story: `La expansión de *${nombreDe(def, n.nivel)}* no salió como se esperaba. Perdiste parte de la inversión.`,
      lines: [`💸 *PERDIDO::* -${money(perdido)}`, `⭐ *REPUTACIÓN::* -${repPerdida}`, `⛁ *CARTERA::* ${money(account.wallet)}`],
      tip: 'Puedes reintentarlo en 3 días.'
    }))
  }
} satisfies Plugin
