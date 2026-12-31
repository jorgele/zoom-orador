// Prueba guiada EN VIVO, con una reunión de Zoom de verdad (Windows). Arma el programa en una carpeta
// temporal, lo abre con puertos y datos propios (no toca el instalado) y da los pasos de a uno: mira el
// estado del programa y, cuando el paso se cumple, pasa solo al siguiente. Hace falta un celular.
//   npm run en-vivo                      → empezar (todo lo que muestra queda también en salida.txt)
//   npm run en-vivo -- cambios           → la versión corta: solo lo último que cambió (ver CAMBIOS)
//   node pruebas/en-vivo.mjs listo       → desde otra terminal: la persona confirmó un paso que el programa no puede detectar
//   node pruebas/en-vivo.mjs saltear     → desde otra terminal: dar por no hecho el paso actual
//   node pruebas/en-vivo.mjs terminar    → desde otra terminal: cerrar todo
// La salida tiene nombres reales: queda en esa carpeta temporal, nunca en el repositorio.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import WebSocket from 'ws';

const RAIZ = path.resolve(import.meta.dirname, '..'), CARPETA = path.join(os.tmpdir(), 'zoom-orador-en-vivo');
const ORDEN = path.join(CARPETA, 'orden.txt'), SALIDA = path.join(CARPETA, 'salida.txt'), PID = path.join(CARPETA, 'pid.txt');
const PORT = 3001, PORT_SEGURO = 3444, LOCAL = `http://localhost:${PORT}`;
const pausa = ms => new Promise(r => setTimeout(r, ms));
// /T: también la ventana del panel, el ícono y el motor que abrió esta copia
function frenar(pid) {
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
    else process.kill(pid);
  } catch { /* ya estaba cerrado */ }
}
const responde = url => fetch(url, { signal: AbortSignal.timeout(1500) }).then(r => r.ok, () => false);

const [orden] = process.argv.slice(2), corta = orden === 'cambios';
if (orden && !corta) {
  if (!['listo', 'saltear', 'terminar'].includes(orden)) { console.error('Órdenes: cambios, listo, saltear, terminar'); process.exit(1); }
  if (!await responde(`${LOCAL}/info`)) { console.error('No hay ninguna prueba en marcha'); process.exit(1); }
  fs.writeFileSync(ORDEN, orden);
  // Si la guía se cortó y el programa de prueba quedó abierto, nadie lee la orden: se lo cierra desde acá
  for (let i = 0; orden === 'terminar' && i < 10 && await responde(`${LOCAL}/info`); i++) { await pausa(500); if (i === 9) frenar(Number(fs.readFileSync(PID, 'utf8'))); }
  process.exit(0);
}
if (await responde(`${LOCAL}/info`)) { console.error('Ya hay una prueba en marcha. Para cerrarla: node pruebas/en-vivo.mjs terminar'); process.exit(1); }

