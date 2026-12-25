import { addCoins, saveAccount } from '../../core/database.js'
import { getProfile } from '../../core/profile.js'
import { card } from '../../core/style.js'
import { money } from '../../core/utils.js'
import type { Plugin } from '../../core/types.js'
import { ventajaPremium } from '../../core/web.js'

// ═════════ Código compartido (c-carrera) ═════════
// Carrera laboral: jornadas, racha de días, faltas, sueldo semanal y maestría de oficios.
// Reglas:
//  · Cada trabajo hecho es una "jornada"; un día con al menos un trabajo es un DÍA TRABAJADO (racha: +2% por día, máx. +30%).
//  · Se pagan hasta 5 trabajos por día. Cada día sin trabajar es una falta (1 descanso gratis por semana):
//    rompe la racha y descuenta 10% del sueldo (máx. 60%). El sueldo se cobra cada 7 días con .sueldo.
//  · Maestría: +2% de ganancia por cada 25 repeticiones de un oficio (hasta Nv 10).
//  · Racha de victorias: 2+ victorias seguidas en un trabajo dan +5% por victoria (máx. +30%); .allw no la toca.
// Todo vive en la cuenta: account.profile.eco.carrera (igual que el bot anterior).


const ZONA = process.env.GACHA_ZONA || 'America/Mexico_City'
const DIA_MS = 86_400_000

export const DIAS_POR_SEMANA = 7
export const TOPE_TRABAJOS_DIA = 5
export const BONO_RACHA_POR_DIA = 2
export const BONO_RACHA_MAX = 30
export const DESCUENTO_POR_FALTA = 10
export const DESCUENTO_MAX = 60
export const REPS_POR_NIVEL = 25
export const NIVEL_OFICIO_MAX = 10
export const BONO_OFICIO_POR_NIVEL = 2
export const VICTORIAS_PARA_RACHA = 2
export const BONO_VICTORIA_POR_RACHA = 5
export const BONO_VICTORIA_MAX = 30

export interface Puesto { nombre: string; emoji: string; desde: number; pago: number }

export const PUESTOS: Puesto[] = [
  { nombre: 'Aprendiz', emoji: '🧑‍🎓', desde: 0, pago: 1000 },
  { nombre: 'Operario', emoji: '👷', desde: 10, pago: 1600 },
  { nombre: 'Especialista', emoji: '🛠️', desde: 30, pago: 2400 },
  { nombre: 'Experto', emoji: '🧑‍🔧', desde: 80, pago: 3500 },
  { nombre: 'Maestro', emoji: '🏅', desde: 180, pago: 5000 }
]

export interface Carrera {
  inicio: number
  revisado: number
  dias: Record<string, number>
  racha: number
  mejorRacha: number
  faltas: number
  faltasTotal: number
  descansoSemana: number
  ultimaJornada: number
  jornadas: number
  trabajos: number
  acumulado: number
  cobrado: number
  sueldos: number
  oficios: Record<string, number>
  victorias: Record<string, number>
}

// El día cambia a medianoche en la zona del bot
const formatoDia = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' })

export function numeroDeDia(ms = Date.now()): number {
  const [a, m, d] = formatoDia.format(new Date(ms)).split('-').map(Number)
  return Math.floor(Date.UTC(a, m - 1, d) / DIA_MS)
}

const semanaDe = (u: Carrera, dia: number) => Math.floor((dia - u.inicio) / DIAS_POR_SEMANA)

const nuevoEstado = (hoy: number): Carrera => ({
  inicio: hoy, revisado: hoy - 1, dias: {}, racha: 0, mejorRacha: 0,
  faltas: 0, faltasTotal: 0, descansoSemana: -1,
  ultimaJornada: 0, jornadas: 0, trabajos: 0,
  acumulado: 0, cobrado: 0, sueldos: 0, oficios: {}, victorias: {}
})

async function estadoDe(jid: string, crear = false): Promise<Carrera | null> {
  const perfil = await getProfile(jid)
  if (!perfil.eco || typeof perfil.eco !== 'object') perfil.eco = {}
  if (!perfil.eco.carrera && crear) perfil.eco.carrera = nuevoEstado(numeroDeDia())
  const u: Carrera | undefined = perfil.eco.carrera
  if (u) u.victorias ||= {}
  return u || null
}

