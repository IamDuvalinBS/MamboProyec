import { card } from '../../core/style.js'
import { fmt, money, pick, rand } from '../../core/utils.js'
import { saveAccount } from '../../core/database.js'
import type { Plugin } from '../../core/types.js'
import { failChance } from '../economia/daily.js'
import { crearTrabajo } from '../economia/oficios.js'
import { crearTienda, estadoTrabajo, fila, gastar, plural, sec, menuTrabajo, tiene, type Articulo, type EstadoBase } from './tiendas.js'

// ═════════ .pesca — cañas, carnada, zonas, bote, pez jefe, mercado y acuario ═════════
// Los peces YA NO se venden al instante: se guardan y los vendes con .venderpeces cuando el mercado esté alto (.mercadopeces).
// Con un bote llegas al mar profundo y la fosa (peces que no existen arriba). Con carnada de jefe intentas un pez gigante
// (casi siempre escapa). Completar una categoría del acuario paga un bono.

const CLAVE = 'pesca'
const CATEGORIA = 'Pesca'

type Rareza = 'comun' | 'poco' | 'raro' | 'epico' | 'legendario' | 'jefe'
interface Stock { n: number; valor: number }
interface EstadoPesca extends EstadoBase {
  pescas: number
  capturas: Record<string, number>
  mejor: { id: string; valor: number } | null
  roturas: number
  stock: Record<string, Stock>
  acuario: Record<string, boolean> // categorías ya cobradas
  jefes: number
  escapados: number
}
const inicial = () => ({ pescas: 0, capturas: {} as Record<string, number>, mejor: null, roturas: 0, stock: {} as Record<string, Stock>, acuario: {} as Record<string, boolean>, jefes: 0, escapados: 0 })
async function cargar(jid: string) {
  const e = await estadoTrabajo<EstadoPesca>(jid, CLAVE, inicial)
  e.stock ||= {}; e.acuario ||= {}; e.jefes ??= 0; e.escapados ??= 0 // cuentas de la versión anterior
  return e
}

// ───────────── Zonas ─────────────
interface Zona { id: string; nombre: string; emoji: string; desde: number; mult: number; bote?: boolean }
const ZONAS: Zona[] = [
  { id: 'rio', nombre: 'Río', emoji: '🏞️', desde: 0, mult: 1 },
  { id: 'lago', nombre: 'Lago', emoji: '🛶', desde: 10, mult: 1.4 },
  { id: 'mar', nombre: 'Mar abierto', emoji: '🌊', desde: 30, mult: 2 },
  { id: 'abismo', nombre: 'Mar profundo', emoji: '🌌', desde: 70, mult: 3, bote: true },
  { id: 'fosa', nombre: 'Fosa abisal', emoji: '🕳️', desde: 120, mult: 4.5, bote: true }
]
const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
const disponible = (e: EstadoPesca, z: Zona) => e.pescas >= z.desde && (!z.bote || tiene(e, 'bote'))
const mejorZona = (e: EstadoPesca) => ZONAS.filter(z => disponible(e, z)).pop()!
const buscarZona = (t: string) => ZONAS.find(z => z.id === sinTildes(t) || sinTildes(z.nombre).includes(sinTildes(t)))
const bloqueo = (e: EstadoPesca, z: Zona) =>
  e.pescas < z.desde ? `🔒 *${z.nombre}* se desbloquea a las ${z.desde} pescas (llevas ${e.pescas}).` : z.bote && !tiene(e, 'bote') ? `🚤 Para ir a *${z.nombre}* necesitas un *bote* (mira *.tiendapesca*).` : null

