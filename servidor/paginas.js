// Las páginas (carpeta public/). Se leen UNA vez, al arrancar, y quedan en memoria: así el programa
// siempre sirve las de su propia versión, aunque en el disco haya una más nueva.
import fs from 'node:fs';
import path from 'node:path';
import { CARPETA, registro } from './programa.js';
import { avisarPuente } from './cambios.js';

const enPublic = nombre => path.join(CARPETA, 'public', nombre);
// comun.js (lo que comparten el panel y los dispositivos) va adentro de cada página que lo pide: la
// página viaja entera en un solo pedido, y no queda a medio cargar si justo se corta el Wi-Fi
const COMUN = '<script src="comun.js"></script>';
const enMemoria = new Map();
export function pagina(nombre) {
  if (!enMemoria.has(nombre)) {
    const texto = fs.readFileSync(enPublic(nombre), 'utf8');
    enMemoria.set(nombre, texto.replace(COMUN, () => `<script>\n${fs.readFileSync(enPublic('comun.js'), 'utf8')}</script>`));
  }
  return enMemoria.get(nombre);
}
// Todas al arrancar, antes de que alguien actualice los archivos
export function cargarPaginas() {
  for (const n of ['dispositivo.html', 'puente.html', 'certificado.html', 'motor.html', 'tutorial-zoom.html']) { try { pagina(n); } catch { /* falta */ } }
}

// ¿Hay una versión más nueva del programa en el disco? (el puente avisa que hay que reiniciar)
// Se compara con la fecha que tenían los archivos al arrancar, no con la hora actual: los archivos
// del zip traen la fecha del servidor de GitHub (en hora UTC), que puede parecer "del futuro".
export let versionNueva = false;
export function vigilarVersion() {
  const archivos = [typeof __filename !== 'undefined' ? __filename : '', enPublic('dispositivo.html')].filter(Boolean);
  const fecha = f => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } };
  const alArrancar = archivos.map(fecha);
  const reloj = setInterval(() => {
    if (archivos.every((f, i) => fecha(f) === alArrancar[i])) return;
    clearInterval(reloj);
    versionNueva = true;
    registro('Hay una versión nueva en el disco: reiniciar el programa para usarla');
    avisarPuente();
  }, 15000);
}
