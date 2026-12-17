import { log, errMsg } from '../../core/logger.js'
import { getTarget, pick, tag } from '../../core/utils.js'
import { traerDeCarpeta, prepararArchivo, armarMensaje } from '../../core/web.js'
import type { Listo } from '../../core/web.js'
import type { Ctx, Plugin } from '../../core/types.js'

// ═════════ NSFW (+18) ═════════
// Solo premium (se gana en la página, sección Misiones, y dura 15 días) y owners. El permiso lo revisa el handler con `premium: true`.
// Cada comando manda un archivo al azar de una carpeta de assets de la página (Assets → carpeta → "copiar ID").
// Para agregar otra carpeta: una línea más en CARPETAS (nombre del comando, ID de la carpeta y, si quieres, alias).
interface Carpeta { name: string; id: string; aliases?: string[] }

const CARPETAS: Carpeta[] = [
  { name: 'anal', id: '5q2mykc5' },
  { name: 'lewd', id: '66ypswmf' },
  { name: 'yuri', id: 'bjcvfe6s' },
  { name: 'blowjob', id: 'blowjob', aliases: ['bj'] },
  { name: 'cum', id: 'pmz9vwwe' },
  { name: 'spank', id: 'yzmn8w4k', aliases: ['nalgada'] }
]

// {a} = quien usa el comando, {b} = la persona mencionada o citada
const NALGADAS = [
  '{a} le dio una nalgada bien fuerte a {b} 🍑',
  '{a} le dejó la mano marcada a {b} de una nalgada 🖐️',
  '{a} no se aguantó y nalgueó a {b} 😳',
  '{a} le soltó una nalgada a {b} que se escuchó en todo el grupo 👏'
]

function texto(ctx: Ctx, nombre: string): { caption: string; mentions: string[] } {
  const otro = nombre === 'spank' ? getTarget(ctx.msg, ctx.args) : null
  if (!otro || otro === ctx.sender) return { caption: `🔞 *${nombre}*`, mentions: [] }
  return { caption: pick(NALGADAS).replace('{a}', tag(ctx.sender)).replace('{b}', tag(otro)), mentions: [ctx.sender, otro] }
}

const RECUERDA = 15 // no repite los últimos 15 archivos de cada carpeta
const recientes = new Map<string, string[]>()

// Reserva (como en keke): archivos ya bajados y convertidos para responder al instante
const RESERVA = 2
const reservas = new Map<string, Listo[]>()
const llenando = new Set<string>()
const vistosDe = (id: string) => recientes.get(id) ?? recientes.set(id, []).get(id)!
const reservaDe = (id: string) => reservas.get(id) ?? reservas.set(id, []).get(id)!
const traer = async (c: Carpeta) => prepararArchivo(await traerDeCarpeta(c.id, vistosDe(c.id), RECUERDA))

async function llenar(c: Carpeta) {
  if (llenando.has(c.id)) return
  llenando.add(c.id)
  try {
    const cola = reservaDe(c.id)
    while (cola.length < RESERVA) {
      const listo = await traer(c)
      if (!listo) break
      cola.push(listo)
    }
  } catch (err) {
    log.warn(`nsfw ${c.name}: no pude precargar (${errMsg(err)})`)
  } finally {
    llenando.delete(c.id)
  }
}

async function mandar(ctx: Ctx, carpeta: Carpeta) {
  try {
    const listo = reservaDe(carpeta.id).shift() ?? (await traer(carpeta))
    void llenar(carpeta) // repone en segundo plano
    if (!listo) throw new Error('el archivo de la carpeta no se pudo preparar')
    const { caption, mentions } = texto(ctx, carpeta.name)
    return await ctx.reply(armarMensaje(listo, caption, mentions))
  } catch (err) {
    log.warn(`nsfw ${carpeta.name}: ${errMsg(err)}`)
    return ctx.reply('❌ No pude traer el archivo ahora mismo, inténtalo de nuevo en un momento.')
  }
}

const comandos: Plugin[] = CARPETAS.map(c => ({
  name: c.name,
  aliases: c.aliases,
  description: `Imagen o GIF +18 de anime: ${c.name} (solo premium)`,
  premium: true,
  run: ctx => mandar(ctx, c)
}))

const nsfw: Plugin = {
  name: 'nsfw',
  aliases: ['hentai', '+18'],
  description: 'Un archivo +18 al azar de cualquiera de las carpetas (solo premium)',
  premium: true,
  async start() {
    for (const c of CARPETAS) await llenar(c)
  },
  run: ctx => mandar(ctx, pick(CARPETAS))
}

export default [...comandos, nsfw]
