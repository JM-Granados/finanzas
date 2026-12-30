import test from 'node:test';
import assert from 'node:assert/strict';
import { aCentimos, aCRC, convertir, formato, repartir } from '../docs/js/dinero.js';

test('lee montos sin perder céntimos', () => {
  assert.equal(aCentimos('314,567.89'), 31456789);
  assert.equal(aCentimos('49.88'), 4988);
  assert.equal(aCentimos('1.1'), 110);
  assert.equal(aCentimos(' 1,000,000 '), 100000000);
  assert.equal(aCentimos('15000'), 1500000);
});

test('rechaza un monto que ya no se puede guardar exacto', () => {
  assert.equal(aCentimos('90071992547409.91'), Number.MAX_SAFE_INTEGER);
  assert.throws(() => aCentimos('90071992547409.92'), /muy grande/);
});

test('rechaza lo que no es un monto claro', () => {
  for (const texto of ['abc', '', '-5', '15.000', '15,50', '1,0000', '1.234,56', '1e5']) {
    assert.throws(() => aCentimos(texto), /monto/, texto);
  }
});

test('convierte dólares a colones con el tipo de cambio', () => {
  assert.equal(aCRC(12500, 'USD', 442.75), 5534375);
  assert.equal(aCRC(5000, 'CRC', 442.75), 5000);
  assert.equal(aCRC(5000, 'CRC'), 5000);
  assert.equal(aCRC(0, 'USD'), 0);
});

test('no inventa un tipo de cambio ni acepta otra moneda', () => {
  assert.throws(() => aCRC(100, 'USD'), /tipo de cambio/);
  assert.throws(() => aCRC(100, 'USD', 0), /tipo de cambio/);
  assert.throws(() => aCRC(100, 'EUR', 500), /Moneda/);
});

test('reparte sin perder céntimos y deja el residuo en la última parte', () => {
  assert.deepEqual(repartir(31456789, 6), [5242798, 5242798, 5242798, 5242798, 5242798, 5242799]);
  assert.deepEqual(repartir(2, 3), [0, 0, 2]);
});

test('muestra los montos como se escriben en Costa Rica', () => {
  assert.equal(formato(31456789, 'CRC'), '₡314.567,89');
  assert.equal(formato(4988, 'USD'), '$49,88');
  assert.equal(formato(5, 'CRC'), '₡0,05');
  assert.equal(formato(-150000000, 'CRC'), '-₡1.500.000,00');
});

test('convertir va en los dos sentidos y siempre da céntimos enteros', () => {
  assert.equal(convertir(1000, 'USD', 'CRC', 442.75), 442750);
  assert.equal(convertir(500000, 'CRC', 'USD', 442.75), 1129);
  assert.equal(convertir(1000, 'USD', 'USD'), 1000);
});
