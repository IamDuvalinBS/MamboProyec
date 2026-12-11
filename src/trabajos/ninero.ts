import { card, waitText } from '../../core/style.js'
import { fmt, pick, rand, tag } from '../../core/utils.js'
import { saveAccount } from '../../core/database.js'
import type { Plugin } from '../../core/types.js'
import { failChance } from '../economia/daily.js'
import { crearTrabajo, type Suceso } from '../economia/oficios.js'
import { barra, crearTienda, fila, plural, sec, estadoTrabajo, gastar, medalla, menuTrabajo, tiene, topTrabajo, type Articulo, type EstadoBase } from './tiendas.js'

// ═════════ .niñero — cuidar a Mochi, la bebé de Duva y Sarita ═════════
// Cada turno Mochi necesita 1 a 3 cosas (se ven antes con .bebe). Si llevas lo que pide, el turno sale mejor:
// menos riesgo, más paga y más confianza de Duva y Sarita. Su tienda, su menú y su lore son propios,
// pero el trabajo vive en la economía: mismo cooldown, XP, maestría, racha, sueldo y .allw.

const CLAVE = 'niñero'
const CATEGORIA = 'Niñero'
/** Nombre de la bebé (cámbialo aquí y se actualiza en todos los textos) */
const BEBE = 'Mochi'

interface EstadoNinero extends EstadoBase {
  turnos: number
  confianza: number // 0-100: qué tanto confían Duva y Sarita en ti
  animo: number // 0-100: ánimo de la bebé (solo sube con .mimar y baja con las horas)
  animoTs: number
  mimarTs: number
  perfectos: number // turnos perfectos seguidos
  mejorPerfectos: number
  exitos: number
  fallos: number
  necesidades: string[] // lo que pedirá en el próximo turno
}

const inicial = () => ({ turnos: 0, confianza: 20, animo: 40, animoTs: Date.now(), mimarTs: 0, perfectos: 0, mejorPerfectos: 0, exitos: 0, fallos: 0, necesidades: [] as string[] })
const ANIMO_BAJA_POR_HORA = 2
const MIMAR_ESPERA = 20 * 60_000
/** Bono de paga por el ánimo de la bebé: +1% por cada 5 de ánimo (máx. +20%) */
const bonoAnimo = (a: number) => Math.min(20, Math.floor(a / 5))
async function cargar(jid: string) {
  const e = await estadoTrabajo<EstadoNinero>(jid, CLAVE, inicial)
  e.animoTs ??= Date.now(); e.mimarTs ??= 0; e.exitos ??= 0; e.fallos ??= 0; e.mejorPerfectos ??= e.perfectos || 0
  if (!e.exitos && !e.fallos && e.turnos) e.exitos = e.turnos // cuentas anteriores a este contador
  // El ánimo baja solo con las horas: hay que mimarla para mantener el bono
  e.animo = clamp(e.animo - ((Date.now() - e.animoTs) / 3_600_000) * ANIMO_BAJA_POR_HORA)
  e.animoTs = Date.now()
  return e
}

