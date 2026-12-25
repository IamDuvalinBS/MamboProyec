import { card } from '../../core/style.js'
import { fmt, money } from '../../core/utils.js'
import { getProfile, anotarGasto } from '../../core/profile.js'
import { col, flushAccounts, saveAccount } from '../../core/database.js'
import type { Plugin } from '../../core/types.js'

// ═════════ Código compartido (c-tiendas) ═════════
// Tiendas de los trabajos con estado propio (niñero, superalbañil, explorar, pesca).
// Cada trabajo guarda su estado en account.profile.eco.trabajos[clave] (con `inv` = inventario).
//  · consumible: se gasta 1 por uso (cantidad en inv[id])
//  · durable: inv[id] = usos restantes; al comprar otra vez se suman usos
//  · permanente: se compra una sola vez (inv[id] = 1)

export interface Articulo {
  id: string
  nombre: string
  emoji: string
  precio: number
  tipo: 'consumible' | 'durable' | 'permanente'
  /** Durable: usos que da cada compra */
  usos?: number
  desc: string
  seccion: string
  alias?: string[]
  /** Requisito para poder comprarlo: devuelve el texto si NO se cumple */
  requisito?: (estado: any) => string | null
}

export interface EstadoBase { inv: Record<string, number>; [k: string]: any }

export async function estadoTrabajo<T extends EstadoBase>(jid: string, clave: string, inicial: () => Omit<T, 'inv'> & Partial<EstadoBase>): Promise<T> {
  const perfil = await getProfile(jid)
  if (!perfil.eco || typeof perfil.eco !== 'object') perfil.eco = {}
  perfil.eco.trabajos ||= {}
  const e = (perfil.eco.trabajos[clave] ||= inicial())
  e.inv ||= {}
  return e as T
}

export const tiene = (e: EstadoBase, id: string) => (e.inv[id] || 0) > 0

/** Gasta `n` unidades/usos. Devuelve false si no alcanza. */
export function gastar(e: EstadoBase, id: string, n = 1): boolean {
  if ((e.inv[id] || 0) < n) return false
  e.inv[id] -= n
  if (e.inv[id] <= 0) delete e.inv[id]
  return true
}

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

export function buscarArticulo(articulos: Articulo[], texto: string): Articulo | null {
  const q = sinTildes(texto)
  if (!q) return null
  return articulos.find(a => a.id === q || sinTildes(a.nombre) === q || a.alias?.some(x => sinTildes(x) === q))
    || articulos.find(a => sinTildes(a.nombre).includes(q) || a.id.includes(q) || a.alias?.some(x => sinTildes(x).includes(q)))
    || null
}

// ───────────── Estilo de las tarjetas (igual en todos los comandos de trabajos) ─────────────
/** Sub-encabezado dentro de una tarjeta: ⧼🍼⧽ ## TÍTULO */
export const sec = (emoji: string, titulo: string) => `⧼${emoji}⧽ \`\`\`##\`\`\` *${titulo}*`
/** Fila: "emoji *Etiqueta* ›› valor" y, si hay, el detalle en una línea de cita debajo */
export const fila = (emoji: string, etiqueta: string, valor: string | number = '', detalle?: string) =>
  `${emoji} *${etiqueta}* ›› ${valor}${detalle ? `\n> ${detalle}` : ''}`
export const plural = (n: number, uno: string, varios: string) => `${fmt(n)} ${n === 1 ? uno : varios}`

const etiquetaUso = (a: Articulo) =>
  a.tipo === 'permanente' ? 'permanente' : a.tipo === 'durable' ? `${a.usos} usos` : 'se gasta al usar'

function textoTienda(c: ConfigTienda, e: EstadoBase) {
  const secciones = [...new Set(c.articulos.map(a => a.seccion))]
  const lineas: string[] = []
  for (const s of secciones) {
    const delGrupo = c.articulos.filter(x => x.seccion === s)
    lineas.push(sec(delGrupo[0].emoji, s.toUpperCase()), '')
    for (const a of delGrupo) {
      const bloqueo = a.requisito?.(e)
      const ya = a.tipo === 'permanente' && tiene(e, a.id) ? ' ✅ ya lo tienes' : ''
      lineas.push(fila(a.emoji, a.nombre, money(a.precio), `${a.desc} · ${etiquetaUso(a)}${ya}${bloqueo ? ` · 🔒 ${bloqueo}` : ''} · id: *${a.id}*`))
    }
    lineas.push('')
  }
  return card({
    emoji: c.emoji, title: c.tituloTienda, story: c.relatoTienda, lines: lineas,
    tip: [`Compra con *.${c.nombres.comprar[0]} <id> [cantidad]*`, `Mira lo que tienes con *.${c.nombres.mochila[0]}*`]
  })
}

export interface ConfigTienda {
  clave: string
  /** Categoría del menú, ej. 'Niñero' */
  categoria: string
  emoji: string
  tituloTienda: string
  relatoTienda: string
  tituloMochila: string
  articulos: Articulo[]
  nombres: { tienda: string[]; comprar: string[]; mochila: string[] }
  /** Estado inicial del trabajo (sin `inv`) */
  inicial: () => Record<string, any>
  /** Líneas extra en la mochila (energía, nivel, etc.) */
  detalles?: (e: any) => string[]
}

