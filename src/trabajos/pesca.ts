import { card } from '../../core/style.js'
import { fmt, money, pick, rand } from '../../core/utils.js'
import { saveAccount } from '../../core/database.js'
import type { Plugin } from '../../core/types.js'
import { failChance } from '../economia/daily.js'
import { crearTrabajo } from '../economia/oficios.js'
import { crearTienda, estadoTrabajo, gastar, menuTrabajo, tiene, type Articulo, type EstadoBase } from './tiendas.js'

// ═════════ .pesca — cañas, carnada, zonas y peces con precio de mercado ═════════
// Necesitas una caña (se desgasta) y carnada. Cada captura se vende al instante a su precio: entre mejor la caña,
// la carnada y la zona, más probable es sacar peces raros. La línea puede romperse y costarte dinero.

const CLAVE = 'pesca'
const CATEGORIA = 'Pesca'

interface EstadoPesca extends EstadoBase { pescas: number; capturas: Record<string, number>; mejor: { id: string; valor: number } | null; roturas: number }
const inicial = () => ({ pescas: 0, capturas: {} as Record<string, number>, mejor: null, roturas: 0 })
const cargar = (jid: string) => estadoTrabajo<EstadoPesca>(jid, CLAVE, inicial)

interface Zona { id: string; nombre: string; emoji: string; desde: number; mult: number }
const ZONAS: Zona[] = [
  { id: 'rio', nombre: 'Río', emoji: '🏞️', desde: 0, mult: 1 },
  { id: 'lago', nombre: 'Lago', emoji: '🛶', desde: 10, mult: 1.4 },
  { id: 'mar', nombre: 'Mar abierto', emoji: '🌊', desde: 30, mult: 2 },
  { id: 'abismo', nombre: 'Mar profundo', emoji: '🌌', desde: 70, mult: 3 }
]
const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const zonaIdx = (e: EstadoPesca) => ZONAS.reduce((n, z, i) => (e.pescas >= z.desde ? i : n), 0)
const buscarZona = (t: string) => ZONAS.find(z => z.id === sinTildes(t) || sinTildes(z.nombre).includes(sinTildes(t)))

type Rareza = 'comun' | 'poco' | 'raro' | 'epico' | 'legendario'
const RAREZAS: Record<Rareza, { nombre: string; emoji: string; peso: number }> = {
  comun: { nombre: 'Común', emoji: '⚪', peso: 60 },
  poco: { nombre: 'Poco común', emoji: '🟢', peso: 25 },
  raro: { nombre: 'Raro', emoji: '🔵', peso: 10 },
  epico: { nombre: 'Épico', emoji: '🟣', peso: 4 },
  legendario: { nombre: 'Legendario', emoji: '🟡', peso: 1 }
}
interface Pez { id: string; nombre: string; emoji: string; rareza: Rareza; min: number; max: number; z: number }
const PECES: Pez[] = [
  { id: 'sardina', nombre: 'Sardina', emoji: '🐟', rareza: 'comun', min: 60, max: 120, z: 0 },
  { id: 'mojarra', nombre: 'Mojarra', emoji: '🐟', rareza: 'comun', min: 80, max: 160, z: 0 },
  { id: 'carpa', nombre: 'Carpa', emoji: '🐠', rareza: 'comun', min: 100, max: 200, z: 0 },
  { id: 'trucha', nombre: 'Trucha', emoji: '🐟', rareza: 'poco', min: 200, max: 400, z: 0 },
  { id: 'bagre', nombre: 'Bagre', emoji: '🐡', rareza: 'poco', min: 240, max: 480, z: 1 },
  { id: 'pargo', nombre: 'Pargo', emoji: '🐠', rareza: 'raro', min: 500, max: 900, z: 2 },
  { id: 'robalo', nombre: 'Robalo', emoji: '🐟', rareza: 'raro', min: 600, max: 1000, z: 2 },
  { id: 'pezespada', nombre: 'Pez espada', emoji: '🗡️', rareza: 'epico', min: 1200, max: 2000, z: 2 },
  { id: 'tiburon', nombre: 'Tiburón martillo', emoji: '🦈', rareza: 'epico', min: 1600, max: 2600, z: 3 },
  { id: 'pezdorado', nombre: 'Pez dorado de Duva', emoji: '🐉', rareza: 'legendario', min: 3000, max: 6000, z: 1 },
  { id: 'kraken', nombre: 'Cría de kraken', emoji: '🦑', rareza: 'legendario', min: 5000, max: 9000, z: 3 }
]