// ───────────── Catálogo ─────────────
const ARTICULOS: Articulo[] = [
  { id: 'biberon', nombre: 'Biberón con fórmula', emoji: '🍼', precio: 250, tipo: 'consumible', seccion: 'Consumibles', alias: ['biberón', 'leche'], desc: `Calma el hambre de ${BEBE} (1 por turno que lo necesite).` },
  { id: 'panales', nombre: 'Pañales', emoji: '🧷', precio: 150, tipo: 'consumible', seccion: 'Consumibles', alias: ['pañales', 'panal', 'pañal'], desc: 'Para el cambio de pañal. Los dueños no perdonan los accidentes.' },
  { id: 'manzanilla', nombre: 'Té de manzanilla', emoji: '🌿', precio: 300, tipo: 'consumible', seccion: 'Consumibles', alias: ['te', 'té', 'cólicos', 'colicos'], desc: 'Contra los cólicos de las 3 a. m.' },
  { id: 'galletas', nombre: 'Galletas de dentición', emoji: '🍪', precio: 200, tipo: 'consumible', seccion: 'Consumibles', alias: ['galleta'], desc: 'Alivian el diente que le está saliendo.' },
  { id: 'sonajero', nombre: 'Sonajero mágico', emoji: '🪇', precio: 600, tipo: 'durable', usos: 10, seccion: 'Juguetes y confort', alias: ['juguete', 'peluche'], desc: `Entretiene a ${BEBE} cuando quiere jugar. Dura 10 usos.` },
  { id: 'mantita', nombre: 'Mantita de nubes', emoji: '🧣', precio: 800, tipo: 'durable', usos: 12, seccion: 'Juguetes y confort', alias: ['manta'], desc: 'Para cuando le da sueño. Dura 12 usos.' },
  { id: 'mordedor', nombre: 'Mordedor de silicona', emoji: '🦷', precio: 500, tipo: 'durable', usos: 10, seccion: 'Juguetes y confort', desc: 'También sirve contra el diente. Dura 10 usos.' },
  { id: 'monitor', nombre: 'Monitor de bebé', emoji: '📻', precio: 4000, tipo: 'permanente', seccion: 'Equipo profesional', desc: 'Detectas los problemas a tiempo: -8% de riesgo de incidente.' },
  { id: 'cuna', nombre: 'Cuna portátil', emoji: '🛏️', precio: 6000, tipo: 'permanente', seccion: 'Equipo profesional', desc: 'El sueño siempre queda resuelto. +5% de paga.' },
  { id: 'cuentos', nombre: 'Libro de cuentos', emoji: '📚', precio: 3500, tipo: 'permanente', seccion: 'Equipo profesional', desc: '+10% de paga: los papás aman que lea cuentos.' },
  { id: 'mochilapro', nombre: 'Mochila de pañales pro', emoji: '🎒', precio: 8000, tipo: 'permanente', seccion: 'Equipo profesional', alias: ['mochila pro'], requisito: e => (e.turnos >= 10 ? null : 'necesitas 10 turnos'), desc: '30% de que un pañal no se gaste.' },
  { id: 'primerosauxilios', nombre: 'Curso de primeros auxilios', emoji: '🩺', precio: 10000, tipo: 'permanente', seccion: 'Equipo profesional', alias: ['curso', 'botiquin', 'botiquín'], requisito: e => (e.turnos >= 25 ? null : 'necesitas 25 turnos'), desc: 'Pierdes la mitad en los incidentes y -4% de riesgo.' },
  { id: 'gafete', nombre: 'Gafete oficial de niñero', emoji: '🪪', precio: 15000, tipo: 'permanente', seccion: 'Equipo profesional', alias: ['credencial'], requisito: e => (e.confianza >= 50 ? null : 'necesitas 50 de confianza'), desc: '+15% de paga. Firmado por Sarita (con sello de aprobación).' }
]
const ART = Object.fromEntries(ARTICULOS.map(a => [a.id, a]))

// ───────────── Necesidades de la bebé ─────────────
interface Necesidad { emoji: string; nombre: string; items: string[]; nota: string; fallo: string }
const NECESIDADES: Record<string, Necesidad> = {
  hambre: { emoji: '🍼', nombre: 'Hambre', items: ['biberon'], nota: 'Dice Sarita que a esa hora siempre pide leche.', fallo: `${BEBE} lloró de hambre y tuviste que correr a la tiendita a pagar el triple.` },
  panal: { emoji: '🧷', nombre: 'Pañal', items: ['panales'], nota: 'Duva dejó una nota con un dibujo de pañal… sin más explicaciones.', fallo: 'No tenías pañales y el cambio de emergencia fue con una playera. Los papás no estaban contentos.' },
  sueno: { emoji: '😴', nombre: 'Sueño', items: ['mantita'], nota: 'Sarita escribió: "si se talla los ojos, ya es tarde".', fallo: `${BEBE} no pudo dormir sin su mantita y la noche fue larguísima.` },
  juego: { emoji: '🧸', nombre: 'Juego', items: ['sonajero'], nota: `${BEBE} quiere jugar y nadie la va a convencer de lo contrario.`, fallo: `Sin juguetes, ${BEBE} se aburrió y vació el cajón de los trastes.` },
  colico: { emoji: '🌿', nombre: 'Cólico', items: ['manzanilla'], nota: 'Nota de Duva: "tiene pancita rara", con tres signos de exclamación.', fallo: `Sin té, ${BEBE} lloró con cólico y despertó a todo el edificio.` },
  diente: { emoji: '🦷', nombre: 'Diente', items: ['mordedor', 'galletas'], nota: 'Sarita cree que ya viene el diente. Cuidado con tus dedos.', fallo: `Sin nada que morder, ${BEBE} te mordió el dedo con toda su fuerza de bebé.` }
}

