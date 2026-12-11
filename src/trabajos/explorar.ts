import { card, waitText } from '../../core/style.js'
import { fmt, pick, rand } from '../../core/utils.js'
import { saveAccount } from '../../core/database.js'
import type { Plugin } from '../../core/types.js'
import { failChance } from '../economia/daily.js'
import { crearTrabajo, type Suceso } from '../economia/oficios.js'
import { barra, crearTienda, estadoTrabajo, fila, gastar, plural, sec, menuTrabajo, tiene, type Articulo, type EstadoBase } from './tiendas.js'

// ═════════ .explorar — zonas que se desbloquean, peligros y armamento de defensa ═════════
// Cada zona usa un tramo de los hallazgos del bot original (más profundo = mejor botín) y tiene su peligro.
// El armamento de defensa baja la probabilidad de un ataque y la pérdida cuando ocurre, y se desgasta con el uso.

const CLAVE = 'explorar'
const CATEGORIA = 'Explorar'

interface EstadoExp extends EstadoBase { exploraciones: number; ataques: number; repelidos: number; vida: number; curarTs: number }
const inicial = () => ({ exploraciones: 0, ataques: 0, repelidos: 0, vida: 100, curarTs: 0 })
const VIDA_MINIMA = 20 // por debajo de esto estás muy herido para explorar
const CURAR_ESPERA = 30 * 60_000
const CURAR_VIDA = 30
async function cargar(jid: string) {
  const e = await estadoTrabajo<EstadoExp>(jid, CLAVE, inicial)
  e.vida ??= 100; e.curarTs ??= 0 // cuentas de la versión anterior
  return e
}

interface Zona { id: string; nombre: string; emoji: string; desde: number; peligro: number; perdida: [number, number]; tramo: [number, number]; amenazas: string[] }
const ZONAS: Zona[] = [
  { id: 'sendero', nombre: 'Sendero del Bosque', emoji: '🌲', desde: 0, peligro: 0.06, perdida: [20, 80], tramo: [0, 5], amenazas: ['Un jabalí te salió al paso y soltaste la mochila para huir.', 'Te perdiste entre la niebla y gastaste provisiones de más.'] },
  { id: 'ruinas', nombre: 'Ruinas Antiguas', emoji: '🏛️', desde: 8, peligro: 0.12, perdida: [40, 150], tramo: [2, 7], amenazas: ['Un derrumbe te sepultó parte del botín.', 'Unos bandidos acampaban en las ruinas y te cobraron "peaje".'] },
  { id: 'cueva', nombre: 'Cueva Olvidada', emoji: '🕳️', desde: 20, peligro: 0.18, perdida: [80, 260], tramo: [4, 9], amenazas: ['Una manada de murciélagos te dejó sin antorcha y sin ganas.', 'Un oso despertó de su siesta y no le gustó la visita.'] },
  { id: 'pantano', nombre: 'Pantano Brumoso', emoji: '🐸', desde: 40, peligro: 0.24, perdida: [120, 400], tramo: [6, 11], amenazas: ['Las arenas movedizas se tragaron tu equipo.', 'Un cocodrilo te mordió la mochila (y lo que llevaba dentro).'] },
  { id: 'templo', nombre: 'Templo Hundido', emoji: '🔱', desde: 80, peligro: 0.3, perdida: [200, 650], tramo: [8, 11], amenazas: ['Una trampa de dardos te alcanzó en el pasillo del tesoro.', 'El guardián de piedra despertó justo cuando agarrabas el oro.'] }
]
const zonaDe = (e: EstadoExp) => ZONAS.filter(z => e.exploraciones >= z.desde).pop()!
const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const buscarZona = (t: string) => ZONAS.find(z => z.id === sinTildes(t) || sinTildes(z.nombre).includes(sinTildes(t)))

// Armamento: `def` suma a la defensa mientras le queden usos
const DEF: Record<string, number> = { daga: 2, escudo: 3, arco: 3, armadura: 4 }
const defensaTotal = (e: EstadoExp) => Object.entries(DEF).reduce((s, [id, d]) => s + (tiene(e, id) ? d : 0), 0)

