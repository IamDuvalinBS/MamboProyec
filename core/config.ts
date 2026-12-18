// Ajustes principales (edita aquí). Los secretos van en .env, nunca en el código.
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
try { process.loadEnvFile(path.join(ROOT, '.env')) } catch {}

const env = (key: string, fallback = ''): string => process.env[key] || fallback
const list = (text: string) => text.split(',').map(s => s.trim()).filter(Boolean)

// Base de datos de siempre (MongoDB Atlas). Se usa siempre esta; el .env no la cambia.
const MONGO_URI_DEFAULT = 'mongodb+srv://jg0455748_db_user:ByDuvalincitoMC@cluster0.27mrbg5.mongodb.net/?appName=Cluster0'

// ═════════ Rangos ═════════
// DUEÑOS: el rango más alto. Pueden usar TODO (comandos de dueños y de owners).
// OWNERS: rango medio. Administran el bot, pero NO pueden usar los comandos exclusivos de dueños (los riesgosos: dar/quitar
//         monedas, actualizar, respaldos, código...). Cada comando elige su nivel con `owner: true` o `dueno: true`.
// Cada persona puede ser número (@s.whatsapp.net) o ID interno (@lid); los números de México valen con o sin el "1" (521… / 52…).
// También se pueden agregar sin tocar el código con las variables DUENOS_EXTRA y OWNERS_EXTRA (números separados por coma).
const DUENOS = [
  '5219613627169@s.whatsapp.net',
  '155345393565872@lid',
  '573019409307@s.whatsapp.net',
  '188639879372966@lid',
  '528719632704@s.whatsapp.net'
]

const OWNERS: string[] = [
  // '5210000000000@s.whatsapp.net', // ← aquí van los owners
  '50497028285@s.whatsapp.net',
  '50497028285'
]

interface Config {
  botNameShort: string
  botNameLong: string
  ownerName: string
  prefix: string
  prefixes: string[]
  channelLink: string
  groupLink: string
  webLink: string
  communityLink: string
  currency: string
  version: string
  /** Rango más alto: pueden usar todo. */
  duenos: string[]
  /** Rango medio: comandos de owners (los de dueños no). */
  owners: string[]
  mongoUri: string
  dbName: string
  pairingNumber: string
  authDir: string
  port: number
  hotReload: boolean
  maxMessageAgeSec: number
}

// Estas claves se guardan en la colección "config" (doc "bot"), igual que en el bot anterior.
export const EDITABLE: (keyof Config)[] = ['botNameShort', 'botNameLong', 'ownerName', 'prefix', 'prefixes', 'channelLink', 'groupLink', 'webLink', 'currency']

export const config: Config = {
  botNameShort: 'Mambo',
  botNameLong: 'Matikanetannhauser',
  ownerName: 'Sin definir',
  prefix: '.',
  prefixes: ['.', '!', '#'],
  channelLink: 'https://whatsapp.com/channel/0029Vb92LdaCnA7rdqUbdw38',
  groupLink: 'https://chat.whatsapp.com/DJO1MLxgRqpFx8N81bSbEF?s=cl&p=a&mlu=4&ilr=4',
  webLink: 'https://mamboweb.iamduvalin-43c.workers.dev?v=5',
  communityLink: 'https://chat.whatsapp.com/DnWYpCBy9Eh1jTNiCSZ3LG',

  currency: '¥enes',
  version: '2.0',
  duenos: [...DUENOS, ...list(env('DUENOS_EXTRA'))],
  owners: [...OWNERS, ...list(env('OWNERS_EXTRA'))],

  mongoUri: MONGO_URI_DEFAULT, // siempre la del código (ignora MONGO_URI del .env)
  dbName: env('DB_NAME', 'whatsappbot'), // la base de siempre
  pairingNumber: env('NUMERO_BOT').replace(/\D/g, ''),
  authDir: path.join(ROOT, 'auth_info'),
  port: Number(process.env.PORT) || 3000,
  hotReload: process.env.HOT_RELOAD === 'true',
  maxMessageAgeSec: Number(process.env.MAX_ANTIGUEDAD_MENSAJE_SEG) || 60
}

// Nombre bonito de cada carpeta de /src (las nuevas aparecen solas con su nombre de carpeta)
export const CATEGORY_TITLES: Record<string, string> = {
  general: 'General',
  economia: 'Economía',
  trabajos: 'Trabajos',
  apuestas: 'Apuestas',
  negocios: 'Negocios',
  grupos: 'Grupos',
  diversion: 'Diversión',
  pets: 'Pets',
  rachita: 'Rachita',
  owner: 'Owner'
}
