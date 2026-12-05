// Gacha de waifus en UN solo archivo (sin tocar core). Comandos: rw, c, harem, waifushop, waifucomprar, waifudar.
// Usa las MISMAS colecciones de Mongo de Maxi, así que nada se migra:
//   gacha_personajes (catálogo) · gacha_propiedad (quién tiene qué, nivel) · gacha_inventario (pity, regalos)
import { col } from '../../core/database.js'
import { log, errMsg } from '../../core/logger.js'
import { getContext, getTarget, formatTime, fmt, money } from '../../core/utils.js'
import type { Ctx, Plugin } from '../../core/types.js'

// ═════════ Reglas ═════════
const COOLDOWN_MS = 20 * 60_000 // entre tiradas
const EXCLUSIVO_MS = 45_000 // solo quien tiró puede reclamar
const VIGENCIA_MS = 90_000 // luego ya no se puede reclamar
const PITY_MAX = 25 // tiradas hasta la garantía
const PITY_RANGO = 5 // rareza mínima de la garantía (Épica)
const NIVEL_MAX = 50
const POR_PAGINA = 15
const REGALOS = [
  { nombre: 'Chocolate', emoji: '🍫', precio: 1200, niveles: 1 },
  { nombre: 'Peluche', emoji: '🧸', precio: 4000, niveles: 4 },
  { nombre: 'Ramo de Flores', emoji: '💐', precio: 11000, niveles: 8 },
  { nombre: 'Anillo de Joya', emoji: '💍', precio: 32000, niveles: 15 }
]
const RANGO: Record<string, number> = { 'Común': 1, 'Poco común': 2, 'Rara': 3, 'Súper rara': 4, 'Épica': 5, 'Mítica': 6, 'Legendaria': 7, 'Ultra legendaria': 8 }
const rango = (r: string) => RANGO[r] || 1

interface Personaje { id: number; nombre: string; serie: string; rareza: string; valor: number; img: string; stats: any }
type Fila = { obtenido: number; nivel: number; estrellas: number }

// ═════════ Datos en memoria (se cargan una vez y se guardan en lote) ═════════
const personajes = new Map<number, Personaje>()
const propiedad = new Map<string, Map<number, Fila>>() // usuario -> personaje -> fila
const duenos = new Map<number, string>() // personaje -> usuario
const inventario = new Map<string, Map<string, number>>() // usuario -> ítem -> cantidad

let listo: Promise<void> | null = null
const gachaListo = () => (listo ??= cargar().catch(err => { listo = null; log.error('Gacha no cargó:', errMsg(err)); throw err }))

async function cargar() {
  const [pers, prop, inv] = await Promise.all([
    col('gacha_personajes').find({ categoria: 'waifu' }).toArray(),
    col('gacha_propiedad').find({}).toArray(),
    col('gacha_inventario').find({}).toArray()
  ])
  for (const d of pers as any[]) personajes.set(Number(d._id), { id: Number(d._id), nombre: d.nombre, serie: d.serie ?? '', rareza: d.rareza ?? 'Común', valor: Number(d.valor) || 0, img: d.img, stats: d.stats ?? null })
  for (const d of (prop as any[]).sort((a, b) => (a.obtenido || 0) - (b.obtenido || 0))) {
    const id = Number(d.char_id)
    if (!personajes.has(id)) continue
    if (!propiedad.has(d.usuario)) propiedad.set(d.usuario, new Map())
    propiedad.get(d.usuario)!.set(id, { obtenido: Number(d.obtenido) || 0, nivel: Math.max(0, Number(d.nivel) || 0), estrellas: Number(d.estrellas) || 0 })
    duenos.set(id, d.usuario)
  }
  for (const d of inv as any[]) {
    if (!inventario.has(d.usuario)) inventario.set(d.usuario, new Map())
    inventario.get(d.usuario)!.set(d.item, Number(d.cantidad) || 0)
  }
  log.ok(`Gacha cargado: ${personajes.size} personajes, ${propiedad.size} coleccionistas`)
}

