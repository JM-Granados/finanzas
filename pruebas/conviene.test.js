import test from 'node:test';
import assert from 'node:assert/strict';
import { conviene, cuentasHasta, loQuePasaEn, tramosDe } from '../docs/js/conviene.js';
import { explicar, preguntaParaIA } from '../docs/js/pantallas/conviene.js';

const HOY = '2026-12-17';
const mil = (miles) => miles * 100000;
const bac = { id: 'bac', nombre: 'BAC', clase: 'debito', moneda: 'CRC', saldoInicial: mil(150), fechaInicial: '2026-12-15T08:00' };
const visa = { id: 'visa', nombre: 'Visa', clase: 'credito', diaCorte: 28, diaPago: 11, fechaInicial: '2026-12-01T08:00', limite: { monto: mil(100), moneda: 'CRC' } };
const comida = { id: 'comida', nombre: 'Comida', subtipos: [], presupuesto: { monto: mil(60) } };
const salud = { id: 'salud', nombre: 'Salud', subtipos: [{ id: 'farmacia', nombre: 'Farmacia', presupuesto: { monto: mil(10) } }, { id: 'citas', nombre: 'Citas' }] };
const internet = { id: 'net', nombre: 'Internet', monto: mil(20), moneda: 'CRC', dia: 5, cadaMeses: 1, proximo: '2027-01-05' };
const fiesta = { id: 'fin-de-anio-2026', nombre: 'Fin de año', monto: mil(25), moneda: 'CRC', fecha: '2026-12-30', estado: 'activo' };
const hacer = (extra = {}, config = {}) => ({
  cuentas: [bac, visa], movimientos: [], planes: [], deudas: [], fijos: [internet], apartados: [fiesta], categorias: [comida, salud], correos: [], dolar: [],
  config: { feriados: ['12-25', '01-01'], tasaRef: 500, quincena: { monto: mil(100), moneda: 'CRC', cuentaId: 'bac' }, ...config }, ...extra,
});
const compra = (miles, extra) => ({ monto: mil(miles), moneda: 'CRC', ...extra });
const saldo = (miles) => ({ cuentas: [{ ...bac, saldoInicial: mil(miles) }, visa] });
const enMiles = (lista) => lista.map((monto) => monto / 100000);

test('mira cada quincena que viene: lo que entra, los pagos, tus topes y tus fechas', () => {
  const { tienes, tramos } = tramosDe(hacer(), HOY);
  assert.equal(tienes, mil(150));
  assert.deepEqual(tramos.map(({ desde, hasta }) => [desde, hasta]), [
    ['2026-12-15', '2026-12-30'], ['2026-12-31', '2027-01-14'], ['2027-01-15', '2027-01-28'],
  ]);
  assert.deepEqual(enMiles(tramos.map(({ queda }) => queda)), [55, 65, 95]);
  assert.deepEqual(enMiles(tramos.map(({ gastos }) => gastos)), [70, 70, 70]);
  assert.deepEqual(tramos.map(({ pagos }) => pagos.map(({ nombre }) => nombre)), [['Fin de año'], ['Quincena', 'Internet'], ['Quincena']]);
});

test('no cuenta dos veces lo que ya gastaste, ni un pago fijo que ya va en su tope', () => {
  const gasto = { id: 'g', tipo: 'gasto', monto: mil(45), moneda: 'CRC', cuentaId: 'bac', fecha: `${HOY}T10:00`, estado: 'ok', categoriaId: 'comida' };
  assert.deepEqual(enMiles(tramosDe(hacer({ movimientos: [gasto] }), HOY).tramos.map(({ gastos, queda }) => [gastos, queda]).flat()), [25, 55, 70, 65, 70, 95]);
  const pasado = { ...gasto, monto: mil(80) };
  assert.equal(tramosDe(hacer({ movimientos: [pasado] }), HOY).tramos[0].gastos, mil(10), 'si ya te pasaste no devuelve plata');
  const conTope = hacer({ fijos: [{ ...internet, categoriaId: 'salud', subtipoId: 'farmacia', monto: mil(8) }] });
  assert.deepEqual(enMiles(tramosDe(conTope, HOY).tramos.map(({ gastos }) => gastos)), [70, 62, 70]);
});

test('cuenta los otros ingresos que esperas, y lo que falta de los de ahora', () => {
  const ingresos = { id: 'ingresos', nombre: 'Ingresos', subtipos: [{ id: 'mama', nombre: 'Mamá', presupuesto: { monto: mil(30) } }, { id: 'renta', nombre: 'Renta', presupuesto: { monto: mil(50), alMes: 30 } }] };
  const entro = { id: 'i', tipo: 'ingreso', monto: mil(12), moneda: 'CRC', cuentaId: 'bac', fecha: `${HOY}T09:00`, estado: 'ok', categoriaId: 'ingresos', subtipoId: 'mama' };
  const { tramos } = tramosDe(hacer({ categorias: [comida, salud, ingresos], movimientos: [entro] }), HOY);
  assert.deepEqual(enMiles(tramos.map(({ otros }) => otros)), [18, 80, 30]);
  assert.equal(tramos[0].queda, mil(55 + 30));
  const estado = hacer({ categorias: [comida, salud, ingresos], movimientos: [entro] });
  const r = conviene(estado, HOY, compra(200));
  assert.deepEqual(enMiles(r.ahora.camino.map(({ entra }) => entra)), [18, 180, 130]);
  assert.equal(cuentasHasta(r, { ...r.ahora, ...r.ahora.camino[1] }).entra, mil(198));
  const deMas = hacer({ categorias: [comida, salud, ingresos], movimientos: [{ ...entro, monto: mil(45) }] });
  assert.equal(tramosDe(deMas, HOY).tramos[0].otros, 0, 'si entró de más no resta');
});