const ARTICULOS: Articulo[] = [
  { id: 'cana1', nombre: 'Caña de madera', emoji: '🎣', precio: 400, tipo: 'durable', usos: 25, seccion: 'Cañas', alias: ['caña', 'cana', 'caña de madera'], desc: 'La básica. Dura 25 pescas.' },
  { id: 'cana2', nombre: 'Caña de fibra', emoji: '🎣', precio: 2500, tipo: 'durable', usos: 40, seccion: 'Cañas', alias: ['fibra'], desc: 'Más peces raros y menos roturas. Dura 40 pescas.' },
  { id: 'cana3', nombre: 'Caña profesional', emoji: '🎣', precio: 9000, tipo: 'durable', usos: 60, seccion: 'Cañas', alias: ['pro', 'profesional'], desc: 'La mejor caña. Dura 60 pescas.' },
  { id: 'gusanos', nombre: 'Gusanos', emoji: '🪱', precio: 30, tipo: 'consumible', seccion: 'Carnada', alias: ['gusano'], desc: 'Carnada básica (1 por pesca).' },
  { id: 'carnadapro', nombre: 'Carnada premium', emoji: '🦐', precio: 150, tipo: 'consumible', seccion: 'Carnada', alias: ['premium', 'camaron', 'camarón'], desc: 'Mucha más suerte con peces raros (reemplaza a los gusanos).' },
  { id: 'sonar', nombre: 'Sonar portátil', emoji: '📡', precio: 6000, tipo: 'permanente', seccion: 'Equipo', desc: '+10% de valor y más suerte de rareza.' },
  { id: 'hielera', nombre: 'Hielera', emoji: '🧊', precio: 3000, tipo: 'permanente', seccion: 'Equipo', desc: 'El pescado llega fresco: +15% de valor de venta.' },
  { id: 'chaleco', nombre: 'Chaleco de pescador', emoji: '🦺', precio: 2500, tipo: 'permanente', seccion: 'Equipo', desc: '-40% de probabilidad de que se rompa la línea.' }
]

const mejorCana = (e: EstadoPesca) => (['cana3', 'cana2', 'cana1'] as const).find(id => tiene(e, id)) || null
const CALIDAD_CANA: Record<string, number> = { cana1: 0, cana2: 0.5, cana3: 1 }