const sucio = { propiedad: new Set<string>(), inventario: new Set<string>() }
let timer: ReturnType<typeof setTimeout> | null = null
function marcar(tipo: 'propiedad' | 'inventario', clave: string) {
  sucio[tipo].add(clave)
  timer ??= setTimeout(() => { timer = null; guardar().catch(() => {}) }, 500)
}

async function guardar() {
  if (timer) { clearTimeout(timer); timer = null }
  const lotes = { propiedad: [...sucio.propiedad], inventario: [...sucio.inventario] }
  sucio.propiedad.clear(); sucio.inventario.clear()
  try {
    for (const tipo of ['propiedad', 'inventario'] as const) {
      const ops = lotes[tipo].map(id => {
        const i = id.indexOf('|'), usuario = id.slice(0, i), resto = id.slice(i + 1)
        let doc: any = null
        if (tipo === 'propiedad') {
          const f = propiedad.get(usuario)?.get(Number(resto))
          if (f) doc = { _id: id, usuario, char_id: Number(resto), obtenido: f.obtenido, nivel: f.nivel, estrellas: f.estrellas }
        } else {
          const n = inventario.get(usuario)?.get(resto)
          if (n !== undefined) doc = { _id: id, usuario, item: resto, cantidad: n }
        }
        return doc ? { replaceOne: { filter: { _id: id }, replacement: doc, upsert: true } } : { deleteOne: { filter: { _id: id } } }
      })
      if (ops.length) await col(`gacha_${tipo}`).bulkWrite(ops as any, { ordered: false })
    }
  } catch (err) {
    log.error('Error guardando el gacha (reintento):', errMsg(err))
    lotes.propiedad.forEach(k => marcar('propiedad', k)); lotes.inventario.forEach(k => marcar('inventario', k))
  }
}
// Sin tocar core: se guarda también al apagar el proceso (Ctrl+C / SIGTERM)
for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => { guardar().finally(() => process.kill(process.pid, s)) })

const cantidad = (u: string, item: string) => inventario.get(u)?.get(item) || 0
function fijarItem(u: string, item: string, n: number) {
  if (!inventario.has(u)) inventario.set(u, new Map())
  inventario.get(u)!.set(item, n)
  marcar('inventario', `${u}|${item}`)
}
const sumarItem = (u: string, item: string, d: number) => fijarItem(u, item, cantidad(u, item) + d)

function aleatorio({ libres = true, minRango = 0, excluir = '' } = {}): Personaje | null {
  const lista = [...personajes.values()].filter(p => (!libres || !duenos.has(p.id)) && rango(p.rareza) >= minRango && !(excluir && propiedad.get(excluir)?.has(p.id)))
  return lista.length ? lista[Math.floor(Math.random() * lista.length)] : null
}

const coleccionDe = (u: string) => {
  const out: (Personaje & { nivel: number })[] = []
  for (const [id, f] of propiedad.get(u) || []) { const p = personajes.get(id); if (p) out.push({ ...p, nivel: f.nivel }) }
  return out.sort((a, b) => b.valor - a.valor || a.id - b.id)
}
const mejorDe = (u: string, id: number | null) => {
  const l = coleccionDe(u)
  return id ? l.find(p => p.id === id) || null : [...l].sort((a, b) => b.nivel - a.nivel)[0] || null
}

function reclamarPersonaje(u: string, p: { id: number }): 'ok' | 'repetido' | 'ocupado' {
  if (propiedad.get(u)?.has(p.id)) return 'repetido'
  if (duenos.has(p.id)) return 'ocupado'
  if (!propiedad.has(u)) propiedad.set(u, new Map())
  propiedad.get(u)!.set(p.id, { obtenido: Math.floor(Date.now() / 1000), nivel: 0, estrellas: 0 })
  duenos.set(p.id, u)
  marcar('propiedad', `${u}|${p.id}`)
  return 'ok'
}

