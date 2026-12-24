import type { Plugin, Ctx } from '../../core/types.js'
import { getTarget } from '../../core/utils.js'
import * as Gacha from '../../core/GachaBase.js'
import { tarjeta, ESPECIES } from '../../core/PetsBase.js'
import * as R from '../../core/RachaBase.js'
import { getContext } from '../../core/utils.js'
import { groupCfg } from '../../core/database.js'

const category = 'Rachita'
const invitaciones = new Map<string, { de: string; para: string; nombre: string; vence: number }>() // id del mensaje de invitación

// Se acepta respondiendo al mensaje de invitación con "RachaAceptar" (no es un comando).
async function aceptar(ctx: Ctx) {
  const { sender, msg, body, reply, from, isGroup } = ctx
  if (body.toLowerCase().replace(/[^a-z]/g, '') !== 'rachaaceptar') return false
  if (isGroup && groupCfg(from).apagado) return false
  const id = getContext(msg).stanzaId
  const inv = id ? invitaciones.get(id) : undefined
  if (!inv || inv.vence < Date.now()) {
    await reply('Responde directamente al mensaje de invitación (dura 10 min) con *RachaAceptar*.')
    return true
  }
  if (inv.para !== sender) {
    await reply('Esa invitación es para otra persona 👀')
    return true
  }
  invitaciones.delete(id)
  if (await R.buscar(sender) || await R.buscar(inv.de)) {
    await reply('Alguno de los dos ya tiene rachita.')
    return true
  }
  const r = R.nueva(inv.de, sender, { [inv.de]: inv.nombre, [sender]: msg?.pushName || 'Alguien' })
  await R.guardar(r)
  await mostrar(ctx, r)
  return true
}
const SIN = '🥚 Todavía no tienes rachita. Invita a alguien con *.rinvitar @persona*'

/** Manda una página HTML al chat (embebida; si no se puede, con botón de link; si no, texto). */
async function enviarPagina({ sock, from, msg, reply }: Ctx, titulo: string, html: string, pestana: string, texto: string, boton: string): Promise<boolean> {
  try {
    if (await Gacha.enviarHtmlEmbebido({ sock, from, msg, titulo, html, pestana })) return true
    const url = Gacha.publicarHtml(html)
    if (url && typeof sock.sendMixedButtons === 'function') {
      await sock.sendMixedButtons(from, texto, [{ name: 'cta_url', params: { display_text: boton, url, merchant_url: url } }], { quoted: msg })
      return true
    }
  } catch (e) {
    console.log('[rachita] ' + e)
  }
  await reply(texto)
  return false
}

// La animación sale una vez y al terminar la misma página cambia a la rachita normal (no se queda en la animación).
const ANIMACIONES: Record<string, (r: R.Rachita, prueba: boolean) => { titulo: string; html: string; texto: string }> = {
  nacer: (r, prueba) => ({
    titulo: '🐣 ¡Está naciendo!',
    html: R.htmlNacimiento({ especie: r.especie, nombre: r.nombre, siguiente: R.htmlRachita(r), id: prueba ? undefined : r._id }),
    texto: `🐣 ¡*${r.nombre}* está naciendo!`
  })
}
/** Devuelve true si mandó la página (que termina mostrando la rachita normal). */
async function animar(ctx: Ctx, r: R.Rachita, id: string, prueba = false): Promise<boolean> {
  const a = ANIMACIONES[id]?.(r, prueba)
  return a ? enviarPagina(ctx, a.titulo, a.html, 'NACIMIENTO', a.texto, 'Ver nacimiento') : false
}

async function mostrar({ sock, from, msg, reply }: Ctx, r: R.Rachita) {
  R.avisar(r) // así la burbuja de la app recibe el dibujo aunque hoy ya la hayan cuidado
  const texto = tarjeta({
    emoji: '🔥', titulo: r.nombre.toUpperCase(),
    lineas: [`Racha: ${r.racha} · ${R.etapa(r.racha).nombre}`, `✨ ${r.mimitos} mimitos`,
      ...(r.record >= 3 ? [`Género: ${R.ACENTOS[r.genero || 'neutro'].emoji} ${R.ACENTOS[r.genero || 'neutro'].nombre}`] : []),
      ...r.miembros.map(m => `${r.nombres[m]}: ${(r.hoy.hechos[m] || []).map(k => R.CUIDADOS[k].emoji).join('') || 'falta hoy'}`)],
    tip: r.record >= 3 && !r.genero ? 'Cuídenla con .ralimentar .rbanar .rjugar .rmimar · Elijan su género con .rgenero' : 'Cuídenla con .ralimentar .rbanar .rjugar .rmimar'
  })
  try {
    const html = R.htmlRachita(r)
    if (await Gacha.enviarHtmlEmbebido({ sock, from, msg, titulo: '🔥 Rachita', html, pestana: 'RACHITA' })) return
    const url = Gacha.publicarHtml(html)
    if (url && typeof sock.sendMixedButtons === 'function') {
      return await sock.sendMixedButtons(from, texto, [{ name: 'cta_url', params: { display_text: 'Ver rachita', url, merchant_url: url } }], { quoted: msg })
    }
  } catch (e) {
    console.log('[rachita] ' + e)
  }
  return reply(texto)
}

