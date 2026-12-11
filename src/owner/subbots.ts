import { listarSubbots, permisoCode } from '../subbots/code.js'
import type { Plugin } from '../../core/types.js'

// Administración de subbots para owners (dueños incluidos). El motor vive en src/subbots/code.ts.
export default [
  { name: 'subs', aliases: ['subbots'], description: 'Lista los subbots activos y la memoria que usa el bot', owner: true, run: listarSubbots },
  { name: 'permitircode', description: 'Da permiso para usar .code', usage: '<@usuario>', owner: true, run: permisoCode },
  { name: 'quitarcode', description: 'Quita el permiso de .code', usage: '<@usuario>', owner: true, run: permisoCode },
  { name: 'listacode', description: 'Lista quién tiene permiso para .code', owner: true, run: permisoCode }
] satisfies Plugin[]