test('sin quincena, tarjeta ni pagos también responde', () => {
  const { tramos } = tramosDe(hacer({ cuentas: [bac], fijos: [], apartados: [], categorias: [comida] }, { quincena: undefined }), HOY);
  assert.ok(tramos.length >= 1);
  assert.equal(tramos[0].queda, mil(90));
  const r = conviene(hacer({ cuentas: [bac], fijos: [], apartados: [], categorias: [{ ...comida, presupuesto: undefined }] }, { quincena: undefined }), HOY, compra(150));
  assert.deepEqual([r.veredicto, r.ahora.queda, r.medio.clase], ['dale', 0, 'debito']);
});

test('cuenta lo atrasado, lo apartado, y el tope de una categoría con tipos', () => {
  const vencida = { ...visa, deudaInicial: [{ corte: '2026-11-28', monto: mil(1), moneda: 'CRC' }] };
  assert.deepEqual(tramosDe(hacer({ cuentas: [bac, vencida] }), HOY).tramos[0].pagos.map(({ nombre }) => nombre), ['Visa', 'Fin de año']);
  assert.equal(tramosDe(hacer({ apartados: [{ id: 'a', nombre: 'Viaje', monto: mil(10), moneda: 'CRC', estado: 'activo' }] }), HOY).tienes, mil(140));
  const conTipos = hacer({ cuentas: [bac], categorias: [{ ...comida, subtipos: [{ id: 'super', nombre: 'Súper' }] }] });
  assert.equal(tramosDe(conTipos, HOY).tramos[0].gastos, mil(60));
  assert.equal(conviene(conTipos, HOY, compra(65, { categoriaId: 'comida', subtipoId: 'super' })).ahora.extra, mil(5));
});

test('mira hasta la quincena en que se paga la tarjeta', () => {
  const alFinal = '2026-12-29';
  const r = conviene(hacer(), alFinal, compra(95));
  assert.equal(r.medio.vence, '2027-02-11');
  assert.deepEqual(r.ahora.camino.map(({ tramo, compra: suya }) => [tramo.desde, suya / 100000]), [['2026-12-15', 0], ['2026-12-31', 0], ['2027-01-15', 0], ['2027-01-29', 95], ['2027-02-15', 95]]);
  assert.deepEqual(cuentasHasta(r, r.ahora.camino.at(-1)).pagos.nombres, ['Internet'], 'un pago de cada mes se nombra una vez');
  const elUltimoDia = conviene(hacer({ cuentas: [bac, { ...visa, diaPago: 14 }] }), HOY, compra(45));
  assert.deepEqual(elUltimoDia.ahora.camino.map(({ compra: suya }) => suya / 100000), [0, 45, 45]);
});

test('dale cuando te queda un colchón después de todo lo que viene', () => {
  const r = conviene(hacer(), HOY, compra(45));
  assert.deepEqual([r.veredicto, r.espera], ['dale', undefined]);
  assert.deepEqual([r.ahora.queda, r.ahora.tramo.hasta], [mil(20), '2027-01-14'], 'pega cuando se paga la tarjeta');
  assert.deepEqual([r.medio.clase, r.medio.cuenta.id, r.medio.vence], ['credito', 'visa', '2027-01-11']);
  assert.equal(conviene(hacer(), HOY, compra(55)).veredicto, 'dale', 'justo el colchón');
});

test('mejor espera cuando hoy quedas corto y en otra quincena no', () => {
  const r = conviene(hacer(saldo(100)), HOY, compra(4));
  assert.deepEqual([r.veredicto, r.ahora.queda, r.ahora.tramo.hasta], ['espera', mil(5), '2026-12-30']);
  assert.deepEqual([r.espera.desde, r.espera.queda], ['2026-12-31', mil(11)]);
  assert.equal(conviene(hacer(saldo(100)), HOY, compra(5)).espera.desde, '2026-12-31', 'con el colchón exacto');
  assert.equal(conviene(hacer(saldo(100)), HOY, compra(6)).espera.desde, '2027-01-15');
});

test('te alcanza pero quedas justo, o no te conviene si nunca alcanza', () => {
  const siempreJusto = hacer({ ...saldo(105), fijos: [{ ...internet, monto: mil(30), quincenal: true, cadaMeses: 1, dia: 31, proximo: '2026-12-31' }] });
  assert.deepEqual(enMiles(tramosDe(siempreJusto, HOY).tramos.map(({ queda }) => queda)), [10, 10, 10]);
  assert.deepEqual([conviene(siempreJusto, HOY, compra(4)).veredicto, conviene(siempreJusto, HOY, compra(4)).ahora.queda], ['justo', mil(6)]);
  const no = conviene(siempreJusto, HOY, compra(11));
  assert.deepEqual([no.veredicto, no.ahora.queda, no.espera], ['no', mil(-1), undefined]);
  assert.equal(conviene(siempreJusto, HOY, compra(10)).veredicto, 'justo');
});

test('si hoy no alcanza, dice cuándo sí aunque quedes justo', () => {
  const r = conviene(hacer(saldo(95)), HOY, compra(35));
  assert.deepEqual([r.veredicto, r.espera.desde, r.espera.queda], ['espera', '2027-01-15', mil(5)]);
});

const quiere = (ideal, minimo) => ({ quincena: { monto: mil(100), moneda: 'CRC', cuentaId: 'bac', ideal: ideal && mil(ideal), minimo: minimo && mil(minimo) } });

