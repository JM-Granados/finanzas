const HORA = 60 * 60 * 1000;
const UMBRAL_TASA_CERO = 5000000;

const gastoEn = (categoriaId, subtipoId) => ({ accion: 'gasto', categoriaId, subtipoId });
const PALABRAS = {
  uber: gastoEn('transporte', 'uber'),
  'uber eats': gastoEn('comida', 'uber-eats'),
  didi: gastoEn('transporte', 'didi'),
  indriver: gastoEn('transporte', 'indrive'),
  indrive: gastoEn('transporte', 'indrive'),
  bus: gastoEn('transporte', 'bus'),
  mami: { accion: 'de_paso' },
  prestamo: { accion: 'prestamo' },
  'pago prestamo': { accion: 'pago_prestamo' },
  'pago de prestamo': { accion: 'pago_prestamo' },
  'pago del prestamo': { accion: 'pago_prestamo' },
  'abono prestamo': { accion: 'pago_prestamo' },
};
const COMERCIOS = {
  uber: { categoriaId: 'transporte', subtipoId: 'uber' },
  'uber eats': { categoriaId: 'comida', subtipoId: 'uber-eats' },
  didi: { categoriaId: 'transporte', subtipoId: 'didi' },
};
const TIPO_POR_ACCION = {
  de_paso: { entra: 'de_paso_entrada', sale: 'de_paso_salida' },
  prestamo: { entra: 'me_prestan', sale: 'presto' },
  pago_prestamo: { entra: 'abono_recibido', sale: 'abono_mio' },
};
const TIPOS_QUE_ENTRAN = ['ingreso', 'de_paso_entrada', 'me_prestan', 'abono_recibido'];

function fusionar(movimientos, cuentas, deudas, config, ahora = horaLocal(new Date().toISOString())) {
  const porId = new Map();
  for (const m of movimientos) {
    const previo = porId.get(m.id);
    if (!previo) porId.set(m.id, m);
    else if (m.origen === 'uber' && !previo.editado && !previo.borrado) porId.set(m.id, { ...previo, ...m });
  }
  buscarRecibosDeUber(porId, ahora);
  esperarAFlex(porId, ahora);
  const suyas = cuentas.filter(({ borrado, terminado }) => !borrado && !terminado);
  const contexto = {
    cuentas: suyas,
    ajenos: (config.digitosAjenos || []).filter((digitos) => !suyas.some(({ ultimos4 = [] }) => ultimos4.includes(digitos))),
    deudas: deudas.filter((deuda) => !deuda.borrado && deuda.clase !== 'preste' && saldoDe(deuda, porId) > 0),
    palabras: porNombre(PALABRAS, config.palabras),
    comercios: porNombre(COMERCIOS, config.reglasCategoria),
    tasa: tasaDeFlex(porId) || config.tasaRef,
    directos: [...porId.values()].filter((m) => saleDirecto(m) && (m.borrado || m.editado || m.estado === 'ok')).sort(porFecha),
  };
  for (const m of porId.values()) if (estaPendiente(m)) porId.set(m.id, clasificar(m, contexto));
  ignorarAvisosDeFlex(porId);
  unirPropias(porId);
  unirDePaso(porId);
  return [...porId.values()];
}

function estaPendiente({ estado, editado, borrado, origen }) {
  return estado === 'por_revisar' && !editado && !borrado && origen !== 'manual';
}