fs.rmSync(CARPETA, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
fs.mkdirSync(CARPETA, { recursive: true });
const decir = texto => { console.log(texto); fs.appendFileSync(SALIDA, texto + '\n'); };

// ---- El programa ----
let proceso = null, panel = null, estado = null, renglones = [], terminando = false;
const funciona = () => !!proceso && proceso.exitCode === null && !proceso.signalCode;
async function abrir() {
  proceso = spawn(process.execPath, [path.join(CARPETA, 'app.cjs')], { cwd: CARPETA, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT, PORT_SEGURO, ZO_CONSOLA: 1, SIN_ACCESOS: 1, ZO_ACTUALIZACIONES: 'http://localhost:9/' } });
  fs.writeFileSync(PID, String(proceso.pid));
  for (const s of [proceso.stdout, proceso.stderr]) {
    s.setEncoding('utf8').on('data', d => { for (const r of d.split(/\r?\n/)) if (r.trim()) { renglones.push(r); decir('      ' + r.trim()); } });
  }
  for (let i = 0; !await responde(`${LOCAL}/info`); i++) {
    if (!funciona() || i > 60) throw new Error('El programa no arrancó');
    await pausa(500);
  }
  // Se mira como un panel más. Antes hay que dejar que el programa abra su propia ventana (a los 3,5 s)
  await pausa(6000);
  panel = new WebSocket(`ws://localhost:${PORT}/ws?rol=puente`, { origin: LOCAL });
  panel.on('error', () => { /* se cerró el programa */ });
  panel.on('message', d => { const m = JSON.parse(d); if (m.tipo === 'estado') { estado = m; contarLista(); } });
  while (!estado && funciona()) await pausa(100);
}
let listaDicha = '';
function contarLista() {
  const quien = p => p.nombre + (p.mano ? ' ✋' : '') + ({ abierto: ' 🎤', cerrado: ' 🔇' }[p.mic] || '');
  const texto = `lista (${estado.participantes.length}): ${estado.participantes.map(quien).join(', ')}`;
  if (texto !== listaDicha) decir('      ' + texto);
  listaDicha = texto;
}
function cerrar() {
  terminando = true;
  if (panel) panel.terminate();
  if (funciona()) frenar(proceso.pid);
}

// ---- Los pasos: qué hacer, qué mirar y cómo se sabe que se cumplió ----
const zoom = que => estado.zoom.modo === 'app' && estado.zoom.estado === que;
const alguien = condicion => estado.participantes.some(condicion);
const conectado = rol => estado.dispositivos.aprobados.some(a => a.rol === rol && a.conectado);
const dijo = texto => renglones.some(r => r.includes(texto)); // desde que empezó el paso
const direccion = async () => (await (await fetch(`${LOCAL}/info`)).json()).orador.join('  o  ');
const PASOS = [
  { hacer: 'Cerrá el Zoom Orador instalado (clic derecho en su ícono junto al reloj → Salir), para no confundirlos.',
    listo: async () => !await responde('http://localhost:3000/info') },
  { hacer: 'Entrá a la reunión con Zoom en esta PC, abrí "Participantes" y, en el panel de prueba (si sale el recorrido, "Saltar"), tocá "Conectarse a la reunión abierta".',
    listo: () => zoom('conectado') },
  { hacer: 'Uníte a la misma reunión desde el celular, con la app de Zoom.', listo: () => estado.participantes.length > 0 },
  { hacer: async () => `En el navegador de esta PC abrí ${await direccion()}, aceptá el aviso de seguridad y, en el panel, aprobalo como ORADOR.`,
    mirar: 'el nombre del celular en la pantalla del orador', listo: () => conectado('orador') },
  { hacer: 'En el celular, levantá la mano.', mirar: 'el celular arriba de todo, resaltado', listo: () => alguien(p => p.mano) },
  { hacer: 'Bajá la mano.', listo: () => !alguien(p => p.mano) },
  { hacer: 'Activá el micrófono del celular.', mirar: 'el micrófono al lado del nombre', listo: () => alguien(p => p.mic === 'abierto') },
  { hacer: 'Silenciá el micrófono del celular.', listo: () => !alguien(p => p.mic === 'abierto') },
  { hacer: 'En el navegador del celular abrí la misma dirección (o escaneá el QR del panel) y aprobalo como ASISTENTE. Zoom puede quedar de fondo.',
    listo: () => conectado('asistente') },
  { hacer: 'Desde el celular, iniciá el cronómetro.', mirar: 'el reloj en marcha en las tres pantallas', listo: () => estado.crono.corriendo && dijo('crono iniciar') },
  { hacer: 'Desde el celular, mandá un mensaje.', mirar: 'el mensaje destacado unos segundos en el orador', listo: () => !!estado.mensaje },
  { hacer: 'Desde el panel, tocá "Llamar la atención".', mirar: 'el destello rojo en el orador', listo: () => dijo('Llamada de atención') },
  { hacer: 'Pasá a "Solo cronómetro".', mirar: 'solo el reloj, en grande, y el mensaje', listo: () => estado.soloCrono },
  { hacer: 'Volvé a mostrar los participantes.', mirar: 'la lista de vuelta en el momento', listo: () => !estado.soloCrono && estado.participantes.length > 0 },
  { hacer: 'Achicá la reunión de Zoom a la ventanita flotante (botón Minimizar).',
    mirar: 'la notificación de Windows, y el panel al frente con el aviso rojo', listo: () => zoom('esperando') },
  { hacer: 'Agrandá de nuevo la reunión.', mirar: 'que el aviso rojo desaparezca solo', listo: () => zoom('conectado') },
  { hacer: 'Apagá el Wi-Fi del celular.', mirar: 'que el celular pase a "Recordados, sin conectar" en el panel', listo: () => !conectado('asistente') },
  { hacer: 'Prendé el Wi-Fi del celular y volvé a su navegador.', mirar: 'que entre solo, sin pedir permiso', listo: () => conectado('asistente') },
  { hacer: 'Cerrá el programa de prueba: clic derecho en su ícono junto al reloj → Salir de Zoom Orador.',
    mirar: 'que se cierren el ícono y la ventana del panel', cierra: true, listo: () => !funciona() },
  { hacer: 'No toques nada: el programa se abre de nuevo y el orador y el celular tienen que entrar solos (el celular, con su navegador a la vista).',
    antes: async () => { estado = null; panel.terminate(); await abrir(); }, listo: () => conectado('orador') && conectado('asistente') },
];

