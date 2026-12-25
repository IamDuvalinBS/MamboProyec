import { anotarGasto } from '../../core/profile.js'
import { card } from '../../core/style.js'
import { fmt, money, pick, rand, tag } from '../../core/utils.js'
import { saveAccount } from '../../core/database.js'
import type { Plugin } from '../../core/types.js'
import { failChance } from '../economia/daily.js'
import { crearTrabajo, type Suceso } from '../economia/oficios.js'
import { barra, buscarArticulo, crearTienda, estadoTrabajo, fila, gastar, medalla, plural, sec, menuTrabajo, tiene, topTrabajo, type Articulo, type EstadoBase } from './tiendas.js'

// ═════════ .superalbañil — obra pesada con energía, cansancio, caídas y (muy pocas veces) desmayos ═════════
// Cada obra gasta energía (se recupera con las horas, con comida o con la hamaca). Con poca energía te cansas y cobras menos;
// puedes caerte (el equipo de seguridad lo evita o lo suaviza) y, con muy poca suerte, desmayarte y quedar fuera un rato.

const CLAVE = 'superalbanil'
const CATEGORIA = 'Superalbañil'
const COSTO_ENERGIA = 30
const REGEN_POR_HORA = 10

const MAX_REPARACIONES = 3

interface EstadoObra extends EstadoBase { energia: number; ts: number; obras: number; caidas: number; desmayos: number; reps: Record<string, number>; curaciones: number }
const inicial = () => ({ energia: 100, ts: Date.now(), obras: 0, caidas: 0, desmayos: 0, reps: {} as Record<string, number>, curaciones: 0 })
const cargar = async (jid: string) => {
  const e = await estadoTrabajo<EstadoObra>(jid, CLAVE, inicial)
  e.reps ||= {}; e.curaciones ??= 0
  // La energía se recupera con el tiempo (la hamaca la acelera)
  const horas = Math.max(0, (Date.now() - e.ts) / 3_600_000)
  e.energia = Math.min(100, e.energia + horas * REGEN_POR_HORA * (tiene(e, 'hamaca') ? 1.5 : 1))
  e.ts = Date.now()
  // Un equipo nuevo empieza sin reparaciones previas
  for (const id of Object.keys(e.reps)) if (!tiene(e, id)) delete e.reps[id]
  return e
}

const ARTICULOS: Articulo[] = [
  { id: 'energetica', nombre: 'Bebida energética', emoji: '🥤', precio: 80, tipo: 'consumible', seccion: 'Comida y descanso', alias: ['bebida', 'energia'], desc: '+35 de energía. Se toma sola cuando estás por debajo de 40.' },
  { id: 'torta', nombre: 'Torta de albañil', emoji: '🥪', precio: 50, tipo: 'consumible', seccion: 'Comida y descanso', alias: ['comida'], desc: '+25 de energía. Se come sola cuando ya no tienes bebidas.' },
  { id: 'suero', nombre: 'Suero de rehidratación', emoji: '💧', precio: 150, tipo: 'consumible', seccion: 'Comida y descanso', desc: 'Evita un desmayo (se usa solo cuando hace falta).' },
  { id: 'hamaca', nombre: 'Hamaca de descanso', emoji: '🛏️', precio: 2000, tipo: 'permanente', seccion: 'Comida y descanso', desc: 'Recuperas energía 50% más rápido.' },
  { id: 'casco', nombre: 'Casco de obra', emoji: '⛑️', precio: 400, tipo: 'durable', usos: 15, seccion: 'Seguridad', desc: 'Si te caes, pierdes la mitad. Dura 15 caídas.' },
  { id: 'arnes', nombre: 'Arnés de seguridad', emoji: '🧗', precio: 600, tipo: 'durable', usos: 6, seccion: 'Seguridad', alias: ['arnés'], desc: 'Evita la caída por completo. Dura 6 caídas.' },
  { id: 'botas', nombre: 'Botas con casquillo', emoji: '🥾', precio: 500, tipo: 'durable', usos: 20, seccion: 'Seguridad', desc: '-40% de probabilidad de caerte. Dura 20 obras.' },
  { id: 'andamio', nombre: 'Andamio reforzado', emoji: '🪜', precio: 3500, tipo: 'permanente', seccion: 'Seguridad', desc: '-30% de probabilidad de caerte.' },
  { id: 'guantes', nombre: 'Guantes de trabajo', emoji: '🧤', precio: 300, tipo: 'durable', usos: 15, seccion: 'Herramientas', desc: '+10% de paga. Dura 15 obras.' },
  { id: 'herramientas', nombre: 'Herramientas profesionales', emoji: '🛠️', precio: 2500, tipo: 'permanente', seccion: 'Herramientas', alias: ['herramienta'], desc: '+15% de paga en cada obra.' }
]

