import { getTarget, money, parseAmount, tag } from '../../core/utils.js'
import type { Msg, Plugin } from '../../core/types.js'
import { card } from '../../core/style.js'
import { addCoins, col, flushAccounts, getAccount, saveAccount } from '../../core/database.js'
import { ensureFiados, hasDebt } from './fiados.js'

// ═════════ Mover dinero ═════════
// addcoin, removecoins y transferir (comparten cómo leer "<cantidad> @usuario").
// Cada comando sigue siendo independiente: se exporta un arreglo y el loader los registra por separado.

// ───────────── Comando .addcoin ─────────────

// ═════════ Código compartido (a-destino) ═════════
// "<cantidad> @usuario": la cantidad es la primera palabra sin @; el usuario sale de la mención,
// del mensaje respondido, de un @número escrito o de un número como segunda palabra.

export function targetAndArg(msg: Msg, args: string[]) {
  const [arg, extra] = args.filter(a => !a.startsWith('@'))
  const written = args.filter(a => /^@\+?\d{8,15}$/.test(a))
  return { target: getTarget(msg, [...written, ...(extra ? [extra] : [])]), arg: arg || null }
}

const addcoinCmd = {
  name: 'addcoin',
  aliases: ['addcoins', 'agregarcoins'],
  description: 'Da dinero a un usuario (solo owner)',
  usage: '<cantidad> @usuario',
  owner: true,
  async run({ msg, args, reply, usedPrefix: p }) {
    const { target, arg } = targetAndArg(msg, args)
    const amount = parseAmount(arg, 0)
    if (!target || !amount) {
      return reply(`⚠️ Uso correcto: *${p}addcoin <cantidad> @usuario*\n\n> También puedes responder al mensaje del usuario.`)
    }

    const { wallet } = await addCoins(target, amount)
    await reply(
      card({
        emoji: '🪙',
        title: 'DINERO OTORGADO',
        subtitle: tag(target),
        lines: [`📥 *AGREGADO::* ${money(amount)}`, `⛁ *CARTERA::* ${money(wallet)}`],
        tip: 'El saldo ya fue acreditado en la cuenta del usuario.'
      }),
      { mentions: [target] }
    )
  }
} satisfies Plugin

// ───────────── Comando .removecoins ─────────────

const removecoinsCmd = {
  name: 'removecoins',
  aliases: ['removecoin', 'removercoins'],
  description: 'Quita dinero a un usuario (solo owner)',
  usage: '<cantidad | all> @usuario',
  owner: true,
  async run({ msg, args, reply, usedPrefix: p }) {
    const { target, arg } = targetAndArg(msg, args)
    if (!target || !arg) {
      return reply(`⚠️ Uso correcto: *${p}removecoins <cantidad> @usuario*\n\n> Usa *${p}removecoins all @usuario* para quitar todo su dinero (cartera y banco).`)
    }

    await flushAccounts()
    if (!(await col('accounts').countDocuments({ _id: target as any }))) {
      return reply('⚠️ Ese usuario todavía no tiene una cuenta registrada.')
    }

    const acc = await getAccount(target)
    const total = acc.wallet + acc.bank
    const all = ['all', 'todo'].includes(arg.toLowerCase())
    const amount = all ? total : parseAmount(arg, total)
    if (!amount && !all) return reply(`⚠️ Indica una cantidad válida o usa *all*.\n\n> Ejemplo: *${p}removecoins 5000 @usuario*`)
    if (!total) return reply('⚠️ Ese usuario no tiene dinero en su cartera ni en su banco.')

    const removed = Math.min(amount!, total)
    const fromWallet = Math.min(acc.wallet, removed)
    acc.wallet -= fromWallet
    acc.bank -= removed - fromWallet
    saveAccount(target)

    await reply(
      card({
        emoji: '💸',
        title: 'DINERO RETIRADO',
        subtitle: tag(target),
        lines: [`📤 *RETIRADO::* ${money(removed)}`, `⛁ *CARTERA::* ${money(acc.wallet)}`, `🏦 *BANCO::* ${money(acc.bank)}`],
        tip: 'Se descuenta primero de la cartera y después del banco.'
      }),
      { mentions: [target] }
    )
  }
} satisfies Plugin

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

export default [addcoinCmd, removecoinsCmd, transferirCmd] satisfies Plugin[]