test('usa lo ideal y lo mínimo que quieres que te quede', () => {
  const en = (miles, config, extra) => { const { veredicto, ahora, espera } = conviene(hacer(extra, config), HOY, compra(miles)); return [veredicto, ahora.queda / 100000, espera?.desde]; };
  const sinEspera = { fijos: [{ ...internet, monto: mil(30), quincenal: true, cadaMeses: 1, dia: 31, proximo: '2026-12-31' }] };
  assert.deepEqual(en(25, quiere(30, 12), sinEspera), ['dale', 30, undefined], 'justo lo ideal');
  assert.deepEqual(en(26, quiere(30, 12), sinEspera), ['justo', 29, undefined]);
  assert.deepEqual(en(43, quiere(30, 12), sinEspera), ['justo', 12, undefined], 'justo lo mínimo');
  assert.deepEqual(en(44, quiere(30, 12), sinEspera), ['no', 11, undefined], 'alcanza, pero queda menos de lo mínimo');
  assert.deepEqual(en(36, quiere(30, 12)), ['espera', 29, '2027-01-15']);
  assert.deepEqual(en(70, quiere(30, 12)), ['espera', -5, '2027-01-15'], 'esperar llega a lo mínimo aunque no a lo ideal');
  assert.deepEqual(en(83, quiere(30, 12)), ['espera', -18, '2027-01-15'], 'esperar llega justo a lo mínimo');
  assert.deepEqual(en(84, quiere(30, 12)), ['no', -19, undefined], 'esperar tampoco llega a lo mínimo');
});

test('si solo escribes uno de los dos, el otro sale solo', () => {
  const deja = (config) => { const { ideal, minimo } = conviene(hacer({}, config), HOY, compra(4)); return [ideal, minimo]; };
  assert.deepEqual(deja({}), [mil(10), 0], 'sin escribir nada sigue siendo el 10 %');
  assert.deepEqual(deja(quiere(30)), [mil(30), 0]);
  assert.deepEqual(deja(quiere(undefined, 4)), [mil(10), mil(4)]);
  assert.deepEqual(deja(quiere(undefined, 25)), [mil(25), mil(25)], 'lo ideal nunca es menos que lo mínimo');
  assert.deepEqual(deja({ quincena: undefined }), [0, 0]);
  assert.deepEqual(deja({ quincena: { monto: 40000, moneda: 'USD', cuentaId: 'bac', ideal: 6000, minimo: 2000 } }), [mil(30), mil(10)], 'van en la moneda de la quincena');
});

test('lo que cabe en el tope de su categoría ya estaba contado', () => {
  const extra = (miles, donde) => {
    const { ahora } = conviene(hacer(), HOY, compra(miles, donde));
    return [ahora.extra / 100000, ahora.tope && ahora.tope / 100000];
  };
  assert.deepEqual(extra(40, { categoriaId: 'comida' }), [0, 60]);
  assert.deepEqual(extra(75, { categoriaId: 'comida' }), [15, 60]);
  assert.deepEqual(extra(12, { categoriaId: 'salud', subtipoId: 'farmacia' }), [2, 10]);
  assert.deepEqual(extra(12, { categoriaId: 'salud', subtipoId: 'citas' }), [12, undefined], 'ese tipo no tiene tope');
  assert.deepEqual(extra(12, {}), [12, undefined]);
  const pasado = { id: 'g', tipo: 'gasto', monto: mil(70), moneda: 'CRC', cuentaId: 'bac', fecha: `${HOY}T10:00`, estado: 'ok', categoriaId: 'comida' };
  assert.equal(conviene(hacer({ movimientos: [pasado] }), HOY, compra(5, { categoriaId: 'comida' })).ahora.extra, mil(5), 'si ya te pasaste, es todo extra');
});

test('un tipo que se llama igual que su categoría no se confunde', () => {
  const gemela = { id: 'salud', nombre: 'Salud', subtipos: [{ id: 'salud', nombre: 'Salud', presupuesto: { monto: mil(10) } }, { id: 'citas', nombre: 'Citas' }] };
  const extra = (subtipoId) => conviene(hacer({ categorias: [gemela] }), HOY, compra(12, { categoriaId: 'salud', subtipoId })).ahora.extra;
  assert.deepEqual([extra('salud'), extra('citas'), extra(undefined)], [mil(2), mil(12), mil(12)]);
});

test('si es para una fecha, sale de lo que presupuestaste para ella', () => {
  const para = (miles, extra) => conviene(hacer(extra), HOY, compra(miles, { categoriaId: 'comida', apartadoId: 'fin-de-anio-2026' }));
  assert.deepEqual([para(20).ahora.extra, para(20).ahora.tope, para(30).ahora.extra], [0, mil(25), mil(5)]);
  const lejos = { ...fiesta, id: 'navidad-2026', fecha: '2027-01-10' };
  const r = conviene(hacer({ cuentas: [bac], apartados: [lejos] }), HOY, compra(20, { apartadoId: 'navidad-2026' }));
  assert.deepEqual([r.ahora.extra, r.ahora.queda, r.ahora.compra, r.ahora.tramo.hasta], [0, mil(60), mil(20), '2026-12-30'], 'comprar antes adelanta la plata');
  assert.equal(conviene(hacer({ apartados: [{ ...fiesta, estado: 'liberado' }] }), HOY, compra(20, { apartadoId: 'fin-de-anio-2026' })).ahora.extra, mil(20));
});

