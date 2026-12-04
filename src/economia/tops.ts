import { col, flushAccounts, topAccounts } from '../../core/database.js'
import { card } from '../../core/style.js'
import { fmt, money, tag } from '../../core/utils.js'
import type { Plugin } from '../../core/types.js'

// ═════════ Rankings ═════════
// top, xptop, topusos, alltop y el contador de comandos que usa topusos.
// Cada comando sigue siendo independiente: se exporta un arreglo y el loader los registra por separado.

// ───────────── Rankings ─────────────

// ═════════ Rankings: todos los tops en un solo archivo ═════════
// Aquí viven top, xptop, topusos y alltop (cada uno sigue siendo su propio comando).
// Se exporta un arreglo y el loader registra cada comando por separado.

// ───────────── Código compartido (leen la colección `accounts`) ─────────────

export interface RankRow {
  _id: string
  total: number
  level?: number
}

const MEDALS = ['🥇', '🥈', '🥉']
export const place = (i: number) => MEDALS[i] || `*${i + 1}*`

/** XP total acumulada: 50 * nivel * (nivel - 1) + XP del nivel actual. */
export async function topXp(limit = 10): Promise<RankRow[]> {
  await flushAccounts()
  const level = { $ifNull: ['$profile.level', 1] }
  return (await col('accounts')
    .aggregate([
      { $match: { profile: { $type: 'object' } } },
      { $project: { level, total: { $add: [{ $multiply: [50, level, { $subtract: [level, 1] }] }, { $ifNull: ['$profile.xp', 0] }] } } },
      { $match: { total: { $gt: 0 } } },
      { $sort: { total: -1 } },
      { $limit: limit }
    ])
    .toArray()) as unknown as RankRow[]
}

/** Comandos usados (accounts.stats.comandos). */
export async function topUsos(limit = 10): Promise<RankRow[]> {
  await flushAccounts()
  const rows = await col('accounts')
    .find({ 'stats.comandos': { $gt: 0 } })
    .project({ 'stats.comandos': 1 })
    .sort({ 'stats.comandos': -1 })
    .limit(limit)
    .toArray()
  return rows.map((r: Record<string, any>): RankRow => ({ _id: String(r._id), total: r.stats?.comandos ?? 0 }))
}

const topCmd: Plugin = {
  name: 'top',
  aliases: ['baltop', 'ranking'],
  description: 'Ver los usuarios con mayor patrimonio',
  async run({ reply, usedPrefix: p }) {
    const ranking = await topAccounts(10)
    if (!ranking.length) return reply('⚠️ Todavía no hay usuarios con patrimonio registrado.')

    await reply(
      card({
        emoji: '🏆',
        title: 'RANKING GLOBAL',
        story: 'La cantidad *global* de las personas con más dinero en el bot.',
        lines: ranking.map((u, i) => `${place(i)} ${tag(u._id)} ››\n> ${money(u.total)} en el bot.`),
        tip: `Usa *${p}bal* para ver tu propio dinero.`
      }),
      { mentions: ranking.map(u => u._id) }
    )
  }
}

// ───────────── Comando: .xptop ─────────────

const xptopCmd: Plugin = {
  name: 'xptop',
  aliases: ['topxp', 'niveltop'],
  description: 'Ver los usuarios con más experiencia',
  async run({ reply, usedPrefix: p }) {
    const ranking = await topXp(10)
    if (!ranking.length) return reply('⚠️ Todavía no hay usuarios con experiencia registrada.')

    await reply(
      card({
        emoji: '✨',
        title: 'RANKING DE XP',
        story: 'Las personas con más *experiencia* acumulada en el bot.',
        lines: ranking.map((u, i) => `${place(i)} ${tag(u._id)} ››\n> Nivel ${u.level} · ${fmt(u.total)} XP en total.`),
        tip: `Usa *${p}perfil* para ver tu nivel y tu experiencia.`
      }),
      { mentions: ranking.map(u => u._id) }
    )
  }
}

// ───────────── Comando: .topusos ─────────────

const topusosCmd: Plugin = {
  name: 'topusos',
  aliases: ['topusuarios', 'topuso'],
  description: 'Ver los usuarios que más comandos han utilizado',
  async run({ reply, usedPrefix: p }) {
    const ranking = await topUsos(10)
    if (!ranking.length) return reply('⚠️ Todavía no hay usuarios con comandos registrados.')

    await reply(
      card({
        emoji: '📊',
        title: 'RANKING DE COMANDOS',
        story: 'Las personas que han usado *más comandos* en el bot.',
        lines: ranking.map((u, i) => `${place(i)} ${tag(u._id)} ››\n> ${fmt(u.total)} comandos utilizados.`),
        tip: `Usa *${p}perfil* para ver cuántos comandos llevas.`
      }),
      { mentions: ranking.map(u => u._id) }
    )
  }
}

// ───────────── Comando: .alltop ─────────────

const TOP = 3

// Falta el top de coleccionistas del gacha (aún no migrado).
const alltopCmd: Plugin = {
  name: 'alltop',
  aliases: ['tops'],
  description: 'Ver los primeros puestos de todos los rankings en un solo mensaje',
  async run({ reply, usedPrefix: p }) {
    const [money$, xp, uses] = await Promise.all([topAccounts(TOP), topXp(TOP), topUsos(TOP)])
    const sections = [
      { emoji: '🏆', title: 'PATRIMONIO', rows: money$.map(u => ({ jid: u._id, text: money(u.total) })) },
      { emoji: '✨', title: 'EXPERIENCIA', rows: xp.map(u => ({ jid: u._id, text: `Nivel ${u.level} · ${fmt(u.total)} XP` })) },
      { emoji: '📊', title: 'COMANDOS', rows: uses.map(u => ({ jid: u._id, text: `${fmt(u.total)} comandos` })) }
    ].filter(s => s.rows.length)

    if (!sections.length) return reply('⚠️ Todavía no hay rankings disponibles.')

    const blocks = sections.map(s =>
      [`⧼${s.emoji}⧽ *${s.title}*`, ...s.rows.map((r, i) => `${place(i)} ${tag(r.jid)} ›› ${r.text}`)].join('\n')
    )
    await reply(
      card({
        emoji: '🌺',
        title: 'TODOS LOS RANKINGS',
        story: `Los *${TOP} primeros puestos* de cada ranking del bot.`,
        lines: blocks.flatMap(b => [b, '']).slice(0, -1),
        tip: `Usa *${p}top*, *${p}xptop* o el top de cada categoría para ver los 10 primeros.`
      }),
      { mentions: [...new Set(sections.flatMap(s => s.rows.map(r => r.jid)))] }
    )
  }
}

// ───────────── Contador de comandos usados (sin comando) ─────────────

// Cuenta los comandos que usa cada persona (accounts.stats), lo que lee .topusos y el perfil.
const contadorComandos = {
  hooks: {
    afterCommand({ account, save }) {
      account.stats ||= { comandos: 0, desde: Date.now() }
      account.stats.comandos++
      save()
    }
  }
} satisfies Plugin

export default [topCmd, xptopCmd, topusosCmd, alltopCmd, contadorComandos] satisfies Plugin[]