// ───────────── Peces ─────────────
const RAREZAS: Record<Rareza, { nombre: string; uno: string; emoji: string; peso: number; bono: number }> = {
  comun: { nombre: 'Comunes', uno: 'Común', emoji: '⚪', peso: 60, bono: 500 },
  poco: { nombre: 'Poco comunes', uno: 'Poco común', emoji: '🟢', peso: 25, bono: 1200 },
  raro: { nombre: 'Raros', uno: 'Raro', emoji: '🔵', peso: 10, bono: 4000 },
  epico: { nombre: 'Épicos', uno: 'Épico', emoji: '🟣', peso: 4, bono: 10000 },
  legendario: { nombre: 'Legendarios', uno: 'Legendario', emoji: '🟡', peso: 1, bono: 25000 },
  jefe: { nombre: 'Jefes', uno: 'Jefe', emoji: '👑', peso: 0, bono: 80000 }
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
  { id: 'pezlinterna', nombre: 'Pez linterna', emoji: '🔦', rareza: 'raro', min: 700, max: 1100, z: 4 },
  { id: 'pezespada', nombre: 'Pez espada', emoji: '🗡️', rareza: 'epico', min: 1200, max: 2000, z: 2 },
  { id: 'tiburon', nombre: 'Tiburón martillo', emoji: '🦈', rareza: 'epico', min: 1600, max: 2600, z: 3 },
  { id: 'celacanto', nombre: 'Celacanto', emoji: '🦕', rareza: 'epico', min: 1600, max: 2400, z: 4 },
  { id: 'pezvibora', nombre: 'Pez víbora', emoji: '🐍', rareza: 'epico', min: 1800, max: 2800, z: 4 },
  { id: 'pezdorado', nombre: 'Pez dorado de Duva', emoji: '🐉', rareza: 'legendario', min: 3000, max: 6000, z: 1 },
  { id: 'kraken', nombre: 'Cría de kraken', emoji: '🦑', rareza: 'legendario', min: 5000, max: 9000, z: 3 },
  { id: 'pezremo', nombre: 'Pez remo gigante', emoji: '🎏', rareza: 'legendario', min: 6000, max: 10000, z: 4 },
  // Jefes: solo con carnada de jefe (uno por zona)
  { id: 'siluro', nombre: 'Siluro gigante', emoji: '🐋', rareza: 'jefe', min: 6000, max: 9000, z: 0 },
  { id: 'lucio', nombre: 'Lucio monstruo', emoji: '🐊', rareza: 'jefe', min: 9000, max: 14000, z: 1 },
  { id: 'atun', nombre: 'Atún rey', emoji: '🐳', rareza: 'jefe', min: 15000, max: 22000, z: 2 },
  { id: 'leviatan', nombre: 'Leviatán', emoji: '🐙', rareza: 'jefe', min: 25000, max: 40000, z: 3 },
  { id: 'megalodon', nombre: 'Megalodón', emoji: '🦈', rareza: 'jefe', min: 50000, max: 80000, z: 4 }
]
const PEZ = Object.fromEntries(PECES.map(p => [p.id, p]))
const buscarPez = (t: string) => {
  const q = sinTildes(t)
  return q ? PECES.find(p => p.id === q || sinTildes(p.nombre) === q) || PECES.find(p => sinTildes(p.nombre).includes(q) || p.id.includes(q)) || null : null
}

// ───────────── Mercado: el precio de cada pez cambia cada hora (x0.70 a x1.30) ─────────────
function mercado(id: string): number {
  let h = 7
  for (const c of `${id}:${Math.floor(Date.now() / 3_600_000)}`) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return 0.7 + (h % 61) / 100
}
const flecha = (m: number) => (m >= 1.15 ? '📈' : m <= 0.85 ? '📉' : '➖')

