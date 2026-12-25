import type { EstadoPets } from './PetsBase.js'
// Tipos compartidos del bot. Si un comando necesita algo nuevo en `ctx`, agrégalo aquí.
export type Sock = any // socket de Baileys (el fork no trae tipos)
export type Msg = any // mensaje de Baileys

/** Cuenta de usuario: documento de la colección `accounts` (la misma de siempre). */
export interface Account {
  wallet: number
  bank: number
  cooldowns: Record<string, number>
  rachas: Record<string, number>
  negocios: Record<string, any>
  afk: any | null
  profile?: any
  gachaClaim?: any
  prestamo?: any
  mascotas?: EstadoPets
  carros?: Record<string, number>
  carroPerfil?: { uso?: string; tune?: Record<string, number>; premios?: string[] }
  stats?: { comandos: number; desde: number }
}

export interface Participant {
  id: string
  ids: string[]
  admin: boolean
}

export interface GroupMeta {
  id: string
  subject: string
  /** Fecha de creación del grupo (segundos desde 1970); 0 si no se conoce */
  creation?: number
  participants: Participant[]
}

type Reply = (content: string | Record<string, any>, extra?: Record<string, any>) => Promise<any>

/** Lo que recibe cada comando. */
export interface Ctx {
  sock: Sock
  msg: Msg
  from: string
  sender: string
  number: string
  body: string
  isGroup: boolean
  /** Owner o dueño (los dueños también cuentan como owners). */
  isOwner: boolean
  /** Solo dueños (el rango más alto). */
  isDueno: boolean
  reply: Reply
  config: typeof import('./config.js').config
  cmd?: Plugin
  command: string
  usedPrefix: string
  args: string[]
  text: string
  // se llenan según las banderas del comando
  account: Account
  save: () => void
  meta: GroupMeta
  isAdmin: boolean
  isBotAdmin: boolean
}

/** Un comando = un archivo que exporta esto por defecto (o un arreglo de esto para varios comandos juntos). */
export interface Plugin {
  name?: string
  aliases?: string[]
  description?: string
  /** Cómo se usa, para el menú: '<cantidad> @usuario' */
  usage?: string
  category?: string
  hidden?: boolean
  /** Lo pueden usar owners y dueños. */
  owner?: boolean
  /** Solo dueños (comandos riesgosos). Los owners no pueden. */
  dueno?: boolean
  /** Solo premium (se consigue en la página, sección Misiones, y dura 15 días). Los owners siempre pueden. */
  premium?: boolean
  group?: boolean
  private?: boolean
  admin?: boolean
  botAdmin?: boolean
  run?: (ctx: Ctx) => Promise<unknown> | unknown
  /** Se ejecuta en cada mensaje (aunque no sea comando). Devuelve true para cortar. */
  before?: (ctx: Ctx) => Promise<boolean | void> | boolean | void
  /** Se ejecuta una vez cada vez que el bot se conecta (tareas en segundo plano, cobranzas...). */
  start?: (sock: Sock) => void
  /** Antes y después de CADA comando (logros, estadísticas...). `state` es lo que devolvió beforeCommand. */
  hooks?: {
    beforeCommand?: (ctx: Ctx) => unknown
    afterCommand?: (ctx: Ctx, state: unknown) => Promise<void> | void
  }
}
