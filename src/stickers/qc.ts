// .qc: sticker de cita con el nombre, la foto y el texto de un mensaje.
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { jidNormalizedUser } from '../../core/baileys.js'
import { getAccount } from '../../core/database.js'
import { getContext, number } from '../../core/utils.js'
import { log, errMsg } from '../../core/logger.js'
import { contextoMeta, crearSticker, descargarBuffer } from './s.js'
import type { Plugin } from '../../core/types.js'

const ANCHO = 512
const AVATAR = 72
const MAXIMO = 280
const FUENTE = '"Roboto", "Noto Sans", "DejaVu Sans", sans-serif'
const COLORES = ['#53bdeb', '#ff8a8a', '#7be495', '#ffd166', '#c792ea', '#f78fb3', '#4dd0e1', '#ffab70']

const colorDe = (clave: string) => COLORES[[...clave].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORES.length]

function envolver(ctx: any, texto: string, ancho: number): string[] {
  const lineas: string[] = []
  for (const parrafo of texto.split('\n')) {
    let linea = ''
    for (const palabra of parrafo.split(' ')) {
      const prueba = linea ? `${linea} ${palabra}` : palabra
      if (ctx.measureText(prueba).width <= ancho) { linea = prueba; continue }
      if (linea) lineas.push(linea)
      linea = ''
      for (const letra of palabra) {
        if (ctx.measureText(linea + letra).width > ancho) { lineas.push(linea); linea = '' }
        linea += letra
      }
    }
    lineas.push(linea)
  }
  return lineas
}

async function avatarDe(sock: any, jid: string, nombre: string): Promise<any> {
  try {
    const url = await sock.profilePictureUrl(jid, 'image')
    if (url) return await loadImage(await descargarBuffer(url))
  } catch {}
  const lienzo = createCanvas(AVATAR, AVATAR)
  const ctx = lienzo.getContext('2d')
  ctx.fillStyle = colorDe(number(jid))
  ctx.fillRect(0, 0, AVATAR, AVATAR)
  ctx.fillStyle = '#ffffff'
  ctx.font = `bold 38px ${FUENTE}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(([...nombre][0] || '?').toUpperCase(), AVATAR / 2, AVATAR / 2 + 2)
  return lienzo
}

async function dibujarCita(nombre: string, texto: string, avatar: any, color: string): Promise<Buffer> {
  const relleno = 18
  const burbuja = ANCHO - AVATAR - 28
  const anchoTexto = burbuja - relleno * 2
  const medida = createCanvas(10, 10).getContext('2d')
  medida.font = `28px ${FUENTE}`
  const lineas = envolver(medida, texto, anchoTexto)
  const alto = relleno * 2 + 34 + lineas.length * 36

  const lienzo = createCanvas(ANCHO, alto + 20)
  const ctx = lienzo.getContext('2d')
  const x0 = AVATAR + 18
  const y0 = 10
  ctx.save()
  ctx.beginPath()
  ctx.arc(AVATAR / 2 + 4, y0 + AVATAR / 2, AVATAR / 2, 0, Math.PI * 2)
  ctx.clip()
  ctx.drawImage(avatar, 4, y0, AVATAR, AVATAR)
  ctx.restore()

  ctx.fillStyle = '#202c33'
  ctx.beginPath()
  ctx.roundRect(x0, y0, burbuja, alto, 22)
  ctx.fill()

  ctx.textBaseline = 'top'
  ctx.fillStyle = color
  ctx.font = `bold 26px ${FUENTE}`
  let visible = nombre
  while (visible.length > 3 && ctx.measureText(visible).width > anchoTexto) visible = `${visible.slice(0, -2)}…`
  ctx.fillText(visible, x0 + relleno, y0 + relleno)
  ctx.fillStyle = '#e9edef'
  ctx.font = `28px ${FUENTE}`
  lineas.forEach((linea, i) => ctx.fillText(linea, x0 + relleno, y0 + relleno + 38 + i * 36))
  return Buffer.from(await lienzo.encode('png'))
}

export default {
  name: 'qc', aliases: ['quote', 'cita'], description: 'Crear un sticker de cita con un mensaje', usage: '<texto> | responder a un mensaje',
  async run({ sock, from, sender, msg, body, args, reply, account, usedPrefix: p }) {
    const cx = getContext(msg)
    const citado = cx.quotedMessage?.conversation || cx.quotedMessage?.extendedTextMessage?.text || cx.quotedMessage?.imageMessage?.caption || cx.quotedMessage?.videoMessage?.caption || ''
    const propio = args.length ? body.replace(/^\S+\s*/, '').trim() : ''
    const texto = String(propio || citado).slice(0, MAXIMO)
    if (!texto) return reply(`💬 Responde a un mensaje con *${p}qc* o escribe *${p}qc <texto>*.`)

    try {
      const autor = !propio && cx.participant ? jidNormalizedUser(cx.participant) : sender
      const nombre = (await getAccount(autor)).profile?.name || (autor === sender && msg.pushName) || number(autor)
      const imagen = await dibujarCita(nombre, texto, await avatarDe(sock, autor, nombre), colorDe(number(autor)))
      const sticker = await crearSticker(imagen, sender, await contextoMeta({ sock, from, sender, msg, account }))
      await sock.sendMessage(from, { sticker }, { quoted: msg })
    } catch (err) {
      log.warn('Error en .qc:', errMsg(err))
      await reply('❌ No se pudo crear el sticker de cita.')
    }
  }
} satisfies Plugin
