import { anotarGasto } from '../../core/profile.js'
import type { Plugin } from '../../core/types.js'
import type { HuevoDef, Comida, Accesorio, Articulo, Mascota, NivelIncubadora, NivelCasa } from '../../core/PetsBase.js'
import { tarjeta, monto, cargarMascotas, guardarMascotas, INCUBADORA, HUEVOS, COMIDAS, CASAS, ACCESORIOS, RAREZAS, JABON, FLAUTA, MAX_MASCOTAS, resolverArticulo, precioDe, mascotaPorNumero } from '../../core/PetsBase.js'

const category = 'Pets'

const lineaHuevo = ([id, h]: [string, HuevoDef]) => `${h.emoji} *${h.nombre}* (${id}) — ${monto(h.precio)} · ${h.horas} h\n     ${Object.keys(h.rarezas).map(r => `${RAREZAS[r].emoji} ${RAREZAS[r].nombre}`).join(' / ')}`
const lineaComida = ([id, c]: [string, Comida]) => `${c.emoji} *${c.nombre}* (${id}) — ${monto(c.precio)} · +${c.hambre} comida`
const lineaAccesorio = ([id, a]: [string, Accesorio]) => `${a.emoji} *${a.nombre}* (${id}) — ${monto(a.precio)} · ${a.espacio}${a.lluvia ? ` · ${Math.round(a.lluvia * 100)}% contra lluvia` : ''}`

function textoTienda() {
  const incubadoras = INCUBADORA.niveles.map(n => `🔥 *${n.nombre}* — ${n.mejora ? `mejora ${monto(n.mejora)}` : monto(INCUBADORA.precio)} · ${n.espacios} espacio${n.espacios > 1 ? 's' : ''} · tiempo x${n.tiempo}`)
  const casas = CASAS.niveles.map(n => `🏠 *${n.nombre}* — ${n.mejora ? `mejora ${monto(n.mejora)}` : monto(CASAS.precio)} · comodidad +${Math.round(n.comodidad * 100)}%`)
  return tarjeta({
    emoji: '🐾',
    titulo: 'TIENDA DE MASCOTAS',
    relato: 'Todo se compra aquí. Nadie comienza con una incubadora ni con mascotas.',
    lineas: [
      '*INCUBADORA*', ...incubadoras, '',
      '*HUEVOS*', ...Object.entries(HUEVOS).map(lineaHuevo), '',
      '*COMIDA*', ...Object.entries(COMIDAS).map(lineaComida), '',
      '*FLAUTA MÁGICA*', `${FLAUTA.emoji} *${FLAUTA.nombre}* (flauta) — ${monto(FLAUTA.precio)} · llama al instante a una mascota perdida`, '',
      '*BAÑO*', `${JABON.emoji} *${JABON.nombre}* (jabon) — ${monto(JABON.precio)} · un baño completo`, '',
      '*CASAS (una por mascota)*', ...casas, '',
      '*ACCESORIOS*', ...Object.entries(ACCESORIOS).map(lineaAccesorio)
    ],
    tip: [
      'Compra con *.petcomprar huevo raro 2*, *.petcomprar comida premium 5* o *.petcomprar casa 1* (el número es tu mascota).',
      'Mejora con *.petmejorar incubadora* o *.petmejorar casa 1*.'
    ]
  })
}

