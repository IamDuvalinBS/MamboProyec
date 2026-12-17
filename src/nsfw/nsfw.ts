import { log, errMsg } from '../../core/logger.js'
import { pick } from '../../core/utils.js'
import { traerDeCarpeta, prepararArchivo, armarMensaje } from '../../core/web.js'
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

const RECUERDA = 15 // no repite los últimos 15 archivos de cada carpeta
const recientes = new Map<string, string[]>()

async function mandar(ctx: Ctx, carpeta: Carpeta) {
  const vistos = recientes.get(carpeta.id) ?? recientes.set(carpeta.id, []).get(carpeta.id)!
  try {
    const listo = await prepararArchivo(await traerDeCarpeta(carpeta.id, vistos, RECUERDA))
    if (!listo) throw new Error('el archivo de la carpeta no se pudo preparar')
    return await ctx.reply(armarMensaje(listo, `🔞 *${carpeta.name}*`))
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
  run: ctx => mandar(ctx, pick(CARPETAS))
}

export default [...comandos, nsfw]