test('para una fecha cuenta su presupuesto hasta ese día, y después el tope', () => {
  const conDebito = conviene(hacer({ cuentas: [bac] }), HOY, compra(20, { apartadoId: fiesta.id }));
  assert.deepEqual([conDebito.ahora.compra, conDebito.ahora.queda], [0, mil(55)], 'ese mismo día todavía es de la fecha');
  const antes = { ...fiesta, fecha: '2026-12-20' };
  const { ahora, espera } = conviene(hacer({ cuentas: [{ ...bac, saldoInicial: mil(100) }], apartados: [antes] }), HOY, compra(50, { categoriaId: 'comida', apartadoId: fiesta.id }));
  assert.deepEqual([ahora.queda, espera.desde, espera.queda], [mil(-20), '2026-12-31', mil(15)]);
});

test('si ya gastaste todo lo de la fecha, no usa el tope de la categoría', () => {
  const gastado = { id: 'g', tipo: 'gasto', monto: mil(25), moneda: 'CRC', cuentaId: 'bac', fecha: `${HOY}T08:00`, estado: 'ok', categoriaId: 'comida', apartadoId: fiesta.id };
  const pedida = compra(10, { categoriaId: 'comida', apartadoId: fiesta.id });
  const { ahora } = conviene(hacer({ cuentas: [bac], movimientos: [gastado] }), HOY, pedida);
  assert.deepEqual([ahora.tope, ahora.extra], [0, mil(10)]);
  const luego = tramosDe(hacer({ cuentas: [bac], movimientos: [gastado, { ...gastado, ...pedida, id: 'h' }] }), HOY);
  assert.deepEqual(ahora.camino.map(({ queda }) => queda), luego.tramos.map(({ queda }) => queda), 'comprarla de verdad da lo mismo');
});

test('con débito si a la tarjeta no le cabe o tiene un pago vencido', () => {
  const llena = { id: 'c', tipo: 'gasto', monto: mil(90), moneda: 'CRC', cuentaId: 'visa', fecha: '2026-12-16T10:00', estado: 'ok' };
  const holgado = { cuentas: [{ ...bac, saldoInicial: mil(500) }, visa] };
  const cupo = conviene(hacer({ ...holgado, movimientos: [llena] }), HOY, compra(11)).medio;
  assert.deepEqual([cupo.clase, cupo.cuenta.id, cupo.porque, cupo.cupo, cupo.tarjeta.id], ['debito', 'bac', 'cupo', mil(10), 'visa']);
  assert.equal(conviene(hacer({ ...holgado, movimientos: [llena] }), HOY, compra(10)).medio.clase, 'credito', 'cabe justo');
  const vencida = { ...visa, deudaInicial: [{ corte: '2026-11-28', monto: mil(1), moneda: 'CRC' }] };
  const atrasada = conviene(hacer({ cuentas: [holgado.cuentas[0], vencida] }), HOY, compra(11)).medio;
  assert.deepEqual([atrasada.clase, atrasada.porque, atrasada.tarjeta.id], ['debito', 'atrasada', 'visa']);
  assert.equal(conviene(hacer({ cuentas: [holgado.cuentas[0], { ...visa, limite: undefined }] }), HOY, compra(300)).medio.clase, 'credito', 'sin límite anotado');
});

test('entre varias tarjetas elige la que da más días, y nunca una cerrada ni un ahorro', () => {
  const cashback = { ...visa, id: 'cash', nombre: 'Cashback', diaCorte: 16, diaPago: 2 };
  const de = (cuentas, miles = 10) => conviene(hacer({ cuentas }), HOY, compra(miles)).medio;
  assert.deepEqual([de([bac, visa, cashback]).cuenta.id, de([bac, visa, cashback]).vence], ['cash', '2027-02-02']);
  assert.equal(de([bac, { ...visa, terminado: '2026-12-10' }]).clase, 'debito');
  const ahorro = { ...bac, id: 'mm', clase: 'ahorro', saldoInicial: mil(900) };
  const efectivo = { ...bac, id: 'efe', efectivo: true, saldoInicial: mil(5) };
  assert.equal(de([efectivo, bac, ahorro]).cuenta.id, 'bac');
  assert.deepEqual([de([efectivo, bac, ahorro], 151).clase, conviene(hacer({ cuentas: [efectivo, bac, ahorro] }), HOY, compra(151)).veredicto], ['ninguno', 'no']);
});

test('ni una que cerraste con deuda, ni una con dólares vencidos', () => {
  const con = (cuenta) => conviene(hacer({ cuentas: [{ ...bac, saldoInicial: mil(500) }, cuenta] }), HOY, compra(5)).medio;
  assert.equal(con({ ...visa, terminado: true, deudaInicial: [{ corte: '2026-12-28', monto: mil(1), moneda: 'CRC' }] }).clase, 'debito');
  assert.deepEqual([con({ ...visa, deudaInicial: [{ corte: '2026-11-28', monto: 500, moneda: 'USD' }] })].map(({ clase, porque }) => [clase, porque]), [['debito', 'atrasada']]);
  const enDolares = { ...bac, id: 'usd', nombre: 'Dólares', moneda: 'USD', saldoInicial: 40000 };
  assert.equal(conviene(hacer({ cuentas: [bac, enDolares] }), HOY, compra(5)).medio.cuenta.id, 'usd', 'compara los saldos en colones');
});

test('los dólares se comparan en colones, y usan el cupo del BAC', () => {
  const enDolares = { ...visa, limite: { monto: 10000, moneda: 'USD' } };
  const de = (monto) => conviene(hacer({ cuentas: [bac, enDolares] }), HOY, { monto, moneda: 'USD' });
  assert.deepEqual([de(8000).medio.clase, de(8000).ahora.extra], ['credito', mil(40)]);
  assert.equal(de(10001).medio.clase, 'debito');
});

