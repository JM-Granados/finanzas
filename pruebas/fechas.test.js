import test from 'node:test';
import assert from 'node:assert/strict';
import { corteDe, diasDePago, sumarDias, sumarMeses, venceDe } from '../docs/js/fechas.js';

const FERIADOS = ['01-01', '04-11', '05-01', '07-25', '08-02', '08-15', '08-31', '09-15', '12-01', '12-25'];

test('adelanta el pago si cae en fin de semana', () => {
  assert.deepEqual(diasDePago('2026-12-16', '2027-02-28', FERIADOS),
    ['2026-12-31', '2027-01-15', '2027-01-29', '2027-02-15', '2027-02-26']);
  assert.deepEqual(diasDePago('2027-05-01', '2027-05-31', FERIADOS), ['2027-05-14', '2027-05-31']);
});

test('adelanta el pago si cae en feriado, fijo o de una fecha exacta', () => {
  assert.deepEqual(diasDePago('2027-08-01', '2027-09-20', FERIADOS), ['2027-08-13', '2027-08-30', '2027-09-14']);
  assert.deepEqual(diasDePago('2027-04-01', '2027-04-20', ['2027-04-15']), ['2027-04-14']);
});

test('incluye ambos extremos y usa la fecha ya adelantada', () => {
  assert.deepEqual(diasDePago('2027-01-29', '2027-01-29', FERIADOS), ['2027-01-29']);
  assert.deepEqual(diasDePago('2027-01-30', '2027-01-31', FERIADOS), []);
  assert.deepEqual(diasDePago('2027-02-01', '2027-01-01', FERIADOS), []);
});

test('ubica cada compra en su corte', () => {
  assert.equal(corteDe('2026-11-29', 28), '2026-12-28');
  assert.equal(corteDe('2026-11-27', 28), '2026-11-28');
  assert.equal(corteDe('2026-11-28', 28), '2026-11-28');
  assert.equal(corteDe('2026-11-28T23:59', 28), '2026-11-28');
  assert.equal(corteDe('2026-12-29', 28), '2027-01-28');
});

test('usa el último día en los meses cortos', () => {
  assert.equal(corteDe('2027-02-10', 31), '2027-02-28');
  assert.equal(corteDe('2028-02-29', 31), '2028-02-29');
  assert.equal(sumarMeses('2027-02-28', 1, 31), '2027-03-31');
  assert.equal(sumarMeses('2026-12-28', 5, 28), '2027-05-28');
});

test('vence en el primer día de pago posterior al corte', () => {
  assert.equal(venceDe('2026-12-28', 11), '2027-01-11');
  assert.equal(venceDe('2026-12-05', 25), '2026-12-25');
});

test('suma y resta días entre meses', () => {
  assert.equal(sumarDias('2026-12-31', 1), '2027-01-01');
  assert.equal(sumarDias('2027-03-01', -1), '2027-02-28');
});