function nuevasNecesidades(turnos: number): string[] {
  const n = Math.min(3, 1 + (turnos >= 10 ? 1 : 0) + (Math.random() < 0.35 ? 1 : 0))
  const ids = Object.keys(NECESIDADES)
  const out: string[] = []
  while (out.length < n) {
    const id = pick(ids)
    if (!out.includes(id)) out.push(id)
  }
  return out
}

/** ¿Cubres esta necesidad con lo que tienes? (sin gastar nada) */
function cubierta(e: EstadoNinero, id: string): boolean {
  return (id === 'sueno' && tiene(e, 'cuna')) || NECESIDADES[id].items.some(i => tiene(e, i))
}

/** Atiende una necesidad gastando lo necesario. Devuelve el texto de lo usado o null si no pudo. */
function atender(e: EstadoNinero, id: string): string | null {
  if (id === 'sueno' && tiene(e, 'cuna')) return 'la cuna portátil 🛏️'
  for (const itemId of NECESIDADES[id].items) {
    if (!tiene(e, itemId)) continue
    if (itemId === 'panales' && tiene(e, 'mochilapro') && Math.random() < 0.3) return 'un pañal que no se gastó 🎒'
    gastar(e, itemId)
    const art = ART[itemId]
    const queda = e.inv[itemId] || 0
    return `${art.nombre.toLowerCase()} (${art.tipo === 'durable' ? `${queda} usos` : `quedan ${queda}`})`
  }
  return null
}

// ───────────── Rangos, ánimo y lore ─────────────
const RANGOS = [
  { nombre: 'Niñero novato', emoji: '🍼', desde: 0, bono: 0 },
  { nombre: 'Niñero de confianza', emoji: '🧸', desde: 10, bono: 5 },
  { nombre: 'Niñero estrella', emoji: '⭐', desde: 30, bono: 10 },
  { nombre: 'Superniñero', emoji: '🦸', desde: 70, bono: 15 },
  { nombre: 'Tío honorario', emoji: '👑', desde: 150, bono: 25 }
]
const rangoDe = (turnos: number) => RANGOS.filter(r => turnos >= r.desde).pop()!
const siguienteRango = (turnos: number) => RANGOS.find(r => r.desde > turnos) || null

const animoEmoji = (a: number) => (a < 20 ? '😭' : a < 40 ? '😢' : a < 60 ? '😐' : a < 80 ? '🙂' : a < 95 ? '😄' : '🥰')
const clamp = (n: number) => Math.max(0, Math.min(100, n))

const CAPITULOS = [
  { desde: 1, titulo: 'La entrevista', texto: `Duva te abrió la puerta con ojeras de tres días y Sarita te hizo una entrevista de catorce preguntas. La última: "¿sabes qué hacer si llora a las 3 a. m.?". Dijiste que sí. Mentiste, pero con muchísima confianza. Te dieron la llave y una nota pegada en el refri: "${BEBE} manda".` },
  { desde: 5, titulo: `${BEBE}, la jefa`, texto: `${BEBE} tiene ojos enormes, una risa que se oye hasta el pasillo y una enemiga declarada: la licuadora. Duva jura que es la bebé más tranquila del mundo; Sarita lo dice con la cara de quien no ha dormido en meses.` },
  { desde: 12, titulo: 'La noche de las ojeras', texto: 'Por primera vez en meses, Duva y Sarita salieron a cenar. Duva revisó el celular cada cuatro minutos y llamó "solo para saber" siete veces. Sarita le quitó el teléfono en el postre. Tú ya tenías todo bajo control (casi).' },
  { desde: 25, titulo: 'El primer diente', texto: `Un martes cualquiera, ${BEBE} sonrió y ahí estaba: un dientito blanco. Duva lloró, Sarita tomó 84 fotos y tú recibiste el abrazo más baboso de tu vida. Desde entonces, tus dedos viven con miedo.` },
  { desde: 50, titulo: 'Palabras mágicas', texto: `${BEBE} dijo su primera palabra mientras la cuidabas. No fue "mamá" ni "papá". Fue "Mambo". Duva se hizo el ofendido durante dos días; Sarita dice que es una señal del universo.` },
  { desde: 80, titulo: 'La fiesta sorpresa', texto: 'Duva y Sarita organizaron una fiesta para agradecerte: pastel, globos y un letrero que dice "NIÑERO OFICIAL". La bebé se comió medio pastel con las manos. Nadie tuvo corazón para regañarla.' },
  { desde: 120, titulo: 'Más que un trabajo', texto: `Ya no te llaman por teléfono, te escriben "¿vienes?" y ${BEBE} corre a la puerta cuando suena el timbre. Sarita guardó una copia de tu llave en el llavero grande, el de la familia.` },
  { desde: 200, titulo: 'Tío honorario', texto: `${BEBE} dio sus primeros pasos hacia ti. Duva dice que fue casualidad; Sarita dice que no existen las casualidades. Desde hoy eres oficialmente de la familia, con silla propia en la mesa.` }
]

