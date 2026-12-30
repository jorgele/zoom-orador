// Archivos JSON de la carpeta privado/ (cuentas, certificado, dispositivos): leer y guardar sin riesgo.
//  - Guardar nunca detiene el programa: si el archivo está ocupado (antivirus, OneDrive, copia de
//    seguridad) se reintenta y, si no se puede, se anota en el registro y se devuelve false.
//  - Un corte de luz no deja el archivo por la mitad: se escribe aparte y recién entero lo reemplaza.
//  - De cada archivo hay una copia idéntica (".copia"). Si el principal está dañado se usa la copia, y
//    el dañado se aparta como ".danado" en lugar de pisarlo.
import fs from 'node:fs';

const OCUPADO = ['EBUSY', 'EPERM', 'EACCES'];
const esperar = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
function conReintentos(accion) {
  for (let i = 0; ; i++) {
    try { return accion(); } catch (e) {
      if (i >= 4 || !OCUPADO.includes(e.code)) throw e;
      esperar(40);
    }
  }
}

// Archivos que existen pero no se pudieron leer: no se guarda encima hasta poder leerlos,
// porque se perdería lo que tienen
const sinLeer = new Set();

// { datos } | { falta } | { danado } | { ocupado }
function intentar(archivo) {
  let texto;
  try { texto = conReintentos(() => fs.readFileSync(archivo, 'utf8')); } catch (e) {
    return e.code === 'ENOENT' ? { falta: true } : { ocupado: true };
  }
  try {
    const datos = JSON.parse(texto.replace(/^\ufeff/, ''));
    if (datos && typeof datos === 'object') return { datos };
  } catch { /* dañado */ }
  return { danado: true };
}

// Devuelve los datos, o null si no hay nada que leer
export function leerJSON(archivo, registro) {
  const nombre = archivo.split(/[\\/]/).pop();
  const r = intentar(archivo);
  if (!r.ocupado) sinLeer.delete(archivo);
  if (r.datos) return r.datos;
  if (r.falta) return null;
  const copia = intentar(archivo + '.copia').datos || null;
  if (r.ocupado) {
    sinLeer.add(archivo);
    registro(`No se pudo leer ${nombre}: lo está usando otro programa${copia ? ' (se usa la copia)' : ''}`);
    return copia;
  }
  try { conReintentos(() => fs.renameSync(archivo, archivo + '.danado')); } catch { sinLeer.add(archivo); }
  registro(`${nombre} estaba dañado: ${copia ? 'se recuperó de la copia' : 'no había copia, se empieza de nuevo'} (el dañado quedó como ${nombre}.danado)`);
  if (copia) guardarJSON(archivo, copia, registro);
  return copia;
}

function reemplazar(archivo, texto) {
  const nuevo = archivo + '.nuevo';
  conReintentos(() => {
    const f = fs.openSync(nuevo, 'w');
    try { fs.writeFileSync(f, texto); fs.fsyncSync(f); } finally { fs.closeSync(f); }
  });
  conReintentos(() => fs.renameSync(nuevo, archivo));
}

// Devuelve true si quedó guardado
export function guardarJSON(archivo, datos, registro) {
  const nombre = archivo.split(/[\\/]/).pop();
  if (sinLeer.has(archivo)) {
    registro(`No se guardó ${nombre}: antes no se pudo leer y se perdería lo que tiene`);
    return false;
  }
  const texto = JSON.stringify(datos, null, 2);
  try { reemplazar(archivo, texto); } catch (e) {
    registro(`No se pudo guardar ${nombre}: ${e.message}`);
    return false;
  }
  try { reemplazar(archivo + '.copia', texto); } catch (e) { registro(`No se pudo guardar la copia de ${nombre}: ${e.message}`); }
  return true;
}