// Lo último que cambió (1.13.0). Reescribir en cada versión.
const conCuenta = () => estado.zoom.modo !== 'app' && estado.zoom.estado === 'conectado';
const CAMBIOS = [
  { hacer: 'Entrá a la reunión con Zoom en esta PC como anfitrión, y desde el celular con la cámara prendida. En el panel de prueba cargá tu cuenta de Zoom y conectá la reunión. (Se borra de esta copia al terminar.)',
    listo: () => conCuenta() && estado.participantes.length > 0 },
  { hacer: 'Mirá la lista y confirmá si falta alguien o sobra alguien.', mirar: 'que no estén ni el anfitrión ni "Panel orador"', confirmar: true },
  { hacer: 'Tocá "Conectar un dispositivo", escaneá el código con la tablet y aprobala como ORADOR.', listo: () => conectado('orador') },
  { hacer: 'En "Ajustes de la pantalla del orador", prendé "Video de quien habla" y "Pantalla compartida".', mirar: 'que la lista vuelva sola a los pocos segundos', listo: () => estado.video.persona && estado.video.pantalla && dijo('Pide el video') && conCuenta() && estado.participantes.length > 0 },
  { hacer: 'Desde el celular, abrí el micrófono y hablá.', mirar: 'la ventana flotante con tu imagen, sin sonido', listo: () => estado.hayVideo.persona },
  { hacer: 'Silenciá el celular.', mirar: 'que la ventana se vaya', listo: () => !estado.hayVideo.persona },
  { hacer: 'Compartí una canción con "Optimizar para videoclip".', mirar: 'que se vea fluida y se pueda seguir la letra', listo: () => estado.hayVideo.pantalla },
  { hacer: 'Con la canción en marcha, levantá la mano desde el celular.', mirar: 'el nombre arriba, sin tapar la imagen, con la tablet vertical y acostada', listo: () => alguien(p => p.mano) },
  { hacer: 'Con la canción en marcha, pasá a "Solo cronómetro".', mirar: 'que el reloj suba y la canción quede debajo, sin la mano levantada', listo: () => estado.soloCrono && estado.hayVideo.pantalla },
  { hacer: 'Volvé a mostrar los participantes, bajá la mano y dejá de compartir.', mirar: 'que vuelva la lista entera', listo: () => !estado.soloCrono && !alguien(p => p.mano) && !estado.hayVideo.pantalla },
  { hacer: 'Desconectate y tocá "Conectarse a la reunión abierta", con "Participantes" a la vista.', mirar: 'que las dos opciones de video queden apagadas y digan por qué al tocarlas, y que el anfitrión tampoco esté en la lista', listo: () => zoom('conectado') },
  { hacer: 'Cerrá el programa: clic derecho en su ícono junto al reloj → Salir de Zoom Orador.', cierra: true, listo: () => !funciona() },
];
const GUIA = corta ? CAMBIOS : PASOS;