// Los éxitos del bot original
const ART = Object.fromEntries(ARTICULOS.map(a => [a.id, a]))
const REPARABLES = ['casco', 'arnes', 'botas', 'guantes']

const EXITOS: Suceso[] = [
  { texto: 'Resanaste las grietas de un muro exterior.', min: 120, max: 260 },
  { texto: 'Instalaste una puerta y una ventana nuevas.', min: 200, max: 380 },
  { texto: 'Reparaste una pared pequeña.', min: 200, max: 400 },
  { texto: 'Colocaste el piso de una habitación completa.', min: 250, max: 450 },
  { texto: 'Terminaste la remodelación de una cocina.', min: 400, max: 700 },
  { texto: 'Construiste una barda perimetral para una vivienda.', min: 450, max: 750 },
  { texto: 'Reforzaste los cimientos de una casa antigua.', min: 600, max: 950 },
  { texto: 'Levantaste la estructura de un edificio completo.', min: 700, max: 1000 },
  { texto: 'Levantaste una terraza con vista a la ciudad.', min: 800, max: 1200 },
  { texto: 'Dirigiste a una cuadrilla en la construcción de una bodega.', min: 900, max: 1350 },
  { texto: 'Realizaste labores de albañilería, plomería y electricidad en una misma obra.', min: 1000, max: 1500 },
  { texto: 'Entregaste una casa completa antes de la fecha prometida y recibiste un bono.', min: 1200, max: 1800 }
]

const CAIDAS = [
  'Pisaste mal un tablón del andamio y bajaste más rápido de lo planeado.',
  'La escalera resbaló con el cemento fresco y aterrizaste sentado.',
  'Un bulto de arena te hizo perder el equilibrio en la azotea.',
  'Tropezaste con una varilla y rodaste por todo el patio.'
]