// Cierra los días que ya pasaron: cada día sin trabajar usa el descanso semanal o cuenta como falta.
function cerrarDias(u: Carrera, hoy: number) {
  for (let dia = u.revisado + 1; dia < hoy; dia++) {
    if ((u.dias[dia] || 0) > 0) continue
    const semana = semanaDe(u, dia)
    if (u.descansoSemana !== semana) u.descansoSemana = semana
    else {
      u.faltas++
      u.faltasTotal++
      u.racha = 0
    }
  }
  if (hoy - 1 > u.revisado) u.revisado = hoy - 1
  for (const clave of Object.keys(u.dias)) if (Number(clave) < u.revisado - 3) delete u.dias[clave]
}

// ── Fórmulas ──
export const puestoDe = (jornadas: number): Puesto => PUESTOS.filter(p => jornadas >= p.desde).pop() || PUESTOS[0]
export const siguientePuesto = (jornadas: number): Puesto | null => PUESTOS.find(p => p.desde > jornadas) || null
export const bonoRacha = (racha: number) => Math.min(BONO_RACHA_MAX, Math.max(0, racha) * BONO_RACHA_POR_DIA)
export const descuentoFaltas = (faltas: number) => Math.min(DESCUENTO_MAX, Math.max(0, faltas) * DESCUENTO_POR_FALTA)
export const nivelOficio = (reps?: number) => Math.min(NIVEL_OFICIO_MAX, Math.floor((reps || 0) / REPS_POR_NIVEL))
export const bonoOficioPct = (reps?: number) => nivelOficio(reps) * BONO_OFICIO_POR_NIVEL
export const bonoVictorias = (racha: number) =>
  racha >= VICTORIAS_PARA_RACHA ? Math.min(BONO_VICTORIA_MAX, racha * BONO_VICTORIA_POR_RACHA) : 0

export async function rachasDeVictorias(jid: string): Promise<Record<string, number>> {
  return (await estadoDe(jid))?.victorias || {}
}

export async function resumenOficios(jid: string): Promise<Record<string, number>> {
  return (await estadoDe(jid))?.oficios || {}
}

interface OpcionesTrabajo { victoria?: boolean; conRacha?: boolean }

/** Lo que pagará un trabajo ganado: maestría del oficio + racha de victorias (si esta victoria la alarga). */
export async function bonosDeGanancia(jid: string, clave: string, { victoria = true, conRacha = true }: OpcionesTrabajo = {}) {
  const u = await estadoDe(jid)
  const maestria = bonoOficioPct(u?.oficios[clave])
  const rachaNueva = conRacha && victoria ? (u?.victorias[clave] || 0) + 1 : 0
  const racha = conRacha ? bonoVictorias(rachaNueva) : 0
  return { maestria, racha, rachaNueva, multiplicador: 1 + (maestria + racha) / 100 }
}

export type ResultadoJornada = Awaited<ReturnType<typeof registrarTrabajo>>

/**
 * Se llama cada vez que haces un trabajo (ir a trabajar ya cuenta, aunque salga mal).
 * conRacha=false (.allw): la racha de victorias no sube ni se rompe.
 */
export async function registrarTrabajo(jid: string, clave: string, { victoria = false, conRacha = true }: OpcionesTrabajo = {}) {
  const u = (await estadoDe(jid, true))!
  const ahora = Date.now()
  const hoy = numeroDeDia(ahora)
  cerrarDias(u, hoy)

  const nHoy = (u.dias[hoy] || 0) + 1
  u.dias[hoy] = nHoy
  const diaNuevo = nHoy === 1
  if (diaNuevo) {
    u.racha++
    u.jornadas++
    u.mejorRacha = Math.max(u.mejorRacha, u.racha)
  }

  let pagado = 0
  if (nHoy <= TOPE_TRABAJOS_DIA) {
    pagado = Math.round(puestoDe(u.jornadas).pago * (1 + bonoRacha(u.racha) / 100))
    u.acumulado += pagado
  }

  const antes = nivelOficio(u.oficios[clave])
  u.oficios[clave] = (u.oficios[clave] || 0) + 1
  const despues = nivelOficio(u.oficios[clave])

  let rachaVictorias = u.victorias[clave] || 0
  let rachaPerdida = 0
  if (conRacha) {
    if (victoria) rachaVictorias++
    else {
      rachaPerdida = rachaVictorias >= VICTORIAS_PARA_RACHA ? rachaVictorias : 0
      rachaVictorias = 0
    }
    u.victorias[clave] = rachaVictorias
  }

  u.trabajos++
  u.ultimaJornada = ahora
  saveAccount(jid)
  return {
    diaNuevo, racha: u.racha, pagado, subioOficio: despues > antes, nivelOficio: despues,
    faltas: u.faltas, descuento: descuentoFaltas(u.faltas), rachaVictorias, rachaPerdida, conRacha
  }
}

