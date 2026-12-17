// GachaExtra: comandos extra del gacha de waifus (portados de MaxiProyec).
// Contiene: waifutop, buscarpj, cimage, ginfo, ticket, darticket, regalar, regalartodo y confirmarregalo.
// Usa las funciones internas que GachaBase.ts exporta; los comandos están en src/gacha/gacha.ts.
import { fmt, formatTime, getTarget } from './utils.js'
import {
  gachaListo, CAT, encabezado, arroba, personajes, propiedad, duenos, COL, cooldowns, NIVEL_INICIAL,
  filasPersonajes, filasDe, propietarios, leTiene, contarColeccion, personajePorId, agregarPropiedad,
  olvidarNivel, marcar, reclamar, ticketsDe, itemTicket, sumarItem, enviarPersonaje, prepararImagen
} from './GachaBase.js'
import type { Ctx } from './types.js'

const CATEGORIA = 'waifu'
const MEDALLAS = ['🥇', '🥈', '🥉']

// ═════════ .waifutop ═════════
function topColeccionistas(CATEGORIA: string, limite = 10) {
  const filas: { usuario: string; cantidad: number; primero: number }[] = []
  for (const [usuario, m] of propiedad) {
    let n = 0
    let primero = Infinity
    for (const [charId, prop] of m) {
      if (personajes.get(charId)?.categoria !== CATEGORIA) continue
      n++
      if (prop.obtenido < primero) primero = prop.obtenido
    }
    if (n) filas.push({ usuario, cantidad: n, primero })
  }
  return filas.sort((a, b) => b.cantidad - a.cantidad || a.primero - b.primero).slice(0, limite)
}

export async function mostrarTop({ reply, usedPrefix: p }: Ctx, CATEGORIA = 'waifu') {
  await gachaListo()
  const cat = CAT[CATEGORIA]
  const top = topColeccionistas(CATEGORIA, 10)
  if (!top.length) return reply({ text: `⚠️ Todavía no hay usuarios con ${cat.unidades} en el bot.` })
  const filas = top.map((u, i) => `${MEDALLAS[i] || `*${i + 1}*`} ${arroba(u.usuario)} ››\n> ${fmt(u.cantidad)} ${u.cantidad === 1 ? cat.unidad : cat.unidades} en el bot.`)
  return reply({
    text: [
      encabezado('🏆', 'RANKING GLOBAL'),
      '',
      `> Las personas con más ${cat.unidades} en todo el bot.`,
      '',
      ...filas,
      '',
      `> Usa *${p}${cat.coleccionCmd}* para ver tu propia colección.`
    ].join('\n'),
    mentions: top.map(u => u.usuario)
  })
}

// ═════════ Búsqueda por nombre (.buscarpj y .cimage) ═════════
const sinAcentos = (s: unknown) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
const palabras = (s: unknown) => sinAcentos(s).replace(/_\([^)]*\)/g, ' ').split(/[^a-z0-9]+/).filter(Boolean)

function distancia(a: string, b: string) {
  const fila = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let previo = fila[0]
    fila[0] = i
    for (let j = 1; j <= b.length; j++) {
      const guardado = fila[j]
      fila[j] = Math.min(fila[j] + 1, fila[j - 1] + 1, previo + (a[i - 1] === b[j - 1] ? 0 : 1))
      previo = guardado
    }
  }
  return fila[b.length]
}

function puntajeDe(consulta: string, nombre: string) {
  const q = palabras(consulta)
  const n = palabras(nombre)
  if (!q.length || !n.length) return Infinity
  const qTexto = q.join('')
  const nTexto = n.join('')
  if (qTexto === nTexto) return 0
  if ([...q].sort().join('') === [...n].sort().join('')) return 0.5
  const cubre = (w: string) => n.some(x => x === w || (w.length >= 3 && x.startsWith(w)))
  if (q.every(cubre)) return 1 + Math.max(0, n.length - q.length) * 0.01
  if (qTexto.length >= 3 && nTexto.includes(qTexto)) return 1.5
  const aproxima = (w: string) => {
    const tolerancia = Math.floor(w.length / 4)
    if (!tolerancia) return false
    return n.some(x => Math.abs(x.length - w.length) <= tolerancia && distancia(x, w) <= tolerancia)
  }
  if (q.every(w => cubre(w) || aproxima(w))) return 2
  return Infinity
}