const albanil = crearTrabajo({
  clave: CLAVE,
  name: 'superalbañil',
  aliases: ['albañil', 'albanil', 'superalbanil'],
  description: 'Construcción pesada con energía, caídas y desmayos (cada 3 horas)',
  categoria: CATEGORIA,
  emoji: '🧱',
  tituloExito: 'OBRA FINALIZADA',
  tituloFallo: 'ACCIDENTE EN LA OBRA',
  emojiFallo: '🤕',
  cooldownMs: 180 * 60 * 1000,
  exitos: EXITOS,
  async motor({ sender }) {
    const e = await cargar(sender)
    const lineas: string[] = []

    // Comida automática si vas con poca energía
    if (e.energia < 40) {
      if (gastar(e, 'energetica')) { e.energia = Math.min(100, e.energia + 35); lineas.push(`🥤 *Descanso* ›› te tomaste una bebida energética (+35)`) }
      else if (gastar(e, 'torta')) { e.energia = Math.min(100, e.energia + 25); lineas.push(`🥪 *Descanso* ›› te echaste una torta (+25)`) }
    }
    const energiaInicial = Math.round(e.energia)
    e.obras++

    // 1) Desmayo (muy raro; sube si llegas sin energía)
    const pDesmayo = e.energia < 15 ? 0.06 : 0.02
    if (Math.random() < pDesmayo) {
      if (gastar(e, 'suero')) {
        lineas.push('💧 *Suero* ›› ¡Estabas por desmayarte, pero el suero te salvó!')
      } else {
        e.desmayos++
        e.energia = 40
        saveAccount(sender)
        return {
          exito: false, monto: rand(250, 500), esperaExtra: 45 * 60_000,
          titulo: 'TE DESMAYASTE EN LA OBRA', emoji: '😵',
          relato: 'El sol, el cemento y el cansancio pudieron contigo: te desplomaste y despertaste en el centro de salud con el maestro de obra abanicándote.',
          lineas: [...lineas, '🏥 *Descanso forzoso* ›› quedas 45 min extra fuera de la obra', `⚡ *Energía* ›› ${barra(e.energia)} 40%`],
          tip: 'Compra un *suero* en *.tiendaalbañil* para que no te vuelva a pasar.'
        }
      }
    }

    // 2) Caída
    let pCaida = 0.12
    if (tiene(e, 'botas')) pCaida *= 0.6
    if (tiene(e, 'andamio')) pCaida *= 0.7
    if (e.energia < 25) pCaida *= 1.8 // cansado = torpe
    if (Math.random() < failChance(Math.min(0.5, pCaida), sender)) {
      e.caidas++
      e.energia = Math.max(0, e.energia - COSTO_ENERGIA / 2)
      if (tiene(e, 'botas')) gastar(e, 'botas')
      if (gastar(e, 'arnes')) {
        lineas.push(`🧗 *Arnés* ›› ¡Te caíste pero el arnés te sostuvo! (${e.inv.arnes || 0} usos)`)
        // Sigue la obra normal, con el susto
      } else {
        let perdida = rand(100, 350)
        let casco = ''
        if (gastar(e, 'casco')) { perdida = Math.round(perdida / 2); casco = ` El casco te salvó de lo peor (${e.inv.casco || 0} usos).` }
        saveAccount(sender)
        return {
          exito: false, monto: perdida, titulo: 'TE CAÍSTE EN LA OBRA', emoji: '🤕',
          relato: `${pick(CAIDAS)}${casco}`,
          lineas: [...lineas, `⚡ *Energía* ›› ${barra(e.energia)} ${Math.round(e.energia)}%`],
          tip: 'El arnés evita la caída; el casco y las botas la suavizan. Mira *.tiendaalbañil*.'
        }
      }
    }

    // 3) Obra normal (a medias si vas cansado)
    const s = pick(EXITOS)
    let pago = rand(s.min, s.max)
    let bono = 0
    if (tiene(e, 'herramientas')) bono += 15
    if (gastar(e, 'guantes')) bono += 10
    pago = Math.round(pago * (1 + bono / 100))
    const cansado = e.energia < 25
    let titulo = 'OBRA FINALIZADA'
    let relato = s.texto
    if (cansado) {
      pago = Math.round(pago * 0.55)
      titulo = 'OBRA A MEDIAS'
      relato = `${s.texto} Pero ibas rendido: se te cayeron los brazos y el maestro te descontó parte del pago.`
      lineas.push('😮‍💨 *Cansancio* ›› trabajaste agotado y cobraste solo el 55%')
    }
    e.energia = Math.max(0, e.energia - COSTO_ENERGIA)
    lineas.push(`⚡ *Energía* ›› ${energiaInicial}% → ${barra(e.energia)} ${Math.round(e.energia)}%`)
    if (bono) lineas.push(`🛠️ *Equipo* ›› +${bono}% de paga`)
    saveAccount(sender)
    return {
      exito: true, monto: pago, victoria: !cansado, titulo, emoji: cansado ? '😮‍💨' : '🧱', relato, lineas,
      tip: e.energia < 40 ? 'Vas bajo de energía: compra bebidas y tortas en *.tiendaalbañil*.' : undefined
    }
  }
})

