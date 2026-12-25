// .rob: asalta el banco de otra persona (solo premium). Alcanza el dinero guardado y el de la mano, pero se lleva poco.
import { getAccount, saveAccount } from '../../core/database.js'
import { card, warn, waitText } from '../../core/style.js'
import { getTarget, money, rand, tag } from '../../core/utils.js'
import type { Plugin } from '../../core/types.js'

const ESPERA = 2 * 3_600_000      // entre robos de la misma persona
const PROTEGIDO = 6 * 3_600_000   // a quien ya le robaron no se le vuelve a robar en este tiempo
const MINIMO_VICTIMA = 5_000
const PORCENTAJE = [2, 5]         // del total de la víctima
const TOPE = 5_000                // nunca más que esto por robo
const EXITO = 0.55
const MULTA = 2_000

export default {
  name: 'rob', aliases: ['atraco', 'robarbanco'], group: true, premium: true,
  description: 'Asalta el banco de alguien (solo premium)', usage: '@usuario',
  async run({ msg, args, sender, account, save, reply, usedPrefix: p }) {
    const objetivo = getTarget(msg, args)
    if (!objetivo || objetivo === sender) return reply(warn(`Menciona o responde a la persona: *${p}rob @usuario*`))

    const victima = await getAccount(objetivo)
    const ahora = Date.now()
    const falta = (account.cooldowns.rob || 0) + ESPERA - ahora
    if (falta > 0) return reply(waitText(falta))
    if ((victima.cooldowns.robado || 0) + PROTEGIDO > ahora) return reply(warn('A esa persona ya la asaltaron hace poco. Busca otra.'))
    const total = victima.wallet + victima.bank
    if (total < MINIMO_VICTIMA) return reply(warn('No tiene suficiente dinero para que valga la pena.'))

    account.cooldowns.rob = ahora
    if (Math.random() >= EXITO) {
      const multa = Math.min(MULTA, account.wallet)
      account.wallet -= multa
      save()
      return reply(card({ emoji: '🚔', title: 'ASALTO FALLIDO', story: 'Sonó la alarma del banco y saliste corriendo.', lines: [`💸 *MULTA::* -${money(multa)}`] }))
    }

    const botin = Math.min(TOPE, Math.round(total * rand(PORCENTAJE[0], PORCENTAJE[1]) / 100))
    const deMano = Math.min(botin, victima.wallet)
    victima.wallet -= deMano
    victima.bank -= botin - deMano
    victima.cooldowns.robado = ahora
    account.wallet += botin
    saveAccount(objetivo)
    save()
    return reply(card({ emoji: '💰', title: 'BANCO ASALTADO', story: `Le sacaste dinero a ${tag(objetivo)}.`, lines: [`🪙 *BOTÍN::* +${money(botin)}`], tip: `Guárdalo con *${p}dep*.` }), { mentions: [objetivo] })
  }
} satisfies Plugin