const MOMENTOS = [
  `${BEBE} soltó una carcajada tan fuerte que el vecino tocó la pared para felicitarla.`,
  `${BEBE} te dio su primer "beso" (una baba con mucho cariño).`,
  `${BEBE} aplaudió sola y se sorprendió de sí misma.`,
  `${BEBE} se quedó dormida en tus brazos con el puñito agarrando tu playera.`,
  `${BEBE} dijo una palabra nueva. Nadie sabe cuál, pero sonó a "gracias".`,
  `${BEBE} bailó con la música de la licuadora… de lejos.`
]

const RELATOS_PERFECTO = [
  `${BEBE} estuvo feliz toda la noche y no hubo ni una sola lágrima.`,
  'Todo salió como en las películas: la casa limpia, la bebé dormida y los papás sorprendidos.'
]

// ───────────── Éxitos y fallos (los del bot original) ─────────────
const EXITOS: Suceso[] = [
  { texto: 'Preparaste la merienda de los niños y los acostaste a tiempo.', min: 1000, max: 2000 },
  { texto: 'Leíste un cuento hasta que los niños se durmieron.', min: 1000, max: 2200 },
  { texto: `Cuidaste correctamente a ${BEBE}, la bebé de Sarita y Duva.`, min: 1000, max: 3000 },
  { texto: 'Acompañaste a los niños al parque y regresaron a casa sin un solo rasguño.', min: 1200, max: 2500 },
  { texto: 'Ayudaste con las tareas escolares de los niños y los acostaste a tiempo.', min: 1500, max: 3500 },
  { texto: 'Organizaste una pequeña fiesta de cumpleaños sin contratiempos.', min: 2000, max: 3500 },
  { texto: `Lograste que ${BEBE} durmiera por primera vez sin llorar.`, min: 2000, max: 3800 },
  { texto: 'Cuidaste a tres niños a la vez sin perder la calma.', min: 2500, max: 4200 },
  { texto: 'Resolviste una pequeña emergencia con serenidad y los padres lo agradecieron.', min: 2800, max: 4500 },
  { texto: 'Los padres te dejaron una propina por tu excelente desempeño.', min: 3000, max: 4800 },
  { texto: `Mantuviste tranquila a ${BEBE} durante toda la noche y recibiste una excelente calificación.`, min: 3000, max: 5000 },
  { texto: 'Los niños pidieron que fueras su cuidador oficial y te asignaron un bono mensual.', min: 3500, max: 5000 }
]
const FALLOS: Suceso[] = [
  { texto: `Te quedaste dormido mientras ${BEBE} lloraba.`, min: 1000, max: 3000 },
  { texto: `${BEBE} terminó con mucha hambre por una falta de atención.`, min: 2000, max: 5000 },
  { texto: 'Olvidaste preparar la cena de los niños.', min: 1000, max: 2500 }
]

