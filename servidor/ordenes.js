// Órdenes que llegan desde el panel del anfitrión (todas) o desde un asistente (algunas, ver entrada.js).
// Cada una recibe el mensaje { tipo, ... }. Después se reparte el estado nuevo, salvo que devuelva false.
import { registro } from './programa.js';
import { repartir } from './cambios.js';
import { clientes, puentes, enviarATodos } from './conexiones.js';
import { pantalla, ordenarCrono, escribirMensaje, cambiarEscala, mostrarHoraActual, ubicarCrono, verSoloCrono } from './pantalla.js';
import { ordenarDispositivo } from './dispositivos.js';
import { ordenarZoom, cambioLaVista } from './zoom.js';
import { ordenarVideo, cortarAjenos } from './video.js';

let ultimaAlerta = 0;
const ORDENES = new Map(Object.entries({
  crono: ordenarCrono,
  mensaje: m => escribirMensaje(m.texto),
  borrarMensaje: () => escribirMensaje(''),
  escala: cambiarEscala,
  horaActual: m => mostrarHoraActual(m.valor === true),
  posCrono: m => ubicarCrono(m.valor),
  video: ordenarVideo,
  soloCrono(m) {
    const si = m.valor === true;
    if (si === pantalla.soloCrono) return false;
    verSoloCrono(si);
    cambioLaVista();
  },
  // Volver a destacar el mensaje actual en las pantallas del orador (aviso de un momento)
  destacar() {
    if (pantalla.mensaje) {
      registro('Mensaje destacado de nuevo');
      enviarATodos(clientes, { tipo: 'destacar' });
    }
    return false;
  },
  // "Llamar la atención": un destello rojo en las pantallas del orador; asistentes y puente ven un
  // aviso discreto de que ocurrió. Es de un solo momento (no forma parte del estado), y como mucho
  // uno cada 2 segundos.
  alerta() {
    if (Date.now() - ultimaAlerta >= 2000) {
      ultimaAlerta = Date.now();
      registro('Llamada de atención al orador');
      enviarATodos([...clientes, ...puentes], { tipo: 'alerta' });
    }
    return false;
  },
  dispositivo(m) { ordenarDispositivo(m); cortarAjenos(); }, // pudo cambiar de rol
  zoom: ordenarZoom,
}));

export function procesarOrden(m) {
  const orden = ORDENES.get(m.tipo);
  if (orden && orden(m) !== false) repartir();
}