function buscarRecibosDeUber(porId, ahora) {
  const todos = [...porId.values()];
  const recibos = todos.filter(({ origen }) => origen === 'uber')
    .map((recibo) => ({ recibo, fechas: [recibo.fecha, recibo.fechaCargo].filter(Boolean).map((fecha) => instante({ fecha })) }));
  const cobros = todos.filter((m) => m.origen === 'bac' && !m.editado && !m.borrado && esperaRecibo(m.comercio));
  const pares = cobros.flatMap((cobro) => {
    const cuando = instante(cobro);
    return recibos.map(({ recibo, fechas }) => ({ cobro, recibo, distancia: Math.min(...fechas.map((fecha) => Math.abs(fecha - cuando))) }))
      .filter(({ distancia }) => distancia <= 7 * 24 * HORA);
  }).sort((a, b) => a.distancia - b.distancia);
  const iguales = pares.filter(({ cobro, recibo }) => cobro.monto === recibo.monto && cobro.moneda === recibo.moneda);
  const cercanos = pares.filter(({ cobro, recibo, distancia }) => distancia <= 24 * HORA && cobro.ultimos4 === recibo.ultimos4);
  const cubierto = new Map();
  const conRecibo = new Set();
  for (const { cobro, recibo } of [...iguales, ...cercanos]) {
    const suma = cobro.moneda === recibo.moneda ? (cubierto.get(recibo) || 0) + cobro.monto : Infinity;
    if (conRecibo.has(cobro) || (cubierto.has(recibo) && suma > recibo.monto)) continue;
    conRecibo.add(cobro);
    cubierto.set(recibo, suma);
  }
  for (const m of cobros) {
    const estado = conRecibo.has(m) || instante({ fecha: ahora }) - instante(m) < 48 * HORA ? 'ignorado' : 'por_revisar';
    if (estado !== m.estado) porId.set(m.id, { ...m, estado });
  }
}

function saleDirecto({ directo, tipo }) {
  return Boolean(directo) && !TIPOS_QUE_ENTRAN.includes(tipo);
}

function esperarAFlex(porId, ahora) {
  for (const m of porId.values()) {
    if (!saleDirecto(m) || m.editado || m.borrado || m.estado === 'ok') continue;
    const estado = instante({ fecha: ahora }) - instante(m) < HORA / 2 ? 'ignorado' : 'por_revisar';
    if (estado !== m.estado) porId.set(m.id, { ...m, estado });
  }
}

function saldoDe({ id, saldo, fecha = '', tasaAnual = 0 }, porId) {
  return [...porId.values()]
    .filter((m) => m.deudaId === id && !estaPendiente(m) && !m.borrado && m.estado !== 'ignorado' && m.interes === undefined && m.fecha >= fecha)
    .sort(porFecha)
    .reduce((queda, { tipo, monto }) => (tipo === 'me_prestan' ? queda + monto : queda - monto + Math.min(monto, Math.max(0, Math.round((queda * tasaAnual) / 1200)))), saldo);
}

function esSinpe({ id }) {
  return id.startsWith('sinpe-');
}

function clasificar(movimiento, contexto) {
  const { cuentaId, destinoId, categoriaId, subtipoId, deudaId, ...m } = movimiento;
  const cuenta = cuentaPara(contexto.cuentas, m.ultimos4, m.moneda);
  const { listo, ...datos } = m.origen === 'flex' ? clasificarFlex(m, contexto)
    : esSinpe(m) ? clasificarSinpe(m, cuenta, contexto) : clasificarCompra(m, cuenta, contexto);
  const estado = cuenta && listo ? 'ok' : !cuenta && contexto.ajenos.includes(m.ultimos4) ? 'ignorado' : 'por_revisar';
  return { ...m, ...(cuenta && { cuentaId: cuenta.id }), ...datos, estado };
}

function cuentaPara(cuentas, ultimos4, moneda) {
  const posibles = cuentas.filter((cuenta) => !cuenta.efectivo && (cuenta.clase === 'debito' ? cuenta.moneda === moneda : ultimos4)
    && (!ultimos4 || (cuenta.ultimos4 || []).includes(ultimos4)));
  return posibles.length === 1 ? posibles[0] : null;
}

function clasificarFlex({ ultimos4Destino, monedaDestino }, { cuentas }) {
  const destino = cuentaPara(cuentas, ultimos4Destino, monedaDestino);
  return destino ? { destinoId: destino.id, listo: true } : {};
}