const [tienda, comprar, mochila] = crearTienda({
  clave: CLAVE,
  categoria: CATEGORIA,
  emoji: '🏗️',
  tituloTienda: 'TIENDA DE LA OBRA',
  relatoTienda: 'Comida para no desmayarte y equipo para no romperte nada.',
  tituloMochila: 'TU EQUIPO DE OBRA',
  articulos: ARTICULOS,
  nombres: {
    tienda: ['tiendaalbañil', 'tiendaalbanil', 'tiendaobra'],
    comprar: ['comprarobra', 'comprarmaterial'],
    mochila: ['mochilaobra', 'energiaobra', 'equipoobra']
  },
  inicial,
  detalles: (e: EstadoObra) => {
    const horas = Math.max(0, (Date.now() - e.ts) / 3_600_000)
    const en = Math.min(100, e.energia + horas * REGEN_POR_HORA * (tiene(e, 'hamaca') ? 1.5 : 1))
    return [fila('⚡', 'Energía', '', `${barra(en)} ${Math.round(en)}% · cada obra gasta ${COSTO_ENERGIA}`), fila('🧱', 'Obras', fmt(e.obras), `🤕 ${plural(e.caidas, 'caída', 'caídas')} · 😵 ${plural(e.desmayos, 'desmayo', 'desmayos')}`)]
  }
})

// ───────────── .reparar: lo barato sale caro ─────────────
const reparar = {
  name: 'reparar',
  aliases: ['arreglar'],
  usage: '[artículo]',
  category: CATEGORIA,
  description: 'Repara tu equipo gastado: más barato, pero cuesta energía y cada vez rinde menos',
  async run({ sender, args, account, reply }) {
    const e = await cargar(sender)
    const lista = REPARABLES.map(id => ART[id])
    const max = (a: Articulo) => a.usos || 1
    const costo = (a: Articulo) => Math.round(a.precio * 0.4 * (1 + 0.25 * (e.reps[a.id] || 0)))
    const energia = (a: Articulo) => 15 + 5 * (e.reps[a.id] || 0)
    if (!args.length) {
      const lineas = lista.map(a => {
        const r = e.reps[a.id] || 0
        if (!tiene(e, a.id)) return fila(a.emoji, a.nombre, 'no lo tienes')
        if (r >= MAX_REPARACIONES) return fila(a.emoji, a.nombre, `${e.inv[a.id]}/${max(a)} usos`, 'ya no tiene arreglo 🪦')
        return fila(a.emoji, a.nombre, e.inv[a.id] >= max(a) ? `${e.inv[a.id]} usos (completo)` : `${e.inv[a.id]}/${max(a)} usos`, `reparado ${r}/${MAX_REPARACIONES} · ${money(costo(a))} + ${energia(a)} de energía · id: *${a.id}*`)
      })
      return reply(card({ emoji: '🔧', title: 'TALLER DE REPARACIÓN', story: 'Arreglar sale más barato que comprar nuevo, pero lo barato sale caro: cuesta esfuerzo, devuelve menos usos cada vez y después de 3 reparaciones ya no sirve.', lines: [sec('🔧', 'TU EQUIPO'), '', ...lineas], tip: 'Usa *.reparar <artículo>*' }))
    }
    const a = buscarArticulo(lista, args.join(' '))
    if (!a) return reply('⚠️ Ese artículo no se puede reparar. Mira cuáles con *.reparar*.')
    if (!tiene(e, a.id)) return reply(`⚠️ No tienes *${a.nombre}*.`)
    const r = e.reps[a.id] || 0
    if (r >= MAX_REPARACIONES) return reply(`🪦 Tu *${a.nombre}* ya está para el bote: no aguanta más remiendos. Compra uno nuevo.`)
    if (e.inv[a.id] >= max(a) * 0.7) return reply(`✅ *${a.nombre}* todavía aguanta (${e.inv[a.id]} usos): repararlo ahora sería tirar dinero. Espera a que se gaste más.`)
    const c = costo(a), en = energia(a)
    if (account.wallet < c) return reply(`⚠️ Reparar cuesta *${money(c)}* y tienes *${money(account.wallet)}* en mano.`)
    if (e.energia < en) return reply(`😮‍💨 Estás muy cansado: reparar pide ${en} de energía y tienes ${Math.round(e.energia)}.`)
    const devuelve = Math.max(1, Math.ceil(max(a) * (0.6 - 0.15 * r)))
    const antes = e.inv[a.id]
    e.inv[a.id] = Math.min(max(a), antes + devuelve)
    e.reps[a.id] = r + 1
    e.energia -= en
    account.wallet -= c
    void anotarGasto(sender, c)
    saveAccount(sender)
    await reply(card({
      emoji: '🔧', title: 'REPARACIÓN HECHA',
      story: r ? `Le echaste otro remiendo a tu ${a.nombre.toLowerCase()}. Ya no es lo que era.` : `Le echaste ganas y dejaste tu ${a.nombre.toLowerCase()} funcionando.`,
      lines: [fila(a.emoji, 'Usos', `${antes} → ${e.inv[a.id]} de ${max(a)}`), fila('💸', 'Costo', `-${money(c)}`), fila('⚡', 'Energía', `-${en}`, `te quedan ${Math.round(e.energia)}`), fila('🔁', 'Reparaciones', `${e.reps[a.id]}/${MAX_REPARACIONES}`)],
      tip: e.reps[a.id] >= MAX_REPARACIONES ? ['Ya no se puede volver a reparar', 'La próxima, compra uno nuevo'] : ['Cada reparación devuelve menos usos', 'y cuesta más']
    }))
  }
} satisfies Plugin