// ───────────── Tienda ─────────────
const ARTICULOS: Articulo[] = [
  { id: 'cana1', nombre: 'Caña de madera', emoji: '🎣', precio: 400, tipo: 'durable', usos: 25, seccion: 'Cañas', alias: ['caña', 'cana', 'caña de madera'], desc: 'La básica. Dura 25 pescas.' },
  { id: 'cana2', nombre: 'Caña de fibra', emoji: '🎣', precio: 2500, tipo: 'durable', usos: 40, seccion: 'Cañas', alias: ['fibra'], desc: 'Más peces raros, menos roturas y mejor contra jefes. Dura 40 pescas.' },
  { id: 'cana3', nombre: 'Caña profesional', emoji: '🎣', precio: 9000, tipo: 'durable', usos: 60, seccion: 'Cañas', alias: ['pro', 'profesional'], desc: 'La mejor caña. Dura 60 pescas.' },
  { id: 'gusanos', nombre: 'Gusanos', emoji: '🪱', precio: 30, tipo: 'consumible', seccion: 'Carnada', alias: ['gusano'], desc: 'Carnada básica (1 por pesca).' },
  { id: 'carnadapro', nombre: 'Carnada premium', emoji: '🦐', precio: 150, tipo: 'consumible', seccion: 'Carnada', alias: ['premium', 'camaron', 'camarón'], desc: 'Mucha más suerte con peces raros (reemplaza a los gusanos).' },
  { id: 'carnadajefe', nombre: 'Carne para jefes', emoji: '🥩', precio: 1500, tipo: 'consumible', seccion: 'Carnada', alias: ['carne', 'carnada de jefe', 'carnada jefe'], requisito: e => (e.pescas >= 25 ? null : 'se desbloquea a las 25 pescas'), desc: 'Atrae al pez jefe de la zona (*.pesca jefe*). Casi siempre escapa: solo ~10-25% de capturarlo.' },
  { id: 'sonar', nombre: 'Sonar portátil', emoji: '📡', precio: 6000, tipo: 'permanente', seccion: 'Equipo', desc: '+10% de valor y más suerte de rareza.' },
  { id: 'hielera', nombre: 'Hielera', emoji: '🧊', precio: 3000, tipo: 'permanente', seccion: 'Equipo', desc: 'El pescado llega fresco: +15% de valor.' },
  { id: 'chaleco', nombre: 'Chaleco de pescador', emoji: '🦺', precio: 2500, tipo: 'permanente', seccion: 'Equipo', desc: '-40% de probabilidad de que se rompa la línea.' },
  { id: 'bote', nombre: 'Bote de pesca', emoji: '🚤', precio: 12000, tipo: 'permanente', seccion: 'Equipo', alias: ['barco', 'lancha'], requisito: e => (e.pescas >= 30 ? null : 'se desbloquea a las 30 pescas'), desc: 'Navega al *Mar profundo* y la *Fosa abisal*: peces raros, difíciles e imposibles de encontrar arriba.' }
]

const mejorCana = (e: EstadoPesca) => (['cana3', 'cana2', 'cana1'] as const).find(id => tiene(e, id)) || null
const CALIDAD_CANA: Record<string, number> = { cana1: 0, cana2: 0.5, cana3: 1 }
const esJefe = (a: string) => sinTildes(a) === 'jefe'

/** Si completaste una categoría del acuario por primera vez, cobras su bono. */
function revisarAcuario(e: EstadoPesca, cuenta: { wallet: number }, lineas: string[]) {
  for (const cat of Object.keys(RAREZAS) as Rareza[]) {
    if (e.acuario[cat] || !PECES.filter(p => p.rareza === cat).every(p => e.capturas[p.id])) continue
    e.acuario[cat] = true
    cuenta.wallet += RAREZAS[cat].bono
    lineas.push(`🏅 *Acuario completo* ›› ${RAREZAS[cat].emoji} ${RAREZAS[cat].nombre}: +${money(RAREZAS[cat].bono)}`)
  }
}

function guardar(e: EstadoPesca, pez: Pez, valor: number) {
  const s = (e.stock[pez.id] ||= { n: 0, valor: 0 })
  s.n++; s.valor += valor
  e.capturas[pez.id] = (e.capturas[pez.id] || 0) + 1
  if (!e.mejor || valor > e.mejor.valor) e.mejor = { id: pez.id, valor }
}

