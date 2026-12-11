import { card, waitText } from '../../core/style.js'
import { money, pick, rand, fmt, getTarget, tag } from '../../core/utils.js'
import { addCoins, getAccount, saveAccount, useCooldown } from '../../core/database.js'
import { addXp, getProfile } from '../../core/profile.js'
import type { Account, Plugin } from '../../core/types.js'
import { ensureKarma, failChance } from './daily.js'
import { bonosDeGanancia, registrarTrabajo, type ResultadoJornada, BONO_OFICIO_POR_NIVEL, NIVEL_OFICIO_MAX, REPS_POR_NIVEL, VICTORIAS_PARA_RACHA, bonoOficioPct, bonoVictorias, nivelOficio, rachasDeVictorias, resumenOficios } from './sueldo.js'

// ═════════ Código compartido (c-trabajos) ═════════
// Librería de los comandos de trabajo (.trabajar, .minar, .crimen, .allw...): definición de un trabajo,
// ejecución (cooldown, karma, paga, XP, carrera laboral) y tarjeta de resultado.
// Cada comando de trabajo es un archivo con `export default crearTrabajo({...})`.







export interface Suceso { texto: string; min: number; max: number }

export interface Trabajo {
  clave: string
  name: string
  aliases?: string[]
  description: string
  usage?: string
  /** Categoría del menú (por defecto, la carpeta). Ej. 'Niñero' para que tenga su propio menú. */
  categoria?: string
  emoji: string
  tituloExito: string
  tituloFallo?: string
  emojiFallo?: string
  cooldownMs: number
  /** Probabilidad base de fallar (0 = no puede fallar); el karma la sube o la baja. */
  chanceFallo?: number
  exitos: Suceso[]
  fallos?: Suceso[]
  /** Motor propio (niñero, albañil, explorar, pesca...): decide el resultado con su estado (tienda, energía...).
   *  Usa el mismo cooldown, maestría, racha, XP, sueldo y .allw que los demás trabajos. */
  motor?: Motor
  /** Antes de gastar la espera: devuelve un texto de error (ej. zona bloqueada) o null si todo va bien. */
  validar?: (c: { sender: string; cuenta: Account; args: string[] }) => Promise<string | null> | string | null
}

export interface ResultadoMotor {
  exito: boolean
  relato: string
  /** Éxito: paga base (antes de maestría/racha). Fallo: lo que se pierde. */
  monto: number
  /** ¿Cuenta como victoria para la racha? (por defecto = exito) */
  victoria?: boolean
  titulo?: string
  emoji?: string
  /** Líneas extra de la tarjeta (energía, confianza, desgaste del equipo...) */
  lineas?: string[]
  tip?: string | string[]
  /** Espera extra en ms (ej. un desmayo) */
  esperaExtra?: number
  /** Reemplaza la línea de ganancia (y lo que muestra .allw), ej. cuando no paga al instante */
  pago?: string
  /** XP fija (por defecto, 10% de lo ganado) */
  xp?: number
}
export type Motor = (c: { sender: string; cuenta: Account; args: string[] }) => Promise<ResultadoMotor> | ResultadoMotor

export const trabajosRegistrados = new Map<string, Trabajo>()

/** Nombre mostrado de un trabajo: "Trabajar". */
export const nombreDe = (t: Trabajo) => t.name.charAt(0).toUpperCase() + t.name.slice(1)

export const avisoNivel = (nivel: number) => `🎉 *¡NUEVO NIVEL!* Se alcanzó el nivel *${nivel}*.`

// Una victoria es no fallar. En los trabajos que no pueden fallar, es una buena paga (mitad superior de su rango).
function esVictoria(t: Trabajo, base: number) {
  if ((t.chanceFallo || 0) > 0) return true
  const umbral = (Math.min(...t.exitos.map(e => e.min)) + Math.max(...t.exitos.map(e => e.max))) / 2
  return base >= umbral
}

export type ResultadoTrabajo =
  | { enEspera: true; espera: number }
  | {
      enEspera: false; exito: boolean; relato: string; monto: number; xp: number
      subioNivel: boolean; nivel: number; carrera: ResultadoJornada; bonoRacha: number
      titulo?: string; emoji?: string; lineas?: string[]; tip?: string | string[]; pago?: string
    }