test('las cuentas suman justo lo que te queda', () => {
  const r = conviene(hacer(saldo(100)), HOY, compra(6));
  const { tienes, entra, pagos, fechas, gastos } = cuentasHasta(r, r.ahora);
  assert.deepEqual(enMiles([tienes, entra, pagos.monto, fechas.monto, gastos]), [100, 0, 0, 25, 70]);
  const luego = conviene(hacer(), HOY, compra(95));
  const suyas = cuentasHasta(luego, luego.ahora);
  assert.deepEqual([suyas.pagos.nombres, suyas.fechas.nombres], [['Internet'], ['Fin de año']]);
  for (const cual of [r, luego]) {
    const { tienes: a, entra: b, pagos: c, fechas: d, gastos: e, compra: f } = cuentasHasta(cual, cual.ahora);
    assert.equal(a + b - c.monto - d.monto - e - f, cual.ahora.queda);
  }
});

test('preguntar no cambia tus datos, y pide un monto', () => {
  const estado = hacer();
  const antes = structuredClone(estado);
  conviene(estado, HOY, compra(10, { categoriaId: 'comida' }));
  assert.deepEqual(estado, antes);
  assert.throws(() => conviene(estado, HOY, compra(0)), /mayor que cero/);
});

const decir = (estado, pedida) => explicar(estado, HOY, { que: 'Proteína', ...pedida });
const lineas = (filas) => filas.map(({ titulo, detalle, valor }) => [titulo, detalle, valor].filter(Boolean).join(' | ').replaceAll('\u00a0', ' '));

test('explica el dale con las cuentas completas y con qué pagar', () => {
  const r = decir(hacer(), compra(45));
  assert.deepEqual([r.titulo, r.detalle, r.color], ['Dale, te alcanza', 'Lo menos que te queda es ₡20.000, antes del 15 ene', 'menta']);
  assert.equal(r.hasta, '14 ene');
  assert.deepEqual(lineas(r.filas), [
    'Tienes hoy | ₡150.000', 'Te entra | Tu quincena | +₡100.000', 'Pagos y cuotas | Internet | −₡20.000', 'Tus gastos de siempre | Lo que queda de tus topes | −₡140.000',
    'Fin de año | Lo que apartaste | −₡25.000', 'Proteína | −₡45.000', 'Te quedan | ₡20.000',
  ]);
  assert.equal(r.espera, undefined);
  assert.deepEqual([r.pago.titulo, ...lineas([r.pago.fila])], ['Págala así', 'Con crédito: Visa | Se paga el 11 ene, en 25 días. Págala completa para no pagar intereses']);
});

test('enseña cómo quedas cada quincena que viene si la compras', () => {
  assert.deepEqual(lineas(decir(hacer(), compra(45)).camino), [
    '15 al 30 dic | Sale ₡95.000 | ₡55.000', '31 dic al 14 ene | Entra ₡100.000 · sale ₡135.000 con tu compra | ₡20.000', '15 al 28 ene | Entra ₡100.000 · sale ₡70.000 | ₡50.000',
  ]);
  const conDebito = decir(hacer({ ...saldo(100), cuentas: [{ ...bac, saldoInicial: mil(100) }] }), compra(35));
  assert.deepEqual(lineas(conDebito.camino).slice(0, 2), ['15 al 30 dic | Sale ₡130.000 con tu compra | −₡30.000', '31 dic al 14 ene | Entra ₡100.000 · sale ₡90.000 | −₡20.000']);
  assert.deepEqual(conDebito.camino.map(({ clase }) => clase).slice(0, 2), ['mal', 'mal']);
  const quieto = decir(hacer({ cuentas: [bac], fijos: [], apartados: [], categorias: [] }, { quincena: undefined }), compra(10, { apartadoId: 'x' }));
  assert.equal(lineas(quieto.camino)[1].includes('No entra ni sale nada'), true);
});

const dentro = ({ camino }) => camino.map(({ filas }) => lineas(filas));

test('cada quincena dice de qué está hecha', () => {
  assert.deepEqual(dentro(decir(hacer(), compra(45))).slice(0, 2), [
    ['Fin de año | 30 dic | −₡25.000', 'Comida | Lo que queda de su tope | −₡60.000', 'Salud | Farmacia ₡10.000 | −₡10.000'],
    ['Quincena | 31 dic | +₡100.000', 'Internet | 5 ene | −₡20.000', 'Comida | Lo que queda de su tope | −₡60.000', 'Salud | Farmacia ₡10.000 | −₡10.000', 'Proteína | Se paga el 11 ene | −₡45.000'],
  ]);
  const ingresos = { id: 'ingresos', nombre: 'Ingresos', subtipos: [{ id: 'mama', nombre: 'Mamá', presupuesto: { monto: mil(30) } }] };
  const gasto = { id: 'g', tipo: 'gasto', monto: mil(12), moneda: 'CRC', cuentaId: 'visa', fecha: '2026-12-01T10:00', estado: 'ok', categoriaId: 'comida' };
  const otra = hacer({ categorias: [comida, ingresos], movimientos: [gasto], apartados: [], fijos: [{ ...internet, proximo: '2026-12-16' }] });
  assert.deepEqual(dentro(decir(otra, compra(4, { categoriaId: 'comida' }))).slice(0, 2), [
    ['Otros ingresos | Lo que esperas | +₡30.000', 'Internet | Venció el 16 dic | −₡20.000', 'Comida | Lo que queda de su tope | −₡60.000'],
    ['Quincena | 31 dic | +₡100.000', 'Otros ingresos | Lo que esperas | +₡30.000', 'Internet | 5 ene | −₡20.000', 'Pago de Visa | 11 ene | −₡12.000', 'Comida | Lo que queda de su tope | −₡60.000'],
  ], 'lo que cabe en el tope no se resta dos veces');
  const quieto = decir(hacer({ cuentas: [bac], fijos: [], apartados: [], categorias: [] }, { quincena: undefined }), compra(10, { apartadoId: 'x' }));
  assert.deepEqual(dentro(quieto)[1], []);
  assert.equal(dentro(explicar(hacer(), HOY, { que: '', ...compra(45) }))[1].at(-1), 'Esta compra | Se paga el 11 ene | −₡45.000');
});