function buscarWaifus(consulta: string, limite = 5, CATEGORIA = 'waifu') {
  const encontrados: { p: ReturnType<typeof filasPersonajes>[number]; s: number }[] = []
  for (const p of filasPersonajes(CATEGORIA)) {
    const s = Math.min(puntajeDe(consulta, p.nombre), puntajeDe(consulta, p.clave))
    if (s !== Infinity) encontrados.push({ p, s })
  }
  encontrados.sort((a, b) => a.s - b.s || (b.p.meta?.votos || 0) - (a.p.meta?.votos || 0) || b.p.valor - a.p.valor || a.p.id - b.p.id)
  return encontrados.slice(0, limite)
}

const galeriaDe = (p: { img: string; meta?: any }): string[] =>
  [...new Set([p.img, ...(p.meta?.galeria || []), ...(p.meta?.alt || [])].filter(Boolean))]

export async function buscarPj({ reply, args, usedPrefix: p }: Ctx, CATEGORIA = 'waifu') {
  await gachaListo()
  const consulta = args.join(' ').trim()
  if (palabras(consulta).join('').length < 2) {
    return reply({ text: `⚙️ Uso: *${p}buscarpj <nombre>*\nEjemplo: ${p}buscarpj Rem` })
  }
  const encontrados = buscarWaifus(consulta, 6, CATEGORIA)
  if (!encontrados.length) return reply({ text: `🔎 No encontré ${CATEGORIA === 'waifu' ? 'ninguna waifu' : 'ningún personaje'} parecid${CATEGORIA === 'waifu' ? 'a' : 'o'} a *${consulta}*.` })

  const cat = CAT[CATEGORIA]
  const { p: mejor } = encontrados[0]
  const duenosDe = propietarios(mejor.id)
  await enviarPersonaje({
    reply,
    personaje: mejor,
    titulo: `${cat.titulo} - ${CATEGORIA === 'waifu' ? 'ENCONTRADA' : 'ENCONTRADO'}`,
    lineasExtra: [
      `🆔 *ID* ›› #${mejor.id}`,
      duenosDe.length ? `👤 *Dueño* ›› ${arroba(duenosDe[0])}` : '👤 *Dueño* ›› Libre',
      `👥 *Dueños* ›› ${duenosDe.length}`
    ],
    mentions: duenosDe.slice(0, 1)
  })

  const otras = encontrados.slice(1)
  if (otras.length) {
    const lista = otras.map(({ p: x }) => `• ${x.nombre} (#${x.id}) ›› ${x.serie || 'Desconocida'}`).join('\n')
    await reply({ text: `🔎 *Otras coincidencias:*\n${lista}\n\n> Escribe el nombre completo para ver la ficha de otra.` })
  }
}

export async function cimage({ reply, args, usedPrefix: p }: Ctx, CATEGORIA = 'waifu') {
  await gachaListo()
  const fichas = [...args]
  let numero: number | null = null
  if (fichas.length > 1 && /^\d{1,3}$/.test(fichas[fichas.length - 1])) numero = parseInt(fichas.pop()!, 10)
  const consulta = fichas.join(' ')
  if (palabras(consulta).join('').length < 2) {
    return reply({
      text: [
        `⚙️ Uso: *${p}cimage <nombre de la waifu>*`,
        '',
        '> Muestra una foto de la waifu con su nombre, género y serie. Cada vez que lo uses puede salir una foto distinta.',
        `> Para ver una foto en concreto agrega su número: *${p}cimage <nombre> <número>*.`,
        '',
        `Ejemplo: ${p}cimage Rem`
      ].join('\n')
    })
  }

  const encontrados = buscarWaifus(consulta, 5, CATEGORIA)
  if (!encontrados.length) return reply({ text: `🔎 No encontré ninguna waifu parecida a *${consulta}*.` })

  const { p: w, s } = encontrados[0]
  const galeria = galeriaDe(w)
  const azar = () => galeria[Math.floor(Math.random() * galeria.length)]
  const indice = numero && numero <= galeria.length ? numero - 1 : Math.floor(Math.random() * galeria.length)
  const url = galeria[indice]
  const respaldo = [w.img, azar(), azar()].filter(u => u && u !== url)

  const lineas = [
    `❀ Nombre » *${w.nombre}*`,
    `⚥ Género » *${w.genero || 'Desconocido'}*`,
    `❖ Serie » *${w.serie || 'Desconocida'}*`,
    `✦ Valor » *${fmt(w.valor)}*`,
    `❒ Foto » *${indice + 1}/${galeria.length}*`
  ]
  if (numero && numero > galeria.length) lineas.push(`> Esta waifu solo tiene ${galeria.length} ${galeria.length === 1 ? 'foto' : 'fotos'}, así que te muestro una al azar.`)
  const parecidas = encontrados.slice(1).filter(x => x.s <= s + 0.5 && x.p.id !== w.id)
  if (parecidas.length) lineas.push('', `> También coinciden: ${parecidas.map(x => `${x.p.nombre} (${x.p.serie || 'Desconocida'})`).join(', ')}.`)
  const caption = lineas.join('\n')

  let imagen: Buffer
  try {
    imagen = await prepararImagen([url, ...respaldo])
  } catch {
    return reply({ text: `${caption}\n\n> 🖼️ La imagen no está disponible en este momento. Inténtalo de nuevo.` })
  }
  return reply({ image: imagen, caption })
}