const pesca = crearTrabajo({
  clave: CLAVE,
  name: 'pesca',
  aliases: ['pescar', 'fish'],
  usage: '[zona] [jefe]',
  description: 'Pesca y guarda peces para venderlos en el mercado (cada 30 minutos)',
  categoria: CATEGORIA,
  emoji: '🎣',
  tituloExito: 'BUENA PESCA',
  tituloFallo: 'SE ROMPIÓ LA LÍNEA',
  emojiFallo: '💥',
  cooldownMs: 30 * 60 * 1000,
  exitos: [{ texto: 'Pescaste algo.', min: 1, max: 1 }],
  async validar({ sender, args }) {
    const e = await cargar(sender)
    const jefe = args.some(esJefe)
    if (!mejorCana(e)) return '🎣 No tienes caña. Compra una en *.tiendapesca* (la de madera cuesta poco).'
    if (jefe) {
      if (!tiene(e, 'carnadajefe')) return '🥩 Para el pez jefe necesitas *carne para jefes* (se desbloquea a las 25 pescas en *.tiendapesca*).'
    } else if (!tiene(e, 'gusanos') && !tiene(e, 'carnadapro')) return '🪱 Te quedaste sin carnada. Compra en *.tiendapesca*.'
    const zArg = args.find(a => !esJefe(a))
    if (zArg) {
      const z = buscarZona(zArg)
      if (!z) return '⚠️ No conozco esa zona. Usa *.zonaspesca*.'
      return bloqueo(e, z)
    }
    return null
  },
  async motor({ sender, cuenta, args }) {
    const e = await cargar(sender)
    const jefe = args.some(esJefe)
    const zArg = args.find(a => !esJefe(a))
    const z = (zArg && buscarZona(zArg)) || mejorZona(e)
    const zi = ZONAS.indexOf(z)
    const cana = mejorCana(e)!
    gastar(e, cana)
    e.pescas++
    const lineas = [`${z.emoji} *Zona* ›› ${z.nombre}${tiene(e, 'bote') && z.bote ? ' (en bote 🚤)' : ''}`]

    // ───── Pez jefe: casi siempre escapa ─────
    if (jefe) {
      gastar(e, 'carnadajefe')
      e.inv[cana] = Math.max(0, (e.inv[cana] || 0) - 2) // pelear con un gigante desgasta la caña
      if (!e.inv[cana]) delete e.inv[cana]
      const boss = PECES.find(p => p.rareza === 'jefe' && p.z === zi)!
      const p = Math.min(0.25, 0.1 + CALIDAD_CANA[cana] * 0.08 + (tiene(e, 'sonar') ? 0.03 : 0) + (tiene(e, 'bote') ? 0.03 : 0))
      lineas.push(`🥩 *Carne para jefes* ›› quedan ${e.inv.carnadajefe || 0}`, `🎣 *Caña* ›› ${e.inv[cana] || 0} usos restantes`, `🎯 *Probabilidad de captura* ›› ${Math.round(p * 100)}%`)
      if (Math.random() >= p) {
        e.escapados++
        saveAccount(sender)
        return { exito: false, monto: 0, pago: '🥩 *Perdida* ›› la carne y el anzuelo (sin pérdida de dinero)', relato: `${boss.emoji} *${boss.nombre}* mordió la carne, tiró con furia… y se llevó el anzuelo. Se escapó.`, lineas, titulo: 'EL JEFE ESCAPÓ', emoji: boss.emoji, tip: 'Mejor caña, sonar y bote suben la probabilidad.' }
      }
      e.jefes++
      const valor = Math.round(rand(boss.min, boss.max) * (1 + (tiene(e, 'hielera') ? 0.15 : 0)))
      guardar(e, boss, valor)
      revisarAcuario(e, cuenta, lineas)
      saveAccount(sender)
      return { exito: true, monto: 0, xp: Math.max(1, Math.round(valor / 10)), victoria: true, pago: `${boss.emoji} *${boss.nombre}* guardado (≈ ${money(valor)})`, relato: `¡Lo lograste! Después de una pelea épica sacaste a ${boss.emoji} *${boss.nombre}*. Nadie en el muelle lo podía creer.`, lineas, titulo: '¡PEZ JEFE CAPTURADO!', emoji: boss.emoji, tip: 'Véndelo con *.venderpeces* cuando el mercado esté alto.' }
    }

    const premium = tiene(e, 'carnadapro')
    gastar(e, premium ? 'carnadapro' : 'gusanos')
    lineas.push(`🎣 *Caña* ›› ${e.inv[cana] || 0} usos restantes`)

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
      return { exito: true, victoria: false, monto: 0, xp: 1, pago: '🗑️ Basura (sin valor)', relato: pick(['Pescaste una bota vieja. Alguien la extrañará.', 'Sacaste una lata oxidada del fondo. El planeta te lo agradece.', 'Una bolsa de plástico se enredó en el anzuelo. Al menos la reciclaste.']), lineas, titulo: 'SOLO BASURA', emoji: '🥾' }
    }

    // Rareza: sube con la zona, la carnada, la caña, el sonar y el bote
    const suerte = 1 + zi * 0.5 + (premium ? 1 : 0) + CALIDAD_CANA[cana] * 0.8 + (tiene(e, 'sonar') ? 0.4 : 0)
    const pesos = (Object.keys(RAREZAS) as Rareza[]).filter(r => r !== 'jefe').map(r => ({ r, w: RAREZAS[r].peso * (r === 'comun' ? 1 : suerte) }))
    let tiro = Math.random() * pesos.reduce((s, x) => s + x.w, 0)
    const rareza = (pesos.find(x => (tiro -= x.w) < 0) || pesos[0]).r
    let candidatos = PECES.filter(p => p.rareza === rareza && p.z <= zi)
    if (zi === 4) candidatos = candidatos.filter(p => p.z === 4) // en la fosa solo salen sus peces exclusivos
    const pez = pick(candidatos.length ? candidatos : PECES.filter(p => p.rareza === 'comun'))

    let bono = 0
    if (tiene(e, 'hielera')) bono += 15
    if (tiene(e, 'sonar')) bono += 10
    const valor = Math.round(rand(pez.min, pez.max) * z.mult * (1 + bono / 100))
    guardar(e, pez, valor)
    const r = RAREZAS[pez.rareza]
    lineas.push(`${r.emoji} *Rareza* ›› ${r.uno}`)
    if (bono) lineas.push(`🧊 *Equipo* ›› +${bono}% de valor`)
    revisarAcuario(e, cuenta, lineas)
    const prox = ZONAS.find(x => x.desde > e.pescas)
    if (prox) lineas.push(`🌊 *Progreso* ›› ${fmt(e.pescas)} pescas (${prox.nombre} a las ${prox.desde}${prox.bote ? ' + bote' : ''})`)
    saveAccount(sender)
    const raro = pez.rareza === 'legendario' ? '¡PEZ LEGENDARIO!' : pez.rareza === 'epico' ? '¡CAPTURA ÉPICA!' : 'BUENA PESCA'
    return {
      exito: true, monto: 0, xp: Math.max(1, Math.round(valor / 10)), victoria: pez.rareza !== 'comun',
      pago: `${pez.emoji} *${pez.nombre}* guardado (≈ ${money(valor)})`,
      relato: `Sacaste ${pez.emoji} *${pez.nombre}*. Quedó en tu hielera esperando buen precio.`,
      lineas, titulo: raro, emoji: pez.emoji, tip: 'Mira los precios con *.mercadopeces* y véndelos con *.venderpeces*.'
    }
  }
})

