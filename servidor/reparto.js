// Manda el estado COMPLETO a todos cada vez que algo cambia (ver cambios.js): el servidor es la única
// fuente de verdad, y una pantalla que se reconecta queda al día con un solo mensaje.
import { cambios } from './cambios.js';
import { clientes, puentes, enviarATodos } from './conexiones.js';
import { pantalla, cronoPublico } from './pantalla.js';
import { zoom, lista, pico, motorListo, enCurso } from './zoom.js';
import { dispositivosPublicos, pendientes } from './dispositivos.js';
import { actualizacion } from './actualizar.js';
import { avisarEnBandeja, conBandeja } from './escritorio.js';
import { versionNueva } from './paginas.js';
import { cambioIP } from './red.js';
import { videoPublico } from './video.js';

const contar = rol => [...clientes].filter(w => w.rol === rol).length;
const estado = () => ({ tipo: 'estado', ...lista, pico, oradores: contar('orador'), asistentes: contar('asistente'), crono: cronoPublico(), ...pantalla, ...videoPublico() });

export function empezarReparto() {
  // El estado va solo a los dispositivos aprobados; el puente además recibe los dispositivos, Zoom y las versiones
  cambios.on('todos', () => { enviarATodos(clientes, estado()); alPanel(); });
  cambios.on('panel', alPanel);
}
function alPanel() {
  mostrarEnBandeja();
  if (!puentes.size) return;
  enviarATodos(puentes, {
    ...estado(), dispositivos: dispositivosPublicos(), cambioIP, zoom, motorListo: motorListo(), versionNueva, actualizacion,
  });
}

// Lo que muestra el ícono de la bandeja al pasar el mouse y en su menú
function textoBandeja() {
  const cuantos = `(${lista.participantes.length} participantes)`;
  if (zoom.estado === 'conectado') {
    return zoom.modo === 'app' ? `Leyendo la reunión abierta ${cuantos}` : `${zoom.cuenta ? zoom.cuenta + ': ' : ''}en la reunión ${cuantos}`;
  }
  if (enCurso()) return 'Conectando a Zoom…';
  if (zoom.estado === 'error') return 'Error al conectar con Zoom';
  return pantalla.soloCrono ? 'Solo cronómetro' : 'Sin reunión';
}
let versionAvisada = '';
function mostrarEnBandeja() {
  if (!conBandeja()) return;
  avisarEnBandeja('estado', (pendientes.size ? 'Dispositivo esperando aprobación · ' : '') + textoBandeja());
  avisarEnBandeja('reunion', enCurso() ? 1 : 0);
  if (actualizacion.nueva && versionAvisada !== actualizacion.nueva) {
    versionAvisada = actualizacion.nueva;
    avisarEnBandeja('aviso', `Hay una versión nueva (${actualizacion.nueva}). Abrí el panel para actualizar.`);
  }
}