const ARTICULOS: Articulo[] = [
  { id: 'daga', nombre: 'Daga de explorador', emoji: '🗡️', precio: 700, tipo: 'durable', usos: 15, seccion: 'Armamento de defensa', desc: 'Defensa +2. Dura 15 ataques.' },
  { id: 'escudo', nombre: 'Escudo de madera', emoji: '🛡️', precio: 1200, tipo: 'durable', usos: 20, seccion: 'Armamento de defensa', desc: 'Defensa +3. Dura 20 ataques.' },
  { id: 'arco', nombre: 'Arco corto', emoji: '🏹', precio: 1500, tipo: 'durable', usos: 20, seccion: 'Armamento de defensa', desc: 'Defensa +3: espanta a las bestias desde lejos. Dura 20 ataques.' },
  { id: 'armadura', nombre: 'Armadura de cuero', emoji: '🥋', precio: 2500, tipo: 'durable', usos: 25, seccion: 'Armamento de defensa', desc: 'Defensa +4. Dura 25 ataques.' },
  { id: 'botiquin', nombre: 'Botiquín', emoji: '🩹', precio: 150, tipo: 'consumible', seccion: 'Supervivencia', alias: ['botiquín'], desc: 'Anula la pérdida de un ataque (se usa solo).' },
  { id: 'mapa', nombre: 'Mapa de la región', emoji: '🗺️', precio: 300, tipo: 'consumible', seccion: 'Exploración', desc: '+30% de botín en la siguiente exploración (se usa solo).' },
  { id: 'linterna', nombre: 'Linterna', emoji: '🔦', precio: 1800, tipo: 'permanente', seccion: 'Exploración', desc: '+10% de botín.' },
  { id: 'brujula', nombre: 'Brújula', emoji: '🧭', precio: 2500, tipo: 'permanente', seccion: 'Exploración', alias: ['brújula'], desc: '+10% de botín y no te pierdes.' },
  { id: 'mochilaexp', nombre: 'Mochila de explorador', emoji: '🎒', precio: 4000, tipo: 'permanente', seccion: 'Exploración', alias: ['mochila'], desc: '+15% de botín: cabe más tesoro.' }
]

// Los hallazgos del bot original (de menor a mayor valor)
const EXITOS: Suceso[] = [
  { texto: 'Recorriste un sendero sin encontrar nada fuera de lo común.', min: 15, max: 50 },
  { texto: 'Encontraste unas ruinas vacías sin objetos de valor.', min: 20, max: 60 },
  { texto: 'Recolectaste hierbas medicinales y las vendiste a un boticario.', min: 60, max: 130 },
  { texto: 'Hallaste monedas antiguas enterradas junto a un río.', min: 120, max: 240 },
  { texto: 'Hallaste un mapa antiguo y lo vendiste a un coleccionista.', min: 150, max: 300 },
  { texto: 'Cartografiaste una zona inexplorada y recibiste una recompensa.', min: 180, max: 340 },
  { texto: 'Rescataste a un viajero perdido y recibiste una recompensa.', min: 200, max: 380 },
  { texto: 'Descubriste una cueva con objetos antiguos.', min: 250, max: 450 },
  { texto: 'Recuperaste reliquias de un templo abandonado.', min: 300, max: 520 },
  { texto: 'Descubriste un cofre hundido en un lago de montaña.', min: 450, max: 800 },
  { texto: 'Localizaste una cámara secreta repleta de oro.', min: 600, max: 1000 },
  { texto: 'Encontraste los restos de una expedición olvidada con su tesoro intacto.', min: 700, max: 1200 }
]