const [tienda, comprar, mochila] = crearTienda({
  clave: CLAVE,
  categoria: CATEGORIA,
  emoji: '🎣',
  tituloTienda: 'TIENDA DE PESCA',
  relatoTienda: 'Cañas que se desgastan, carnada que se acaba, un bote para ir al fondo y carne para tentar a los jefes.',
  tituloMochila: 'TU EQUIPO DE PESCA',
  articulos: ARTICULOS,
  nombres: {
    tienda: ['tiendapesca', 'tiendapescador'],
    comprar: ['comprarpesca'],
    mochila: ['mochilapesca', 'equipopesca']
  },
  inicial,
  detalles: (e: EstadoPesca) => {
    const z = mejorZona(e)
    const guardados = Object.values(e.stock || {}).reduce((s, x) => s + x.n, 0)
    const valor = Object.entries(e.stock || {}).reduce((s, [id, x]) => s + x.valor * mercado(id), 0)
    const cats = (Object.keys(RAREZAS) as Rareza[]).filter(c => e.acuario?.[c]).length
    return [
      fila(z.emoji, 'Zona actual', z.nombre),
      fila('🎣', 'Pescas', fmt(e.pescas), `💥 ${plural(e.roturas, 'rotura', 'roturas')} · 👑 ${plural(e.jefes || 0, 'jefe', 'jefes')} (escaparon ${e.escapados || 0})`),
      fila('🧊', 'Peces guardados', guardados, `≈ ${money(Math.round(valor))} al precio de ahora`),
      fila('🏅', 'Acuario', `${cats}/${Object.keys(RAREZAS).length}`, 'categorías completas'),
      ...(e.mejor ? [fila('🏆', 'Mejor captura', PEZ[e.mejor.id]?.nombre || '', money(e.mejor.valor))] : [])
    ]
  }
})

