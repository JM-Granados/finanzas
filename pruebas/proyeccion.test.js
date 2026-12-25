import test from 'node:test';
import assert from 'node:assert/strict';
import { verDeuda } from '../docs/js/deudas.js';
import { sumarMeses } from '../docs/js/fechas.js';
import { proyectar } from '../docs/js/proyeccion.js';
import { resumenTarjeta } from '../docs/js/tarjeta.js';

const HOY = '2026-12-24';
const prestamo = { saldo: 100000000, tasaAnual: 12, cuota: 10000000 };

test('un préstamo termina cuando dice la tabla hecha a mano', () => {
  assert.deepEqual(proyectar(prestamo), { meses: 11, intereses: 5898490 });
  assert.deepEqual(proyectar(prestamo, 20000000, 'una'), { meses: 9, intereses: 3809550 });
});

test('sin intereses solo cuenta el tiempo', () => {
  assert.deepEqual(proyectar({ saldo: 60000, cuota: 10000 }), { meses: 6, intereses: 0 });
  assert.deepEqual(proyectar({ saldo: 60000, cuota: 10000 }, 5000, 'mes'), { meses: 4, intereses: 0 });
  assert.deepEqual(proyectar({ saldo: 60000, cuota: 10000 }, 5000, 'quincena'), { meses: 3, intereses: 0 });
});

test('un abono de cada quincena vale por dos en el mes', () => {
  assert.deepEqual(proyectar(prestamo, 1000000, 'quincena'), proyectar(prestamo, 2000000, 'mes'));
});

test('abonar todo lo que falta termina hoy', () => {
  for (const extra of [prestamo.saldo, prestamo.saldo + 1]) assert.deepEqual(proyectar(prestamo, extra, 'una'), { meses: 0, intereses: 0 });
});

test('si la cuota no baja la deuda lo dice en vez de calcular, y un abono puede arreglarlo', () => {
  const corto = { ...prestamo, cuota: 1000000 };
  assert.equal(proyectar(corto), null);
  assert.ok(proyectar(corto, 100000, 'una').meses > 0);
  assert.equal(proyectar({ ...prestamo, cuota: 900000 }, 100000, 'mes'), null);
  assert.ok(proyectar({ ...prestamo, cuota: 900000 }, 5000000, 'mes').meses > 0);
});

test('nunca da más meses ni más intereses que sin abonar, y coincide con pagar de verdad mes a mes', () => {
  let semilla = 7;
  const azar = (n) => { semilla = (semilla * 48271) % 2147483647; return semilla % n; };
  for (let i = 0; i < 150; i += 1) {
    const saldo = 5000000 + azar(200000000);
    const deuda = {
      id: 'b', clase: 'banco', moneda: 'CRC', saldo, tasaAnual: azar(30), cuota: Math.round(saldo / 30) + azar(9000000),
      proximo: '2027-01-05', diaPago: 5, fecha: '2026-12-10T08:00',
    };
    const extra = azar(6000000);
    const antes = proyectar(deuda);
    const { meses, intereses } = proyectar(deuda, extra, 'mes');
    assert.ok(meses <= antes.meses && intereses <= antes.intereses);
    const pagar = (cuantos) => {
      const movimientos = Array.from({ length: cuantos }, (_, mes) => ({
        id: `m${mes}`, tipo: 'abono_mio', monto: deuda.cuota + extra, moneda: 'CRC', deudaId: 'b', estado: 'ok', fecha: `${sumarMeses(deuda.proximo, mes, 5)}T10:00`,
      }));
      const visto = verDeuda(deuda, movimientos, '2099-01-01', HOY);
      return { saldo: visto.saldo, intereses: [...visto.intereses.values()].reduce((total, interes) => total + interes, 0) };
    };
    assert.ok(pagar(meses - 1).saldo > 0 && pagar(meses).saldo <= 0);
    assert.equal(pagar(meses).intereses, intereses);
  }
});

test('la tasa cero da lo mismo que la tarjeta, aunque el total no se divida exacto', () => {
  const cuenta = { id: 'visa', clase: 'credito', diaCorte: 28, diaPago: 11, fechaInicial: '2026-11-01' };
  for (const [total, plazo, pagado] of [[60000, 6, 0], [10000, 3, 0], [29267899, 12, 0], [60000, 6, 14000], [29267899, 24, 5000000]]) {
    const planes = [{ id: 'p', cuentaId: 'visa', total, moneda: 'CRC', plazo, primerCorte: '2026-12-28', cuotasPagadas: 0 }];
    const abono = (monto, planId) => ({ id: `a${planId}`, tipo: 'traslado', cuentaId: 'bac', destinoId: 'visa', planId, monto, moneda: 'CRC', fecha: `${HOY}T10:00`, estado: 'ok' });
    const ver = (extra) => resumenTarjeta({ cuenta, planes, movimientos: [abono(pagado), abono(extra, 'p')], hoy: HOY, tasa: 500 }).planes[0];
    const plan = ver(0);
    assert.equal(proyectar(plan).meses, plan.restantes);
    for (const extra of [1, 5000, 10000, Math.ceil(total / plazo), Math.ceil(total / 2)]) {
      assert.equal(proyectar(plan, extra, 'una').meses, ver(extra).restantes, `${total}/${plazo} una vez ${extra}`);
      for (const [cada, veces] of [['mes', 1], ['quincena', 2]]) {
        const { meses } = proyectar(plan, extra, cada);
        assert.ok(ver(extra * veces * meses).restantes <= meses, 'ya no debe nada');
        assert.ok(ver(extra * veces * (meses - 1)).restantes > meses - 1, 'un mes antes todavía debía');
      }
    }
  }
});