// ───────────── El turno ─────────────
const ninero = crearTrabajo({
  clave: CLAVE,
  name: 'niñero',
  aliases: ['ninero', 'cuidador', 'nanny'],
  description: `Cuida a ${BEBE}, la bebé de Duva y Sarita (cada 1 hora)`,
  categoria: CATEGORIA,
  emoji: '🍼',
  tituloExito: 'CUIDADO EXITOSO',
  tituloFallo: 'INCIDENTE DURANTE EL CUIDADO',
  emojiFallo: '😭',
  cooldownMs: 60 * 60 * 1000,
  exitos: EXITOS,
  fallos: FALLOS,
  async motor({ sender }) {
    const e = await cargar(sender)
    if (!e.necesidades.length) e.necesidades = nuevasNecesidades(e.turnos)

    // 1) Atender lo que pide la bebé
    const lineas: string[] = []
    const sinAtender: string[] = []
    for (const id of e.necesidades) {
      const n = NECESIDADES[id]
      const usado = atender(e, id)
      if (usado) lineas.push(fila(n.emoji, n.nombre, '✅', usado))
      else { sinAtender.push(id); lineas.push(fila(n.emoji, n.nombre, '❌', 'sin nada con qué atenderlo')) }
    }
    const atendidas = e.necesidades.length - sinAtender.length

    // 2) ¿Sale bien? (el karma también mueve el riesgo)
    let riesgo = 0.1 + 0.15 * sinAtender.length
    if (tiene(e, 'monitor')) riesgo -= 0.08
    if (tiene(e, 'primerosauxilios')) riesgo -= 0.04
    riesgo = Math.max(0.02, Math.min(0.85, failChance(Math.max(0.02, riesgo), sender)))
    const falla = Math.random() < riesgo

    const antesRango = rangoDe(e.turnos)
    const antesTurnos = e.turnos
    e.turnos++
    const rango = rangoDe(e.turnos)
    let resultado: { exito: boolean; relato: string; monto: number; victoria?: boolean; titulo?: string; emoji?: string }
    let deltaConf: number

    if (falla) {
      const s = pick(FALLOS)
      const relato = sinAtender.length ? NECESIDADES[pick(sinAtender)].fallo : s.texto
      let perdida = rand(s.min, s.max)
      if (tiene(e, 'primerosauxilios')) perdida = Math.round(perdida / 2)
      deltaConf = -3
      e.perfectos = 0
      e.fallos++
      resultado = { exito: false, relato, monto: perdida }
    } else {
      const s = pick(EXITOS)
      const perfecto = sinAtender.length === 0
      let bono = rango.bono + Math.min(10, Math.floor(e.confianza / 10)) + atendidas * 8 + bonoAnimo(e.animo)
      if (tiene(e, 'cuentos')) bono += 10
      if (tiene(e, 'cuna')) bono += 5
      if (tiene(e, 'gafete')) bono += 15
      let relato = perfecto && Math.random() < 0.3 ? pick(RELATOS_PERFECTO) : s.texto
      if (Math.random() < 0.12) { // momento especial
        bono += 10
        lineas.push(fila('💞', 'Momento especial', '+10% de paga', pick(MOMENTOS)))
      }
      if (e.confianza >= 60 && Math.random() < 0.2) { // propina de los papás
        bono += 15
        lineas.push(fila('💌', 'Propina', '+15% de paga', 'Duva y Sarita te dejaron un sobre sobre la mesa'))
      }
      deltaConf = perfecto ? 2 : 1
      e.perfectos = perfecto ? e.perfectos + 1 : 0
      e.mejorPerfectos = Math.max(e.mejorPerfectos, e.perfectos)
      e.exitos++
      resultado = {
        exito: true, relato, monto: Math.round(rand(s.min, s.max) * (1 + bono / 100)),
        victoria: perfecto, titulo: perfecto ? 'CUIDADO PERFECTO' : 'CUIDADO EXITOSO', emoji: perfecto ? '🥰' : '🍼'
      }
    }

    // 3) Confianza, rango y lore nuevo
    const antesConf = e.confianza
    e.confianza = clamp(e.confianza + deltaConf)
    lineas.push(fila('🤝', 'Confianza', `${Math.round(e.confianza)}/100`, `${e.confianza >= antesConf ? '+' : ''}${Math.round(e.confianza - antesConf)} en este turno`))
    lineas.push(fila(animoEmoji(e.animo), `Ánimo de ${BEBE}`, `${barra(e.animo)} ${Math.round(e.animo)}%`, `+${bonoAnimo(e.animo)}% de paga · sube con *.mimar*`))
    if (e.perfectos >= 2) lineas.push(fila('🌟', 'Turnos perfectos seguidos', e.perfectos))
    if (rango.nombre !== antesRango.nombre) lineas.push(fila('🎖️', '¡Ascendiste!', `${rango.emoji} ${rango.nombre}`, `+${rango.bono}% de paga`))
    const nuevos = CAPITULOS.filter(c => c.desde > antesTurnos && c.desde <= e.turnos)
    for (const c of nuevos) lineas.push(fila('📖', 'Capítulo nuevo', `"${c.titulo}"`, 'Léelo con *.lorebebe*'))

    // 4) Lo que pedirá la próxima vez
    e.necesidades = nuevasNecesidades(e.turnos)
    saveAccount(sender)

    return {
      ...resultado,
      lineas,
      tip: [`${BEBE} ya pide: ${e.necesidades.map(i => NECESIDADES[i].emoji).join(' ')}`, 'Prepárate con *.bebe* y *.tiendaniñero*']
    }
  }
})

