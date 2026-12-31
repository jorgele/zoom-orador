// Video en vivo para la pantalla del orador: quien habla y la pantalla compartida, cada uno por separado y
// apagados de entrada (ver elegirVideo en pantalla.js). Solo la imagen, nunca el sonido. Lo recibe el motor (la
// conexión con una cuenta de Zoom) y va directo de esta PC al dispositivo por la red local (WebRTC): por acá pasan
// solo las presentaciones entre los dos. Con la reunión abierta (sin credenciales) no hay video.
import { registro } from './programa.js';
import { repartir } from './cambios.js';
import { enviar } from './conexiones.js';
import { elegirVideo, pantalla } from './pantalla.js';
import { ipsLocales } from './red.js';
import { quien } from './dispositivos.js';
import { delMotor, pedirAlMotor, zoom } from './zoom.js';

const NADA = { persona: false, pantalla: false };
let hayVideo = NADA; // lo que Zoom está mandando ahora
// Con la reunión abierta va apagado para todos (la elección queda guardada): si no, los dispositivos lo pedirían sin parar
export const videoPublico = () => (zoom.modo === 'app' ? { video: NADA, hayVideo: NADA } : { video: pantalla.video, hayVideo });
const pedidos = new Map(); // número → conexión del dispositivo
let numero = 0;

const mandarOpciones = () => pedirAlMotor({ tipo: 'video', accion: 'opciones', ...pantalla.video });
export function ordenarVideo({ que, valor }) {
  if (zoom.modo === 'app' || !elegirVideo(que, valor === true)) return false;
  mandarOpciones();
}

// Los navegadores esconden su dirección detrás de un nombre ".local" que la otra punta puede no encontrar: se pone
// la verdadera, que el programa ya conoce. La de esta PC es la que usó el dispositivo para conectarse (puede haber
// varias: cable y Wi-Fi); un dispositivo abierto en esta misma PC usa la de la red.
const conDireccion = (sdp, ip) => sdp.replace(/[0-9a-f-]{36}\.local/g, ip);
const enLaRed = ip => (/^127\.|^::1$/.test(ip) ? ipsLocales()[0] || '127.0.0.1' : ip);

// Un dispositivo pide el video (ya aprobado como orador: ver entrada.js)
export function pedirVideo(ws, { sdp }) {
  if (zoom.modo === 'app' || typeof sdp !== 'string' || !sdp || sdp.length > 60000) return;
  if (!ws.video) {
    ws.video = ++numero;
    pedidos.set(ws.video, ws);
    registro(`Pide el video: ${quien(ws)}`); // una vez: si no llega, insiste
    ws.on('close', () => { pedidos.delete(ws.video); pedirAlMotor({ tipo: 'video', accion: 'cortar', de: ws.video }); });
  }
  pedirAlMotor({ tipo: 'video', accion: 'oferta', de: ws.video, sdp: conDireccion(sdp, enLaRed(ws.ipRemota)) });
}

// A quien dejó de ser orador se le corta, sin esperar a que lo haga su página
export function cortarAjenos() {
  for (const [de, ws] of pedidos) if (ws.rol !== 'orador') pedirAlMotor({ tipo: 'video', accion: 'cortar', de });
}

delMotor.on('conectado', mandarOpciones);
delMotor.on('desconectado', () => { hayVideo = NADA; });
delMotor.on('video', m => {
  const ws = pedidos.get(m.para);
  if (m.accion === 'hay') { hayVideo = { persona: m.persona === true, pantalla: m.pantalla === true }; repartir(); }
  if (m.accion === 'respuesta' && ws?.rol === 'orador' && typeof m.sdp === 'string') enviar(ws, { tipo: 'video', sdp: conDireccion(m.sdp, enLaRed(ws.ipPropia)) });
  if (m.accion === 'medida') registro(`Video: ${String(m.texto).slice(0, 300)}`);
});