/** Ejecuta un trabajo. conRacha=false (.allw): no suma, no rompe y no usa la racha de victorias. */
export async function ejecutarTrabajo(sender: string, t: Trabajo, { conRacha = true, args = [] as string[] } = {}): Promise<ResultadoTrabajo> {
  const cuenta = await getAccount(sender)
  // Si el trabajo no se puede hacer ahora (sin caña, zona bloqueada...) se salta sin gastar la espera (así también en .allw)
  if (t.validar && (await t.validar({ sender, cuenta, args }))) return { enEspera: true, espera: 0 }
  const espera = useCooldown(sender, cuenta, t.clave, t.cooldownMs)
  if (espera > 0) return { enEspera: true, espera }

  if (t.motor) {
    const m = await t.motor({ sender, cuenta, args })
    const base = Math.max(0, Math.round(m.monto))
    const victoria = m.victoria ?? m.exito
    const extra = { titulo: m.titulo, emoji: m.emoji, lineas: m.lineas, tip: m.tip, pago: m.pago }
    if (m.esperaExtra) { cuenta.cooldowns[t.clave] = (cuenta.cooldowns[t.clave] || Date.now()) + m.esperaExtra; saveAccount(sender) }
    if (m.exito) {
      const bonos = await bonosDeGanancia(sender, t.clave, { victoria, conRacha })
      const monto = Math.round(base * bonos.multiplicador)
      await addCoins(sender, monto)
      const xp = m.xp ?? Math.max(1, Math.round(monto / 10))
      const { leveledUp, newLevel } = await addXp(sender, xp)
      const carrera = await registrarTrabajo(sender, t.clave, { victoria, conRacha })
      return { enEspera: false, exito: true, relato: m.relato, monto, xp, subioNivel: leveledUp, nivel: newLevel, carrera, bonoRacha: bonos.racha, ...extra }
    }
    const perdida = Math.min(cuenta.wallet, base)
    cuenta.wallet -= perdida
    saveAccount(sender)
    const carrera = await registrarTrabajo(sender, t.clave, { victoria: false, conRacha })
    return { enEspera: false, exito: false, relato: m.relato, monto: perdida, xp: 0, subioNivel: false, nivel: (await getProfile(sender)).level, carrera, bonoRacha: 0, ...extra }
  }

  const chance = t.chanceFallo || 0
  // La suerte del karma sube o baja el riesgo de fallar
  if (!(chance > 0 && Math.random() < failChance(chance, sender))) {
    const suceso = pick(t.exitos)
    const base = rand(suceso.min, suceso.max)
    const victoria = esVictoria(t, base)
    // Extras sobre la paga: maestría del oficio (+2% por nivel) y racha de victorias (solo con el comando individual)
    const bonos = await bonosDeGanancia(sender, t.clave, { victoria, conRacha })
    const monto = Math.round(base * bonos.multiplicador)
    await addCoins(sender, monto)
    const xp = Math.max(1, Math.round(monto / 10))
    const { leveledUp, newLevel } = await addXp(sender, xp)
    const carrera = await registrarTrabajo(sender, t.clave, { victoria, conRacha })
    return { enEspera: false, exito: true, relato: suceso.texto, monto, xp, subioNivel: leveledUp, nivel: newLevel, carrera, bonoRacha: bonos.racha }
  }

  const suceso = pick(t.fallos!)
  const monto = Math.min(cuenta.wallet, rand(suceso.min, suceso.max))
  cuenta.wallet -= monto
  saveAccount(sender)
  const carrera = await registrarTrabajo(sender, t.clave, { victoria: false, conRacha })
  return { enEspera: false, exito: false, relato: suceso.texto, monto, xp: 0, subioNivel: false, nivel: (await getProfile(sender)).level, carrera, bonoRacha: 0 }
}

// ── Líneas de la tarjeta (iguales para todos los trabajos) ──
export const LINEAS = {
  ganancia: (n: number) => `🪙 *Ganancia* ›› +${money(n)}`,
  experiencia: (n: number) => `✨ *Experiencia* ›› +${n}`,
  enMano: (n: number) => `💰 *En mano* ›› ${money(n)}`,
  perdida: (n: number) => `💸 *Pérdida* ›› -${money(n)}`,
  jornada: (c: ResultadoJornada) =>
    `📅 *Jornada* ›› ${c.diaNuevo ? `Día ${c.racha} de racha` : 'Trabajo de hoy sumado'}${c.pagado ? ` · +${money(c.pagado)} a tu sueldo` : ' · tope diario de sueldo alcanzado'}`,
  oficio: (c: ResultadoJornada) => `🔁 *Maestría* ›› ¡Subiste al nivel ${c.nivelOficio} en este oficio!`,
  tipExito: 'Usa *.dep* para guardar tu dinero.',
  tipFallo: 'Usa *.dep* para guardar tu dinero y protegerlo de futuras pérdidas.'
}

