import { readFileSync } from 'node:fs';
import vm from 'node:vm';

export function cargarServidor(archivos, globales = {}) {
  const contexto = vm.createContext({ console: { error() {}, log() {} }, ...globales });
  for (const archivo of archivos) {
    const ruta = new URL(`../servidor/${archivo}`, import.meta.url);
    vm.runInContext(readFileSync(ruta, 'utf8'), contexto, { filename: archivo });
  }
  return contexto;
}