// ---- Guía ----
function leerOrden() {
  try { const t = fs.readFileSync(ORDEN, 'utf8').trim(); fs.rmSync(ORDEN); return t; } catch { return ''; }
}
const resultados = [];
async function guiar() {
  for (const [i, paso] of GUIA.entries()) {
    renglones = [];
    if (paso.antes) await paso.antes();
    const hacer = typeof paso.hacer === 'string' ? paso.hacer : await paso.hacer(), desde = Date.now();
    decir(`\n>>> PASO ${i + 1}/${GUIA.length}: ${hacer}${paso.mirar ? `\n    Mirá: ${paso.mirar}.` : ''}`);
    let resultado = '';
    while (!resultado) {
      const pedido = leerOrden();
      if (pedido === 'terminar') return;
      if (pedido === 'saltear') resultado = 'SALTEADO';
      else if (pedido === 'listo' && paso.confirmar) resultado = 'OK';
      else if (!funciona() && !paso.cierra) throw new Error('El programa se cerró solo');
      else if (!paso.confirmar && await paso.listo()) resultado = 'OK';
      else await pausa(300);
    }
    if (resultado === 'SALTEADO' && paso.cierra) { cerrar(); terminando = false; await pausa(1500); } // el paso siguiente lo abre de nuevo
    const demora = `${Math.round((Date.now() - desde) / 1000)} s`;
    resultados.push(`${resultado.padEnd(9)} ${i + 1}. ${hacer} (${demora})`);
    decir(`<<< PASO ${i + 1}/${GUIA.length}: ${resultado} (${demora})`);
  }
}

process.on('SIGINT', () => { cerrar(); process.exit(1); });
let fallo = '';
try {
  decir('Armando el programa…');
  execFileSync(process.execPath, ['build.mjs'], { cwd: RAIZ, env: { ...process.env, DESTINO: CARPETA }, stdio: ['ignore', 'ignore', 'inherit'] });
  // Como quien actualiza desde la versión anterior: el recorrido y las novedades ya los vio
  if (corta) {
    fs.mkdirSync(path.join(CARPETA, 'privado'), { recursive: true });
    fs.writeFileSync(path.join(CARPETA, 'privado', 'config.json'), JSON.stringify({ cuentas: [], ultima: '', recorridoVisto: true, novedadVista: 99 }));
  }
  await abrir();
  await guiar();
} catch (e) { if (!terminando) fallo = e.message; }
decir(`\n===== RESULTADO: ${resultados.filter(r => r.startsWith('OK')).length} de ${GUIA.length} pasos cumplidos${fallo ? ` — FALLÓ: ${fallo}` : ''} =====`);
resultados.forEach(decir);
decir(`Registro del programa: ${path.join(CARPETA, 'privado', 'registro.txt')}`);
cerrar();
// Las credenciales de Zoom que se hayan cargado para probar no quedan en la carpeta temporal
const PRIVADO = path.join(CARPETA, 'privado');
for (const f of fs.existsSync(PRIVADO) ? fs.readdirSync(PRIVADO) : []) if (f.startsWith('config.json')) fs.rmSync(path.join(PRIVADO, f), { force: true, maxRetries: 5, retryDelay: 300 });
process.exit(fallo ? 1 : 0);