/** Crea los comandos de tienda, compra y mochila de un trabajo. */
export function crearTienda(c: ConfigTienda): Plugin[] {
  const cargar = (jid: string) => estadoTrabajo<EstadoBase>(jid, c.clave, c.inicial as any)
  const [nt, ...at] = c.nombres.tienda
  const [nc, ...ac] = c.nombres.comprar
  const [nm, ...am] = c.nombres.mochila

  return [
    {
      name: nt, aliases: at, category: c.categoria, description: `Tienda: ${c.tituloTienda.toLowerCase()}`,
      async run({ sender, reply }) { reply(textoTienda(c, await cargar(sender))) }
    },
    {
      name: nc, aliases: ac, category: c.categoria, description: `Compra artículos en la tienda (${c.categoria})`,
      usage: '<artículo> [cantidad]',
      async run({ sender, args, account, reply }) {
        let cantidad = 1
        const partes = [...args]
        if (partes.length > 1 && /^\d+$/.test(partes[partes.length - 1])) cantidad = Math.min(99, Math.max(1, Number(partes.pop())))
        const a = buscarArticulo(c.articulos, partes.join(' '))
        if (!a) return reply(`⚠️ No encontré ese artículo. Mira la tienda con *.${nt}*.`)
        const e = await cargar(sender)
        if (a.tipo === 'permanente') {
          if (tiene(e, a.id)) return reply(`✅ Ya tienes *${a.nombre}*.`)
          cantidad = 1
        }
        const bloqueo = a.requisito?.(e)
        if (bloqueo) return reply(`🔒 No puedes comprar *${a.nombre}* todavía: ${bloqueo}`)
        const costo = a.precio * cantidad
        if (account.wallet < costo) return reply(`⚠️ Fondos insuficientes. Cuesta *${money(costo)}* y tienes *${money(account.wallet)}* en mano. Usa *.retirar* para sacar del banco.`)
        account.wallet -= costo
        void anotarGasto(sender, costo)
        e.inv[a.id] = a.tipo === 'permanente' ? 1 : (e.inv[a.id] || 0) + cantidad * (a.tipo === 'durable' ? a.usos || 1 : 1)
        saveAccount(sender)
        await reply(card({
          emoji: '🛍️', title: 'COMPRA REALIZADA',
          story: `Compraste ${cantidad > 1 ? `${cantidad} × ` : ''}*${a.nombre}* ${a.emoji}.`,
          lines: [fila('💸', 'Costo', `-${money(costo)}`), fila('⛁', 'Cartera', money(account.wallet)), fila('🎒', 'Tienes', a.tipo === 'permanente' ? 'permanente' : a.tipo === 'durable' ? plural(e.inv[a.id], 'uso', 'usos') : plural(e.inv[a.id], 'unidad', 'unidades'))],
          tip: `Mira todo lo que tienes con *.${nm}*.`
        }))
      }
    },
    {
      name: nm, aliases: am, category: c.categoria, description: `Tu inventario y estado (${c.categoria})`,
      async run({ sender, reply }) {
        const e = await cargar(sender)
        const items = c.articulos.filter(a => tiene(e, a.id)).map(a =>
          fila(a.emoji, a.nombre, a.tipo === 'permanente' ? 'permanente' : a.tipo === 'durable' ? plural(e.inv[a.id], 'uso', 'usos') : `x${fmt(e.inv[a.id])}`))
        await reply(card({
          emoji: '🎒', title: c.tituloMochila,
          lines: [sec('📊', 'ESTADO'), '', ...(c.detalles?.(e) || []), '', sec('🎒', 'EQUIPO'), '', ...(items.length ? items : ['> Aún no tienes nada.'])],
          tip: `Compra equipo en *.${nt}*`
        }))
      }
    }
  ]
}

/** Barra de progreso: ▰▰▰▱▱ */
export const barra = (v: number, max = 100, n = 10) => {
  const lleno = Math.max(0, Math.min(n, Math.round((v / max) * n)))
  return '▰'.repeat(lleno) + '▱'.repeat(n - lleno)
}

/** Tarjeta de menú propio de un trabajo. */
export function menuTrabajo(o: { emoji: string; titulo: string; historia: string; comandos: [string, string][]; tips?: string[] }) {
  return card({
    emoji: o.emoji, title: o.titulo, story: o.historia,
    lines: [sec('📖', 'COMANDOS'), '', ...o.comandos.map(([cmd, d]) => `✿ *${cmd}*\n> ${d}`)],
    tip: o.tips
  })
}

/** Ranking de un trabajo: lee profile.eco.trabajos[clave] de todas las cuentas y ordena por `campo` (desc), luego por `desempate`. */
export async function topTrabajo(clave: string, campo: string, desempate: string, limite = 10): Promise<{ jid: string; e: any }[]> {
  await flushAccounts()
  const ruta = `profile.eco.trabajos.${clave}`
  const filas = await col('accounts').find({ [`${ruta}.${campo}`]: { $gt: 0 } }).project({ [ruta]: 1 }).maxTimeMS(30000).toArray()
  return filas
    .map((f: Record<string, any>) => ({ jid: String(f._id), e: f.profile?.eco?.trabajos?.[clave] || {} }))
    .sort((a, b) => (b.e[campo] || 0) - (a.e[campo] || 0) || (b.e[desempate] || 0) - (a.e[desempate] || 0))
    .slice(0, limite)
}
export const medalla = (i: number) => ['🥇', '🥈', '🥉'][i] || `*${i + 1}*`
