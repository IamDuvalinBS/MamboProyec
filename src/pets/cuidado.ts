import type { Ctx, Plugin } from '../../core/types.js'
import type { Mascota } from '../../core/PetsBase.js'
import { tarjeta, textoEspera, sinTildes, cargarMascotas, guardarMascotas, elegirMascota, COMIDAS, PREP_MAX, explorando, banar, alimentar, jugar, dormir, despertar, equipar, quitar, resolverAccesorio, limpiarNombre, mascotaPorNumero } from '../../core/PetsBase.js'

const category = 'Pets'
const redondo = (n: number) => Math.round(n)

const JUEGOS = [
  '{n} persiguió una pelota por todo el patio.',
  '{n} corrió en círculos persiguiendo su propia cola.',
  '{n} encontró un palito y no lo quiso soltar.',
  '{n} saltó entre los charcos y se divirtió muchísimo.',
  '{n} jugó a esconderse detrás de una caja.'
]
const elegirTexto = (lista: string[], n: string) => lista[Math.floor(Math.random() * lista.length)].replaceAll('{n}', n)

type Datos = Awaited<ReturnType<typeof cargarMascotas>> & { m: Mascota; resto: string[]; numero: number }

async function conMascota(ctx: Ctx, accion: (d: Datos) => Promise<unknown>, { bloquear = true } = {}) {
  const { sender, args, reply } = ctx
  const datos = await cargarMascotas(sender)
  const elegido = elegirMascota(datos.est, args)
  if (!elegido.m) return reply(elegido.error as string)
  if (bloquear && elegido.m.perdida) return reply(`🌫️ ${elegido.m.nombre} se perdió en una expedición. Llámala con *.petllamar*.`)
  if (bloquear && explorando(elegido.m, datos.ahora)) {
    const minutos = Math.ceil(((elegido.m.expedicion?.fin ?? datos.ahora) - datos.ahora) / 60000)
    return reply(`🔍 ${elegido.m.nombre} está investigando una zona y volverá en *${minutos} min*. No puede hacer otras actividades mientras tanto.`)
  }
  const resultado = await accion({ ...datos, m: elegido.m, resto: elegido.resto, numero: datos.est.mascotas.indexOf(elegido.m) + 1 })
  if (resultado === false) return null
  return guardarMascotas(sender, datos.cuenta, datos.est)
}

