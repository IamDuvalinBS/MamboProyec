// Foto del menú elegida con .setfoto. Se guarda en Mongo (config, doc "foto") porque el disco de Render se borra en cada deploy.
// Si no hay una guardada, el menú usa assets/menu.jpg como siempre.
import { Binary } from 'mongodb'
import { col } from './database.js'
import { log, errMsg } from './logger.js'

let foto: Buffer | null = null

export const getFotoBot = () => foto

export async function loadFoto() {
  try {
    const doc: any = await col('config').findOne({ _id: 'foto' as any })
    foto = doc?.jpg?.buffer ? Buffer.from(doc.jpg.buffer) : null
  } catch (err) {
    log.warn('No pude cargar la foto del menú:', errMsg(err))
  }
}

export async function setFotoBot(buffer: Buffer | null): Promise<void> {
  foto = buffer
  const config = col('config')
  if (buffer) await config.updateOne({ _id: 'foto' as any }, { $set: { jpg: new Binary(buffer) } }, { upsert: true })
  else await config.deleteOne({ _id: 'foto' as any })
}

/** Reduce la imagen a máx. 1024 px y JPG (con @napi-rs/canvas si está instalado). Devuelve null si pesa demasiado para usarla tal cual. */
export async function prepararFoto(original: Buffer): Promise<Buffer | null> {
  try {
    const nombre = '@napi-rs/canvas'
    const { createCanvas, loadImage } = (await import(nombre)) as any
    const img = await loadImage(original)
    const escala = Math.min(1, 1024 / Math.max(img.width, img.height))
    const w = Math.max(1, Math.round(img.width * escala))
    const h = Math.max(1, Math.round(img.height * escala))
    const lienzo = createCanvas(w, h)
    const ctx = lienzo.getContext('2d')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, w, h)
    ctx.drawImage(img, 0, 0, w, h)
    return lienzo.toBuffer('image/jpeg', 88)
  } catch {
    return original.length <= 5 * 1024 * 1024 ? original : null
  }
}
