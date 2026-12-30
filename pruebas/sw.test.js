import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

test('la app guarda todos sus archivos para abrir sin internet', () => {
  const lista = /\.\.\.\[([\s\S]*?)\]\.map/.exec(readFileSync(new URL('../docs/sw.js', import.meta.url), 'utf8'))[1];
  const guardados = [...lista.matchAll(/'([^']+)'/g)].map(([, nombre]) => `${nombre}.js`);
  const hay = readdirSync(new URL('../docs/js', import.meta.url), { recursive: true }).filter((nombre) => nombre.endsWith('.js'));
  assert.deepEqual(guardados.sort(), hay.sort());
});