export default [
  {
    name: 'petalimentar',
    aliases: ['petcomer'],
    category,
    description: 'Alimenta a tu mascota con la comida que tengas en tu mochila',
    usage: '[número] [comida]',
    run: ctx => conMascota(ctx, async ({ est, m, resto, ahora }) => {
      const texto = sinTildes(resto.join(' '))
      const tipo = Object.keys(COMIDAS).find(k => texto.includes(k)) || null
      const r = alimentar(est, m, tipo, ahora)
      if (!r.ok) { await ctx.reply(`⚠️ ${r.error}`); return false }
      const clave = Object.keys(COMIDAS).find(k => COMIDAS[k] === r.comida) as string
      await ctx.reply(tarjeta({
        emoji: '🍖', titulo: 'MASCOTA ALIMENTADA', relato: `${m.nombre} comió *${r.comida.nombre}* con muchas ganas.`,
        lineas: [
          `${r.comida.emoji} *COMIDA RECUPERADA::* +${r.recuperado}`,
          `🍖 *COMIDA::* ${redondo(m.hambre)}/100`,
          ...(r.energia ? [`⚡ *ENERGÍA::* +${r.energia}`] : []),
          ...(r.diversion ? [`🎾 *DIVERSIÓN::* +${r.diversion}`] : []),
          `🛡️ *PREPARACIÓN::* ${r.prep}/${PREP_MAX} durante ${r.horas} h`,
          `🎒 *RESTANTES::* ${est.comida[clave]}`
        ],
        tip: 'Una mascota bien alimentada tiene menos riesgo de perderse al investigar.'
      }))
    })
  },
  {
    name: 'petjugar',
    aliases: ['petplay'],
    category,
    description: 'Juega con tu mascota para aumentar su diversión (consume energía)',
    usage: '[número]',
    run: ctx => conMascota(ctx, async ({ m, ahora }) => {
      const r = jugar(m, ahora)
      if (!r.ok) { await ctx.reply(r.espera ? textoEspera(r.espera) : `⚠️ ${r.error}`); return false }
      await ctx.reply(tarjeta({
        emoji: '🎾', titulo: 'HORA DE JUGAR', relato: elegirTexto(JUEGOS, m.nombre),
        lineas: [`🎾 *DIVERSIÓN::* ${redondo(m.diversion)}/100`, `⚡ *ENERGÍA::* ${redondo(m.energia)}/100`, `🍖 *COMIDA::* ${redondo(m.hambre)}/100`],
        tip: 'Puedes volver a jugar con tu mascota en 10 minutos.'
      }))
    })
  },
  {
    name: 'petbañar',
    aliases: ['petbanar', 'petbano', 'petbath'],
    category,
    description: 'Baña a tu mascota para dejarla limpia',
    usage: '[número]',
    run: ctx => conMascota(ctx, async ({ est, m }) => {
      const r = banar(est, m)
      if (!r.ok) { await ctx.reply(`⚠️ ${r.error}`); return false }
      const relato = r.cambio > 0 ? `${m.nombre} disfrutó muchísimo el baño.` : r.cambio < 0 ? `${m.nombre} no disfrutó nada el baño, pero quedó impecable.` : `${m.nombre} quedó limpio y reluciente.`
      await ctx.reply(tarjeta({
        emoji: '🫧', titulo: 'HORA DEL BAÑO', relato,
        lineas: [`🫧 *LIMPIEZA::* ${redondo(m.limpieza)}/100`, `🎾 *DIVERSIÓN::* ${redondo(m.diversion)}/100`, `🧼 *JABONES RESTANTES::* ${est.jabon}`]
      }))
    })
  },
  {
    name: 'petdormir',
    aliases: ['petsleep'],
    category,
    description: 'Envía a tu mascota a dormir para recuperar energía y crecer más rápido',
    usage: '[número]',
    run: ctx => conMascota(ctx, async ({ m }) => {
      const r = dormir(m)
      if (!r.ok) { await ctx.reply(`⚠️ ${r.error}`); return false }
      await ctx.reply(tarjeta({
        emoji: '😴', titulo: 'A DORMIR', relato: `${m.nombre} se acurrucó y se quedó dormido.`,
        lineas: [`⚡ *ENERGÍA::* ${redondo(m.energia)}/100`],
        tip: m.casa ? 'Su casa le da mayor comodidad mientras descansa.' : 'Una casa le permitiría descansar con mayor comodidad.'
      }))
    })
  },
  {
    name: 'petdespertar',
    aliases: ['petwake'],
    category,
    description: 'Despierta a tu mascota',
    usage: '[número]',
    run: ctx => conMascota(ctx, async ({ m }) => {
      const r = despertar(m)
      if (!r.ok) { await ctx.reply(`⚠️ ${r.error}`); return false }
      await ctx.reply(tarjeta({
        emoji: '☀️', titulo: 'MASCOTA DESPIERTA',
        relato: r.molesto ? `${m.nombre} despertó de mal humor porque aún tenía sueño.` : `${m.nombre} despertó descansado y con energía.`,
        lineas: [`⚡ *ENERGÍA::* ${redondo(m.energia)}/100`, `🎾 *DIVERSIÓN::* ${redondo(m.diversion)}/100`]
      }))
    })
  },
  {
    name: 'petequipar',
    aliases: ['petponer'],
    category,
    description: 'Equipa un accesorio que hayas comprado a tu mascota',
    usage: '[número] <accesorio>',
    run: ctx => conMascota(ctx, async ({ est, m, resto }) => {
      const id = resolverAccesorio(resto.join(' '))
      if (!id) { await ctx.reply('Indica el accesorio que deseas equipar, por ejemplo: *.petequipar 1 gafas*. Usa *.pettienda* para ver la lista.'); return false }
      const r = equipar(est, m, id)
      if (!r.ok) { await ctx.reply(`⚠️ ${r.error}`); return false }
      await ctx.reply(tarjeta({
        emoji: r.acc.emoji, titulo: 'ACCESORIO EQUIPADO', relato: `${m.nombre} ahora lleva *${r.acc.nombre}*.`,
        lineas: [`${r.acc.emoji} *ESPACIO::* ${r.acc.espacio}`, ...(r.anterior ? [`🎒 *DEVUELTO A LA MOCHILA::* ${r.anterior.nombre}`] : [])],
        tip: 'Usa *.mispets* para ver cómo luce.'
      }))
    }, { bloquear: false })
  },
  {
    name: 'petquitar',
    aliases: ['petretirar'],
    category,
    description: 'Retira un accesorio de tu mascota y lo guarda en tu mochila',
    usage: '[número] <accesorio>',
    run: ctx => conMascota(ctx, async ({ est, m, resto }) => {
      const r = quitar(est, m, resto.join(' '))
      if (!r.ok) { await ctx.reply(`⚠️ ${r.error}`); return false }
      await ctx.reply(tarjeta({ emoji: r.acc.emoji, titulo: 'ACCESORIO RETIRADO', relato: `${m.nombre} ya no lleva *${r.acc.nombre}*. Quedó guardado en tu mochila.` }))
    }, { bloquear: false })
  },
  {
    name: 'petnombre',
    aliases: ['petrename'],
    category,
    description: 'Cambia el nombre de tu mascota',
    usage: '<número> <nombre>',
    async run({ sender, args, reply }) {
      const datos = await cargarMascotas(sender)
      const { est } = datos
      if (!est.mascotas.length) return reply('Aún no tienes mascotas.')
      const partes = [...args]
      let m
      if (partes.length && /^#?\d+$/.test(partes[0])) {
        m = mascotaPorNumero(est, parseInt((partes.shift() as string).replace('#', ''), 10))
        if (!m) return reply('No tienes una mascota con ese número. Usa *.mispets* para ver tu lista.')
      } else if (est.mascotas.length === 1) {
        m = est.mascotas[0]
      } else {
        return reply('Indica el número de la mascota, por ejemplo: *.petnombre 2 Rocky*.')
      }
      const nombre = limpiarNombre(partes.join(' '))
      if (!nombre) return reply('Escribe el nuevo nombre, por ejemplo: *.petnombre 1 Rocky*.')
      const anterior = m.nombre
      m.nombre = nombre
      guardarMascotas(sender, datos.cuenta, est)
      await reply(tarjeta({ emoji: '✏️', titulo: 'NOMBRE ACTUALIZADO', relato: `*${anterior}* ahora se llama *${nombre}*.` }))
    }
  }
] satisfies Plugin[]