// ═════════ .ginfo (cooldown de .rw y tickets) ═════════
export async function ginfo({ reply, msg, args, sender, usedPrefix: p }: Ctx, CATEGORIA = 'waifu') {
  await gachaListo()
  const objetivo = getTarget(msg, args) || sender
  const cat = CAT[CATEGORIA]
  const restante = Math.max(0, (cooldowns.get(`roll:${CATEGORIA}:${objetivo}`) || 0) - Date.now())
  const tickets = ticketsDe(objetivo, CATEGORIA)
  const lineas = [
    encabezado('⏳', 'Info del Gacha'),
    '',
    `> Estado de ${arroba(objetivo)}.`,
    '',
    `${cat.emoji} ${cat.titulo} » *${p}${cat.rollCmd}*`,
    restante > 0 ? `> *En cooldown, ${formatTime(restante)}.*` : '> *Puedes usarlo*',
    `> 🎟️ ${tickets} ${tickets === 1 ? 'ticket' : 'tickets'}`,
    `> 🎴 ${fmt(contarColeccion(objetivo, CATEGORIA).n)} ${cat.unidades}`
  ]
  return reply({ text: lineas.join('\n'), mentions: [objetivo] })
}

// ═════════ .ticket / .darticket ═════════
export async function usarTicket(ctx: Ctx, CATEGORIA = 'waifu') {
  await gachaListo()
  const { sender, args, reply, usedPrefix: p } = ctx
  const cat = CAT[CATEGORIA]
  const tickets = ticketsDe(sender, CATEGORIA)
  const token = args[0] || ''

  if (!/^#?\d+$/.test(token)) {
    return reply({
      text: [
        encabezado('🎟️', `TICKETS - ${cat.titulo}`),
        '',
        `> Un ticket te permite obtener ${cat.indef} eligiendo su ID. Se consiguen al azar, con una probabilidad baja, cada vez que usas *${p}${cat.rollCmd}*.`,
        '',
        `🎟️ *Tus tickets* ›› ${tickets}`,
        '',
        `> Uso *${p}${cat.ticketCmd} <ID>*`,
        `> Busca el ID con *${p}${CATEGORIA === 'waifu' ? 'buscarpj' : 'buscarsuper'} <nombre>*.`
      ].join('\n')
    })
  }

  const charId = parseInt(token.replace('#', ''), 10)
  if (tickets < 1) return reply({ text: `❌ No tienes tickets de ${cat.plural}. Se consiguen al azar usando *${p}${cat.rollCmd}*.` })
  const personaje = personajePorId(charId)
  if (!personaje || personaje.categoria !== CATEGORIA) return reply({ text: `❌ No existe ${cat.indef} con el ID #${charId}.` })
  if (leTiene(sender, charId)) return reply({ text: `📦 Ya tienes a *${personaje.nombre}*. El ticket no se gastó.` })

  const r = reclamar(sender, personaje, NIVEL_INICIAL)
  if (r === 'ocupado') {
    const dueno = propietarios(charId)[0]
    return reply({
      text: `🔒 *${personaje.nombre}* ya pertenece a ${arroba(dueno)}. Los tickets de ${cat.plural} solo sirven con personajes que no tengan dueño. El ticket no se gastó.`,
      mentions: [dueno]
    })
  }
  if (r === 'repetido') return reply({ text: `📦 Ya tienes a *${personaje.nombre}*. El ticket no se gastó.` })

  sumarItem(sender, itemTicket(CATEGORIA), -1)
  const restantes = ticketsDe(sender, CATEGORIA)
  return enviarPersonaje({
    reply,
    personaje: { ...personaje, nivelInicial: NIVEL_INICIAL },
    titulo: 'TICKET USADO',
    lineasExtra: [
      `> ${arroba(sender)} usó un ticket y obtuvo a *${personaje.nombre}*.`,
      `> Te quedan ${restantes} ${restantes === 1 ? 'ticket' : 'tickets'} de ${cat.plural}.`
    ],
    mentions: [sender]
  })
}