const top = {
  name: 'topalbañiles',
  aliases: ['topalbaniles', 'topalbañil', 'topobra'],
  category: CATEGORIA,
  description: 'Ranking de los albañiles con más obras terminadas',
  async run({ reply }) {
    const filas = await topTrabajo(CLAVE, 'obras', 'obras')
    if (!filas.length) return reply('Todavía nadie ha hecho una obra. Sé el primero con *.superalbañil*.')
    await reply(card({
      emoji: '🧱', title: 'TOP ALBAÑILES',
      story: 'Los que más obras han levantado (y los que más se han caído).',
      lines: filas.map((f, i) => `${medalla(i)} ${tag(f.jid)} ›› 🧱 ${plural(f.e.obras, 'obra', 'obras')} · 🤕 ${f.e.caidas || 0} · 😵 ${f.e.desmayos || 0}`),
      tip: ['Sube de nivel con *.superalbañil*', 'Tu equipo en *.mochilaalbañil*']
    }), { mentions: filas.map(f => f.jid) })
  }
} satisfies Plugin

const menu = {
  name: 'menualbañil',
  aliases: ['menualbanil', 'menuobra', 'menusuperalbañil'],
  category: CATEGORIA,
  description: 'Menú del superalbañil: todos sus comandos',
  run: ({ reply }) => reply(menuTrabajo({
    emoji: '🧱', titulo: 'MENÚ DEL SUPERALBAÑIL',
    historia: 'La mejor paga… con el cuerpo cobrando factura. Cada obra gasta energía: cansado cobras menos, puedes caerte y, con muy mala suerte, desmayarte. Entra en *.allw*, *.oficios* y tu *.sueldo*.',
    comandos: [
      ['.superalbañil', 'Haz una obra (cada 3 horas)'],
      ['.tiendaalbañil', 'Comida, equipo de seguridad y herramientas'],
      ['.comprarobra <artículo> [cantidad]', 'Compra en la tienda'],
      ['.mochilaobra', 'Tu energía, accidentes y equipo'],
      ['.reparar [artículo]', 'Repara equipo gastado (barato, pero cuesta energía y rinde menos cada vez)'],
      ['.topalbañiles', 'Ranking de obras terminadas']
    ],
    tips: ['La energía se recupera sola: +10 por hora.', 'Las bebidas y tortas se consumen solas cuando vas por debajo de 40.']
  }))
} satisfies Plugin

export default [albanil, menu, reparar, top, tienda, comprar, mochila] satisfies Plugin[]