export type ResumenCarrera = Awaited<ReturnType<typeof resumenCarrera>>

/** Resumen para mostrar (no modifica nada salvo cerrar días ya pasados). */
export async function resumenCarrera(jid: string) {
  const u = await estadoDe(jid)
  const hoy = numeroDeDia()
  if (!u) {
    return {
      sinDatos: true as const, puesto: PUESTOS[0], siguiente: PUESTOS[1] as Puesto | null, jornadas: 0, racha: 0, mejorRacha: 0,
      faltas: 0, faltasTotal: 0, trabajosHoy: 0, acumulado: 0, cobrado: 0, sueldos: 0, horasSinTrabajar: null as number | null,
      diaDeSemana: 1, diasParaCobrar: DIAS_POR_SEMANA, puedeCobrar: false, descansoDisponible: true
    }
  }
  cerrarDias(u, hoy)
  const transcurridos = hoy - u.inicio
  saveAccount(jid)
  return {
    sinDatos: false as const,
    puesto: puestoDe(u.jornadas), siguiente: siguientePuesto(u.jornadas), jornadas: u.jornadas,
    racha: u.racha, mejorRacha: u.mejorRacha, faltas: u.faltas, faltasTotal: u.faltasTotal,
    trabajosHoy: u.dias[hoy] || 0, acumulado: u.acumulado, cobrado: u.cobrado, sueldos: u.sueldos,
    horasSinTrabajar: u.ultimaJornada ? Math.floor((Date.now() - u.ultimaJornada) / 3_600_000) : null,
    diaDeSemana: (transcurridos % DIAS_POR_SEMANA) + 1,
    diasParaCobrar: Math.max(0, DIAS_POR_SEMANA - transcurridos),
    puedeCobrar: transcurridos >= DIAS_POR_SEMANA,
    descansoDisponible: u.descansoSemana !== semanaDe(u, hoy)
  }
}

export type CobroSueldo =
  | { ok: false; motivo: 'sin_datos' | 'falta_tiempo'; dias?: number }
  | { ok: true; bruto: number; faltas: number; pct: number; descuento: number; neto: number; racha: number }

/** Cobra el sueldo si ya pasaron 7 días desde el último cobro. */
export async function cobrarSueldo(jid: string, factor = 1): Promise<CobroSueldo> {
  const u = await estadoDe(jid)
  if (!u) return { ok: false, motivo: 'sin_datos' }
  const hoy = numeroDeDia()
  cerrarDias(u, hoy)
  const transcurridos = hoy - u.inicio
  if (transcurridos < DIAS_POR_SEMANA) return { ok: false, motivo: 'falta_tiempo', dias: DIAS_POR_SEMANA - transcurridos }

  const bruto = u.acumulado
  const pct = descuentoFaltas(u.faltas)
  const descuento = Math.round((bruto * pct) / 100)
  const neto = (bruto - descuento) * factor
  const resultado = { ok: true as const, bruto, faltas: u.faltas, pct, descuento, neto, racha: u.racha }

  if (neto > 0) await addCoins(jid, neto)
  u.cobrado += neto
  if (bruto > 0) u.sueldos++
  Object.assign(u, { acumulado: 0, faltas: 0, inicio: hoy, descansoSemana: -1 })
  saveAccount(jid)
  return resultado
}

/** Contadores simples para las misiones fijas. */
export async function contadoresCarrera(jid: string) {
  const u = await estadoDe(jid)
  return { jornadas: u?.jornadas || 0, sueldos: u?.sueldos || 0 }
}

const dias = (n: number) => `${n} ${n === 1 ? 'día' : 'días'}`

function textoHoras(h: number | null) {
  if (h === null) return 'Aún no has trabajado'
  if (h < 1) return 'Menos de 1 hora'
  if (h < 24) return `${h} h`
  return `${dias(Math.floor(h / 24))} y ${h % 24} h`
}