const explorar = crearTrabajo({
  clave: CLAVE,
  name: 'explorar',
  aliases: ['investigar'],
  usage: '[zona]',
  description: 'Exploración por zonas, con peligros y defensa (cada 1 hora y 30 minutos)',
  categoria: CATEGORIA,
  emoji: '🗺️',
  tituloExito: 'EXPLORACIÓN COMPLETADA',
  tituloFallo: 'EMBOSCADA EN LA EXPEDICIÓN',
  emojiFallo: '⚠️',
  cooldownMs: 90 * 60 * 1000,
  exitos: EXITOS,
  async validar({ sender, args }) {
    const e = await cargar(sender)
    if (e.vida <= VIDA_MINIMA) return `🩸 Estás muy herido (${Math.round(e.vida)}% de vida). Cúrate con *.curar* antes de volver a explorar.`
    if (!args[0]) return null
    const z = buscarZona(args[0])
    if (!z) return `⚠️ No conozco esa zona. Mira las zonas con *.zonas*.`
    if (e.exploraciones < z.desde) return `🔒 *${z.nombre}* se desbloquea a las ${z.desde} exploraciones (llevas ${e.exploraciones}).`
    return null
  },
  async motor({ sender, args }) {
    const e = await cargar(sender)
    const z = (args[0] && buscarZona(args[0])) || zonaDe(e)
    e.exploraciones++
    const def = defensaTotal(e)
    const lineas: string[] = [`${z.emoji} *Zona* ›› ${z.nombre} · defensa ${def}`]

    // ¿Te atacan?
    const p = Math.max(0.02, z.peligro * (1 - Math.min(0.7, def / 12)) * (e.vida < 50 ? 1.4 : 1)) // herido = más expuesto
    if (Math.random() < failChance(p, sender)) {
      e.ataques++
      // El mejor arma que tengas se desgasta
      const arma = Object.keys(DEF).filter(id => tiene(e, id)).sort((a, b) => DEF[b] - DEF[a])[0]
      let perdida = Math.round(rand(...z.perdida) * (1 - Math.min(0.8, def / 10)))
      if (arma) {
        gastar(e, arma)
        lineas.push(`🛡️ *Defensa* ›› tu ${arma} amortiguó el golpe (${e.inv[arma] || 0} usos)`)
      }
      if (gastar(e, 'botiquin')) { perdida = 0; lineas.push('🩹 *Botiquín* ›› te curaste a tiempo y no perdiste nada') }
      else if (!arma) lineas.push('⚠️ *Sin defensa* ›› compra armamento en *.tiendaexplorar*')
      if (perdida === 0) e.repelidos++
      // Daño aleatorio: una emboscada duele mucho; la defensa y el botiquín lo suavizan
      const zi = ZONAS.indexOf(z)
      let dano = Math.round(rand(12, 30) * (1 + zi * 0.15) * (1 - Math.min(0.6, def / 12)))
      if (perdida === 0) dano = Math.round(dano / 2)
      e.vida = Math.max(1, e.vida - dano)
      lineas.push(`❤️ *Vida* ›› ${barra(e.vida)} ${Math.round(e.vida)}% (-${dano})`)
      saveAccount(sender)
      return { exito: false, monto: perdida, relato: pick(z.amenazas), lineas, titulo: 'EMBOSCADA EN LA EXPEDICIÓN', emoji: z.emoji, tip: def ? undefined : 'Sin armamento todo ataque te sale caro.' }
    }

    // Botín: el tramo de la zona + equipo
    const [a, b] = z.tramo
    const s = pick(EXITOS.slice(a, b + 1))
    let bono = 0
    if (tiene(e, 'linterna')) bono += 10
    if (tiene(e, 'brujula')) bono += 10
    if (tiene(e, 'mochilaexp')) bono += 15
    if (gastar(e, 'mapa')) { bono += 30; lineas.push('🗺️ *Mapa* ›› seguiste el mapa de la región (+30%)') }
    if (bono) lineas.push(`🎒 *Equipo* ›› +${bono}% de botín`)
    // Daño aleatorio: cuanto peor el hallazgo (menos botín), más te desgastaste
    const tramo = EXITOS.slice(a, b + 1)
    const malo = 1 - tramo.indexOf(s) / Math.max(1, tramo.length - 1)
    const dano = Math.round(rand(0, 8) * (0.4 + 0.6 * malo) * (1 + ZONAS.indexOf(z) * 0.2) * (1 - Math.min(0.6, def / 12)))
    e.vida = Math.max(1, e.vida - dano)
    lineas.push(`❤️ *Vida* ›› ${barra(e.vida)} ${Math.round(e.vida)}%${dano ? ` (-${dano})` : ''}`)
    const prox = ZONAS.find(x => x.desde > e.exploraciones)
    lineas.push(`🧭 *Exploraciones* ›› ${fmt(e.exploraciones)}${prox ? ` (siguiente zona: ${prox.nombre} a las ${prox.desde})` : ''}`)
    saveAccount(sender)
    return { exito: true, monto: Math.round(rand(s.min, s.max) * (1 + bono / 100)), relato: s.texto, lineas, titulo: `EXPLORACIÓN: ${z.nombre.toUpperCase()}`, emoji: z.emoji }
  }
})