const MAX_TICKETS_POR_ENTREGA = 1000

export async function darTicket({ reply, msg, args, usedPrefix: p }: Ctx, CATEGORIA = 'waifu') {
  await gachaListo()
  const cat = CAT[CATEGORIA]
  const cantidad = parseInt(args.find(a => /^\d{1,4}$/.test(a)) || '', 10)
  const destino = getTarget(msg, args)

  if (!cantidad || cantidad < 1 || !destino) {
    return reply({
      text: [
        encabezado('🎟️', 'ENTREGAR TICKETS'),
        '',
        `✱ *Uso* ›› ${p}${CATEGORIA === 'waifu' ? 'darticket' : 'darticketsc'} <cantidad> @usuario`,
        `✿ *Ejemplo* ›› ${p}${CATEGORIA === 'waifu' ? 'darticket' : 'darticketsc'} 1 @usuario`,
        '',
        '> También puedes responder al mensaje de la persona en lugar de mencionarla.'
      ].join('\n')
    })
  }
  if (cantidad > MAX_TICKETS_POR_ENTREGA) return reply({ text: `❌ Solo se pueden entregar hasta ${MAX_TICKETS_POR_ENTREGA} tickets por comando.` })

  sumarItem(destino, itemTicket(CATEGORIA), cantidad)
  return reply({
    text: [
      encabezado('🎟️', 'TICKETS ENTREGADOS'),
      '',
      `> Se entregaron *${cantidad}* ${cantidad === 1 ? 'ticket' : 'tickets'} de ${cat.plural} a ${arroba(destino)}.`,
      `🎟️ *Total de esa persona* ›› ${ticketsDe(destino, CATEGORIA)}`
    ].join('\n'),
    mentions: [destino]
  })
}

// ═════════ .regalar / .regalartodo / .confirmarregalo ═════════
function quitarPropiedad(usuario: string, charId: number) {
  const mio = propiedad.get(usuario)
  mio?.delete(charId)
  if (mio && !mio.size) propiedad.delete(usuario)
  const d = duenos.get(charId)
  d?.delete(usuario)
  if (d && !d.size) duenos.delete(charId)
  marcar(COL.propiedad, `${usuario}|${charId}`)
  olvidarNivel(usuario, charId)
}

/** Mueve un personaje (con su nivel y estrellas) de una persona a otra. */
function transferir(de: string, a: string, charId: number): { estado: 'ok' | 'no_tiene' | 'ya_lo_tiene'; nivel?: number } {
  const fila = propiedad.get(de)?.get(charId)
  if (!fila) return { estado: 'no_tiene' }
  if (leTiene(a, charId)) return { estado: 'ya_lo_tiene' }
  const { nivel, estrellas } = fila
  quitarPropiedad(de, charId)
  agregarPropiedad({ usuario: a, char_id: charId, obtenido: Math.floor(Date.now() / 1000), nivel, estrellas: estrellas || 0 })
  return { estado: 'ok', nivel }
}

