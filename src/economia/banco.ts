import { getAccount } from '../../core/database.js'
import { getProfile, xpRequired } from '../../core/profile.js'
import { card } from '../../core/style.js'
import { fmt, getTarget, money, parseAmount, tag } from '../../core/utils.js'
import type { Plugin } from '../../core/types.js'

// ═════════ Banco: .banco (bal), .depositar (dep) y .retirar en un solo archivo ═════════
// Cada uno sigue siendo su propio comando; se exporta un arreglo y el loader los registra.

// ───────────── Comando: .banco ─────────────

const bancoCmd: Plugin = {
  name: 'banco',
  aliases: ['bal', 'bank'],
  description: 'Consulta tu saldo o el de otro usuario',
  usage: '[@usuario]',
  async run({ msg, args, sender, reply, usedPrefix: p }) {
    const user = getTarget(msg, args) || sender
    const { wallet, bank } = await getAccount(user)
    const { level, xp } = await getProfile(user)

    await reply(
      [
        '⧼🪎⧽ ```##``` *BANCO DE*',
        `> 🐋 ›› ${tag(user)}`,
        '',
        '⛁ *Cartera ››*',
        `> ${money(wallet)} fuera del banco`,
        '✦ *Banco ››*',
        `> ${money(bank)} en el banco`,
        '☠︎︎ *Total ››*',
        `> ${money(wallet + bank)} en total`,
        '',
        `🎖️ *NIVEL::* ${level} (${fmt(xp)}/${fmt(xpRequired(level))} XP)`,
        '',
        `> Usa *${p}dep* para guardar tu dinero en el banco.`
      ].join('\n'),
      { mentions: [user] }
    )
  }
}

// ───────────── Comando: .depositar ─────────────

const depositarCmd: Plugin = {
  name: 'depositar',
  aliases: ['dep', 'd', 'deposit'],
  description: 'Guardar dinero de tu mano en el banco',
  usage: '<cantidad|todo>',
  async run({ args, account, save, reply, usedPrefix: p }) {
    const amount = parseAmount(args[0], account.wallet)
    if (!amount) return reply(`⚠️ Indica una cantidad válida o utiliza *todo*. Ejemplo: *${p}depositar 500*`)
    if (amount > account.wallet) return reply(`⚠️ Fondos insuficientes. Dinero disponible en mano: *${money(account.wallet)}*.`)

    account.wallet -= amount
    account.bank += amount
    save()

    await reply(
      card({
        emoji: '🏛️',
        title: 'DEPÓSITO REALIZADO',
        lines: [`📥 *DEPOSITADO::* ${money(amount)}`, `⛁ *CARTERA::* ${money(account.wallet)}`, `✦ *BANCO::* ${money(account.bank)}`],
        tip: `Usa *${p}retirar* cuando necesites ese dinero de vuelta en mano.`
      })
    )
  }
}

// ───────────── Comando: .retirar ─────────────

const retirarCmd: Plugin = {
  name: 'retirar',
  aliases: ['with', 'withdraw'],
  description: 'Sacar dinero del banco a tu mano',
  usage: '<cantidad|todo>',
  async run({ args, account, save, reply, usedPrefix: p }) {
    const amount = parseAmount(args[0], account.bank)
    if (!amount) return reply(`⚠️ Indica una cantidad válida o utiliza *todo*. Ejemplo: *${p}retirar 500*`)
    if (amount > account.bank) return reply(`⚠️ Fondos insuficientes. Dinero disponible en el banco: *${money(account.bank)}*.`)

    account.bank -= amount
    account.wallet += amount
    save()

    await reply(
      card({
        emoji: '💵',
        title: 'RETIRO REALIZADO',
        lines: [`📤 *RETIRADO::* ${money(amount)}`, `⛁ *CARTERA::* ${money(account.wallet)}`, `✦ *BANCO::* ${money(account.bank)}`],
        tip: `Recuerda que el dinero en mano puede perderse en operaciones fallidas como *${p}crimen*.`
      })
    )
  }
}

export default [bancoCmd, depositarCmd, retirarCmd] satisfies Plugin[]