function clasificarCompra({ tipo, comercio, monto, moneda, origen }, cuenta, { comercios, tasa }) {
  if (tipo === 'ingreso') return {};
  const regla = comercios.get(fraseEn(comercios, comercio));
  const enColones = moneda === 'CRC' ? monto : monto * (tasa || Infinity);
  const quizasTasaCero = cuenta && cuenta.clase === 'credito' && enColones >= UMBRAL_TASA_CERO;
  return { ...categoriaDe(regla), listo: Boolean(regla) && !quizasTasaCero && !(origen === 'bac' && esperaRecibo(comercio)) };
}

function tasaDeFlex(porId) {
  const ultimo = [...porId.values()].filter((m) => m.origen === 'flex' && !m.borrado && m.montoDestino && m.moneda !== m.monedaDestino).sort(porFecha).pop();
  if (!ultimo) return 0;
  return ultimo.moneda === 'USD' ? ultimo.montoDestino / ultimo.monto : ultimo.monto / ultimo.montoDestino;
}

function traspasoDirecto({ tipo, concepto, moneda, directo }, cuenta, { cuentas, directos }) {
  const [candidata, ...otras] = cuentas.filter(({ clase, vence, moneda: suya }) => clase === 'ahorro' && !vence && suya === moneda);
  if (!directo || !cuenta || !candidata || otras.length || cuenta === candidata) return null;
  if (TIPOS_QUE_ENTRAN.includes(tipo)) {
    return / (multimoney|smart) /.test(` ${normalizar(concepto)} `) ? { tipo: 'traslado', cuentaId: candidata.id, destinoId: cuenta.id, listo: true } : null;
  }
  const ultimo = directos.filter((m) => m.moneda === moneda && m.cuentaId !== candidata.id).pop();
  return ultimo && !ultimo.borrado && ultimo.destinoId === candidata.id ? { tipo: 'traslado', destinoId: candidata.id, listo: true } : null;
}

function clasificarSinpe(m, cuenta, contexto) {
  const { tipo, concepto, moneda } = m;
  const { cuentas, palabras, deudas } = contexto;
  const directo = traspasoDirecto(m, cuenta, contexto);
  if (directo) return directo;
  const texto = ` ${normalizar(concepto)} `;
  const sentido = TIPOS_QUE_ENTRAN.includes(tipo) ? 'entra' : 'sale';
  const base = { tipo: sentido === 'entra' ? 'ingreso' : 'gasto' };
  const frase = fraseEn(palabras, concepto);
  if (!frase) return base;
  const regla = palabras.get(frase);
  if (regla.accion === 'gasto') return sentido === 'entra' ? base : { ...base, ...categoriaDe(regla), listo: true };
  if (regla.accion === 'ahorro') {
    const destino = cuentas.find((otra) => otra.id === regla.destinoId && otra !== cuenta && otra.moneda === moneda);
    return sentido === 'sale' && destino ? { tipo: 'traslado', destinoId: destino.id, listo: true } : base;
  }
  const propuesta = { tipo: TIPO_POR_ACCION[regla.accion][sentido] };
  if (sentido === 'entra' || regla.accion === 'de_paso') return propuesta;
  if (regla.accion === 'prestamo') return { ...propuesta, listo: true };
  const deuda = deudaPara(deudas.filter((d) => d.moneda === moneda), texto.replace(` ${frase} `, ' '));
  return deuda ? { ...propuesta, deudaId: deuda.id, listo: true } : propuesta;
}

function fraseEn(mapa, texto) {
  const completo = ` ${normalizar(texto)} `;
  return [...mapa.keys()].filter((frase) => frase && completo.includes(` ${frase} `)).sort((a, b) => b.length - a.length)[0];
}

function deudaPara(deudas, texto) {
  const posibles = deudas.length === 1 ? deudas
    : deudas.filter(({ persona }) => normalizar(persona).split(' ').some((nombre) => nombre && texto.includes(` ${nombre} `)));
  return posibles.length === 1 ? posibles[0] : null;
}

