import { money, parseAmount, tag } from '../../core/utils.js'
import type { Plugin } from '../../core/types.js'
import { card } from '../../core/style.js'
import { addCoins, col, flushAccounts, getAccount, saveAccount } from '../../core/database.js'
import { targetAndArg } from '../economia/dinero.js'

// ═════════ Dar y quitar dinero (solo dueños) ═════════
// Un owner NO puede mover dinero: es de lo más riesgoso del bot.

const addcoinCmd = {
  name: 'addcoin',
  aliases: ['addcoins', 'agregarcoins'],
  description: 'Da dinero a un usuario (solo dueños)',
  usage: '<cantidad> @usuario',
  dueno: true,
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
  description: 'Quita dinero a un usuario (solo dueños)',
  usage: '<cantidad | all> @usuario',
  dueno: true,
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

export default [addcoinCmd, removecoinsCmd] satisfies Plugin[]