const cuidado = (name: string, que: R.Cuidado): Plugin => ({
  name, category, description: `Cuidar la rachita (${R.CUIDADOS[que].emoji})`,
  async run(ctx) {
    const { sender, reply } = ctx
    await R.enCola(sender, async r => {
      if (!r) return reply(SIN)
      if (R.estado(r) !== 'viva') return reply('💤 Tu rachita está dormida. Mírala con *.rachita*')
      const { ok, subio, animacion } = R.cuidar(r, sender, que)
      if (!ok) return reply('✅ Ya hiciste ese cuidado hoy.')
      // quien la dispara la ve ya (en el chat, así la ve quien esté ahí); la otra persona la ve en su próximo .rachita
      if (animacion) R.animacionVista(r, sender, animacion)
      await R.guardar(r)
      await reply(`${R.CUIDADOS[que].emoji} *${r.nombre}* ${R.CUIDADOS[que].hecho}. +${R.PREMIO} mimitos${subio ? `\n🔥 ¡Racha de ${r.racha}!` : ''}`)
      if (animacion) await animar(ctx, r, animacion)
    })
  }
})

export default [
  {
    name: 'rachita', category, description: 'Ver su mascota de racha',
    before: aceptar,
    start: () => { R.crearIndices().catch(() => {}) },
    async run(ctx) {
      await R.enCola(ctx.sender, async r => {
        if (!r) return ctx.reply(SIN)
        const pendientes = [...(r.pendientes?.[ctx.sender] || [])]
        if (pendientes.length) {
          for (const id of pendientes) R.animacionVista(r, ctx.sender, id)
          await R.guardar(r)
          // la animación termina en la rachita normal; si no se pudo mandar, se muestra la tarjeta de siempre
          if (await animar(ctx, r, pendientes[pendientes.length - 1])) return
        }
        return mostrar(ctx, r)
      })
    }
  },
  {
    name: 'rinvitar', category, description: 'Invitar a alguien a una rachita', usage: '@usuario', group: true,
    async run({ sender, msg, args, reply }) {
      const otro = getTarget(msg, args)
      if (!otro || otro === sender) return reply('Menciona a la otra persona: *.rinvitar @persona*')
      if (await R.buscar(sender) || await R.buscar(otro)) return reply('Alguno de los dos ya tiene rachita. Usa *.rsalir* para dejarla.')
      const enviado = await reply(`💌 @${otro.split('@')[0]}, ¿quieres cuidar una rachita juntos? Responde a *este mensaje* con *RachaAceptar* (10 min).`, { mentions: [otro] })
      invitaciones.set(enviado.key.id, { de: sender, para: otro, nombre: msg?.pushName || 'Alguien', vence: Date.now() + 10 * 60_000 })
    }
  },
  cuidado('ralimentar', 'alimentar'),
  cuidado('rbanar', 'banar'),
  cuidado('rjugar', 'jugar'),
  cuidado('rmimar', 'rmimar'),
  {
    name: 'rtienda', category, description: 'Cosméticos de la rachita',
    async run({ sender, reply }) {
      const r = await R.buscar(sender)
      const linea = ([id, c]: [string, R.Cosmetico]) => {
        const suyo = r?.cosmeticos.includes(id)
        const precio = `${c.precio} mimitos${c.racha ? ` (racha ${c.racha})` : ''}`
        if (suyo) return `${c.emoji} *${id}* — ya es suyo`
        if (c.temporada && !R.enTemporada(c, sender)) return `🔒 *${id}* — fuera de temporada`
        return `${c.emoji} *${id}* — ${precio}${c.temporada ? ` · solo hasta el ${c.temporada.fin}` : ''}`
      }
      const todos = Object.entries(R.COSMETICOS)
      const aparte = (f: (c: R.Cosmetico) => boolean) => todos.filter(([, c]) => f(c)).map(linea)
      const lineas = [
        ...aparte(c => !c.temporada && c.espacio !== 'ambiente'),
        '', '🛋️ *Ambientes* (cambian todo el cuarto)', ...aparte(c => c.espacio === 'ambiente'),
        '', '🎄 *Temporada: Navidad*', ...aparte(c => !!c.temporada)
      ]
      await reply(tarjeta({ emoji: '🎀', titulo: 'TIENDA', lineas, tip: '.rcomprar nombre · .rponer nombre · .rponer quitar' }))
    }
  },
  {
    name: 'rcomprar', category, description: 'Comprar un cosmético', usage: '<nombre>',
    async run({ sender, args, reply }) {
      const id = (args[0] || '').toLowerCase()
      const c = Object.hasOwn(R.COSMETICOS, id) ? R.COSMETICOS[id] : null
      if (!c) return reply('Mira los nombres en *.rtienda*')
      await R.enCola(sender, async r => {
        if (!r) return reply(SIN)
        if (r.cosmeticos.includes(id)) return reply('Ya lo tienen.')
        if (!R.enTemporada(c, sender)) return reply(`🎄 Ese solo se vende en ${c.temporada!.nombre} (${c.temporada!.desde.split('-').reverse().join('/')} al ${c.temporada!.hasta.split('-').reverse().join('/')}). ¡Vuelve el próximo año!`)
        if (r.record < c.racha) return reply(`🔒 Se desbloquea con racha ${c.racha}.`)
        if (r.mimitos < c.precio) return reply(`Les faltan ${c.precio - r.mimitos} mimitos.`)
        r.mimitos -= c.precio
        r.cosmeticos.push(id)
        r.equipo[c.espacio] = id
        await R.guardar(r)
        await reply(`${c.emoji} ¡*${c.nombre}* comprado y puesto!`)
      })
    }
  },
  {
    name: 'rponer', category, description: 'Ponerle o quitarle cosméticos', usage: '<nombre | quitar>',
    async run({ sender, args, reply }) {
      const id = (args[0] || '').toLowerCase()
      await R.enCola(sender, async r => {
        if (!r) return reply(SIN)
        if (id === 'quitar') r.equipo = {}
        else if (r.cosmeticos.includes(id)) r.equipo[R.COSMETICOS[id].espacio] = id
        else return reply('No tienen ese cosmético.')
        await R.guardar(r)
        await reply('🎀 Listo. Mírala con *.rachita*')
      })
    }
  },
  {
    name: 'rgenero', category, description: 'Elegir el género de la rachita (después de que nace)', usage: '<hombre | mujer | neutro>',
    async run({ sender, args, reply }) {
      const op = (args[0] || '').toLowerCase().normalize('NFD').replace(/[^a-z]/g, '')
      const g: R.Genero | null = ['hombre', 'nino', 'chico', 'macho', 'masculino', 'rojo'].includes(op) ? 'hombre'
        : ['mujer', 'nina', 'chica', 'hembra', 'femenino', 'rosa'].includes(op) ? 'mujer'
        : ['neutro', 'celeste', 'ninguno', 'quitar'].includes(op) ? 'neutro' : null
      await R.enCola(sender, async r => {
        if (!r) return reply(SIN)
        if (r.record < 3) return reply('🥚 Todavía no nace. Cuando llegue a racha 3 podrán elegir su género.')
        if (!g) return reply('Elijan: *.rgenero hombre* ❤️ · *.rgenero mujer* 🌸 · *.rgenero neutro* 🩵')
        r.genero = g
        await R.guardar(r)
        await reply(`${R.ACENTOS[g].emoji} *${r.nombre}* ahora es ${g === 'neutro' ? 'neutro (celestito)' : g === 'hombre' ? 'hombrecito (rojito)' : 'mujercita (rosita)'}. Mírala con *.rachita*`)
      })
    }
  },
  {
    name: 'rnacer', aliases: ['ranimacion'], category, description: 'Probar la animación de nacimiento (sin rachita)', usage: '[especie] [nombre]', owner: true,
    async run(ctx) {
      const pedida = (ctx.args[0] || '').toLowerCase()
      const especies = Object.keys(ESPECIES)
      const especie = especies.includes(pedida) ? pedida : especies[Math.floor(Math.random() * especies.length)]
      const nombre = (especies.includes(pedida) ? ctx.args.slice(1) : ctx.args).join(' ').slice(0, 16) || 'Mochi'
      const falsa = R.nueva('5210000000001@s.whatsapp.net', '5210000000002@s.whatsapp.net', { '5210000000001@s.whatsapp.net': 'Ana', '5210000000002@s.whatsapp.net': 'Luis' })
      Object.assign(falsa, { especie, nombre, racha: 3, record: 3, mimitos: 30 })
      await animar(ctx, falsa, 'nacer', true)
    }
  },
  {
    name: 'rrevivir', category, description: 'Revivir la rachita',
    async run({ sender, reply }) {
      await R.enCola(sender, async r => {
        if (!r) return reply(SIN)
        const vida = R.estado(r)
        if (vida === 'viva') return reply('Tu rachita está viva 💗')
        if (vida === 'muerta') return reply('Ya pasó el plazo. Usa *.rsalir* y empiecen otra.')
        if (r.mimitos < R.PRECIO_REVIVIR) return reply(`Necesitan ${R.PRECIO_REVIVIR} mimitos y tienen ${r.mimitos}.`)
        R.revivir(r)
        await R.guardar(r)
        await reply(`✨ *${r.nombre}* despertó. ¡Cuídenla hoy los dos!`)
      })
    }
  },
  {
    name: 'rnombre', category, description: 'Cambiarle el nombre', usage: '<nombre>',
    async run({ sender, text, reply }) {
      const nombre = text.trim().slice(0, 16)
      if (!nombre) return reply('Escribe el nombre: *.rnombre Mochi*')
      await R.enCola(sender, async r => {
        if (!r) return reply(SIN)
        r.nombre = nombre
        await R.guardar(r)
        await reply(`💗 Ahora se llama *${nombre}*`)
      })
    }
  },
  {
    name: 'rpregunta', category, description: 'La pregunta del día para los dos',
    async run({ sender, reply }) {
      const r = await R.buscar(sender)
      if (!r) return reply(SIN)
      await reply(`💭 *Pregunta del día*\n${R.preguntaDe(r.hoy.dia)}\n\nContesten los dos con *.rresponder tu respuesta*`)
    }
  },
  {
    name: 'rresponder', category, description: 'Contestar la pregunta del día', usage: '<respuesta>',
    async run({ sender, text, reply }) {
      const texto = text.trim().slice(0, 200)
      if (!texto) return reply('Escribe tu respuesta: *.rresponder ...*')
      await R.enCola(sender, async r => {
        if (!r) return reply(SIN)
        if (r.pregunta?.dia !== r.hoy.dia) r.pregunta = { dia: r.hoy.dia, respuestas: {} }
        const resp = r.pregunta.respuestas
        if (resp[sender]) return reply('Ya respondiste hoy.')
        resp[sender] = texto
        r.mimitos += 15
        await R.guardar(r)
        if (!r.miembros.every(m => resp[m])) return reply('✅ Guardada. +15 mimitos. Falta la otra persona.')
        await reply(`💞 *${R.preguntaDe(r.hoy.dia)}*\n\n${r.miembros.map(m => `*${r.nombres[m]}:* ${resp[m]}`).join('\n')}`)
      })
    }
  },
  {
    name: 'rnota', category, description: 'Dejar una notita en la rachita', usage: '<mensaje>',
    async run({ sender, text, reply }) {
      const texto = text.trim().slice(0, 120)
      if (!texto) return reply('Escribe la notita: *.rnota te quiero*')
      await R.enCola(sender, async r => {
        if (!r) return reply(SIN)
        r.nota = { de: sender, texto }
        await R.guardar(r)
        await reply('💌 Notita pegada. Se ve en *.rachita*')
      })
    }
  },
  {
    name: 'rlogros', category, description: 'Hitos de su racha',
    async run({ sender, reply }) {
      const r = await R.buscar(sender)
      if (!r) return reply(SIN)
      await reply(tarjeta({ emoji: '🏅', titulo: 'LOGROS', lineas: R.LOGROS.map(([d, n]) => `${r.record >= d ? '✅' : '🔒'} ${n} (${d})`) }))
    }
  },
  {
    name: 'rtop', category, description: 'Las rachitas más largas',
    async run({ reply }) {
      const lista = await R.mejores()
      if (!lista.length) return reply('Todavía nadie tiene récord.')
      await reply(tarjeta({ emoji: '🏆', titulo: 'TOP RACHITAS', lineas: lista.map((r, i) => `${i + 1}. *${r.nombre}* — ${r.record} días (${r.miembros.map(m => r.nombres[m]).join(' y ')})`) }))
    }
  },
  {
    name: 'rsalir', category, description: 'Borrar su rachita', usage: 'confirmar',
    async run({ sender, args, reply }) {
      await R.enCola(sender, async r => {
        if (!r) return reply(SIN)
        if (args[0] !== 'confirmar') return reply('⚠️ Se borra para los dos, con sus cosméticos. Escribe *.rsalir confirmar*')
        await R.borrar(r)
        await reply('👋 Rachita borrada.')
      })
    }
  }
] satisfies Plugin[]