export async function regalar({ reply, sender, msg, args, usedPrefix: p }: Ctx) {
  await gachaListo()
  const idTexto = args.find(a => /^#?\d+$/.test(a) && a.replace('#', '').length < 8)
  const destino = getTarget(msg, args)

  if (!idTexto || !destino) {
    return reply({
      text: [
        encabezado('🎁', 'REGALAR WAIFU'),
        '',
        '> Regala una de tus waifus a otro usuario. La waifu conserva su nivel.',
        '',
        `✱ *Uso* ›› ${p}regalar <ID> @usuario`,
        `✿ *Ejemplo* ›› ${p}regalar 25 @usuario`,
        '',
        '> En lugar de mencionar, también puedes responder al mensaje de la persona.',
        `> Para regalar toda tu colección usa *${p}regalartodo @usuario*.`
      ].join('\n')
    })
  }

  const charId = parseInt(idTexto.replace('#', ''), 10)
  const personaje = personajePorId(charId)
  if (destino === sender) return reply({ text: '❌ No puedes regalarte una waifu a ti mismo.' })
  if (!personaje || personaje.categoria !== CATEGORIA) return reply({ text: `❌ No existe una waifu con el ID #${charId}.` })
  if (!leTiene(sender, charId)) return reply({ text: `❌ No tienes a *${personaje.nombre}* (#${charId}) en tu colección.` })

  const r = transferir(sender, destino, charId)
  if (r.estado === 'ya_lo_tiene') return reply({ text: `📦 ${arroba(destino)} ya tiene a *${personaje.nombre}*. No se regaló nada.`, mentions: [destino] })

  return reply({
    text: [
      encabezado('🎁', 'REGALO ENTREGADO'),
      '',
      `> ${arroba(sender)} le regaló una waifu a ${arroba(destino)}.`,
      '',
      `🆔 *ID* :: #${personaje.id}`,
      `✍🏻 *Nombre* ›› ${personaje.nombre}`,
      `✨ *Rareza* ›› ${personaje.rareza}`,
      `📊 *Nivel* ›› ${r.nivel}`
    ].join('\n'),
    mentions: [sender, destino]
  })
}

const CONFIRMACION_MS = 60 * 1000
const regalosPendientes = new Map<string, { destino: string; vence: number }>()

export async function regalarTodo({ reply, from, sender, msg, args, usedPrefix: p }: Ctx) {
  await gachaListo()
  const cat = CAT[CATEGORIA]
  const destino = getTarget(msg, args)
  if (!destino) {
    return reply({
      text: [
        encabezado('🎁', 'REGALAR COLECCIÓN'),
        '',
        '> Regala todas tus waifus a otro usuario. Antes de entregarlas se te pedirá una confirmación.',
        '',
        `✱ *Uso* ›› ${p}regalartodo @usuario`,
        '',
        '> Las waifus que esa persona ya tenga se quedan contigo.'
      ].join('\n')
    })
  }
  if (destino === sender) return reply({ text: '❌ No puedes regalarte tu propia colección.' })

  const { n } = contarColeccion(sender, CATEGORIA)
  if (!n) return reply({ text: `❌ No tienes ${cat.unidades} para regalar.` })

  regalosPendientes.set(`${from}:${sender}`, { destino, vence: Date.now() + CONFIRMACION_MS })
  return reply({
    text: [
      encabezado('⚠️', 'CONFIRMAR REGALO'),
      '',
      `> Vas a regalar *toda* tu colección de ${cat.unidades} a ${arroba(destino)}.`,
      '',
      `🎴 *Waifus* ›› ${fmt(n)}`,
      '',
      '> Esta acción no se puede deshacer.',
      `> Para continuar escribe *${p}confirmarregalo* en los próximos 60 segundos. Si no lo haces, no se entregará nada.`
    ].join('\n'),
    mentions: [destino]
  })
}

export async function confirmarRegalo({ reply, from, sender, usedPrefix: p }: Ctx) {
  await gachaListo()
  const cat = CAT[CATEGORIA]
  const clave = `${from}:${sender}`
  const plan = regalosPendientes.get(clave)
  regalosPendientes.delete(clave)
  if (!plan || plan.vence < Date.now()) return reply({ text: `❌ No tienes ningún regalo pendiente (o ya venció). Usa *${p}regalartodo @usuario* otra vez.` })

  let transferidas = 0
  let omitidas = 0
  let valor = 0
  for (const { p: w } of filasDe(sender, CATEGORIA)) {
    const r = transferir(sender, plan.destino, w.id)
    if (r.estado === 'ok') { transferidas++; valor += w.valor } else omitidas++
  }
  return reply({
    text: [
      encabezado('🎁', 'COLECCIÓN ENTREGADA'),
      '',
      `> ${arroba(sender)} regaló su colección de ${cat.unidades} a ${arroba(plan.destino)}.`,
      '',
      `🎴 *Entregadas* ›› ${fmt(transferidas)} ${transferidas === 1 ? cat.unidad : cat.unidades}`,
      `💎 *Valor entregado* ›› ${fmt(valor)}`,
      ...(omitidas ? [`📦 *Ya las tenía* ›› ${fmt(omitidas)} (se quedaron contigo)`] : [])
    ].join('\n'),
    mentions: [sender, plan.destino]
  })
                                                                                 }
