import { card } from '../../core/style.js'
import { money, tag, getTarget } from '../../core/utils.js'
import type { Plugin } from '../../core/types.js'
import { daysText } from './avisos-racha.js'
import { DAY_MS, DEBTOR_NICK, KARMA_LATE, acceptOffer, dateText, fiadosListo, offersFor, samePerson, termOf, type Fiado } from './fiado.js'

const ERRORS: Record<string, (f: Fiado) => string> = {
  cerrada: () => '⚠️ Esa oferta ya no está disponible.',
  moroso: () => '🚫 Tienes un fiado vencido. Págalo con *.pagarfiado* antes de aceptar otro.',
  deuda_activa: () => '🚫 Ya tienes un fiado activo. Págalo con *.pagarfiado* antes de aceptar otro.',
  sin_fondos_prestamista: f => `⚠️ ${tag(f.prestamistaJid)} ya no tiene ese dinero en mano; la oferta se canceló.`
}

export default {
  name: 'aceptarfiado',
  aliases: ['afiado'],
  description: 'Aceptar el fiado que te ofrecieron',
  usage: '[@usuario | número]',
  async run({ sender, msg, args, reply }) {
    if (!(await fiadosListo(reply))) return
    const lender = getTarget(msg, args.filter(a => /^@\+?\d{8,15}$/.test(a)))
    const n = parseInt((args.filter(a => !a.startsWith('@'))[0] || '').replace(/\D/g, ''), 10) || null

    let offers = offersFor(sender)
    if (n) offers = offers.filter(f => f.n === n)
    if (lender) offers = offers.filter(f => samePerson(f.prestamistaJid, lender))
    if (!offers.length) return reply('⚠️ No tienes ofertas de fiado pendientes. Alguien debe escribirte *.fiado @tú <cantidad>*.')

    const f = offers[offers.length - 1]
    const r = await acceptOffer(f)
    if ('error' in r) return reply(ERRORS[r.error](f), { mentions: [f.prestamistaJid] })

    await reply(
      card({
        emoji: '🤝',
        title: `FIADO #${f.n} ACEPTADO`,
        subtitle: `${tag(f.prestamistaJid)} ➜ ${tag(f.deudorJid)}`,
        story: 'Mambo Bot entregó el dinero y ya anotó la deuda.',
        lines: [
          `💰 *RECIBISTE::* ${money(f.monto)}`,
          `🧾 *DEBES::* ${money(f.deuda)}`,
          `⏱️ *VENCE::* ${dateText(f.vence!)} (${daysText(Math.round(termOf(f) / DAY_MS))})`
        ],
        tip: [`Paga con *.pagarfiado ${tag(f.prestamistaJid)}*`, `Si no pagas, Mambo te cobra a la fuerza, ${KARMA_LATE} de karma y el apodo "${DEBTOR_NICK}".`]
      }),
      { mentions: [f.prestamistaJid, f.deudorJid] }
    )
  }
} satisfies Plugin