test('si la compra ya pagó parte de una fecha, su quincena lo dice', () => {
  const { camino } = decir(hacer({ cuentas: [{ ...bac, saldoInicial: mil(300) }], apartados: [{ ...fiesta, fecha: '2027-01-10' }] }), compra(15, { apartadoId: fiesta.id }));
  assert.deepEqual(lineas(camino[0].filas).at(-1), 'Proteína | −₡15.000');
  assert.deepEqual(lineas(camino[1].filas).filter((fila) => /Fin de año/.test(fila)), ['Fin de año | 10 ene | −₡25.000', 'Ya pagado de Fin de año | Con tu compra | +₡15.000']);
});

test('lo de adentro suma justo lo que entra y lo que sale', () => {
  const ingresos = { id: 'ingresos', nombre: 'Ingresos', subtipos: [{ id: 'mama', nombre: 'Mamá', presupuesto: { monto: mil(30) } }] };
  for (const extra of [{}, saldo(20), { categorias: [comida, salud, ingresos] }, { cuentas: [bac] }]) {
    for (const datos of [{}, { categoriaId: 'comida' }, { apartadoId: fiesta.id }, { categoriaId: 'salud', subtipoId: 'farmacia' }]) {
      const { ahora } = conviene(hacer(extra), HOY, compra(35, datos));
      ahora.camino.forEach((cada, i) => {
        const { pagos, otros, gastos, compra: suya } = loQuePasaEn(cada, ahora.camino[i - 1]);
        assert.equal([...pagos, ...gastos].reduce((va, { monto }) => va + monto, 0) + otros + suya, cada.entra - cada.sale);
        assert.ok(gastos.every(({ monto, tipos }) => monto < 0 && (!tipos.length || tipos.reduce((va, { queda }) => va + queda, 0) === -monto)));
      });
    }
  }
});

test('el día de pago cuenta con tu quincena, y al siguiente avisa que falta confirmarla', () => {
  const estado = hacer({ cuentas: [{ ...bac, fechaInicial: '2026-12-10T08:00' }, visa] });
  const [hoy, manana] = ['2026-12-15', '2026-12-16'].map((dia) => explicar(estado, dia, { que: 'Q', ...compra(4) }));
  assert.equal(lineas(hoy.camino[0].filas)[0], 'Quincena | 15 dic | +₡100.000');
  assert.deepEqual(hoy.notas, []);
  assert.equal(lineas(manana.camino[0].filas).some((fila) => fila.startsWith('Quincena')), false);
  assert.match(manana.notas[0], /no has confirmado tu quincena/);
});

test('el camino suma quincena a quincena, y el más bajo es el del veredicto', () => {
  for (const [estado, miles] of [[hacer(), 45], [hacer(), 95], [hacer(saldo(100)), 6], [hacer(saldo(95)), 35]]) {
    const { ahora, tienes } = conviene(estado, HOY, compra(miles));
    assert.equal(Math.min(...ahora.camino.map(({ queda }) => queda)), ahora.queda);
    assert.equal(ahora.camino.reduce((va, { entra, sale }) => va + entra - sale, tienes), ahora.camino.at(-1).queda);
    assert.ok(ahora.camino.every(({ entra, sale }) => entra >= 0 && sale >= 0));
  }
  const [primera] = conviene(hacer(saldo(100)), HOY, compra(6)).espera.camino;
  assert.deepEqual([primera.tramo.desde, ...enMiles([primera.entra, primera.sale])], ['2027-01-15', 100, 76]);
});

test('explica por qué esperar, y qué pasa si la compras hoy', () => {
  const r = decir(hacer(saldo(100)), compra(4));
  assert.deepEqual([r.titulo, r.detalle], ['Mejor espera al 31 dic', 'Hoy lo menos que te queda es ₡5.000, antes del 31 dic. Lo ideal es dejar ₡10.000']);
  assert.ok(lineas(r.filas).includes('Proteína | Todavía no pesa: se paga el 11 ene'));
  assert.deepEqual(lineas([r.espera]), ['Si esperas al 31 dic | Lo menos que te queda | ₡11.000']);
  assert.equal(r.pago.titulo, 'Si la compras hoy, págala así');
  const corto = decir(hacer(saldo(95)), compra(35));
  assert.equal(corto.detalle, 'Hoy te faltarían ₡25.000 antes del 15 ene');
  assert.deepEqual(lineas(corto.filas).at(-1), 'Te faltan | ₡25.000');
  assert.equal(corto.filas.at(-1).clase, 'mal');
  assert.equal(corto.pago, undefined, 'si no alcanza no dice con qué pagar');
});

test('explica cuando quedas justo y cuando no conviene', () => {
  const siempreJusto = hacer({ ...saldo(105), fijos: [{ ...internet, monto: mil(30), quincenal: true, cadaMeses: 1, dia: 31, proximo: '2026-12-31' }] });
  assert.deepEqual([decir(siempreJusto, compra(4)).titulo, decir(siempreJusto, compra(4)).color], ['Te alcanza, pero quedas justo', 'amarillo']);
  assert.equal(decir(siempreJusto, compra(4)).detalle, 'Lo menos que te queda es ₡6.000, antes del 15 ene. Lo ideal es dejar ₡10.000');
  assert.deepEqual([decir(siempreJusto, compra(11)).titulo, decir(siempreJusto, compra(11)).color], ['No te conviene', 'rojo']);
  const sinCon = decir(hacer({ cuentas: [bac] }), compra(151));
  assert.deepEqual([sinCon.titulo, sinCon.detalle], ['No te conviene', 'Hoy te faltarían ₡96.000 antes del 31 dic']);
});