// ───────────── Comandos de apoyo ─────────────
const [tienda, comprar, mochila] = crearTienda({
  clave: CLAVE,
  categoria: CATEGORIA,
  emoji: '🛍️',
  tituloTienda: 'TIENDA DEL NIÑERO',
  relatoTienda: `Todo lo que necesitas para que ${BEBE} esté feliz (y para que Duva y Sarita te sigan llamando).`,
  tituloMochila: 'TU MOCHILA DE NIÑERO',
  articulos: ARTICULOS,
  nombres: {
    tienda: ['tiendaniñero', 'tiendaninero', 'tiendabebe'],
    comprar: ['comprarniñero', 'comprarninero', 'comprarbebe'],
    mochila: ['mochilaniñero', 'mochilaninero', 'mochilabebe']
  },
  inicial,
  detalles: (e: EstadoNinero) => {
    const r = rangoDe(e.turnos)
    return [fila(r.emoji, 'Rango', r.nombre, `+${r.bono}% de paga`), fila('📅', 'Turnos', fmt(e.turnos)), fila('🤝', 'Confianza', '', `${barra(e.confianza)} ${Math.round(e.confianza)}/100`)]
  }
})

const bebe = {
  name: 'bebe',
  aliases: ['bebé', 'mochi'],
  category: CATEGORIA,
  description: `Mira cómo está ${BEBE} y qué va a necesitar en tu próximo turno`,
  async run({ sender, reply }) {
    const e = await cargar(sender)
    if (!e.necesidades.length) { e.necesidades = nuevasNecesidades(e.turnos); saveAccount(sender) }
    const r = rangoDe(e.turnos)
    const sig = siguienteRango(e.turnos)
    const pedido = e.necesidades.map(id => {
      const n = NECESIDADES[id]
      return fila(n.emoji, n.nombre, cubierta(e, id) ? '✅ ya lo tienes' : '❌ te falta')
    })
    const faltan = e.necesidades.filter(id => !cubierta(e, id))
    await reply(card({
      emoji: '👶', title: `${BEBE.toUpperCase()}, LA BEBÉ`,
      story: pick(e.necesidades.map(id => NECESIDADES[id].nota)),
      lines: [
        sec(animoEmoji(e.animo), `ESTADO DE ${BEBE.toUpperCase()}`), '',
        fila(animoEmoji(e.animo), 'Ánimo', '', `${barra(e.animo)} ${Math.round(e.animo)}% · +${bonoAnimo(e.animo)}% de paga`),
        fila('🤝', 'Confianza de Duva y Sarita', '', `${barra(e.confianza)} ${Math.round(e.confianza)}/100`),
        fila(r.emoji, 'Rango', r.nombre, `${plural(e.turnos, 'turno', 'turnos')}${sig ? ` · siguiente a los ${sig.desde}` : ' · máximo'}`),
        '', sec('📋', 'PRÓXIMO TURNO'), '', ...pedido
      ],
      tip: faltan.length ? [`Te falta cubrir ${faltan.length}`, 'Compra en *.tiendaniñero* y luego usa *.niñero*'] : 'Vas preparado: usa *.niñero* cuando se acabe la espera'
    }))
  }
} satisfies Plugin

const mimar = {
  name: 'mimar',
  aliases: ['mimarbebe', 'consentir'],
  category: CATEGORIA,
  description: `Mima a ${BEBE}: sube su ánimo y tu ganancia como niñero (cada 20 min)`,
  async run({ sender, reply }) {
    const e = await cargar(sender)
    const falta = e.mimarTs + MIMAR_ESPERA - Date.now()
    if (falta > 0) return reply(waitText(falta))
    let sube = 15
    const extra: string[] = []
    if (gastar(e, 'sonajero')) { sube += 10; extra.push(fila('🪇', 'Sonajero', '+10 de ánimo extra', `jugaron juntos · ${plural(e.inv.sonajero || 0, 'uso', 'usos')} restantes`)) }
    const antes = e.animo
    e.animo = clamp(e.animo + sube)
    e.mimarTs = Date.now()
    saveAccount(sender)
    await reply(card({
      emoji: animoEmoji(e.animo), title: `MIMASTE A ${BEBE.toUpperCase()}`,
      story: pick([`${BEBE} te abrazó el cuello y no te quería soltar.`, `${BEBE} se rió tanto que le dio hipo.`, `Le cantaste una canción inventada y ${BEBE} aplaudió.`, `${BEBE} te enseñó su juguete favorito con muchísima seriedad.`]),
      lines: [fila('💖', 'Ánimo', `${Math.round(antes)}% → ${Math.round(e.animo)}%`, barra(e.animo)), fila('💰', 'Bono de paga', `+${bonoAnimo(e.animo)}%`, 'en tu próximo *.niñero*'), ...extra],
      tip: [`El ánimo baja ${ANIMO_BAJA_POR_HORA} por hora`, 'Vuelve a mimarla cada 20 minutos']
    }))
  }
} satisfies Plugin

