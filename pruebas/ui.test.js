import test from 'node:test';
import assert from 'node:assert/strict';
import { gastoDelDia, resumenDeCorreos, rotulo } from '../docs/js/pantallas/comunes.js';
import { leerMonto } from '../docs/js/registro.js';
import { comoTexto, dinero, momentoLocal } from '../docs/js/ui.js';

test('un monto escrito en un campo se vuelve a leer igual', () => {
  assert.equal(comoTexto(1500000), '15.000');
  assert.equal(comoTexto(29267899), '292.678,99');
  assert.equal(comoTexto(undefined), '');
  for (const monto of [1, 50, 99, 100, 45000, 99999, 100000, 1500000, 29267899, 123456789012]) {
    assert.equal(leerMonto(comoTexto(monto)), monto);
  }
});

test('los céntimos solo se ven cuando existen', () => {
  assert.equal(dinero(1500000), '₡15.000');
  assert.equal(dinero(1500050), '₡15.000,50');
  assert.equal(dinero(-10000, 'USD'), '-$100');
  assert.equal(dinero(0), '₡0');
});

const estado = {
  cuentas: [{ id: 'visa', nombre: 'Visa', clase: 'credito' }, { id: 'bac', nombre: 'BAC', clase: 'debito', moneda: 'CRC' }],
  categorias: [], config: { tasaRef: 500 },
};

test('cada movimiento se titula con lo más concreto que se sabe', () => {
  const base = { tipo: 'gasto', cuentaId: 'visa', categoriaId: 'transporte', subtipoId: 'uber' };
  assert.deepEqual(rotulo(estado, base), { titulo: 'Uber', detalle: 'Transporte · Visa', icono: 'car', color: 'azul' });
  assert.equal(rotulo(estado, { ...base, descripcion: 'Aeropuerto' }).titulo, 'Aeropuerto');
  assert.equal(rotulo(estado, { ...base, descripcion: 'Aeropuerto' }).detalle, 'Transporte · Uber · Visa');
  assert.deepEqual([rotulo(estado, { ...base, subtipoId: undefined }).titulo, rotulo(estado, { ...base, subtipoId: undefined }).detalle], ['Transporte', 'Visa']);
  assert.equal(rotulo(estado, { tipo: 'gasto', cuentaId: 'bac' }).titulo, 'Gasto');
  assert.equal(rotulo(estado, { tipo: 'ajuste_menos', cuentaId: 'bac', descripcion: 'Ajuste sin explicar' }).detalle, 'Ajuste · BAC');
  assert.equal(rotulo(estado, { tipo: 'traslado', cuentaId: 'bac', destinoId: 'visa' }).titulo, 'Pago de Visa');
  assert.equal(rotulo(estado, { tipo: 'traslado', cuentaId: 'visa', destinoId: 'bac' }).titulo, 'Traslado a BAC');
  assert.equal(rotulo(estado, { ...base, estado: 'por_revisar' }).detalle, 'Transporte · Visa · por revisar');
});

test('una categoría creada por la persona también tiene icono', () => {
  const propia = { ...estado, categorias: [{ id: 'x1', nombre: 'Mascotas', subtipos: [] }] };
  assert.deepEqual(rotulo(propia, { tipo: 'gasto', cuentaId: 'bac', categoriaId: 'x1' }), { titulo: 'Mascotas', detalle: 'BAC', icono: 'tag', color: 'gris' });
});

test('el gasto del día suma solo gastos y convierte los dólares', () => {
  const dia = [
    { tipo: 'gasto', monto: 1000, moneda: 'CRC', cuentaId: 'bac' },
    { tipo: 'gasto', monto: 200, moneda: 'USD', cuentaId: 'visa' },
    { tipo: 'gasto', monto: 200, moneda: 'USD', cuentaId: 'bac', montoCuenta: 101000 },
    { tipo: 'gasto', monto: 9000, moneda: 'CRC', cuentaId: 'bac', estado: 'ignorado' },
    { tipo: 'ingreso', monto: 7000, moneda: 'CRC', cuentaId: 'bac' },
    { tipo: 'traslado', monto: 5000, moneda: 'CRC', cuentaId: 'bac', destinoId: 'visa' },
  ];
  assert.equal(gastoDelDia(estado, dia), 1000 + 100000 + 101000);
  assert.equal(gastoDelDia({ ...estado, config: {} }, [dia[1]]), null);
  assert.equal(gastoDelDia(estado, [dia[4]]), 0);
});

test('un SINPE sin concepto dice hacia dónde fue', () => {
  assert.equal(rotulo(estado, { id: 'sinpe-1', tipo: 'gasto', cuentaId: 'bac' }).titulo, 'SINPE enviado');
  assert.equal(rotulo(estado, { id: 'sinpe-1', tipo: 'ingreso', cuentaId: 'bac', descripcion: 'almuerzo' }).detalle, 'SINPE recibido · BAC');
  assert.equal(rotulo(estado, { id: 'sinpe-1', tipo: 'presto', cuentaId: 'bac' }).titulo, 'Presté');
});

test('la hora de los correos sale en hora local', () => {
  assert.match(momentoLocal('2026-12-24T03:10:00.000Z'), /^23 dic\.?, 9:10/);
});

test('un préstamo muestra a la persona, y sus intereses cuentan como gasto del día', () => {
  const conDeudas = { ...estado, deudas: [{ id: 'ana', persona: 'Ana' }] };
  const abono = { id: 'a', tipo: 'abono_mio', monto: 1000, moneda: 'CRC', cuentaId: 'bac', deudaId: 'ana' };
  assert.deepEqual([rotulo(conDeudas, abono).titulo, rotulo(conDeudas, abono).detalle], ['Ana', 'Pagué un préstamo · BAC']);
  assert.equal(rotulo(conDeudas, { ...abono, tipo: 'gasto', cuentaId: undefined, categoriaId: 'finanzas', descripcion: 'Préstamo perdido' }).titulo, 'Ana');
  assert.equal(gastoDelDia(conDeudas, [abono], new Map([['a', 300]])), 300);
  assert.equal(gastoDelDia(conDeudas, [{ ...abono, estado: 'ignorado' }], new Map([['a', 300]])), 0);
});

test('Inicio siempre dice cómo va la lectura de correos', () => {
  const ver = (extra, conectada = true) => {
    const { titulo, detalle, href, color } = resumenDeCorreos({ movimientos: [], correos: [], cuentas: [], deudas: [], config: {}, ...extra }, conectada);
    return [titulo, detalle, href, color];
  };
  const correo = '2026-12-24T17:15:00.000Z';
  assert.deepEqual(ver({}, false), ['Sin conexión con tu hoja', 'No se leen correos ni se guarda copia', '#ajustes', 'naranja']);
  assert.deepEqual(ver({}), ['Correos sin leer todavía', 'Toca para leerlos ahora', '#revisar', 'naranja']);
  const [titulo, detalle, , color] = ver({ correo, sincronizado: correo });
  assert.deepEqual([titulo, color], ['Nada por revisar', 'menta']);
  assert.match(detalle, /^Correos leídos: 24 dic/);
  assert.match(ver({ correo, sincronizado: '2026-12-24T20:15:00.000Z' })[1], /^Los correos no se leen desde/);
  const raro = [{ id: 'c', resultado: 'no_entendido' }];
  assert.deepEqual(ver({ correos: raro, correo, sincronizado: correo }).slice(0, 1), ['1 por revisar']);
  assert.deepEqual(ver({ correos: raro }).slice(0, 2), ['1 por revisar', 'Correos sin leer todavía']);
});
