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
  { name: 'spank', id: 'yzmn8w4k', aliases: ['nalgada'] },
  { name: 'fuck', id: 'bj7vx7qm', aliases: ['follar'] },
  { name: 'creampie', id: 'ap8abyut' },
  { name: 'cummouth', id: '2acercu2' },
  { name: 'lickpussy', id: '28yzheva' },
  { name: 'grabboobs', id: 'd3dq76aw' },
  { name: 'grope', id: 'gujbd6n8' },
  { name: 'undress', id: '26vpc8uu', aliases: ['desnudar'] },
  { name: '69', id: 'e5tg48rs' },
  { name: 'fap', id: 'g463ddw9' }
]

// {a} = quien usa el comando, {b} = la persona mencionada o citada
// con = cuando mencionas o citas a alguien · solo = cuando no hay nadie más
interface Frases { con: string[]; solo?: string[] }

const TEXTOS: Record<string, Frases> = {
  spank: { con: [
    '{a} le dejó la mano marcada a {b} de una nalgada 🖐️🍑',
    '{a} le soltó una nalgada a {b} que retumbó en todo el grupo 👏',
    '{a} nalgueó a {b} hasta dejarlo/a rojo y no paró 😳',
    '{a} le agarró la retaguardia a {b} a puro nalgadón 🔥'
  ], solo: ['{a} anda repartiendo nalgadas a quien se deje 🖐️'] },
  anal: { con: [
    '{a} se la metió a {b} por donde no da el sol 😳🍑',
    '{a} estrenó a {b} por la puerta de atrás y {b} gritó 😳',
    '{a} y {b} se fueron por el camino angosto 😏',
    '{a} le abrió el otro agujero a {b} y no hubo vuelta atrás 🔥'
  ], solo: ['{a} anda calentando motores por la puerta de atrás 😳'] },
  lewd: { con: [
    '{a} le mandó a {b} una foto que no deja nada a la imaginación 😏',
    '{a} le tiró a {b} una indirecta tan directa que ya no es indirecta 🔞',
    '{a} anda con la mente en el piso por culpa de {b} 😳',
    '{a} le soltó a {b} una mirada que valía más que mil palabras 🔥'
  ], solo: ['{a} anda con la mente más sucia que nunca 😏'] },
  yuri: { con: [
    '{a} y {b} se quedaron pegadas y nadie las separa 🌸',
    '{a} le comió la boca a {b}, puro yuri sin censura 🌸😳',
    '{a} y {b} andan de la mano y de algo más 💞',
    'Entre {a} y {b} hay más química que en un laboratorio 🌸'
  ], solo: ['{a} anda con el yuri hasta en los sueños 🌸'] },
  blowjob: { con: [
    '{a} se arrodilló frente a {b} y cumplió 🤭',
    '{a} le dejó la garganta caliente a {b} 😳',
    '{b} cerró los ojos y {a} se encargó del resto 👅',
    '{a} se metió a {b} a la boca sin avisar 😏'
  ], solo: ['{a} anda con la boca entrenada y sin con quién 😏'] },
  cum: { con: [
    '{a} no aguantó lo que le hizo {b} y se vino todo 💦',
    '{b} apretó y {a} terminó explotando 💦',
    '{a} acabó por culpa de {b} y quedó temblando 😳',
    '{a} se vino encima de {b} sin pedir permiso 💦🔥'
  ], solo: ['{a} no se aguantó y terminó solito, otra vez 💦'] },
  fuck: { con: [
    '{a} se encerró con {b} y nadie los volvió a ver 🔥',
    '{a} se llevó a {b} a la cama y la cama reclamó 🛏️🔥',
    '{a} le dio a {b} hasta que se le olvidó su nombre 😳',
    '{a} y {b} hicieron tanto ruido que despertaron al vecino 🔥'
  ], solo: ['{a} anda con hambre y sin compañía 🔥'] },
  creampie: { con: [
    '{a} se vino adentro de {b} y ahora a ver qué pasa 😳',
    '{a} dejó a {b} bien lleno/a y goteando 💦',
    '{b} salió del cuarto de {a} con sorpresa incluida 🤰',
    '{a} no salió a tiempo y {b} se lo quedó todo 💦'
  ], solo: ['{a} se la jugó y terminó adentro, sin testigos 😳'] },
  cummouth: { con: [
    '{a} le llenó la boca a {b} y {b} tragó sin chistar 😳',
    '{b} recibió la sorpresa de {a} con la boca abierta 🤭',
    '{a} terminó en la cara de {b} y nadie limpió nada 💦',
    '{b} se quedó con la boca caliente por culpa de {a} 🔥'
  ], solo: ['{a} se lo terminó en la mano y se lo comió 😏'] },
  lickpussy: { con: [
    '{a} se tiró al suelo y le comió el postre a {b} 👅',
    '{a} se pasó media hora entre las piernas de {b} 😳',
    '{b} tembló tanto con la lengua de {a} que se le olvidó respirar 👅💦',
    '{a} dejó a {b} bien mojado/a sin usar las manos 👅'
  ], solo: ['{a} anda con la lengua entrenada y sin postre 👅'] },
  grabboobs: { con: [
    '{a} le agarró las tetas a {b} sin pedir permiso 👐',
    '{a} le apretó las dos a {b} y no soltó 😏',
    '{a} se le colgó del pecho a {b} y ahí se quedó 👐🔥',
    '{b} sintió dos manos y eran de {a}, por delante 😳'
  ], solo: ['{a} anda con las manos largas y sin freno 👐'] },
  grope: { con: [
    '{a} le metió la mano a {b} donde no debía 😳',
    '{a} manoseó a {b} descaradamente y {b} se dejó 🖐️',
    '{a} le buscó el punto a {b} a puro tacto 😏',
    '{b} sintió una mano subiendo y era de {a} 🖐️🔥'
  ], solo: ['{a} anda tanteando a quien se deje tocar 🖐️'] },
  undress: { con: [
    '{a} le fue quitando la ropa a {b} prenda por prenda 😳',
    '{a} dejó a {b} en ropa interior y siguió 🔥',
    '{b} terminó sin nada puesto por culpa de {a} 😳',
    '{a} se tomó su tiempo desvistiendo a {b}, sin prisa 👕🔥'
  ], solo: ['{a} se está desvistiendo y no cierra la puerta 😳'] },
  '69': { con: [
    '{a} y {b} se acomodaron en un 69 perfectamente sincronizado 🔄😳',
    '{a} y {b} no saben quién empezó pero los dos terminaron 🙈',
    '{a} y {b} se pusieron uno encima del otro y así se quedaron 🔄🔥',
    'Quien entre al cuarto de {a} y {b} se encuentra un 69 🙈'
  ], solo: ['{a} anda buscando con quién hacer un 69 🔄'] },
  fap: { con: [
    '{a} se la jaló pensando en {b} y no lo niega 🥵',
    '{a} se encerró a jalársela por culpa de {b} 😳',
    '{a} no aguantó las ganas que le dio {b} y se la jaló 🥵'
  ], solo: [
    '{a} se encerró en el baño con el celular y la mano 🥵',
    '{a} se la está jalando otra vez, ya van tres hoy 😳',
    '{a} lleva media hora en el baño y no es por la panza 🚽'
  ] }
}

