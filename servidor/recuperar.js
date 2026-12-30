// Reabrirse solo después de un error inesperado. El programa en segundo plano no tiene quien lo vuelva a
// abrir: antes de cerrarse guarda lo que estaba en curso (reunión, cronómetro, mensaje y si se ve solo el
// cronómetro) y abre otra copia, que lo retoma. Los dispositivos y el panel se reconectan solos.
// Como mucho 3 veces en 5 minutos: si el error se repite, no queda dando vueltas.
import fs from 'node:fs';
import { CAIDAS, enPrivado, registro, seEstaCerrando } from './programa.js';
import { crono, pantalla } from './pantalla.js';
import { reunionEnCurso, retomarReunion } from './zoom.js';
import { abrirEnFondo } from './windows.js';
import { leerObjeto } from './util.js';

const ARCHIVO = enPrivado('en-curso.json'); // dura unos segundos: de una copia a la otra
const MAX_CAIDAS = 3, VENTANA_CAIDAS = 5 * 60000;

let reabriendo = false;
export function reabrir(e) {
  if (reabriendo) return;
  reabriendo = true;
  registro(`Error inesperado: ${e && e.stack || e}`);
  const recientes = CAIDAS.filter(t => Date.now() - t < VENTANA_CAIDAS);
  if (seEstaCerrando()) process.exit(1);
  if (recientes.length >= MAX_CAIDAS) {
    registro('El error se repite: el programa no se vuelve a abrir solo');
    process.exit(1);
  }
  try {
    fs.writeFileSync(ARCHIVO, JSON.stringify({ momento: Date.now(), ...reunionEnCurso(), crono, mensaje: pantalla.mensaje, soloCrono: pantalla.soloCrono }));
  } catch { /* se reabre sin retomar */ }
  abrirEnFondo({ ZO_REINICIO: '1', ZO_CAIDAS: [...recientes, Date.now()].join(',') })
    .catch(() => { /* no se pudo */ }).finally(() => process.exit(1));
}

// La copia nueva retoma lo que estaba en curso (una sola vez, y solo si fue recién)
export function recuperar() {
  let r = null;
  try { r = leerObjeto(fs.readFileSync(ARCHIVO, 'utf8')); } catch { return; }
  try { fs.rmSync(ARCHIVO, { force: true }); } catch { /* en uso */ }
  if (!r || !CAIDAS.length || !(Date.now() - r.momento < VENTANA_CAIDAS)) return;
  if (r.crono) Object.assign(crono, r.crono);
  Object.assign(pantalla, { mensaje: r.mensaje || null, soloCrono: r.soloCrono === true });
  retomarReunion(r);
}
