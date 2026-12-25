import { card, waitText } from '../../core/style.js'
import { useCooldown } from '../../core/database.js'
import { money, pick, rand } from '../../core/utils.js'
import { ventajaPremium } from '../../core/web.js'
import type { Plugin } from '../../core/types.js'

// ═════════ Recompensas ═════════
// semanal y cofre.
// Cada comando sigue siendo independiente: se exporta un arreglo y el loader los registra por separado.

// ───────────── Comando .semanal ─────────────

const SEMANAL_REWARD = 70_000
const WEEK = 7 * 86_400_000

const semanalCmd = {
  name: 'semanal',
  aliases: ['weekly'],
  description: 'Reclamar la recompensa semanal',
  async run({ sender, account, save, reply, usedPrefix: p }) {
    const left = useCooldown(sender, account, 'semanal', WEEK)
    if (left) return reply(waitText(left))

    account.wallet += SEMANAL_REWARD
    save()

    await reply(
      card({
        emoji: '🌺',
        title: 'SEMANAL HECHA!',
        story: 'Reclamaste tu recompensa semanal. Vuelve en *7 días* para reclamar nuevamente tu recompensa.',
        lines: [`🪙 *GANADO::* +${money(SEMANAL_REWARD)}`],
        tip: `Usa *${p}dep* para guardar tu dinero.`
      })
    )
  }
} satisfies Plugin

// ───────────── Comando .cofre ─────────────

const DAY = 86_400_000
const BONUS_CHANCE = 0.15
const BONUS_CHANCE_PREMIUM = BONUS_CHANCE * 2

const STORIES = [
  'Encontraste un cofre sellado en un almacén abandonado.',
  'Un mensajero dejó un cofre a tu nombre en la entrada.',
  'Descubriste un cofre enterrado cerca de un antiguo muelle.',
  'Recibiste un cofre como obsequio de un comerciante agradecido.',
  'Un cofre apareció entre las pertenencias de una subasta.'
]

const cofreCmd = {
  name: 'cofre',
  aliases: ['chest'],
  description: 'Abre un cofre misterioso (cada 24 horas)',
  async run({ sender, number, isOwner, account, save, reply }) {
    const vip = await ventajaPremium(number, isOwner) // antes del cooldown
    const left = useCooldown(sender, account, 'cofre', DAY)
    if (left) return reply(waitText(left))

    const base = rand(500, 5000)
    const bonus = Math.random() < (vip.premium ? BONUS_CHANCE_PREMIUM : BONUS_CHANCE) ? rand(500, 2500) : 0
    account.wallet += base + bonus
    save()

    const lines = [`🪙 *CONTENIDO::* +${money(base)}`]
    if (bonus) lines.push(`🌟 *BONUS ESPECIAL::* +${money(bonus)}`)
    if (vip.premium) lines.push('💎 *PREMIUM::* doble probabilidad de bonus')

    await reply(
      card({
        emoji: '🧰',
        title: bonus ? 'COFRE CON BONIFICACIÓN!' : 'COFRE ABIERTO',
        story: pick(STORIES),
        lines,
        tip: 'Vuelve en 24 horas para abrir otro.'
      })
    )
  }
} satisfies Plugin

export default [semanalCmd, cofreCmd] satisfies Plugin[]
