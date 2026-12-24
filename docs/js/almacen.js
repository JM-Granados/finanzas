function abrir() {
  return new Promise((resolver, rechazar) => {
    const peticion = indexedDB.open('finanzas', 1);
    peticion.onupgradeneeded = () => {
      peticion.result.createObjectStore('filas', { keyPath: ['tabla', 'id'] });
      peticion.result.createObjectStore('meta');
    };
    peticion.onsuccess = () => resolver(peticion.result);
    peticion.onerror = () => rechazar(peticion.error);
  });
}

export async function almacenLocal(cambiar) {
  const db = await abrir();
  try {
    await new Promise((resolver, rechazar) => {
      const transaccion = db.transaction(['filas', 'meta'], 'readwrite', { durability: 'strict' });
      const filas = transaccion.objectStore('filas');
      const meta = transaccion.objectStore('meta');
      const guardadas = filas.getAll();
      const guardado = meta.get('sincronizacion');
      let fallo;
      guardado.onsuccess = () => {
        try {
          const nuevo = cambiar(guardadas.result, guardado.result ?? {}) ?? {};
          for (const fila of nuevo.filas ?? []) filas.put(fila);
          if (nuevo.meta) meta.put(nuevo.meta, 'sincronizacion');
        } catch (error) {
          fallo = error;
          transaccion.abort();
        }
      };
      transaccion.oncomplete = () => resolver();
      transaccion.onabort = () => rechazar(fallo ?? transaccion.error);
    });
  } finally {
    db.close();
  }
}