const pesca = crearTrabajo({
  clave: CLAVE,
  name: 'pesca',
  aliases: ['pescar', 'fish'],
  usage: '[zona]',
  description: 'Pesca peces y véndelos al instante (cada 30 minutos)',
  categoria: CATEGORIA,
  emoji: '🎣',
  tituloExito: 'BUENA PESCA',
  tituloFallo: 'SE ROMPIÓ LA LÍNEA',
  emojiFallo: '💥',
  cooldownMs: 30 * 60 * 1000,
  exitos: [{ texto: 'Pescaste algo.', min: 1, max: 1 }],
  async validar({ sender, args }) {
    const e = await cargar(sender)
    if (!mejorCana(e)) return '🎣 No tienes caña. Compra una en *.tiendapesca* (la de madera cuesta poco).'
    if (!tiene(e, 'gusanos') && !tiene(e, 'carnadapro')) return '🪱 Te quedaste sin carnada. Compra en *.tiendapesca*.'
    if (args[0]) {
      const z = buscarZona(args[0])
      if (!z) return '⚠️ No conozco esa zona. Usa *.zonaspesca*.'
      if (e.pescas < z.desde) return `🔒 *${z.nombre}* se desbloquea a las ${z.desde} pescas (llevas ${e.pescas}).`
    }
    return null
  },
  async motor({ sender, args }) {
    const e = await cargar(sender)
    const idxMax = zonaIdx(e)
    const z = (args[0] && buscarZona(args[0])) || ZONAS[idxMax]
    const zi = ZONAS.indexOf(z)
    const cana = mejorCana(e)!
    gastar(e, cana)
    const premium = tiene(e, 'carnadapro')
    gastar(e, premium ? 'carnadapro' : 'gusanos')
    e.pescas++
    const lineas = [`${z.emoji} *Zona* ›› ${z.nombre}`, `🎣 *Caña* ›› ${e.inv[cana] || 0} usos restantes`]

    // Se rompe la línea
    let pRotura = 0.08 - CALIDAD_CANA[cana] * 0.04
    if (tiene(e, 'chaleco')) pRotura *= 0.6
    if (Math.random() < failChance(Math.max(0.01, pRotura), sender)) {
      e.roturas++
      gastar(e, cana) // se lleva un uso extra
      saveAccount(sender)
      return { exito: false, monto: Math.round(rand(30, 120) * z.mult), relato: 'Algo enorme mordió el anzuelo y la línea reventó. Se llevó la carnada… y parte de tu dignidad.', lineas, titulo: 'SE ROMPIÓ LA LÍNEA', emoji: '💥', tip: 'Con mejor caña y chaleco se rompe menos.' }
    }

    // Basura
    if (Math.random() < 0.08) {
      saveAccount(sender)
      return { exito: true, victoria: false, monto: rand(2, 12), relato: pick(['Pescaste una bota vieja. Alguien la extrañará.', 'Sacaste una lata oxidada del fondo. El planeta te lo agradece.', 'Una bolsa de plástico se enredó en el anzuelo. Al menos la reciclaste.']), lineas, titulo: 'SOLO BASURA', emoji: '🥾' }
    }

    // Rareza: sube con la zona, la carnada, la caña y el sonar
    const suerte = 1 + zi * 0.5 + (premium ? 1 : 0) + CALIDAD_CANA[cana] * 0.8 + (tiene(e, 'sonar') ? 0.4 : 0)
    const pesos = (Object.keys(RAREZAS) as Rareza[]).map(r => ({ r, w: RAREZAS[r].peso * (r === 'comun' ? 1 : suerte) }))
    let tiro = Math.random() * pesos.reduce((s, x) => s + x.w, 0)
    const rareza = (pesos.find(x => (tiro -= x.w) < 0) || pesos[0]).r
    const candidatos = PECES.filter(p => p.rareza === rareza && p.z <= zi)
    const pez = pick(candidatos.length ? candidatos : PECES.filter(p => p.rareza === 'comun'))

    let bono = 0
    if (tiene(e, 'hielera')) bono += 15
    if (tiene(e, 'sonar')) bono += 10
    const valor = Math.round(rand(pez.min, pez.max) * z.mult * (1 + bono / 100))
    e.capturas[pez.id] = (e.capturas[pez.id] || 0) + 1
    if (!e.mejor || valor > e.mejor.valor) e.mejor = { id: pez.id, valor }
    const r = RAREZAS[rareza]
    lineas.push(`${r.emoji} *Rareza* ›› ${r.nombre}`)
    if (bono) lineas.push(`🧊 *Equipo* ›› +${bono}% de valor`)
    const prox = ZONAS.find(x => x.desde > e.pescas)
    if (prox) lineas.push(`🌊 *Progreso* ›› ${fmt(e.pescas)} pescas (${prox.nombre} a las ${prox.desde})`)
    saveAccount(sender)
    return {
      exito: true, monto: valor, victoria: rareza !== 'comun',
      relato: `Sacaste ${pez.emoji} *${pez.nombre}* y lo vendiste en el muelle.`,
      lineas, titulo: rareza === 'legendario' ? '¡PEZ LEGENDARIO!' : rareza === 'epico' ? '¡CAPTURA ÉPICA!' : 'BUENA PESCA', emoji: pez.emoji
    }
  }
})

