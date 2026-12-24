export function almacenFalso() {
  let filas = new Map();
  let meta = {};
  const almacen = async (cambiar) => {
    const copia = structuredClone({ filas: [...filas.values()], meta });
    const nuevo = structuredClone(cambiar(copia.filas, copia.meta) ?? {});
    filas = new Map(filas);
    almacen.escritas += (nuevo.filas ?? []).length;
    for (const fila of nuevo.filas ?? []) filas.set(`${fila.tabla}/${fila.id}`, fila);
    meta = nuevo.meta ?? meta;
  };
  almacen.escritas = 0;
  return almacen;
}
