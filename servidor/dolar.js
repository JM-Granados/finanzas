const BANCO_CENTRAL = 'https://apim.bccr.fi.cr/SDDE/api/Bccr.GE.SDDE.Publico.Indicadores.API/indicadoresEconomicos';
const COMPRA_DEL_BAC = 3181;
const VENTA_DEL_BAC = 3215;
const DIAS_QUE_LEE = 45;

function activarDolar() {
  const { id, compra, venta } = leerDolar();
  ScriptApp.getProjectTriggers()
    .filter((disparador) => disparador.getHandlerFunction() === 'leerDolar')
    .forEach((disparador) => ScriptApp.deleteTrigger(disparador));
  ScriptApp.newTrigger('leerDolar').timeBased().everyDays(1).atHour(9).create();
  console.log(`Listo. Dólar del BAC el ${id}: compra ${compra}, venta ${venta}. Se lee solo cada día.`);
}

function leerDolar() {
  const [desde, hasta] = [Date.now() - DIAS_QUE_LEE * UN_DIA, Date.now()].map((momento) => horaLocal(new Date(momento).toISOString()).slice(0, 10));
  const compras = preciosDe(COMPRA_DEL_BAC, desde, hasta);
  const ventas = preciosDe(VENTA_DEL_BAC, desde, hasta);
  const dias = [...compras].map(([id, compra]) => ({ id, compra, venta: ventas.get(id) }))
    .filter(({ compra, venta }) => compra > 0 && venta >= compra)
    .sort((a, b) => a.id.localeCompare(b.id));
  if (!dias.length) throw new Error('El Banco Central no trajo ningún precio del BAC.');
  conCandado(() => {
    const previos = new Map(leerTabla(SpreadsheetApp.getActive(), 'dolar').map((dia) => [dia.id, dia]));
    const nuevos = dias.flatMap((dia) => {
      const { compra, venta, borrado, actualizado = 0 } = previos.get(dia.id) || {};
      if (compra === dia.compra && venta === dia.venta && !borrado) return [];
      return [{ ...dia, actualizado: new Date(Math.max(Date.now(), Date.parse(actualizado) + 1)).toISOString() }];
    });
    if (nuevos.length) aplicar(0, { dolar: nuevos });
  });
  return dias[dias.length - 1];
}

function preciosDe(indicador, desde, hasta) {
  const clave = (PropertiesService.getScriptProperties().getProperty('bancoCentral') || '').trim().replace(/^Bearer\s+/i, '');
  if (!clave) throw new Error('Falta la clave del Banco Central: guárdala en Script Properties con el nombre bancoCentral.');
  const rango = `fechaInicio=${desde.replace(/-/g, '/')}&fechaFin=${hasta.replace(/-/g, '/')}&idioma=ES`;
  const respuesta = UrlFetchApp.fetch(`${BANCO_CENTRAL}/${indicador}/series?${rango}`, {
    headers: { Authorization: `Bearer ${clave}`, Accept: 'application/json' }, muteHttpExceptions: true,
  });
  const codigo = respuesta.getResponseCode();
  const texto = respuesta.getContentText();
  if (codigo === 401 || codigo === 403) throw new Error(`El Banco Central no aceptó la clave (${codigo}). Revisa que esté completa o genera otra.`);
  if (codigo !== 200) throw new Error(`El Banco Central respondió ${codigo}: ${texto.slice(0, 200)}`);
  try {
    return new Map(JSON.parse(texto).datos[0].series.map(({ fecha, valorDatoPorPeriodo }) => [fecha.slice(0, 10), Number(valorDatoPorPeriodo)]));
  } catch (error) {
    throw new Error(`No entendí la respuesta del Banco Central: ${texto.slice(0, 300)}`);
  }
}