const estado = {
  name: 'estadoniñero',
  aliases: ['estadoninero', 'statusniñero', 'statusninero', 'perfilniñero', 'perfilninero'],
  category: CATEGORIA,
  description: `Tu estado completo como niñero y el de ${BEBE}: nivel, rango, bonos y más`,
  async run({ sender, reply }) {
    const e = await cargar(sender)
    const r = rangoDe(e.turnos)
    const sig = siguienteRango(e.turnos)
    const nivel = 1 + Math.floor(e.turnos / 5)
    const bonos = [
      `rango +${r.bono}%`, `confianza +${Math.min(10, Math.floor(e.confianza / 10))}%`, `ánimo +${bonoAnimo(e.animo)}%`,
      ...(tiene(e, 'cuentos') ? ['cuentos +10%'] : []), ...(tiene(e, 'cuna') ? ['cuna +5%'] : []), ...(tiene(e, 'gafete') ? ['gafete +15%'] : [])
    ]
    const total = r.bono + Math.min(10, Math.floor(e.confianza / 10)) + bonoAnimo(e.animo) + (tiene(e, 'cuentos') ? 10 : 0) + (tiene(e, 'cuna') ? 5 : 0) + (tiene(e, 'gafete') ? 15 : 0)
    const intentos = e.exitos + e.fallos
    const equipo = ARTICULOS.filter(a => a.tipo === 'permanente' && tiene(e, a.id)).map(a => a.emoji).join(' ') || 'ninguno'
    const faltan = e.necesidades.filter(id => !cubierta(e, id))
    await reply(card({
      emoji: '👶', title: 'STATUS DEL NIÑERO',
      lines: [
        sec('🐋', 'My INFO STATUS'), '',
        fila(r.emoji, 'Rango', r.nombre, sig ? `siguiente: ${sig.nombre} a los ${sig.desde} turnos` : 'rango máximo'),
        fila('⭐', 'Nivel', `${nivel} ${barra(e.turnos % 5, 5, 5)}`, `(${e.turnos % 5}/5 turnos)`),
        fila('📅', 'Turnos', fmt(e.turnos), `✅ ${e.exitos} bien · ❌ ${e.fallos} mal${intentos ? ` (${Math.round((e.exitos / intentos) * 100)}% de éxito)` : ''}`),
        fila('🌟', 'Perfectos seguidos', e.perfectos, `(récord ${e.mejorPerfectos})`),
        fila('🤝', 'Confianza', '', `${barra(e.confianza)} ${Math.round(e.confianza)}/100`),
        fila('💰', 'Bonos de paga', '', `+${total}% (${bonos.join(', ')})`),
        fila('🛠️', 'Equipo permanente', '', equipo),
        fila('📖', 'Capítulos', `${CAPITULOS.filter(c => e.turnos >= c.desde).length}/${CAPITULOS.length}`),
        '', sec('🍼', `BABY ${BEBE.toUpperCase()}`), '',
        fila(animoEmoji(e.animo), 'Ánimo', '', `${barra(e.animo)} ${Math.round(e.animo)}%`),
        fila(e.necesidades.map(id => NECESIDADES[id].emoji).join(' ') || '—', 'Pedirá en el próximo turno', '', faltan.length ? `te falta cubrir ${faltan.length}` : 'ya lo tienes todo')
      ],
      tip: ['Sube el ánimo con *.mimar*', 'Mira qué pedirá con *.bebe*', 'Tops de niñeros con *.topniñeros*']
    }))
  }
} satisfies Plugin