const [tienda, comprar, mochila] = crearTienda({
  clave: CLAVE,
  categoria: CATEGORIA,
  emoji: '🧭',
  tituloTienda: 'TIENDA DEL EXPLORADOR',
  relatoTienda: 'Armamento de defensa para volver con vida y equipo para volver con más tesoro.',
  tituloMochila: 'TU EQUIPO DE EXPLORADOR',
  articulos: ARTICULOS,
  nombres: {
    tienda: ['tiendaexplorar', 'tiendaexplorador'],
    comprar: ['comprarexplorar', 'comprarexplorador'],
    mochila: ['mochilaexplorar', 'equipoexplorador']
  },
  inicial,
  detalles: (e: EstadoExp) => [
    fila('❤️', 'Vida', '', `${barra(e.vida ?? 100)} ${Math.round(e.vida ?? 100)}%`),
    fila(zonaDe(e).emoji, 'Zona actual', zonaDe(e).nombre),
    fila('🧭', 'Exploraciones', fmt(e.exploraciones), `⚔️ ${plural(e.ataques, 'ataque', 'ataques')} sufridos`),
    fila('🛡️', 'Defensa total', defensaTotal(e))
  ]
})

const zonas = {
  name: 'zonasexplorar',
  aliases: ['zonas'],
  category: CATEGORIA,
  description: 'Mira las zonas de exploración y cuáles tienes desbloqueadas',
  async run({ sender, reply }) {
    const e = await cargar(sender)
    await reply(card({
      emoji: '🗺️', title: 'ZONAS DE EXPLORACIÓN',
      story: 'Entre más exploras, más profundo puedes ir. Más profundo = mejor botín y más peligro.',
      lines: [sec('🧭', 'ZONAS'), '', ...ZONAS.map(z => fila(z.emoji, z.nombre, e.exploraciones >= z.desde ? '✅ abierta' : `🔒 a las ${z.desde}`, `peligro ${Math.round(z.peligro * 100)}% · id: *${z.id}*`))],
      tip: ['Elige con *.explorar <zona>*', 'Sin zona, vas a la mejor que tengas abierta']
    }))
  }
} satisfies Plugin

const curar = {
  name: 'curar',
  aliases: ['curarme', 'sanar'],
  category: CATEGORIA,
  description: `Recupera ${CURAR_VIDA}% de vida tras explorar (cada 30 minutos)`,
  async run({ sender, reply }) {
    const e = await cargar(sender)
    if (e.vida >= 100) return reply('❤️ Ya tienes la vida al 100%. No necesitas curarte.')
    const falta = e.curarTs + CURAR_ESPERA - Date.now()
    if (falta > 0) return reply(waitText(falta))
    const antes = e.vida
    e.vida = Math.min(100, e.vida + CURAR_VIDA)
    e.curarTs = Date.now()
    saveAccount(sender)
    await reply(card({
      emoji: '🩹', title: 'TE CURASTE',
      story: pick(['Te vendaste las heridas y descansaste a la sombra de un árbol.', 'Limpiaste los rasguños con agua del río y te echaste una siesta.', 'Te curaste con hierbas y un poco de paciencia.']),
      lines: [fila('❤️', 'Vida', `${Math.round(antes)}% → ${Math.round(e.vida)}%`, barra(e.vida))],
      tip: e.vida >= 100 ? 'Estás al 100%: listo para volver a explorar' : [`Puedes curarte de nuevo en 30 minutos`, `(+${CURAR_VIDA}% de vida)`]
    }))
  }
} satisfies Plugin

const menu = {
  name: 'menuexplorar',
  aliases: ['menuexploracion', 'menuexplorador'],
  category: CATEGORIA,
  description: 'Menú del explorador: todos sus comandos',
  run: ({ reply }) => reply(menuTrabajo({
    emoji: '🗺️', titulo: 'MENÚ DEL EXPLORADOR',
    historia: 'Recorre zonas cada vez más profundas, esquiva emboscadas con tu armamento y vuelve con tesoro. Entra en *.allw*, *.oficios* y tu *.sueldo*.',
    comandos: [
      ['.explorar [zona]', 'Sal de expedición (cada 1 h 30 min)'],
      ['.curar', `Recupera ${CURAR_VIDA}% de vida (cada 30 min). Cada exploración te daña`],
      ['.zonas', 'Zonas, requisitos y peligro'],
      ['.tiendaexplorar', 'Armamento de defensa, mapas y equipo'],
      ['.comprarexplorar <artículo> [cantidad]', 'Compra en la tienda'],
      ['.mochilaexplorar', 'Tu equipo, defensa y progreso']
    ],
    tips: ['Cada exploración te quita vida (más si te va mal); con poca vida eres más vulnerable y bajo el 20% no puedes salir.', 'El armamento reduce el daño y se desgasta con cada ataque; revísalo en tu mochila.', 'Los botiquines y mapas se usan solos.']
  }))
} satisfies Plugin

export default [explorar, menu, curar, zonas, tienda, comprar, mochila] satisfies Plugin[]