const [tienda, comprar, mochila] = crearTienda({
  clave: CLAVE,
  categoria: CATEGORIA,
  emoji: '🎣',
  tituloTienda: 'TIENDA DE PESCA',
  relatoTienda: 'Cañas que se desgastan, carnada que se acaba y equipo que paga solo.',
  tituloMochila: 'TU EQUIPO DE PESCA',
  articulos: ARTICULOS,
  nombres: {
    tienda: ['tiendapesca', 'tiendapescador'],
    comprar: ['comprarpesca'],
    mochila: ['mochilapesca', 'equipopesca']
  },
  inicial,
  detalles: (e: EstadoPesca) => [
    `${ZONAS[zonaIdx(e)].emoji} *Zona actual* ›› ${ZONAS[zonaIdx(e)].nombre}`,
    `🎣 *Pescas* ›› ${fmt(e.pescas)} · 💥 roturas: ${e.roturas}`,
    ...(e.mejor ? [`🏆 *Mejor captura* ›› ${PECES.find(p => p.id === e.mejor!.id)?.nombre} (${money(e.mejor.valor)})`] : [])
  ]
})

const peces = {
  name: 'zonaspesca',
  aliases: ['pecespesca', 'diariopesca'],
  category: CATEGORIA,
  description: 'Zonas de pesca y tu registro de peces capturados',
  async run({ sender, reply }) {
    const e = await cargar(sender)
    await reply(card({
      emoji: '🌊', title: 'ZONAS Y REGISTRO DE PESCA',
      story: 'Entre más pescas, más lejos llegas. Cada zona multiplica el precio de tus peces.',
      lines: [
        ...ZONAS.map(z => `${z.emoji} *${z.nombre}* (${z.id}) ›› ${e.pescas >= z.desde ? '✅ abierta' : `🔒 a las ${z.desde}`} · x${z.mult} de valor`),
        '', '*TU REGISTRO*',
        ...PECES.map(p => `${p.emoji} ${p.nombre} ${RAREZAS[p.rareza].emoji} ›› ${e.capturas[p.id] ? `x${e.capturas[p.id]}` : '—'}`)
      ],
      tip: 'Elige zona con *.pesca <zona>*.'
    }))
  }
} satisfies Plugin

const menu = {
  name: 'menupesca',
  aliases: ['menupescador'],
  category: CATEGORIA,
  description: 'Menú de pesca: todos sus comandos',
  run: ({ reply }) => reply(menuTrabajo({
    emoji: '🎣', titulo: 'MENÚ DE PESCA',
    historia: 'Compra caña y carnada, pesca en zonas cada vez mejores y vende peces raros por mucho dinero. Entra en *.allw*, *.oficios* y tu *.sueldo*.',
    comandos: [
      ['.pesca [zona]', 'Lanza la caña (cada 30 minutos)'],
      ['.tiendapesca', 'Cañas, carnada y equipo'],
      ['.comprarpesca <artículo> [cantidad]', 'Compra en la tienda'],
      ['.mochilapesca', 'Tu equipo, zona y mejor captura'],
      ['.zonaspesca', 'Zonas y registro de peces']
    ],
    tips: ['Sin caña o sin carnada no puedes pescar.', 'La carnada premium multiplica tu suerte con los peces raros.']
  }))
} satisfies Plugin

export default [pesca, menu, peces, tienda, comprar, mochila] satisfies Plugin[]