/** Líneas extra de la tarjeta de un trabajo (racha de victorias y faltas). .allw no las usa. */
export function lineasDeCarrera(r: Extract<ResultadoTrabajo, { enEspera: false }>): string[] {
  const c = r.carrera
  const lineas: string[] = []
  if (c.rachaVictorias >= 2 && r.exito) lineas.push(`🔥 *Racha de victorias* ›› ${c.rachaVictorias} seguidas (+${r.bonoRacha}% extra)`)
  if (c.rachaPerdida) lineas.push(`💔 *Racha perdida* ›› llevabas ${c.rachaPerdida} victorias seguidas`)
  if (c.faltas) lineas.push(`🚫 *Faltas* ›› ${c.faltas} esta semana (-${c.descuento}% a tu sueldo). ¡Trabaja a diario!`)
  return lineas
}

/** Crea el plugin de un trabajo a partir de su definición. */
export function crearTrabajo(def: Trabajo): Plugin {
  const t: Trabajo = { chanceFallo: 0, fallos: [], ...def }
  if (!t.motor && (t.chanceFallo || 0) > 0 && !t.fallos?.length) throw new Error(`El trabajo "${t.clave}" tiene riesgo de fallo pero no define fallos.`)
  trabajosRegistrados.set(t.clave, t)

  return {
    name: t.name,
    aliases: t.aliases,
    description: t.description,
    usage: t.usage,
    category: t.categoria,
    async run({ sender, args, account, reply }) {
      await ensureKarma()
      if (t.validar) {
        const error = await t.validar({ sender, cuenta: account, args })
        if (error) return reply(error)
      }
      const r = await ejecutarTrabajo(sender, t, { args })
      if (r.enEspera) return reply(waitText(r.espera))
      if (!r.exito) {
        return reply(card({
          emoji: r.emoji || t.emojiFallo || '⚠️', title: r.titulo || t.tituloFallo!, story: r.relato,
          lines: [r.pago || LINEAS.perdida(r.monto), ...(r.lineas || []), LINEAS.jornada(r.carrera), ...lineasDeCarrera(r)], tip: r.tip || LINEAS.tipFallo
        }))
      }
      await reply(card({
        emoji: r.emoji || t.emoji, title: r.titulo || t.tituloExito, story: r.relato,
        lines: [r.pago || LINEAS.ganancia(r.monto), LINEAS.experiencia(r.xp), ...(r.lineas || []), LINEAS.jornada(r.carrera), ...(r.carrera.subioOficio ? [LINEAS.oficio(r.carrera)] : []), ...lineasDeCarrera(r)],
        tip: r.tip || LINEAS.tipExito
      }))
      if (r.subioNivel) await reply(avisoNivel(r.nivel))
    }
  }
}

export default {
  name: 'oficios',
  aliases: ['maestria', 'oficio'],
  description: 'Tu maestría en cada trabajo o la de otra persona',
  usage: '[@usuario]',
  async run({ sender, msg, args, reply }) {
    const objetivo = getTarget(msg, args) || sender
    const propio = objetivo === sender
    const [reps, rachas] = await Promise.all([resumenOficios(objetivo), rachasDeVictorias(objetivo)])

    const lines = [...trabajosRegistrados.values()]
      .map(t => ({ t, n: reps[t.clave] || 0 }))
      .sort((a, b) => b.n - a.n)
      .map(({ t, n }) => {
        const nivel = nivelOficio(n)
        const progreso = nivel >= NIVEL_OFICIO_MAX ? 'nivel máximo' : `faltan ${fmt((nivel + 1) * REPS_POR_NIVEL - n)} para Nv ${nivel + 1}`
        const racha = rachas[t.clave] || 0
        const extra = racha >= VICTORIAS_PARA_RACHA ? `\n> 🔥 Racha de victorias: ${racha} (+${bonoVictorias(racha)}% extra)` : racha ? `\n> 🔥 Racha de victorias: ${racha}` : ''
        return `${t.emoji} *${nombreDe(t)}* ›› Nv ${nivel} (+${bonoOficioPct(n)}%) · ${fmt(n)} veces · ${progreso}${extra}`
      })

    await reply(
      card({
        emoji: '🔁',
        title: propio ? 'TUS OFICIOS' : `OFICIOS DE ${tag(objetivo)}`,
        story: `Cada ${REPS_POR_NIVEL} veces que repites un trabajo, subes su nivel y paga +${BONO_OFICIO_POR_NIVEL}% más (hasta Nv ${NIVEL_OFICIO_MAX}). Si ganas ${VICTORIAS_PARA_RACHA} veces seguidas el mismo trabajo, empieza una racha de victorias con ganancia extra.`,
        lines,
        tip: ['La racha de victorias solo sube con el comando individual (no con *.allw*).', 'Tu sueldo semanal y tus faltas están en *.sueldo*.']
      }),
      propio ? {} : { mentions: [objetivo] }
    )
  }
} satisfies Plugin
