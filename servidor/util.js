// Funciones chicas que se usan en varios lados.

// Sin caracteres de control ni de los que cambian el sentido de la escritura (sirven para disfrazar un texto)
export const sinControl = t => String(t).replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '');
export const textoLimpio = (t, max) => sinControl(t || '').trim().slice(0, max);

// Lo que llega de afuera puede ser cualquier cosa: si no es un objeto JSON, null (nunca un error)
export function leerObjeto(texto) {
  try { const o = JSON.parse(texto); return o && typeof o === 'object' ? o : null; } catch { return null; }
}

export const enDias = d => { const f = new Date(); f.setDate(f.getDate() + d); return f; };
export const ahoraISO = () => new Date().toISOString();