function texto(ctx: Ctx, nombre: string): { caption: string; mentions: string[] } {
  const frases = TEXTOS[nombre]
  const base = { caption: `🔞 *${nombre}*`, mentions: [] as string[] }
  if (!frases) return base
  const otro = getTarget(ctx.msg, ctx.args)
  if (otro && otro !== ctx.sender) {
    return { caption: pick(frases.con).replace('{a}', tag(ctx.sender)).replace('{b}', tag(otro)), mentions: [ctx.sender, otro] }
  }
  if (frases.solo) return { caption: pick(frases.solo).replace('{a}', tag(ctx.sender)), mentions: [ctx.sender] }
  return base
}

const RECUERDA = 15 // no repite los últimos 15 archivos de cada carpeta
const recientes = new Map<string, string[]>()

// Reserva (como en keke): archivos ya bajados y convertidos para responder al instante
const RESERVA = 1 // por carpeta: son archivos completos en RAM
const PRECARGAR_AL_INICIO = process.env.NSFW_PRECARGA === '1'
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
    if (!PRECARGAR_AL_INICIO) return // cada carpeta se precarga después de su primer uso
    for (const c of CARPETAS) await llenar(c)
  },
  run: ctx => mandar(ctx, pick(CARPETAS))
}

export default [...comandos, nsfw]
