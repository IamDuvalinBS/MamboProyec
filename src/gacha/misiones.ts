// Misiones diarias del gacha (waifu y Supercell). El avance se guarda en el inventario del gacha.
import { gachaListo, CAT, encabezado, arroba, itemTicket, sumarItem, ganchos, cantidadItem, darFragmentos, darSellos, NOMBRE_SELLOS } from '../../core/GachaBase.js'
import { log, errMsg } from '../../core/logger.js'
import { money, formatTime, pick } from '../../core/utils.js'
import type { Ctx, Plugin } from '../../core/types.js'

const ZONA = process.env.GACHA_ZONA || 'America/Mexico_City'
const CATEGORIAS = ['waifu', 'supercell']
const SELLOS_BONO = 3

const TIPOS: Record<string, { texto: (n: number) => string; rango: [number, number]; dinero: number; fragmentos: number; sellos: number }> = {
  tirada: { texto: n => `Haz ${n} tiradas en el gacha`, rango: [3, 6], dinero: 2500, fragmentos: 0, sellos: 1 },
  reclamar: { texto: n => `Reclama ${n} ${n === 1 ? 'personaje' : 'personajes'}`, rango: [1, 3], dinero: 4000, fragmentos: 1, sellos: 1 },
  mejorar: { texto: n => `Sube ${n} niveles a tus personajes`, rango: [3, 8], dinero: 1500, fragmentos: 0, sellos: 1 },
  tienda: { texto: n => `Compra ${n} ${n === 1 ? 'artículo' : 'artículos'} en las tiendas del gacha`, rango: [2, 4], dinero: 2000, fragmentos: 0, sellos: 1 },
  variedad: { texto: () => 'Haz tiradas en waifus y en Supercell', rango: [2, 2], dinero: 3000, fragmentos: 1, sellos: 2 }
}

const fecha = () => new Intl.DateTimeFormat('en-CA', { timeZone: ZONA }).format(new Date())