export default [
  {
    name: 'pettienda',
    aliases: ['petshop', 'tiendapets'],
    category,
    description: 'Muestra los precios de incubadoras, huevos, comida, casas y accesorios',
    run: ({ reply }) => reply(textoTienda())
  },
  {
    name: 'petcomprar',
    aliases: ['petbuy'],
    category,
    description: 'Compra incubadora, huevos, comida, casas y accesorios para tus mascotas',
    usage: '<artículo> [cantidad]',
    async run({ sender, args, reply }) {
      const articulo = resolverArticulo(args.join(' '))
      if (!articulo) return reply('No reconozco ese artículo. Usa *.pettienda* para ver lo que puedes comprar.')

      const { cuenta, est } = await cargarMascotas(sender)
      let cantidad = 1
      if (['huevo', 'comida', 'accesorio', 'jabon'].includes(articulo.tipo)) cantidad = articulo.numero || 1

      if (articulo.tipo === 'flauta' && est.flauta) return reply('Ya tienes la flauta mágica. Es permanente y puedes usarla las veces que quieras con *.petllamar*.')
      if (articulo.tipo === 'incubadora' && est.incubadora) return reply('Ya tienes una incubadora. Puedes mejorarla con *.petmejorar incubadora*.')
      let mascota: Mascota | null = null
      if (articulo.tipo === 'casa') {
        if (!est.mascotas.length) return reply('Primero necesitas una mascota para comprarle una casa.')
        mascota = mascotaPorNumero(est, articulo.numero)
        if (!mascota) return reply('Indica el número de la mascota, por ejemplo: *.petcomprar casa 1*.')
        if (mascota.casa) return reply(`${mascota.nombre} ya tiene casa. Puedes mejorarla con *.petmejorar casa ${articulo.numero || 1}*.`)
      }
      if (articulo.tipo === 'huevo') {
        const enIncubadora = est.incubadora ? est.incubadora.huevos.length : 0
        const tienes = (Object.values(est.huevos) as number[]).reduce((a, b) => a + b, 0)
        if (est.mascotas.length + enIncubadora + tienes + cantidad > MAX_MASCOTAS) {
          return reply(`El límite es de ${MAX_MASCOTAS} mascotas entre las que ya tienes, los huevos guardados y los que están en la incubadora.`)
        }
      }

      const costo = precioDe(articulo, cantidad)
      if (cuenta.wallet < costo) return reply(`⚠️ Fondos insuficientes. Cuesta *${monto(costo)}* y tienes *${monto(cuenta.wallet)}* en mano. Usa *.retirar* para sacar dinero del banco.`)
      cuenta.wallet -= costo
      void anotarGasto(sender, costo)

      let nombre: string
      if (articulo.tipo === 'incubadora') {
        est.incubadora = { nivel: 1, huevos: [] }
        nombre = INCUBADORA.niveles[0].nombre
      } else if (articulo.tipo === 'huevo') {
        est.huevos[articulo.id] += cantidad
        nombre = `${cantidad} × ${HUEVOS[articulo.id].nombre}`
      } else if (articulo.tipo === 'comida') {
        est.comida[articulo.id] += cantidad
        nombre = `${cantidad} × ${COMIDAS[articulo.id].nombre}`
      } else if (articulo.tipo === 'flauta') {
        est.flauta = true
        nombre = FLAUTA.nombre
      } else if (articulo.tipo === 'jabon') {
        est.jabon += cantidad
        nombre = `${cantidad} × ${JABON.nombre}`
      } else if (articulo.tipo === 'casa') {
        if (!mascota) return
        mascota.casa = 1
        nombre = `${CASAS.niveles[0].nombre} para ${mascota.nombre}`
      } else {
        est.accesorios[articulo.id] += cantidad
        nombre = `${cantidad} × ${ACCESORIOS[articulo.id].nombre}`
      }
      guardarMascotas(sender, cuenta, est)

      const sugerencia: Record<string, string> = {
        incubadora: 'Compra un huevo con *.petcomprar huevo* y colócalo con *.petincubar*.',
        huevo: 'Colócalo en la incubadora con *.petincubar*.',
        comida: 'Alimenta a tu mascota con *.petalimentar <número>*.',
        jabon: 'Báñala con *.petbañar <número>*.',
        flauta: 'Si una mascota se pierde, llámala al instante con *.petllamar*.',
        casa: 'Ahora tu mascota estará protegida de la lluvia.',
        accesorio: 'Equípalo con *.petequipar <número> <accesorio>*.'
      }
      await reply(tarjeta({
        emoji: '🛍️', titulo: 'COMPRA REALIZADA', relato: `Adquiriste *${nombre}*.`,
        lineas: [`💸 *COSTO::* -${monto(costo)}`, `⛁ *CARTERA::* ${monto(cuenta.wallet)}`],
        tip: sugerencia[articulo.tipo]
      }))
    }
  },
  {
    name: 'petmejorar',
    aliases: ['petupgrade'],
    category,
    description: 'Mejora tu incubadora o la casa de una mascota',
    usage: '<incubadora | casa>',
    async run({ sender, args, reply }) {
      const articulo = resolverArticulo(args.join(' '))
      if (!articulo || !['incubadora', 'casa'].includes(articulo.tipo)) return reply('Puedes mejorar la *incubadora* o la *casa* de una mascota. Ejemplo: *.petmejorar casa 1*.')
      const { cuenta, est } = await cargarMascotas(sender)
      let siguiente: NivelIncubadora | NivelCasa | undefined
      let objetivo: string
      let aplicar: (nivel: number) => void
      if (articulo.tipo === 'incubadora') {
        const incubadora = est.incubadora
        if (!incubadora) return reply('Aún no tienes una incubadora. Puedes comprarla con *.petcomprar incubadora*.')
        siguiente = INCUBADORA.niveles[incubadora.nivel]
        objetivo = 'tu incubadora'
        aplicar = nivel => { incubadora.nivel = nivel }
      } else {
        const mascota = mascotaPorNumero(est, articulo.numero)
        if (!mascota) return reply('Indica el número de la mascota, por ejemplo: *.petmejorar casa 1*.')
        if (!mascota.casa) return reply(`${mascota.nombre} no tiene casa. Compra una con *.petcomprar casa ${articulo.numero || 1}*.`)
        siguiente = CASAS.niveles[mascota.casa]
        objetivo = `la casa de ${mascota.nombre}`
        aplicar = nivel => { mascota.casa = nivel }
      }
      if (!siguiente) return reply(`Ya mejoraste ${objetivo} al nivel máximo.`)
      if (cuenta.wallet < siguiente.mejora) return reply(`⚠️ Fondos insuficientes. La mejora cuesta *${monto(siguiente.mejora)}* y tienes *${monto(cuenta.wallet)}* en mano.`)
      cuenta.wallet -= siguiente.mejora
      void anotarGasto(sender, siguiente.mejora)
      aplicar(siguiente.nivel)
      guardarMascotas(sender, cuenta, est)
      await reply(tarjeta({
        emoji: '⬆️', titulo: 'MEJORA COMPLETADA', relato: `Mejoraste ${objetivo} a *${siguiente.nombre}*.`,
        lineas: [`💸 *COSTO::* -${monto(siguiente.mejora)}`, `⛁ *CARTERA::* ${monto(cuenta.wallet)}`]
      }))
    }
  }
] satisfies Plugin[]
