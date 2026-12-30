// Aspecto de aplicación: ventana propia del panel e ícono junto al reloj (ver bandeja.js).
// Solo en el programa empaquetado; con "npm start" se usa el navegador como siempre.
import path from 'node:path';
import { exec } from 'node:child_process';
import { CARPETA, EMPAQUETADO, PORT, enPrivado, registro, seEstaCerrando } from './programa.js';
import { puentes } from './conexiones.js';
import { avisarPuente } from './cambios.js';
import { ORIGEN_PUENTE } from './red.js';
import { buscarNavegador, terminar } from './windows.js';
import { abrirVentana, crearAccesos, crearIcono, iniciarBandeja } from './bandeja.js';

const CON_BANDEJA = EMPAQUETADO && !process.env.SIN_BANDEJA;
export const URL_PUENTE = `${ORIGEN_PUENTE}/puente`;
export let iconoPng = null;
let bandeja = null, ventana = null, ultimaVentana = 0;

// ---- El panel ----
export const abrirEnNavegador = () => exec(`start "" "${URL_PUENTE}"`, { windowsHide: true });
// Abrir la ventana del panel (como mucho una vez cada 5 s: evita ventanas repetidas)
export function abrirPanel() {
  if (process.env.NO_ABRIR || Date.now() - ultimaVentana < 5000) return;
  ultimaVentana = Date.now();
  const navegador = CON_BANDEJA && buscarNavegador();
  if (!navegador) return abrirEnNavegador();
  ventana = abrirVentana(navegador, URL_PUENTE, enPrivado(`panel-perfil-${PORT}`));
  ventana.on('error', () => abrirEnNavegador());
  ventana.on('exit', () => { ventana = null; });
  ventana.unref();
}
export const cerrarPanel = () => terminar(ventana);
// Mostrar el panel: si ya hay una ventana abierta, la bandeja la trae al frente
export function mostrarPanel() {
  if (bandeja && puentes.size) bandeja.enviar('activar');
  else abrirPanel();
}

// ---- El ícono junto al reloj ----
export function iniciarEscritorio(alSalir) {
  if (!CON_BANDEJA) return;
  bandeja = iniciarBandeja({
    alAbrir: abrirPanel, alSalir, registro,
    // Al anclar el panel a la barra de tareas: abre el programa (no Edge), con su ícono
    relanzar: `"${process.execPath}" "${process.argv[1]}"`,
    icono: path.join(CARPETA, 'zoom-orador.ico'),
  });
  avisarPuente();
  crearIconoYAccesos().catch(e => registro(`No se pudo preparar el ícono o los accesos directos: ${e.message}`));
}
async function crearIconoYAccesos() {
  iconoPng = await crearIcono(CARPETA);
  if (!process.env.SIN_ACCESOS && await crearAccesos()) registro('Accesos directos creados en el escritorio y en el menú Inicio');
}
export function cerrarBandeja() { if (bandeja) bandeja.cerrar(); }

export const conBandeja = () => !!bandeja;
export function avisarEnBandeja(orden, texto) { if (bandeja) bandeja.enviar(`${orden} ${texto}`); }
// Un dispositivo pide permiso y no hay ningún panel abierto: avisar
export function avisarPendiente() {
  if (!puentes.size) avisarEnBandeja('aviso', 'Un dispositivo nuevo quiere conectarse. Tocá acá para abrir el panel y aprobarlo.');
}
// Cerraron la ventana del panel: el programa sigue (se avisa una vez)
let avisoCierre = false;
export function avisarQueSigue() {
  if (!bandeja || seEstaCerrando() || puentes.size || avisoCierre) return;
  avisoCierre = true;
  avisarEnBandeja('aviso', 'Zoom Orador sigue funcionando. Para volver al panel, tocá este ícono; para cerrarlo, clic derecho → Salir.');
}
