import { anotarGasto } from '../../core/profile.js'
import { getAccount, saveAccount, useCooldown } from '../../core/database.js'
import * as Gacha from '../../core/GachaBase.js'
import { htmlGaraje } from './garaje-html.js'
import { log, errMsg } from '../../core/logger.js'
import { card, denied, waitText, FIRMA } from '../../core/style.js'
import { money, parseAmount, getTarget, number, tag, rand, pick } from '../../core/utils.js'
import type { Account, Plugin } from '../../core/types.js'

type Rareza = 'comun' | 'raro' | 'epico' | 'legendario' | 'reliquia'
const RAREZAS: Record<Rareza, { icono: string; nombre: string; precio: number }> = {
  comun: { icono: '⚪', nombre: 'Común', precio: 5_000 },
  raro: { icono: '🔵', nombre: 'Raro', precio: 20_000 },
  epico: { icono: '🟣', nombre: 'Épico', precio: 75_000 },
  legendario: { icono: '🟡', nombre: 'Legendario', precio: 250_000 },
  reliquia: { icono: '🏺', nombre: 'Reliquia', precio: 600_000 } // no se vende en la tienda: solo suerte
}

// El número de la tienda es la posición: los carros nuevos se agregan al FINAL. El id no se debe cambiar.
const CARROS: [id: string, marca: string, nombre: string, rareza: Rareza][] = [
  ['hw-boneshaker', 'Hot Wheels', 'Bone Shaker', 'comun'],
  ['hw-twinmill', 'Hot Wheels', 'Twin Mill', 'raro'],
  ['hw-rodger', 'Hot Wheels', 'Rodger Dodger', 'comun'],
  ['hw-sharkbite', 'Hot Wheels', 'Sharkruiser', 'raro'],
  ['te-model3', 'Tesla', 'Model 3', 'comun'],
  ['te-modely', 'Tesla', 'Model Y', 'comun'],
  ['te-cybertruck', 'Tesla', 'Cybertruck', 'epico'],
  ['te-roadster', 'Tesla', 'Roadster', 'legendario'],
  ['la-huracan', 'Lamborghini', 'Huracán', 'raro'],
  ['la-aventador', 'Lamborghini', 'Aventador', 'epico'],
  ['la-countach', 'Lamborghini', 'Countach', 'epico'],
  ['la-sian', 'Lamborghini', 'Sián', 'legendario'],
  ['fe-roma', 'Ferrari', 'Roma', 'raro'],
  ['fe-f40', 'Ferrari', 'F40', 'epico'],
  ['fe-laferrari', 'Ferrari', 'LaFerrari', 'legendario'],
  ['po-911', 'Porsche', '911', 'raro'],
  ['ni-skyline', 'Nissan', 'Skyline GT-R', 'epico'],
  ['to-supra', 'Toyota', 'Supra', 'raro'],
  ['vw-beetle', 'Volkswagen', 'Vocho', 'comun'],
  ['fo-mustang', 'Ford', 'Mustang', 'comun'],
  ['bu-chiron', 'Bugatti', 'Chiron', 'legendario'],
  ['mx-tsuru', 'Mexicanos', 'Tsuru Tuneado', 'raro'],
  ['mx-combi', 'Mexicanos', 'Combi VW', 'raro'],
  ['mx-caribe', 'Mexicanos', 'Caribe VW', 'comun'],
  ['mx-pointer', 'Mexicanos', 'Pointer VW', 'comun'],
  ['mx-chevy', 'Mexicanos', 'Chevy Pop', 'comun'],
  ['mx-estaquitas', 'Mexicanos', 'Estaquitas', 'epico'],
  ['mx-mastretta', 'Mexicanos', 'Mastretta MXT', 'legendario'],
  ['an-carreta', 'Antiguos', 'Carreta 1900', 'reliquia'],
  ['an-benz', 'Antiguos', 'Benz Motorwagen 1886', 'reliquia'],
  ['an-curved', 'Antiguos', 'Oldsmobile Curved Dash 1901', 'reliquia'],
  ['an-modelt', 'Antiguos', 'Ford Modelo T 1908', 'reliquia']
]

