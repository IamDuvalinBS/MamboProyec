import { getTarget, money, parseAmount, tag } from '../../core/utils.js'
import type { Msg, Plugin } from '../../core/types.js'
import { card } from '../../core/style.js'
import { getAccount, saveAccount } from '../../core/database.js'
import { ensureFiados, hasDebt } from './fiados.js'

// ═════════ Mover dinero ═════════
// transferir y el lector de "<cantidad> @usuario" (addcoin y removecoins viven en src/owner/monedas.ts).

// ═════════ Código compartido (a-destino) ═════════
// "<cantidad> @usuario": la cantidad es la primera palabra sin @; el usuario sale de la mención,
// del mensaje respondido, de un @número escrito o de un número como segunda palabra.

export function targetAndArg(msg: Msg, args: string[]) {
  const [arg, extra] = args.filter(a => !a.startsWith('@'))
  const written = args.filter(a => /^@\+?\d{8,15}$/.test(a))
  return { target: getTarget(msg, [...written, ...(extra ? [extra] : [])]), arg: arg || null }
}

// ───────────── Comando .transferir ─────────────

const transferirCmd = {
  name: 'transferir',
  aliases: ['pay', 'dar'],
  description: 'Enviar dinero de tu mano a otro usuario',
  usage: '<cantidad> @usuario | responder',
  async run({ sender, msg, args, account, reply }) {
    await ensureFiados()
    // Con un fiado sin pagar no se puede sacar dinero (así Mambo siempre puede cobrar).
    if (hasDebt(sender)) return reply('🚫 Tienes un fiado sin pagar: Mambo no te deja transferir hasta que pagues con *.pagarfiado*.')

    const { target, arg } = targetAndArg(msg, args)
    const amount = parseAmount(arg, account.wallet)
    if (!target || !amount) return reply('⚠️ Uso correcto: *.transferir <cantidad> @usuario*')
    if (target === sender) return reply('⚠️ No es posible realizar una transferencia a tu propia cuenta.')
    if (amount > account.wallet) return reply(`⚠️ Fondos insuficientes. Dinero disponible en mano: *${money(account.wallet)}*.`)

    const dest = await getAccount(target)
    account.wallet -= amount
    dest.wallet += amount
    saveAccount(sender)
    saveAccount(target)

    await reply(
      card({
        emoji: '💸',
        title: 'TRANSFERENCIA COMPLETADA',
        subtitle: `${tag(sender)} ➜ ${tag(target)}`,
        lines: [`📤 *ENVIADO::* ${money(amount)}`, `⛁ *TU CARTERA::* ${money(account.wallet)}`]
      }),
      { mentions: [sender, target] }
    )
  }
} satisfies Plugin

export default [transferirCmd] satisfies Plugin[]