// ═════════ Textos ═════════
const titulo = (emoji: string, t: string) => `⧼${emoji}⧽ \`\`\`##\`\`\` *${t}*`
const arroba = (jid: string) => `@${jid.split('@')[0]}`
const entero = (t?: string) => (/^#?\d+$/.test(t || '') ? parseInt(t!.replace('#', ''), 10) : null)
const niveles = (n: number) => `+${n} ${n === 1 ? 'nivel' : 'niveles'}`

function stats(p: Personaje, nivel: number) {
  const r = rango(p.rareza)
  const b = p.stats || { hp: 60 + r * 11, atk: 60 + r * 9, def: 55 + r * 8, spe: 60 + r * 7 }
  const f = 1 + (2.45 * Math.min(nivel, NIVEL_MAX)) / (NIVEL_MAX - 1)
  const c = (n: number) => Math.max(1, Math.round(n * f))
  return `❤️ ${c(b.hp)}  ⚔️ ${c(b.atk)}  🛡️ ${c(b.def)}  💨 ${c(b.spe)}`
}

// ═════════ .rw ═════════
const cooldowns = new Map<string, number>()
const pendientes = new Map<string, { from: string; p: Personaje; dueno: string; creado: number }>() // id del mensaje -> tirada

async function tirar({ from, sender, reply, usedPrefix: p }: Ctx) {
  await gachaListo()
  const hasta = cooldowns.get(sender) || 0
  if (hasta > Date.now()) return reply(`⏳ Debes esperar *${formatTime(hasta - Date.now())}* para volver a tirar.`)

  const pity = cantidad(sender, 'pity:waifu')
  const garantia = pity >= PITY_MAX - 1
  const w = (garantia && aleatorio({ minRango: PITY_RANGO, excluir: sender })) || aleatorio()
  if (!w) return reply('❌ Todavía no hay waifus en la base de datos.')

  cooldowns.set(sender, Date.now() + COOLDOWN_MS)
  const dueno = duenos.get(w.id)
  const nota = !dueno ? `Disponible para *${arroba(sender)}*. Solo tú puedes reclamarla con *${p}c* en *${EXCLUSIVO_MS / 1000}s*.`
    : dueno === sender ? 'Ya la tienes en tu colección.' : `Ya la reclamó *${arroba(dueno)}*.`
  const nuevoPity = rango(w.rareza) >= PITY_RANGO ? 0 : pity + 1
  const caption = [
    titulo('🌸', 'WAIFU'), '',
    ...(garantia ? ['> 🍀 *Garantía activada:* rareza Épica o superior.'] : []),
    `> ${nota}`, '',
    `🆔 *ID* ›› #${w.id}`, `✍🏻 *Nombre* ›› ${w.nombre}`, `🌐 *Serie* ›› ${w.serie || 'Desconocida'}`,
    `✨ *Rareza* ›› ${w.rareza}`, `💴 *Valor* ›› ${money(w.valor)}`, `> Garantía ›› *${nuevoPity}/${PITY_MAX}*`
  ].join('\n')
  const mentions = dueno && dueno !== sender ? [sender, dueno] : [sender]

  let enviado: any
  try { enviado = await reply({ image: { url: w.img }, caption, mentions }) }
  catch (err) {
    log.warn(`[gacha] sin imagen para "${w.nombre}": ${errMsg(err)}`)
    enviado = await reply({ text: `${caption}\n\n> 🖼️ La imagen no está disponible, pero se puede reclamar igual.`, mentions })
  }
  fijarItem(sender, 'pity:waifu', nuevoPity)
  if (!dueno && enviado?.key?.id) {
    pendientes.set(enviado.key.id, { from, p: w, dueno: sender, creado: Date.now() })
    setTimeout(() => pendientes.delete(enviado.key.id), VIGENCIA_MS + 1000).unref()
  }
}

// ═════════ .c ═════════
async function reclamar(ctx: Ctx) {
  await gachaListo()
  const { from, sender, msg, reply, account, usedPrefix: p } = ctx
  const ahora = Date.now()
  const candidatos = [...pendientes.entries()].filter(([, t]) => t.from === from && ahora - t.creado < VIGENCIA_MS)
  const libre = ([, t]: (typeof candidatos)[number]) => t.dueno === sender || ahora - t.creado >= EXCLUSIVO_MS
  const elegido = candidatos.find(([id]) => id === getContext(msg).stanzaId) || candidatos.filter(libre).pop()
  const bloqueo = (t: { dueno: string; creado: number }) =>
    reply({ text: `🔒 Es de la tirada de ${arroba(t.dueno)}. Se libera en *${Math.ceil((EXCLUSIVO_MS - (ahora - t.creado)) / 1000)}s*.`, mentions: [t.dueno] })
  if (!elegido) {
    const b = candidatos[0]
    return b ? bloqueo(b[1]) : reply(`❌ No hay ninguna waifu para reclamar (venció o ya la reclamaron). Genera una con *${p}rw*.`)
  }
  const [id, t] = elegido
  if (!libre(elegido)) return bloqueo(t)

  const r = reclamarPersonaje(sender, t.p)
  pendientes.delete(id)
  if (r === 'ocupado') return reply('💨 Otra persona la reclamó primero.')
  if (r === 'repetido') return reply(`📦 Ya tienes a *${t.p.nombre}* en tu colección.`)
  // Texto personalizable por usuario (account.gachaClaim.waifu): {user} {personaje} {tiempo}
  const base: string = account.gachaClaim?.waifu || '{user} reclamó a {personaje} para seguir con su colección de *Waifus* ✨'
  const texto = '#✿ ' + base.replace(/\{user\}/gi, arroba(sender)).replace(/\{(personaje|nombre)\}/gi, `*${t.p.nombre}*`).replace(/\{tiempo\}/gi, `*${((ahora - t.creado) / 1000).toFixed(1)} s*`)
  return reply({ text: texto, mentions: [sender] })
}

// ═════════ .harem ═════════
async function harem({ sender, msg, args, reply, usedPrefix: p }: Ctx) {
  await gachaListo()
  const de = getTarget(msg, args) || sender
  const lista = coleccionDe(de)
  if (!lista.length) return reply(`${titulo('🌸', 'TU HAREM')}\n\n> ${de === sender ? 'Todavía no tienes' : 'Esa persona no tiene'} waifus. Genera una con *${p}rw* y reclámala con *${p}c*.`)
  const paginas = Math.ceil(lista.length / POR_PAGINA)
  const pag = Math.min(Math.max(1, parseInt(args[0], 10) || 1), paginas)
  const filas = lista.slice((pag - 1) * POR_PAGINA, pag * POR_PAGINA).flatMap(c => [`✦ *${c.nombre}*`, `> · Nivel ${c.nivel} · ${c.rareza} · ID :: #${c.id}${c.serie ? ` · ${c.serie}` : ''}`])
  return reply({
    text: [
      titulo('🌸', de === sender ? 'TU HAREM' : `HAREM DE ${arroba(de).toUpperCase()}`), '',
      `⧼💖⧽ *Waifus* ›› ${fmt(lista.length)}`, `⧼💎⧽ *Valor total* ›› ${money(lista.reduce((a, c) => a + c.valor, 0))}`, '',
      ...filas, '',
      `> Página ${pag}/${paginas}${pag < paginas ? `. Usa *${p}harem ${pag + 1}* para la siguiente` : ''}.`,
      `> Para subirlas de nivel usa *${p}waifushop* y *${p}waifudar <número> <ID>*.`
    ].join('\n'),
    mentions: [de]
  })
}

// ═════════ Tienda de regalos ═════════
const regalos = (u: string, n: number) => cantidad(u, `waifu:comida:${n}`)

async function tienda({ sender, reply, account, usedPrefix: p }: Ctx) {
  await gachaListo()
  return reply([
    titulo('🎁', 'SHOP - REGALOS WAIFU'), '',
    ...REGALOS.flatMap((g, i) => [`${g.emoji} *${i + 1}. ${g.nombre}* ›› *${money(g.precio)}*`, `> 1 = ${niveles(g.niveles)}. Tienes ${regalos(sender, i + 1)}.`]),
    '', `⛁ *DINERO*:: ${money(account.wallet)}`, `✿ *Nivel Max.*:: ${NIVEL_MAX}`, '',
    `> Comprar: *${p}waifucomprar <número> [cantidad]*`, `> Usar: *${p}waifudar <número> [ID]*`
  ].join('\n'))
}

async function comprar({ sender, reply, account, save, args, usedPrefix: p }: Ctx) {
  await gachaListo()
  const n = entero(args[0]), cant = entero(args[1]) || 1
  const g = n ? REGALOS[n - 1] : null
  if (!n || !g) return reply(`❌ Indica un número de artículo válido. Mira la lista con *${p}waifushop*.`)
  const total = g.precio * cant
  if (account.wallet < total) return reply(`❌ Te faltan *${money(total - account.wallet)}* en mano. Usa *${p}retirar* para sacar del banco.`)
  account.wallet -= total
  sumarItem(sender, `waifu:comida:${n}`, cant)
  save()
  return reply([titulo('🎁', 'COMPRA REALIZADA'), '', `${g.emoji} *Compraste* ›› ${cant} × ${g.nombre}`, `> Pagaste ${money(total)}.`,
    `🎒 *Ahora tienes* ›› ${regalos(sender, n)}`, `⛁ *Dinero en mano* ›› ${money(account.wallet)}`].join('\n'))
}

async function dar({ sender, reply, args, usedPrefix: p }: Ctx) {
  await gachaListo()
  const n = entero(args[0]), id = entero(args[1]), cant = entero(args[2]) || 1
  const g = n ? REGALOS[n - 1] : null
  if (!n || !g) return reply(`${titulo('🎁', 'USAR REGALO')}\n\n✱ *Uso* ›› ${p}waifudar <número> [ID] [cantidad]\n✿ *Ejemplo* ›› ${p}waifudar 1 #25\n\n> Sin ID se usa la waifu de mayor nivel.`)
  const w = mejorDe(sender, id)
  if (!w) return reply(id ? `❌ No tienes una waifu con el ID #${id}.` : `❌ Todavía no tienes waifus. Consíguela con *${p}rw* y *${p}c*.`)
  if (w.nivel >= NIVEL_MAX) return reply(`🏆 *${w.nombre}* ya está en el nivel máximo (${NIVEL_MAX}).`)
  const tiene = regalos(sender, n)
  if (tiene < 1) return reply(`❌ No tienes ${g.nombre}. Cómpralo con *${p}waifucomprar ${n}*.`)
  const usados = Math.min(cant, tiene, Math.ceil((NIVEL_MAX - w.nivel) / g.niveles))
  const despues = Math.min(NIVEL_MAX, w.nivel + usados * g.niveles)
  sumarItem(sender, `waifu:comida:${n}`, -usados)
  const f = propiedad.get(sender)!.get(w.id)!
  f.nivel = despues
  marcar('propiedad', `${sender}|${w.id}`)
  return reply([titulo('🎁', 'WAIFU MEJORADA'), '', `✍🏻 *Nombre* ›› ${w.nombre} (#${w.id})`, `${g.emoji} *Usaste* ›› ${usados} × ${g.nombre}`,
    `📊 *Nivel* ›› ${w.nivel} → *${despues}* (${niveles(despues - w.nivel)})`, stats(w, despues), `🎒 *Te quedan* ›› ${tiene - usados}`].join('\n'))
}

export default [
  { name: 'rw', aliases: ['rollwaifu'], description: 'Genera una waifu al azar para reclamar con .c', run: tirar },
  { name: 'c', aliases: ['claim', 'reclamar'], description: 'Reclama la waifu generada con .rw', run: reclamar },
  { name: 'harem', aliases: ['miswaifus'], description: 'Muestra tu colección de waifus', usage: '[página] [@usuario]', run: harem },
  { name: 'waifushop', aliases: ['waifutienda'], description: 'Tienda de regalos para tus waifus', run: tienda },
  { name: 'waifucomprar', aliases: ['comprarregalo'], description: 'Compra regalos por su número', usage: '<número> [cantidad]', run: comprar },
  { name: 'waifudar', aliases: ['darregalo'], description: 'Da un regalo a una waifu para subirla de nivel', usage: '<número> [ID] [cantidad]', run: dar }
] satisfies Plugin[]