// ───────────── Mercado y ventas ─────────────
const mercadoCmd = {
  name: 'mercadopeces',
  aliases: ['mercadopesca', 'preciospeces'],
  category: CATEGORIA,
  description: 'Precios del mercado de peces ahora (cambian cada hora) y lo que tienes guardado',
  async run({ sender, reply }) {
    const e = await cargar(sender)
    const filas = Object.entries(e.stock).filter(([, s]) => s.n > 0)
    const lineas = (filas.length ? filas : PECES.filter(p => p.rareza !== 'jefe').slice(0, 6).map(p => [p.id, { n: 0, valor: 0 }] as [string, Stock])).map(([id, s]) => {
      const p = PEZ[id], m = mercado(id)
      return s.n ? fila(p.emoji, `${p.nombre} x${s.n}`, `${flecha(m)} x${m.toFixed(2)}`, `ahora ${money(Math.round(s.valor * m))}`) : fila(p.emoji, p.nombre, `${flecha(m)} x${m.toFixed(2)}`)
    })
    const total = filas.reduce((t, [id, s]) => t + s.valor * mercado(id), 0)
    await reply(card({
      emoji: '📊', title: 'MERCADO DE PECES',
      story: 'Los compradores pagan entre un 70% y un 130% del valor de tu pez, y el precio cambia cada hora.',
      lines: [sec('🧊', 'TU PESCA'), '', ...lineas, ...(filas.length ? ['', fila('💰', 'Total ahora', money(Math.round(total)))] : [])],
      tip: filas.length ? ['Véndelo con *.venderpeces todo*', 'o *.venderpeces <pez> [cantidad]*', '📈 = buen momento'] : 'Aún no tienes peces guardados: pesca con *.pesca*'
    }))
  }
} satisfies Plugin

const vender = {
  name: 'venderpeces',
  aliases: ['venderpez', 'venderpesca'],
  usage: 'todo | <pez> [cantidad]',
  category: CATEGORIA,
  description: 'Vende tus peces guardados al precio del mercado de ahora',
  async run({ sender, args, account, reply }) {
    const e = await cargar(sender)
    const guardados = Object.entries(e.stock).filter(([, s]) => s.n > 0)
    if (!guardados.length) return reply('🧊 No tienes peces guardados. Pesca con *.pesca*.')
    if (!args.length) return reply('⚠️ Usa *.venderpeces todo* o *.venderpeces <pez> [cantidad]*. Mira precios con *.mercadopeces*.')
    const partes = [...args]
    let cantidad = Infinity
    if (partes.length > 1 && /^\d+$/.test(partes[partes.length - 1])) cantidad = Math.max(1, Number(partes.pop()))
    let objetivo: [string, Stock][]
    if (['todo', 'todos', 'all'].includes(sinTildes(partes[0]))) { objetivo = guardados; cantidad = Infinity }
    else {
      const pez = buscarPez(partes.join(' '))
      if (!pez || !e.stock[pez.id]?.n) return reply('⚠️ No tienes ese pez guardado. Mira lo que tienes con *.mercadopeces*.')
      objetivo = [[pez.id, e.stock[pez.id]]]
    }
    let total = 0
    const lineas: string[] = []
    for (const [id, s] of objetivo) {
      const k = Math.min(s.n, cantidad)
      const unidad = s.valor / s.n
      const m = mercado(id)
      const cobro = Math.round(unidad * k * m)
      s.n -= k; s.valor -= unidad * k
      if (s.n <= 0) delete e.stock[id]
      total += cobro
      lineas.push(fila(PEZ[id].emoji, `${PEZ[id].nombre} x${k}`, `+${money(cobro)}`, `${flecha(m)} mercado x${m.toFixed(2)}`))
    }
    account.wallet += total
    saveAccount(sender)
    await reply(card({
      emoji: '💰', title: 'PECES VENDIDOS', story: 'Los compradores del muelle se pelearon por tu pescado.',
      lines: [...lineas, '', fila('🪙', 'Total', `+${money(total)}`), fila('⛁', 'Cartera', money(account.wallet))],
      tip: ['Los precios cambian cada hora', 'Guarda los peces y vende cuando 📈']
    }))
  }
} satisfies Plugin