function vistaEstado(r: ResumenCarrera) {
  if (r.sinDatos) {
    return card({
      emoji: '💼',
      title: 'TU SUELDO',
      story: 'Aquí cobras por ser constante. Cada trabajo que haces suma sueldo, y se cobra cada 7 días.',
      lines: [
        '📌 *Cómo funciona*',
        `> 🔥 Trabaja días seguidos: la racha sube tu sueldo (+${BONO_RACHA_MAX}% máx.)`,
        `> 💪 Cada trabajo suma, hasta ${TOPE_TRABAJOS_DIA} por día`,
        `> 🚫 Cada día sin trabajar es una falta (-${DESCUENTO_POR_FALTA}% y pierdes la racha)`,
        '> 😴 Tienes 1 día de descanso gratis por semana'
      ],
      tip: 'Haz tu primer trabajo con *.trabajar* para empezar tu carrera.'
    })
  }

  const tip: string[] = []
  if (r.trabajosHoy === 0) {
    tip.push(r.descansoDisponible
      ? '😴 Hoy aún no trabajas. Tu descanso gratis de la semana sigue libre.'
      : `⚠️ Hoy aún no trabajas. Si pasa el día así, será una falta (-${DESCUENTO_POR_FALTA}% y pierdes la racha).`)
  }
  tip.push('Suma sueldo con cualquier trabajo: *.trabajar*, *.minar*, *.allw*...')

  return card({
    emoji: '💼',
    title: 'TU SUELDO',
    story: 'Trabajas, acumulas sueldo y lo cobras cada 7 días. Constancia = más dinero.',
    lines: [
      `${r.puesto.emoji} *Puesto* ›› ${r.puesto.nombre} · ${dias(r.jornadas)} trabajados${r.siguiente ? `\n> Próximo: ${r.siguiente.nombre} a los ${r.siguiente.desde} días` : ''}`,
      `📅 *Semana* ›› día ${Math.min(r.diaDeSemana, DIAS_POR_SEMANA)} de ${DIAS_POR_SEMANA} · ${r.puedeCobrar ? 'ya puedes cobrar' : `cobras en ${dias(r.diasParaCobrar)}`}`,
      `🔥 *Racha* ›› ${dias(r.racha)} (+${bonoRacha(r.racha)}% de sueldo) · récord ${r.mejorRacha}`,
      `💪 *Esfuerzo de hoy* ›› ${r.trabajosHoy}/${TOPE_TRABAJOS_DIA} trabajos pagados`,
      `🚫 *Faltas* ›› ${r.faltas}${r.faltas ? ` (-${descuentoFaltas(r.faltas)}% al cobrar)` : ''}`,
      `⏱️ *Sin trabajar* ›› ${textoHoras(r.horasSinTrabajar)}`,
      '',
      `💰 *Sueldo acumulado* ›› ${money(r.acumulado)}`
    ],
    tip
  })
}

function vistaCobro(c: Extract<CobroSueldo, { ok: true }>, doble = false) {
  if (c.bruto <= 0) {
    return card({
      emoji: '💼',
      title: 'SEMANA SIN SUELDO',
      story: 'Terminó la semana y no trabajaste, así que no hubo sueldo que cobrar.',
      tip: 'Empieza una nueva semana con cualquier trabajo, por ejemplo *.trabajar*.'
    })
  }
  return card({
    emoji: '💼',
    title: 'SUELDO COBRADO',
    story: c.faltas
      ? `Cobraste tu semana, pero las faltas te costaron ${c.pct}%${c.pct >= DESCUENTO_MAX ? ' (descuento máximo)' : ''}.`
      : 'Semana perfecta: cobraste todo tu sueldo. Ya empezó una nueva semana laboral.',
    lines: [
      `📄 *Sueldo bruto* ›› ${money(c.bruto)}`,
      c.faltas ? `🚫 *Faltas (${c.faltas})* ›› -${c.pct}% = -${money(c.descuento)}` : '✅ *Faltas* ›› ninguna, ¡sin descuentos!',
      ...(doble ? ['💎 *Premium* ›› sueldo doble (x2)'] : []),
      `💵 *Cobraste* ›› +${money(c.neto)}`
    ],
    tip: 'Guarda tu dinero con *.dep* antes de arriesgarlo en apuestas.'
  })
}

export default {
  name: 'sueldo',
  aliases: ['salario', 'nomina'],
  description: 'Tu sueldo semanal: racha, faltas, esfuerzo y cobro (cada 7 días)',
  usage: '',
  async run({ sender, number, isOwner, reply }) {
    const r = await resumenCarrera(sender)
    if (r.puedeCobrar) {
      const vip = await ventajaPremium(number, isOwner)
      // Sin respuesta de la página no se cobra: el sueldo sigue guardado y así un premium no pierde su x2
      if (vip.error) return reply('⚠️ No pude comprobar tu premium. Tu sueldo sigue guardado, intenta *.sueldo* en un momento.')
      const c = await cobrarSueldo(sender, vip.premium ? 2 : 1)
      if (c.ok) return reply(vistaCobro(c, vip.premium))
    }
    return reply(vistaEstado(r))
  }
} satisfies Plugin