function hastaMedianoche() {
  const [h, m, s] = new Intl.DateTimeFormat('en-GB', { timeZone: ZONA, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
    .format(new Date()).split(':').map(Number)
  return 86_400_000 - (((h % 24) * 60 + m) * 60 + s) * 1000
}

const fijar = (user: string, item: string, valor: number) => {
  const delta = valor - cantidadItem(user, item)
  if (delta) sumarItem(user, item, delta)
}

function reiniciarSiEsOtroDia(user: string) {
  const dia = Number(fecha().replace(/-/g, ''))
  if (cantidadItem(user, 'mis:dia') === dia) return
  for (const t of Object.keys(TIPOS)) { fijar(user, `mis:a:${t}`, 0); fijar(user, `mis:c:${t}`, 0) }
  for (const c of CATEGORIAS) fijar(user, `mis:v:${c}`, 0)
  fijar(user, 'mis:bono', 0)
  fijar(user, 'mis:dia', dia)
}

// Las tres misiones salen del usuario y la fecha: son las mismas aunque el bot se reinicie.
function asignadas(user: string) {
  let h = 2166136261
  for (const c of `${user}:${fecha()}`) h = Math.imul(h ^ c.codePointAt(0)!, 16777619) >>> 0
  const azar = () => {
    h = (h + 0x6d2b79f5) >>> 0
    let t = Math.imul(h ^ (h >>> 15), h | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const tipos = Object.keys(TIPOS)
  for (let i = tipos.length - 1; i > 0; i--) {
    const j = Math.floor(azar() * (i + 1))
    ;[tipos[i], tipos[j]] = [tipos[j], tipos[i]]
  }
  return tipos.slice(0, 3).map(tipo => {
    const t = TIPOS[tipo]
    const meta = t.rango[0] + Math.floor(azar() * (t.rango[1] - t.rango[0] + 1))
    return { tipo, meta, texto: t.texto(meta), dinero: t.dinero * meta, fragmentos: t.fragmentos, sellos: t.sellos }
  })
}

const avanceDe = (user: string, tipo: string) =>
  tipo === 'variedad' ? CATEGORIAS.filter(c => cantidadItem(user, `mis:v:${c}`)).length : cantidadItem(user, `mis:a:${tipo}`)

function misionesDe(user: string) {
  reiniciarSiEsOtroDia(user)
  return asignadas(user).map(m => {
    const avance = Math.min(m.meta, avanceDe(user, m.tipo))
    return { ...m, avance, completa: avance >= m.meta, cobrada: cantidadItem(user, `mis:c:${m.tipo}`) > 0 }
  })
}

ganchos.actividad = async ({ reply, sender, eventos }) => {
  try {
    const antes = misionesDe(sender)
    for (const e of eventos) {
      sumarItem(sender, `mis:a:${e.tipo}`, e.cantidad ?? 1)
      if (e.tipo === 'tirada' && CATEGORIAS.includes(e.categoria)) fijar(sender, `mis:v:${e.categoria}`, 1)
    }
    const nuevas = misionesDe(sender).filter((m, i) => m.completa && !antes[i].completa)
    if (!nuevas.length) return
    await reply({
      text: [
        encabezado('📋', 'MISIÓN COMPLETADA'), '',
        ...nuevas.map(m => `> ${arroba(sender)} completó: *${m.texto}*.`),
        '> Puedes cobrar tu recompensa con *.misiones cobrar*.'
      ].join('\n'),
      mentions: [sender]
    })
  } catch (err) {
    log.warn('Misiones del gacha:', errMsg(err))
  }
}

async function misiones({ sender, args, reply, account, save, usedPrefix: p }: Ctx) {
  await gachaListo()
  const lista = misionesDe(sender)

  if (/^(cobrar|reclamar|claim)$/i.test(args[0] || '')) {
    const listas = lista.filter(m => m.completa && !m.cobrada)
    if (!listas.length) return reply({ text: `❌ No tienes misiones completadas por cobrar. Revisa tu avance con *${p}misiones*.` })

    let dinero = 0, fragmentos = 0, sellos = 0
    for (const m of listas) {
      fijar(sender, `mis:c:${m.tipo}`, 1)
      dinero += m.dinero
      fragmentos += m.fragmentos
      sellos += m.sellos
    }
    let ticket = ''
    if (misionesDe(sender).every(m => m.cobrada) && !cantidadItem(sender, 'mis:bono')) {
      fijar(sender, 'mis:bono', 1)
      ticket = pick(CATEGORIAS)
      sumarItem(sender, itemTicket(ticket), 1)
      sellos += SELLOS_BONO
    }
    account.wallet += dinero
    save()
    if (fragmentos) darFragmentos(sender, fragmentos)
    sellos = darSellos(sender, sellos).agregados

    return reply({
      text: [
        encabezado('🎁', 'RECOMPENSA COBRADA'), '',
        `> ${arroba(sender)} cobró ${listas.length} ${listas.length === 1 ? 'misión' : 'misiones'}.`, '',
        `💴 *Dinero* ›› +${money(dinero)}`,
        ...(fragmentos ? [`🧩 *Fragmentos de ascensión* ›› +${fragmentos}`] : []),
        ...(sellos ? [`📜 *${NOMBRE_SELLOS}* ›› +${sellos}`] : []),
        ...(ticket ? ['', `🎟️ *Bono por las 3 misiones* ›› +1 ticket de ${CAT[ticket].plural}.`] : [])
      ].join('\n'),
      mentions: [sender]
    })
  }

  return reply({
    text: [
      encabezado('📋', 'MISIONES DIARIAS'), '',
      `> Se renuevan en *${formatTime(hastaMedianoche())}*. Si cobras las tres recibes un ticket de bono.`, '',
      ...lista.flatMap((m, i) => [
        `${i + 1}. *${m.texto}*`,
        `> ${m.cobrada ? '✅ Cobrada' : m.completa ? '🎁 Lista para cobrar' : '⏳ En curso'} ›› ${m.avance}/${m.meta}`,
        `> Recompensa: ${money(m.dinero)} + ${m.sellos} ${m.sellos === 1 ? 'sello' : 'sellos'}${m.fragmentos ? ` + ${m.fragmentos} fragmento` : ''}`
      ]), '',
      `> Para cobrar usa *${p}misiones cobrar*.`
    ].join('\n')
  })
}

export default {
  name: 'misiones', aliases: ['misionesgacha', 'quests'], category: 'gacha', description: 'Misiones diarias del gacha', usage: '[cobrar]', run: misiones
} satisfies Plugin