function ignorarAvisosDeFlex(porId) {
  const todos = [...porId.values()];
  const avisos = new Set(todos.filter((m) => esSinpe(m) && !m.editado && !m.borrado && (m.estado !== 'ok' || saleDirecto(m))));
  for (const cambio of todos.filter(({ origen }) => origen === 'flex').sort(porFecha)) {
    for (const [entra, monto, moneda] of [[false, cambio.monto, cambio.moneda], [true, cambio.montoDestino, cambio.monedaDestino]]) {
      const iguales = [...avisos].filter((m) => TIPOS_QUE_ENTRAN.includes(m.tipo) === entra && m.monto === monto && m.moneda === moneda);
      const aviso = masCercano(iguales, (m) => Math.abs(instante(m) - instante(cambio)), 2 * HORA);
      if (!aviso) continue;
      avisos.delete(aviso);
      if (aviso.estado !== 'ignorado') porId.set(aviso.id, { ...aviso, estado: 'ignorado' });
    }
  }
}

function unirPropias(porId) {
  const sueltos = [...porId.values()].filter((m) => esSinpe(m) && estaPendiente(m) && m.cuentaId);
  const entradas = new Set(sueltos.filter(({ tipo }) => tipo === 'ingreso'));
  for (const salida of sueltos.filter(({ tipo }) => tipo === 'gasto').sort(porFecha)) {
    const iguales = [...entradas].filter((m) => m.monto === salida.monto && m.moneda === salida.moneda && m.cuentaId !== salida.cuentaId);
    const entrada = masCercano(iguales, (m) => Math.abs(instante(salida) - instante(m)), HORA / 6);
    if (!entrada) continue;
    entradas.delete(entrada);
    porId.set(entrada.id, { ...entrada, estado: 'ignorado' });
    porId.set(salida.id, { ...salida, tipo: 'traslado', destinoId: entrada.cuentaId, estado: 'ok' });
  }
}

function unirDePaso(porId) {
  const sueltos = [...porId.values()].filter((m) => esSinpe(m) && estaPendiente(m) && !m.categoriaId && !saleDirecto(m));
  const entradas = new Set(sueltos.filter(({ tipo }) => ['ingreso', 'de_paso_entrada'].includes(tipo)));
  const salidas = sueltos.filter(({ tipo }) => ['gasto', 'de_paso_salida'].includes(tipo)).sort(porFecha);
  const dicho = ({ tipo }) => tipo.startsWith('de_paso');
  for (const salida of [...salidas.filter(dicho), ...salidas.filter((m) => !dicho(m))]) {
    const iguales = [...entradas].filter((m) => m.monto === salida.monto && m.moneda === salida.moneda
      && (dicho(salida) || dicho(m) || (!salida.concepto && !m.concepto)));
    const entrada = masCercano(iguales, (m) => instante(salida) - instante(m), 24 * HORA);
    if (!entrada) continue;
    entradas.delete(entrada);
    const estado = (dicho(salida) || dicho(entrada)) && entrada.cuentaId && salida.cuentaId ? 'ok' : 'por_revisar';
    porId.set(entrada.id, { ...entrada, tipo: 'de_paso_entrada', estado });
    porId.set(salida.id, { ...salida, tipo: 'de_paso_salida', estado });
  }
}

function masCercano(lista, distancia, maximo) {
  const cerca = lista.map((m) => [distancia(m), m]).filter(([d]) => d >= 0 && d <= maximo).sort(([a], [b]) => a - b)[0];
  return cerca ? cerca[1] : null;
}

function porFecha(a, b) {
  return instante(a) - instante(b);
}

function instante({ fecha }) {
  return Date.parse(`${fecha}:00Z`);
}

function categoriaDe({ categoriaId, subtipoId } = {}) {
  return { ...(categoriaId && { categoriaId }), ...(subtipoId && { subtipoId }) };
}

function porNombre(...tablas) {
  return new Map(tablas.flatMap((tabla) => Object.entries(tabla || {})).map(([nombre, valor]) => [normalizar(nombre), valor]));
}

function normalizar(texto = '') {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