// ───────────── Acuario y zonas ─────────────
const acuario = {
  name: 'acuario',
  aliases: ['registropesca', 'pecesacuario'],
  category: CATEGORIA,
  description: 'Tu colección de peces: completa una categoría y cobra un bono',
  async run({ sender, reply }) {
    const e = await cargar(sender)
    const lineas: string[] = []
    for (const cat of Object.keys(RAREZAS) as Rareza[]) {
      const lista = PECES.filter(p => p.rareza === cat)
      const tengo = lista.filter(p => e.capturas[p.id]).length
      lineas.push(fila(RAREZAS[cat].emoji, RAREZAS[cat].nombre, `${tengo}/${lista.length}`, `${e.acuario[cat] ? `✅ bono cobrado (${money(RAREZAS[cat].bono)})` : `bono ${money(RAREZAS[cat].bono)}`}\n> ${lista.map(p => (e.capturas[p.id] ? `${p.emoji} ${p.nombre} x${e.capturas[p.id]}` : '❔')).join(' · ')}`))
    }
    await reply(card({
      emoji: '🐠', title: 'TU ACUARIO',
      story: 'Captura al menos un pez de cada especie de una categoría y cobras su bono (una sola vez).',
      lines: [sec('🏅', 'COLECCIÓN'), '', ...lineas], tip: ['Los jefes salen con *.pesca jefe*', 'Los peces de la fosa solo con bote']
    }))
  }
} satisfies Plugin

const zonas = {
  name: 'zonaspesca',
  aliases: ['zonapesca'],
  category: CATEGORIA,
  description: 'Zonas de pesca y qué necesitas para entrar',
  async run({ sender, reply }) {
    const e = await cargar(sender)
    await reply(card({
      emoji: '🌊', title: 'ZONAS DE PESCA',
      story: 'Cada zona multiplica el precio de tus peces. Las más profundas necesitan un bote.',
      lines: [sec('🌊', 'ZONAS'), '', ...ZONAS.map(z => fila(z.emoji, z.nombre, disponible(e, z) ? '✅ abierta' : `🔒 ${z.desde} pescas${z.bote ? ' + bote 🚤' : ''}`, `valor x${z.mult} · id: *${z.id}*`))],
      tip: ['Elige con *.pesca <zona>*', 'Jefe de la zona: *.pesca <zona> jefe*']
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
    historia: 'Pesca, guarda tus peces y véndelos cuando el mercado esté alto. Con un bote llegas al fondo; con carne para jefes tientas a los gigantes. Entra en *.allw*, *.oficios* y tu *.sueldo*.',
    comandos: [
      ['.pesca [zona] [jefe]', 'Lanza la caña (cada 30 minutos). Con "jefe" tientas al pez gigante'],
      ['.mercadopeces', 'Precios de hoy y lo que tienes guardado'],
      ['.venderpeces todo | <pez> [cantidad]', 'Vende tus peces al precio del mercado'],
      ['.acuario', 'Tu colección y bonos por categoría completa'],
      ['.zonaspesca', 'Zonas y requisitos (el bote abre el fondo)'],
      ['.tiendapesca', 'Cañas, carnada, carne para jefes, bote y equipo'],
      ['.comprarpesca <artículo> [cantidad]', 'Compra en la tienda'],
      ['.mochilapesca', 'Tu equipo, zona y mejor captura']
    ],
    tips: ['Sin caña o sin carnada no puedes pescar.', 'El pez jefe casi siempre escapa: la carne se pierde, pero el premio es enorme.']
  }))
} satisfies Plugin

export default [pesca, menu, mercadoCmd, vender, acuario, zonas, tienda, comprar, mochila] satisfies Plugin[]