const top = {
  name: 'topniñeros',
  aliases: ['topninero', 'topniñero', 'topninos', 'topniñeras'],
  category: CATEGORIA,
  description: 'Ranking de los mejores niñeros por turnos y confianza',
  async run({ reply }) {
    const filas = await topTrabajo(CLAVE, 'turnos', 'confianza')
    if (!filas.length) return reply('Todavía nadie ha cuidado a Mochi. Sé el primero con *.niñero*.')
    await reply(card({
      emoji: '🧸', title: 'TOP NIÑEROS',
      story: `Tops de personas que más han cuidado a ${BEBE} :D`,
      lines: filas.map((f, i) => `${medalla(i)} ${tag(f.jid)} ›› ${rangoDe(f.e.turnos).emoji} ${plural(f.e.turnos, 'turno', 'turnos')} · 🤝 ${Math.round(f.e.confianza || 0)} de confianza`)
    }), { mentions: filas.map(f => f.jid) })
  }
} satisfies Plugin

const lore = {
  name: 'lorebebe',
  aliases: ['loreniñero', 'loreninero', 'historiabebe'],
  category: CATEGORIA,
  description: `Lee la historia de ${BEBE}, Duva y Sarita (se desbloquea cuidándola)`,
  async run({ sender, args, reply }) {
    const e = await cargar(sender)
    const abiertos = CAPITULOS.filter(c => e.turnos >= c.desde)
    const n = Number(args[0])
    if (n >= 1 && n <= abiertos.length) {
      const c = abiertos[n - 1]
      return reply(card({ emoji: '📖', title: `CAPÍTULO ${n}: ${c.titulo.toUpperCase()}`, story: c.texto, tip: 'Sigue cuidándola para desbloquear más capítulos' }))
    }
    const sig = CAPITULOS.find(c => c.desde > e.turnos)
    await reply(card({
      emoji: '📖', title: `LA HISTORIA DE ${BEBE.toUpperCase()}`,
      story: `Duva y Sarita son una pareja que vive en una casita ruidosa con ${BEBE}, su bebé. Tú eres el niñero que los salvó de no dormir. Cada capítulo se abre al cuidarla más veces.`,
      lines: [sec('📚', 'CAPÍTULOS'), '', ...abiertos.map((c, i) => fila('📗', `${i + 1}. ${c.titulo}`, '', `léelo con *.lorebebe ${i + 1}*`)), ...(sig ? [fila('🔒', 'Siguiente capítulo', `a los ${sig.desde} turnos`)] : [fila('🏆', '¡Leíste toda la historia!')])],
      tip: `Llevas ${plural(e.turnos, 'turno', 'turnos')}`
    }))
  }
} satisfies Plugin

const menu = {
  name: 'menuniñero',
  aliases: ['menuninero', 'niñeromenu', 'menubebe'],
  category: CATEGORIA,
  description: 'Menú del niñero: todos sus comandos',
  run: ({ reply }) => reply(menuTrabajo({
    emoji: '🍼', titulo: 'MENÚ DEL NIÑERO',
    historia: `Cuida a ${BEBE}, la bebé de Duva y Sarita. Prepara lo que pide, gana su confianza y sube de rango. Es un trabajo de economía: entra en *.allw*, *.oficios* y tu *.sueldo*.`,
    comandos: [
      ['.niñero', 'Haz tu turno de cuidado (cada 1 hora)'],
      ['.bebe', `Mira cómo está ${BEBE} y qué pedirá el próximo turno`],
      ['.mimar', `Sube el ánimo de ${BEBE} y tu bono de paga (cada 20 min)`],
      ['.estadoniñero', 'Tu nivel, rango, bonos y el estado de la bebé'],
      ['.topniñeros', 'Ranking de los mejores niñeros'],
      ['.tiendaniñero', 'Biberones, pañales, juguetes y equipo profesional'],
      ['.comprarniñero <artículo> [cantidad]', 'Compra en la tienda'],
      ['.mochilaniñero', 'Tu inventario, rango y confianza'],
      ['.lorebebe [número]', 'La historia de Duva, Sarita y la bebé']
    ],
    tips: ['Si no llevas lo que ella pide, el turno sale mal y pierdes dinero.', 'Con más confianza llegan las propinas de Duva y Sarita.', 'El ánimo de la bebé ya no sube cuidándola: mímala con *.mimar* para ganar más.']
  }))
} satisfies Plugin

export default [ninero, menu, bebe, mimar, estado, top, tienda, comprar, mochila, lore] satisfies Plugin[]