// Probabilidad (%) de cada rareza: [común, raro, épico, legendario, reliquia]
const GRATIS = [68, 23, 7.5, 1, 0.5]
const CAJAS: Record<string, { precio: number; prob: number[] }> = {
  basica: { precio: 12_000, prob: [70, 24, 5, 1, 0] },
  premium: { precio: 45_000, prob: [25, 50, 20, 4, 1] },
  leyenda: { precio: 150_000, prob: [0, 30, 50, 15, 5] }
}
const ORDEN: Rareza[] = ['comun', 'raro', 'epico', 'legendario', 'reliquia']
const ESPERA = 30 * 60_000

const sinTildes = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const ficha = (i: number) => {
  const [, marca, nombre, r] = CARROS[i]
  return `${RAREZAS[r].icono} *${i + 1}.* ${marca} ${nombre}`
}

function sortear(prob: number[]): number {
  let n = Math.random() * 100
  const rareza = ORDEN.find((_, i) => (n -= prob[i]) <= 0) ?? 'comun'
  return pick(CARROS.map((c, i) => [c, i] as const).filter(([c]) => c[3] === rareza))[1]
}

// Acepta el número de la tienda o el nombre
function buscar(texto: string): number {
  const t = sinTildes(texto.trim())
  if (!t) return -1
  if (/^\d+$/.test(t)) return CARROS[Number(t) - 1] ? Number(t) - 1 : -1
  return CARROS.findIndex(c => sinTildes(`${c[1]} ${c[2]}`).includes(t))
}

function sumar(account: Account, i: number, n = 1) {
  const garaje = (account.carros ||= {})
  const id = CARROS[i][0]
  garaje[id] = (garaje[id] || 0) + n
  if (garaje[id] <= 0) {
    delete garaje[id]
    delete account.carroPerfil?.tune?.[id]
  }
}

const tengo = (account: Account, i: number) => account.carros?.[CARROS[i][0]] || 0

const nivelDe = (account: Account, i: number) => account.carroPerfil?.tune?.[CARROS[i][0]] || 0
const poder = (account: Account, i: number) => ORDEN.indexOf(CARROS[i][3]) * 2 + nivelDe(account, i)

// El carro elegido con .usarcarro o, si no hay, el más fuerte del garaje (-1 si está vacío)
function enUso(account: Account): number {
  const propios = CARROS.map((_, i) => i).filter(i => tengo(account, i) > 0)
  const elegido = propios.find(i => CARROS[i][0] === account.carroPerfil?.uso)
  return elegido ?? propios.sort((a, b) => poder(account, b) - poder(account, a))[0] ?? -1
}

// Tuneo: cada nivel instala una pieza y da 15% más de fuerza
const PIEZAS = ['Filtro deportivo', 'Escape libre', 'Turbo', 'Motor V8', 'Nitro']
const fuerza = (account: Account, i: number) => Math.round([90, 180, 350, 650, 1000][ORDEN.indexOf(CARROS[i][3])] * (1 + nivelDe(account, i) * 0.15))

const PREMIOS: Record<string, number> = { Antiguos: 120_000, Mexicanos: 100_000, Lamborghini: 60_000, Ferrari: 50_000, Tesla: 40_000, 'Hot Wheels': 30_000 }

/** Entrega carros al azar (canasta navideña). Devuelve sus nombres. */
export function regalarAleatorios(account: Account, n: number): string[] {
  return Array.from({ length: n }, () => {
    const i = sortear(GRATIS)
    sumar(account, i)
    return ficha(i)
  })
}