test('explica cuando te queda plata, pero menos de lo mínimo', () => {
  const fijos = [{ ...internet, monto: mil(30), quincenal: true, cadaMeses: 1, dia: 31, proximo: '2026-12-31' }];
  const no = decir(hacer({ fijos }, quiere(30, 12)), compra(44));
  assert.deepEqual([no.titulo, no.detalle], ['No te conviene', 'Hoy lo menos que te queda es ₡11.000, antes del 15 ene. Lo mínimo es dejar ₡12.000']);
  assert.deepEqual([no.pago, no.notas], [undefined, []]);
  const espera = decir(hacer({}, quiere(30, 25)), compra(45));
  assert.deepEqual([espera.titulo, espera.detalle], ['Mejor espera al 15 ene', 'Hoy lo menos que te queda es ₡20.000, antes del 15 ene. Lo mínimo es dejar ₡25.000']);
  assert.equal(espera.pago, undefined, 'por debajo de lo mínimo no dice con qué pagar');
  const detalle = (miles) => decir(hacer({ fijos }, quiere(30, 12)), compra(miles)).detalle;
  assert.equal(detalle(25), 'Lo menos que te queda es ₡30.000, antes del 15 ene');
  assert.equal(detalle(43), 'Lo menos que te queda es ₡12.000, antes del 15 ene. Lo ideal es dejar ₡30.000');
  const color = (miles) => decir(hacer({ fijos }, quiere(30, 12)), compra(miles)).filas.at(-1).color;
  assert.deepEqual([25, 26, 44, 55, 56].map(color), ['verde', 'amarillo', 'amarillo', 'amarillo', 'rojo'], 'verde solo si llega a lo ideal');
});

test('avisa si ya quedas por debajo de lo que quieres sin comprar nada', () => {
  const notas = (ideal, minimo) => decir(hacer({}, quiere(ideal, minimo)), compra(1)).notas;
  assert.deepEqual(notas(80, 56), ['Aunque no la compres, ya vas a quedar por debajo de ₡56.000.']);
  assert.deepEqual(notas(80, 55), ['Aunque no la compres, ya vas a quedar por debajo de ₡80.000.']);
  assert.deepEqual(notas(55, 20), []);
  assert.deepEqual(decir(hacer(saldo(90)), compra(4)).notas, ['Aunque no la compres, ya vas a quedar por debajo de ₡0.']);
});

test('explica el tope, la fecha y por qué con débito', () => {
  const de = (pedida, estado = hacer()) => lineas(decir(estado, pedida).filas).find((linea) => linea.startsWith('Proteína'));
  assert.equal(de(compra(40, { categoriaId: 'comida' })), 'Proteína | Cabe en tu tope de Comida | ₡0');
  assert.equal(de(compra(65, { categoriaId: 'comida' })), 'Proteína | Te pasas ₡5.000 de tu tope de Comida · todavía no pesa: se paga el 11 ene');
  assert.equal(de(compra(65, { categoriaId: 'comida' }), hacer({ cuentas: [bac] })), 'Proteína | Te pasas ₡5.000 de tu tope de Comida | −₡5.000');
  assert.equal(de(compra(12, { categoriaId: 'salud', subtipoId: 'farmacia' }), hacer({ cuentas: [bac] })), 'Proteína | Te pasas ₡2.000 de tu tope de Farmacia | −₡2.000');
  assert.equal(de(compra(12, { categoriaId: 'salud', subtipoId: 'citas' })), 'Proteína | −₡12.000');
  assert.equal(de(compra(20, { apartadoId: 'fin-de-anio-2026' })), 'Proteína | Cabe en lo de Fin de año | ₡0');
  const llena = { id: 'c', tipo: 'gasto', monto: mil(90), moneda: 'CRC', cuentaId: 'visa', fecha: '2026-12-16T10:00', estado: 'ok' };
  const rico = { cuentas: [{ ...bac, saldoInicial: mil(500) }, visa] };
  const pago = (estado, miles) => lineas([decir(estado, compra(miles)).pago.fila])[0];
  assert.equal(pago(hacer({ ...rico, movimientos: [llena] }), 11), 'Con débito: BAC | A Visa solo le quedan ₡10.000 de cupo');
  const vencida = { ...visa, deudaInicial: [{ corte: '2026-11-28', monto: mil(1), moneda: 'CRC' }] };
  assert.equal(pago(hacer({ cuentas: [rico.cuentas[0], vencida] }), 11), 'Con débito: BAC | Visa tiene un pago vencido, y ahí te cobraría intereses');
  assert.equal(pago(hacer({ cuentas: [rico.cuentas[0]] }), 11), 'Con débito: BAC');
});