const comandos: Plugin[] = [
  {
    name: 'darcarro',
    description: 'Repone carros a un usuario (solo dueños)',
    usage: '@usuario <número> [cantidad]',
    dueno: true,
    async run({ msg, args, reply, usedPrefix }) {
      const destino = getTarget(msg, args)
      const [num, cant = '1'] = args.filter(a => !a.startsWith('@') && !/^\+?\d{8,}$/.test(a))
      const i = buscar(num || '')
      const n = Number(cant)
      if (!destino || i < 0 || !Number.isInteger(n) || n < 1 || n > 50) return reply(`Uso: *${usedPrefix}darcarro @usuario <número> [cantidad]*`)
      sumar(await getAccount(destino), i, n)
      saveAccount(destino)
      return reply({ text: `✅ ${ficha(i)} x${n} para ${tag(destino)}.`, mentions: [destino] })
    }
  },
  {
    name: 'usarcarro',
    description: 'Elige el carro con el que corres',
    usage: '<número|nombre>',
    async run({ account, args, reply, save }) {
      const i = buscar(args.join(' '))
      if (i < 0 || !tengo(account, i)) return reply(denied('Elige un carro que tengas en tu garaje.'))
      ;(account.carroPerfil ||= {}).uso = CARROS[i][0]
      save()
      return reply(`🔑 Ahora conduces ${ficha(i)}.`)
    }
  },
  {
    name: 'tunear',
    description: 'Ponle mejor motor y fuerza a tu carro en uso (hasta nivel 5)',
    async run({ sender, account, reply, save }) {
      const i = enUso(account)
      if (i < 0) return reply(denied('Primero consigue un carro con .carro'))
      const nivel = nivelDe(account, i)
      if (nivel >= 5) return reply('🔧 Ese carro ya está al nivel máximo.')
      const costo = RAREZAS[CARROS[i][3]].precio * 0.2 * (nivel + 1)
      if (account.wallet < costo) return reply(denied(`Necesitas ${money(costo)} en la cartera.`))
      account.wallet -= costo
      void anotarGasto(sender, costo)
      const perfil = (account.carroPerfil ||= {})
      ;(perfil.tune ||= {})[CARROS[i][0]] = nivel + 1
      save()
      return reply(card({ emoji: '🔧', title: 'CARRO TUNEADO', lines: [ficha(i), `✦ Instalado: ${PIEZAS[nivel]} (${nivel + 1}/5)`, `⚡ Fuerza: ${fuerza(account, i)} HP`, `✦ Pagaste: ${money(costo)}`] }))
    }
  },
  {
    name: 'carrera',
    aliases: ['arrancon'],
    description: 'Apuesta en un arrancón: ganas el doble o pierdes la apuesta',
    usage: '<apuesta>',
    async run({ sender, account, args, reply, save }) {
      const i = enUso(account)
      if (i < 0) return reply(denied('Primero consigue un carro con .carro'))
      const apuesta = parseAmount(args[0], account.wallet)
      if (!apuesta || apuesta < 1000 || apuesta > 100_000) return reply('Uso: *.carrera <apuesta>* (de 1,000 a 100,000)')
      if (account.wallet < apuesta) return reply(denied('No tienes tanto en la cartera.'))
      const falta = useCooldown(sender, account, 'carrera', 3 * 60_000)
      if (falta) return reply(waitText(falta))
      // Entre 35% y 48% de ganar según rareza y tuneo: con pago doble no se puede farmear
      const gana = Math.random() < 0.35 + ORDEN.indexOf(CARROS[i][3]) * 0.02 + nivelDe(account, i) * 0.01
      account.wallet += gana ? apuesta : -apuesta
      save()
      const rival = sortear(GRATIS)
      return reply(card({
        emoji: '🚦',
        title: 'ARRANCÓN',
        story: gana ? '¡Cruzaste primero la meta!' : 'El rival te ganó por poco.',
        lines: [`✦ Tú: ${ficha(i)} · ⚡${fuerza(account, i)} HP`, `✦ Rival: ${ficha(rival)}`, `✦ ${gana ? 'Ganaste' : 'Perdiste'}: ${money(apuesta)}`]
      }))
    }
  },
  {
    name: 'premiocarros',
    description: 'Cobra el premio por completar una colección',
    async run({ account, reply, save }) {
      const cobrados = account.carroPerfil?.premios || []
      const nuevos = Object.keys(PREMIOS).filter(m => !cobrados.includes(m) && CARROS.every((c, i) => c[1] !== m || tengo(account, i) > 0))
      if (nuevos.length) {
        account.wallet += nuevos.reduce((s, m) => s + PREMIOS[m], 0)
        ;(account.carroPerfil ||= {}).premios = [...cobrados, ...nuevos]
        save()
      }
      const lines = Object.entries(PREMIOS).map(([m, p]) => {
        const lista = CARROS.map((c, i) => [c, i] as const).filter(([c]) => c[1] === m)
        const estado = nuevos.includes(m) ? '🎉 cobrado ahora' : cobrados.includes(m) ? '✅ cobrado' : `${lista.filter(([, i]) => tengo(account, i)).length}/${lista.length}`
        return `✦ ${m}: ${money(p)} (${estado})`
      })
      return reply(card({ emoji: '🏆', title: 'PREMIOS DE COLECCIÓN', lines }))
    }
  },
  {
    name: 'carro',
    aliases: ['dailycarro', 'dailycar'],
    description: 'Consigue un carro aleatorio gratis cada 30 minutos',
    async run({ sender, account, reply, save }) {
      const falta = useCooldown(sender, account, 'carro', ESPERA)
      if (falta) return reply(waitText(falta))
      // Suerte navideña: menos comunes, más raros y épicos
      const i = sortear((account.profile?.suerteNavidad || 0) > Date.now() ? [50, 33, 14, 2, 1] : GRATIS)
      const repetido = tengo(account, i) > 0
      sumar(account, i)
      save()
      return reply(card({
        emoji: '🏎️',
        title: 'NUEVO CARRITO',
        lines: [ficha(i), `✦ Rareza: ${RAREZAS[CARROS[i][3]].nombre}`, repetido ? '✦ Repetido: puedes regalarlo' : '✦ ¡Nuevo en tu colección!'],
        tip: FIRMA
      }))
    }
  },
  {
    name: 'tiendacarros',
    aliases: ['carshop', 'tiendacars'],
    description: 'Ver los carros en venta y las cajas sorpresa',
    usage: '[marca]',
    async run({ text, reply, usedPrefix }) {
      const marcas = [...new Set(CARROS.map(c => c[1]))]
      const filtro = sinTildes(text.replace(/\s/g, ''))
      const elegidas = marcas.filter(m => sinTildes(m.replace(/\s/g, '')).includes(filtro))
      const lines = (elegidas.length ? elegidas : marcas).flatMap(m => [
        `*${m.toUpperCase()}*`,
        ...CARROS.flatMap((c, i) => (c[1] === m ? [`${ficha(i)} — ${c[3] === 'reliquia' ? 'solo por suerte' : money(RAREZAS[c[3]].precio)}`] : [])),
        ''
      ])
      lines.push('*CAJAS SORPRESA*', ...Object.entries(CAJAS).map(([n, c]) => `📦 ${n} — ${money(c.precio)}`))
      return reply(card({
        emoji: '🛒',
        title: 'TIENDA DE CARRITOS',
        lines,
        tip: [`Comprar: ${usedPrefix}comprarcarro <número> [cantidad]`, `Caja: ${usedPrefix}cajacarro <basica|premium|leyenda>`]
      }))
    }
  },
  {
    name: 'comprarcarro',
    aliases: ['buycar'],
    description: 'Compra un carro de la tienda con tu cartera',
    usage: '<número|nombre> [cantidad]',
    async run({ sender, account, args, reply, save, usedPrefix }) {
      // Primero se prueba todo como nombre ("porsche 911"); si no, el último número es la cantidad
      let i = buscar(args.join(' '))
      let cantidad = 1
      if (i < 0 && args.length > 1 && /^\d+$/.test(args.at(-1)!)) {
        cantidad = Number(args.at(-1))
        i = buscar(args.slice(0, -1).join(' '))
      }
      if (i < 0) return reply(`Uso: *${usedPrefix}comprarcarro <número> [cantidad]*. Mira la lista en *${usedPrefix}tiendacarros*.`)
      if (CARROS[i][3] === 'reliquia') return reply(denied('Las reliquias no se venden: salen en cajas o con .carro.'))
      if (cantidad < 1 || cantidad > 50) return reply(denied('Puedes comprar de 1 a 50 por vez.'))
      const total = RAREZAS[CARROS[i][3]].precio * cantidad
      if (account.wallet < total) return reply(denied(`Te faltan ${money(total - account.wallet)} en la cartera.`))
      account.wallet -= total
      void anotarGasto(sender, total)
      sumar(account, i, cantidad)
      save()
      return reply(card({ emoji: '✅', title: 'COMPRA REALIZADA', lines: [`${ficha(i)} x${cantidad}`, `✦ Pagaste: ${money(total)}`] }))
    }
  },
  {
    name: 'cajacarro',
    aliases: ['carbox'],
    description: 'Abre una caja sorpresa con un carro aleatorio',
    usage: '<basica|premium|leyenda>',
    async run({ sender, account, args, reply, save, usedPrefix }) {
      const tipo = sinTildes(args[0] || '')
      const caja = Object.hasOwn(CAJAS, tipo) ? CAJAS[tipo] : null
      if (!caja) {
        const lista = Object.entries(CAJAS).map(([n, c]) => `📦 *${n}* — ${money(c.precio)} (legendario ${c.prob[3]}%, reliquia ${c.prob[4]}%)`)
        return reply(card({ emoji: '📦', title: 'CAJAS SORPRESA', lines: lista, tip: `Abrir: ${usedPrefix}cajacarro <tipo>` }))
      }
      if (account.wallet < caja.precio) return reply(denied(`Te faltan ${money(caja.precio - account.wallet)} en la cartera.`))
      account.wallet -= caja.precio
      void anotarGasto(sender, caja.precio)
      const i = sortear(caja.prob)
      sumar(account, i)
      save()
      return reply(card({ emoji: '📦', title: `CAJA ${tipo.toUpperCase()}`, lines: ['Te salió:', ficha(i), `✦ Rareza: ${RAREZAS[CARROS[i][3]].nombre}`] }))
    }
  },
  {
    name: 'garaje',
    aliases: ['miscarros', 'mycars'],
    description: 'Ver tu colección de carros o la de otra persona',
    usage: '[@usuario]',
    async run({ sock, from, msg, sender, args, account, reply, usedPrefix }) {
      const otro = getTarget(msg, args)
      const quien = otro || sender
      const cuenta = quien === sender ? account : await getAccount(quien)
      const propios = CARROS.map((_, i) => i).filter(i => tengo(cuenta, i) > 0)
      if (!propios.length) return reply(`🚗 El garaje está vacío. Consigue uno con *${usedPrefix}carro*.`)
      const resumen = `🏁 *GARAJE* de @${number(quien)}\n✦ Colección: ${propios.length}/${CARROS.length}`
      const html = htmlGaraje({
        nombre: (quien === sender && msg.pushName) || cuenta.profile?.name || number(quien),
        total: CARROS.length,
        firma: FIRMA,
        carros: [...propios].reverse().map(i => ({
          n: i + 1, marca: CARROS[i][1], nombre: CARROS[i][2], rareza: CARROS[i][3], etiqueta: RAREZAS[CARROS[i][3]].nombre,
          cantidad: tengo(cuenta, i), nivel: nivelDe(cuenta, i), fuerza: fuerza(cuenta, i)
        }))
      })
      // Igual que el harem: HTML dentro del chat; si falla, botón con enlace; luego sendHtml; al final, texto
      try {
        if (await (Gacha as any).enviarHtmlEmbebido({ sock, from, msg, titulo: '🏁 Garaje', html, pestana: 'MI GARAJE' })) return
        const url = Gacha.publicarHtml(html)
        if (url && typeof sock.sendMixedButtons === 'function') {
          return await sock.sendMixedButtons(from, resumen, [{ name: 'cta_url', params: { display_text: 'Abrir garaje', url, merchant_url: url } }], { footer: FIRMA, quoted: msg })
        }
        if (typeof sock.sendHtml === 'function') return await sock.sendHtml(from, html, [], msg, {})
      } catch (err) {
        log.warn('garaje:', errMsg(err))
      }
      return reply({ text: [resumen, '', ...propios.map(i => `${ficha(i)} x${tengo(cuenta, i)}`)].join('\n'), mentions: [quien] })
    }
  },
  {
    name: 'regalarcarro',
    aliases: ['givecar'],
    description: 'Regala un carro de tu garaje',
    usage: '@usuario <número>',
    async run({ msg, sender, args, account, reply, save, usedPrefix }) {
      const destino = getTarget(msg, args)
      const i = buscar(args.filter(a => !a.startsWith('@') && !/^\+?\d{8,}$/.test(a)).join(' '))
      if (!destino || destino === sender || i < 0) return reply(`Uso: *${usedPrefix}regalarcarro @usuario <número>*`)
      const otra = await getAccount(destino)
      // Se revisa después de cargar la otra cuenta, para que no se pueda regalar dos veces el mismo
      if (!tengo(account, i)) return reply(denied('No tienes ese carro.'))
      sumar(account, i, -1)
      sumar(otra, i)
      save()
      saveAccount(destino)
      return reply({ text: `🎁 Regalaste ${ficha(i)} a ${tag(destino)}.`, mentions: [destino] })
    }
  }
]

export default comandos