test('solo enseña las filas que tienen algo', () => {
  const vacio = hacer({ cuentas: [bac], fijos: [], apartados: [], categorias: [] });
  assert.deepEqual(lineas(decir(vacio, compra(4)).filas), ['Tienes hoy | ₡150.000', 'Proteína | −₡4.000', 'Te quedan | ₡146.000']);
  const ingresos = { id: 'ingresos', nombre: 'Ingresos', subtipos: [{ id: 'mama', nombre: 'Mamá', presupuesto: { monto: mil(30) } }] };
  const entra = (config, cuentas = [bac, visa], miles = 95) => lineas(decir(hacer({ cuentas, categorias: [comida, salud, ingresos] }, config), compra(miles)).filas).find((linea) => linea.startsWith('Te entra'));
  assert.equal(entra({ quincena: undefined }, [bac]), 'Te entra | Lo que esperas | +₡90.000');
  assert.equal(entra({}), 'Te entra | Tu quincena y lo demás que esperas | +₡160.000');
  const fijos = (cuantos) => Array.from({ length: cuantos }, (_, i) => ({ ...internet, id: `f${i}`, nombre: `Fijo ${i + 1}`, monto: mil(1), proximo: '2026-12-20', dia: 20 }));
  const pagos = (cuantos) => lineas(decir(hacer({ cuentas: [bac], fijos: fijos(cuantos) }), compra(4)).filas).find((linea) => linea.startsWith('Pagos'));
  assert.equal(pagos(3), 'Pagos y cuotas | Fijo 1, Fijo 2 y Fijo 3 | −₡3.000');
  assert.equal(pagos(5), 'Pagos y cuotas | Fijo 1, Fijo 2 y 3 más | −₡5.000');
});

test('dice cuando la plata está repartida, y con qué cuenta pagar', () => {
  const sinTopes = { fijos: [], apartados: [], categorias: [] };
  const repartida = decir(hacer({ ...sinTopes, cuentas: [bac, { ...bac, id: 'otra', nombre: 'Otra' }] }), compra(200));
  assert.equal(repartida.detalle, 'Hoy no te alcanza en una sola cuenta ni te cabe en la tarjeta');
  assert.equal(repartida.pago, undefined);
  const llena = { id: 'c', tipo: 'gasto', monto: mil(100), moneda: 'CRC', cuentaId: 'visa', fecha: '2026-12-16T10:00', estado: 'ok' };
  assert.equal(decir(hacer({ ...sinTopes, cuentas: [{ ...bac, saldoInicial: mil(500) }, visa], movimientos: [llena] }), compra(5)).pago.fila.detalle, 'Visa ya no tiene cupo');
  assert.deepEqual([bac, { ...bac, efectivo: true }].map((cuenta) => decir(hacer({ ...sinTopes, cuentas: [cuenta] }), compra(5)).pago.fila.icono), ['bank', 'wallet']);
});

test('dice lo que no puede contar', () => {
  assert.deepEqual(decir(hacer(), compra(4)).notas, []);
  assert.match(decir(hacer({ categorias: [{ ...comida, presupuesto: undefined }] }), compra(4)).notas[0], /No tienes topes/);
  assert.match(decir(hacer({ fijos: [{ ...internet, categoriaId: 'comida' }], categorias: [{ ...comida, presupuesto: undefined }] }), compra(4)).notas[0], /No tienes topes/, 'un pago fijo no es un tope');
  assert.match(decir(hacer({ cuentas: [{ ...bac, fechaInicial: '2026-12-10T08:00' }, visa] }), compra(4)).notas[0], /no has confirmado tu quincena/);
});

test('la pregunta para tu IA lleva la compra, las cuentas y todos tus datos', () => {
  const estado = hacer(saldo(100));
  const texto = preguntaParaIA(estado, HOY, { que: 'Proteína 88887777', ...compra(4, { categoriaId: 'salud', subtipoId: 'citas' }) });
  assert.match(texto, /^# ¿Me conviene comprar esto\?/);
  assert.match(texto, /Quiero comprar Proteína ···· por ₡4\.000, en Salud, Citas\./);
  assert.match(texto, /Mejor espera al 31 dic/);
  assert.match(texto, /- Tienes hoy: ₡100\.000/);
  assert.match(texto, /- Si esperas al 31 dic: ₡11\.000/);
  assert.match(texto, /Cómo quedaría cada quincena si la compro hoy:\n- 15 al 30 dic: ₡5\.000 \(Sale\u00a0₡95\.000\)/);
  assert.match(texto, /₡5\.000 \(Sale\u00a0₡95\.000\)\n {2}- Fin de año: −₡25\.000 \(30 dic\)\n {2}- Comida: −₡60\.000 \(Lo que queda de su tope\)\n {2}- Salud: −₡10\.000 \(Farmacia ₡10\.000\)\n- 31 dic/);
  assert.match(texto, /- Con crédito: Visa\. Se paga el 11 ene/);
  assert.match(texto, /# Mis finanzas al 17 de diciembre de 2026/);
  assert.doesNotMatch(texto, /88887777/);
  const conNumeros = hacer({
    cuentas: [{ ...bac, nombre: 'BAC 11112222', saldoInicial: mil(500) }], fijos: [{ ...internet, nombre: 'Net 33334444', proximo: '2026-12-20', dia: 20 }], apartados: [{ ...fiesta, nombre: 'Fiesta 55556666' }],
    deudas: [{ id: 'd', persona: 'Ana 77778888', clase: 'me_prestaron', moneda: 'CRC', saldo: mil(50), cuota: mil(5), diaPago: 22, proximo: '2026-12-22', fecha: '2026-12-01T00:00' }],
    categorias: [{ ...comida, nombre: 'Comida 12341234', subtipos: [{ id: 'x', nombre: 'Tipo 98769876' }] }],
  });
  const tapado = preguntaParaIA(conNumeros, HOY, { que: 'Algo', ...compra(4, { categoriaId: 'comida', subtipoId: 'x' }) }).split('# Mis finanzas')[0];
  for (const nombre of ['BAC', 'Net', 'Fiesta', 'Ana', 'Comida', 'Tipo']) assert.match(tapado, new RegExp(`${nombre} ····`));
  assert.doesNotMatch(tapado, /\d{8}/);
  assert.match(preguntaParaIA(estado, HOY, { que: '', ...compra(4) }), /Quiero comprar algo por ₡4\.000\./);
});
