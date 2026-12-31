// La entrada desde la red (HTTPS): aprobación de dispositivos, recuerdo y barreras.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import https from 'node:https';
import { abrirPrograma, hasta, pausa, IP_PRIVADA } from './ayuda.mjs';

const skip = IP_PRIVADA ? false : 'esta máquina no tiene una IP privada (ver pruebas/con-red.py)';
const id = n => String(n).repeat(64);
const huella = n => crypto.createHash('sha256').update(id(n)).digest('hex');
const hace = dias => new Date(Date.now() - dias * 86400000).toISOString();
const aprobado = (n, nombre, rol, mas) => ({ huella: huella(n), rol, nombre, equipo: 'Android · Chrome', ip: '192.168.77.10', desde: hace(100), ...mas });

const conRed = (privado, prueba) => async () => {
  const p = await abrirPrograma({ privado });
  // Un dispositivo de la red se presenta con su identificador
  p.presentarse = async (n, mas = {}) => {
    const ws = await p.conectar('/ws', { origen: p.seguro(IP_PRIVADA), base: `wss://${IP_PRIVADA}:${p.puertoSeguro}`, opciones: { rejectUnauthorized: false } });
    ws.mandar({ tipo: 'hola', id: id(n), equipo: 'iPad · Safari', nombre: '', ...mas });
    await hasta(() => ws.cerrada || ws.recibio('rol').length || ws.recibio('pendiente').length, 'una respuesta');
    return ws;
  };
  p.pedirSeguro = (ruta, { headers = {}, metodo = 'GET', cuerpo } = {}) => new Promise((ok, mal) => {
    const r = https.request(p.seguro(IP_PRIVADA) + ruta, { rejectUnauthorized: false, headers, method: metodo }, res => {
      let texto = ''; res.on('data', d => { texto += d; }); res.on('end', () => ok({ codigo: res.statusCode, cabeceras: res.headers, texto }));
    }).on('error', mal);
    r.end(cuerpo);
  });
  try { await prueba(p); } finally { await p.cerrar(); }
};
const nombres = lista => lista.map(a => a.nombre).sort();

test('un dispositivo nuevo espera la aprobación y entra con el rol que le dan', { skip }, conRed({}, async p => {
  const panel = await p.panel(), nuevo = await p.presentarse(1);
  const { codigo } = nuevo.recibio('pendiente')[0];
  assert.match(codigo, /^\d{4}$/);
  nuevo.mandar({ tipo: 'nombre', nombre: 'Tablet del orador' });
  const ficha = await hasta(() => panel.estado.dispositivos.pendientes.find(x => x.nombre === 'Tablet del orador'), 'la ficha con su nombre');
  assert.deepEqual([ficha.codigo, ficha.equipo, ficha.ip, ficha.anterior], [codigo, 'iPad · Safari', IP_PRIVADA, null]);
  nuevo.mandar({ tipo: 'mensaje', texto: 'sin permiso' });
  await pausa(150);
  assert.deepEqual([nuevo.estado, panel.estado.mensaje], [undefined, null], 'sin aprobación no recibe datos ni ordena');

  panel.mandar({ tipo: 'dispositivo', accion: 'aceptar', clave: ficha.clave, rol: 'orador', nombre: 'Tablet' });
  await hasta(() => nuevo.estado, 'que entre');
  assert.deepEqual([nuevo.recibio('rol')[0].rol, nuevo.recibio('rol')[0].nombre, nuevo.recibio('rol')[0].codigo], ['orador', 'Tablet', codigo]);
  assert.ok(!JSON.stringify(p.leer('dispositivos.json')).includes(id(1)), 'se guarda la huella, no el identificador');

  // Cambios desde el panel, sin cortar la conexión
  const [a] = panel.estado.dispositivos.aprobados;
  panel.mandar({ tipo: 'dispositivo', accion: 'cambiarRol', id: a.id, rol: 'asistente' });
  await hasta(() => nuevo.recibio('rol').some(m => m.rol === 'asistente'), 'el rol nuevo');
  panel.mandar({ tipo: 'dispositivo', accion: 'renombrar', id: a.id, nombre: 'Tablet de la sala' });
  await hasta(() => nuevo.recibio('nombre').some(m => m.nombre === 'Tablet de la sala'), 'el nombre que le puso el panel');
  nuevo.mandar({ tipo: 'renombrarme', nombre: 'Otro nombre' });
  await hasta(() => nuevo.recibio('nombre').some(m => m.nombre === 'Otro nombre'), 'el nombre nuevo');
  nuevo.mandar({ tipo: 'mensaje', texto: 'Ahora sí' });
  await hasta(() => panel.estado.mensaje?.texto === 'Ahora sí', 'la orden del asistente');

  // Quitarlo le cierra la sesión; si vuelve, se proponen su nombre y su rol
  panel.mandar({ tipo: 'dispositivo', accion: 'quitar', id: a.id });
  await hasta(() => nuevo.cerrada && nuevo.recibio('revocado').length, 'que se le cierre la sesión');
  const otraVez = await p.presentarse(1);
  assert.equal(otraVez.recibio('pendiente')[0].nombre, 'Otro nombre');
  const conocido = await hasta(() => panel.estado.dispositivos.pendientes[0], 'la ficha');
  assert.deepEqual(conocido.anterior, { rol: 'asistente', nombre: 'Otro nombre' });
  panel.mandar({ tipo: 'dispositivo', accion: 'rechazar', clave: conocido.clave });
  await hasta(() => otraVez.cerrada && otraVez.recibio('rechazado').length, 'el rechazo');
  const insiste = await p.presentarse(1);
  assert.equal(insiste.recibio('rechazado').length + insiste.recibio('rol').length, 1, 'el rechazo vale mientras el programa está abierto');
}));

test('los aprobados se recuerdan 45 días desde la última conexión', { skip }, conRed({ 'dispositivos.json': [
  aprobado(1, 'Sin fecha', 'orador'), aprobado(2, 'Hace 10 días', 'asistente', { visto: hace(10) }), aprobado(3, 'Hace 44 días', 'orador', { visto: hace(44) }),
  aprobado(4, 'Hace 46 días', 'asistente', { visto: hace(46) }), aprobado(5, 'Fecha rota', 'orador', { visto: 'x' })] }, async p => {
  assert.deepEqual(nombres(p.leer('dispositivos.json')), ['Fecha rota', 'Hace 10 días', 'Hace 44 días', 'Sin fecha']);
  const reciente = a => Date.now() - Date.parse(a.visto) < 60000;
  assert.ok(p.leer('dispositivos.json').filter(a => /echa/.test(a.nombre)).every(reciente), 'los de versiones anteriores empiezan el plazo hoy');

  const panel = await p.panel();
  assert.deepEqual([panel.estado.dispositivos.diasRecuerdo, panel.estado.dispositivos.aprobados.some(a => a.conectado)], [45, false]);
  const vuelve = await p.presentarse(2);
  assert.equal(vuelve.recibio('rol')[0].rol, 'asistente', 'entra solo, con su rol');
  await hasta(() => panel.estado.dispositivos.aprobados.find(a => a.conectado)?.nombre === 'Hace 10 días', 'que figure conectado');
  assert.equal(panel.estado.asistentes, 1);
  assert.ok(reciente(p.leer('dispositivos.json').find(a => a.nombre === 'Hace 10 días')), 'su plazo empieza de nuevo');

  await p.presentarse(4);
  const vencido = await hasta(() => panel.estado.dispositivos.pendientes[0], 'la ficha del vencido');
  assert.deepEqual(vencido.anterior, { rol: 'asistente', nombre: 'Hace 46 días' });
}));

test('barreras de la red', { skip }, conRed({}, async p => {
  const inicio = await p.pedirSeguro('/');
  assert.equal(inicio.codigo, 200);
  assert.match(inicio.cabeceras['content-security-policy'], /default-src 'none'.*frame-ancestors 'none'/);
  for (const ruta of ['/puente', '/motor', '/info', '/config', '/firma', '/tutorial-zoom', '/mostrar', '/recorrido']) assert.equal((await p.pedirSeguro(ruta)).codigo, 404, ruta);
  assert.equal((await p.pedirSeguro('/', { headers: { Host: `malicioso.example:${p.puertoSeguro}` } })).codigo, 403);
  assert.equal((await p.pedirSeguro('/', { headers: { Host: `8.8.8.8:${p.puertoSeguro}` } })).codigo, 403);
  for (const ruta of ['/ws?rol=puente', '/ws?rol=motor']) await assert.rejects(p.conectar(ruta, { origen: p.seguro(IP_PRIVADA), base: `wss://${IP_PRIVADA}:${p.puertoSeguro}`, opciones: { rejectUnauthorized: false } }), /403/, ruta);

  // Cookie de identidad: se renueva solo si es válida
  assert.match((await p.pedirSeguro('/', { headers: { Cookie: `otra=1; zo_id=${id(7)}` } })).cabeceras['set-cookie'][0], new RegExp(`^zo_id=${id(7)}; .*Secure; SameSite=Strict`));
  assert.equal((await p.pedirSeguro('/', { headers: { Cookie: 'zo_id=abc%0d%0aX: 1' } })).cabeceras['set-cookie'], undefined);

  // Certificado para instalar en el dispositivo
  const certificado = new crypto.X509Certificate((await p.pedirSeguro('/certificado.crt')).texto);
  assert.ok((await p.pedirSeguro('/certificado')).texto.includes(certificado.fingerprint256));

  // Diagnóstico: con límite por minuto y sin saltos de línea
  for (let i = 0; i < 40; i++) assert.equal((await p.pedirSeguro('/diag', { metodo: 'POST', cuerpo: `prueba\n${i}` })).codigo, 204);
  await hasta(() => p.salida().includes('prueba 29'), 'el diagnóstico en el registro');
  assert.equal(p.salida().match(/: prueba \d+/g).length, 30);

  // Como mucho dos dispositivos esperando por cada dirección, y uno solo por dispositivo
  const panel = await p.panel();
  await p.presentarse(1); await p.presentarse(2);
  assert.equal((await p.presentarse(3)).cerrada, true);
  await p.presentarse(2);
  await hasta(() => panel.estado.dispositivos.pendientes.length === 2, 'dos fichas');
  const raro = await p.conectar('/ws', { origen: p.seguro(IP_PRIVADA), base: `wss://${IP_PRIVADA}:${p.puertoSeguro}`, opciones: { rejectUnauthorized: false } });
  raro.mandar({ tipo: 'hola', id: 'corto' });
  await hasta(() => raro.cerrada, 'que se cierre a quien no se identifica bien');
}));

test('un mensaje mal armado no cierra el programa, ni antes ni después de la aprobación', { skip }, conRed({ 'dispositivos.json': [aprobado(1, 'Tablet', 'asistente', { visto: hace(1) })] }, async p => {
  const panel = await p.panel(), raro = { toString: 1, valueOf: 1 };
  for (const mas of [{ id: [id(2)] }, { equipo: raro }, { nombre: raro }]) assert.ok((await p.presentarse(2, mas)).cerrada, JSON.stringify(mas));
  const espera = await p.presentarse(2), asistente = await p.presentarse(1);
  espera.mandar({ tipo: 'nombre', nombre: raro });
  for (const m of [{ tipo: raro }, { tipo: 'crono', accion: raro }, { tipo: 'mensaje', texto: raro }, { tipo: 'renombrarme', nombre: raro }]) asistente.mandar(m);
  asistente.mandar({ tipo: 'mensaje', texto: 'Sigue andando' });
  await hasta(() => panel.estado.mensaje?.texto === 'Sigue andando', 'que siga andando');
  assert.deepEqual([panel.cerrada, espera.cerrada, asistente.cerrada], [false, false, false]);
}));

test('al pasar de orador a asistente se le corta el video', { skip }, conRed({ 'config.json': { cuentas: [], video: { persona: false, pantalla: true } }, 'dispositivos.json': [aprobado(1, 'Tablet', 'orador', { visto: hace(1) })] }, async p => {
  const motor = await p.motor(), panel = await p.panel(), tablet = await p.presentarse(1), video = a => motor.recibio('video').filter(m => m.accion === a);
  tablet.mandar({ tipo: 'verVideo', sdp: 'hola' });
  const { de } = await hasta(() => video('oferta')[0], 'el pedido');
  panel.mandar({ tipo: 'dispositivo', accion: 'cambiarRol', id: panel.estado.dispositivos.aprobados[0].id, rol: 'asistente' });
  await hasta(() => video('cortar').some(m => m.de === de), 'que se corte');
  motor.mandar({ tipo: 'video', accion: 'respuesta', para: de, sdp: 'tarde' });
  await pausa(200);
  assert.deepEqual(tablet.recibio('video'), []);
}));

test('la batería de un dispositivo la ve solo el panel', { skip }, conRed({ 'dispositivos.json': [aprobado(1, 'Tablet', 'orador', { visto: hace(1) }), aprobado(2, 'Teléfono', 'asistente', { visto: hace(1) })] }, async p => {
  const panel = await p.panel(), tablet = await p.presentarse(1), telefono = await p.presentarse(2);
  const de = nombre => panel.estado.dispositivos.aprobados.find(a => a.nombre === nombre).bateria;
  await hasta(() => telefono.estado && panel.estado.asistentes === 1, 'que entren');
  assert.equal(de('Tablet'), null, 'mientras no la informa');
  const antes = telefono.recibidos.length;
  tablet.mandar({ tipo: 'bateria', nivel: 64, cargando: false });
  telefono.mandar({ tipo: 'bateria', nivel: 30, cargando: true });
  await hasta(() => de('Tablet') && de('Teléfono'), 'las dos baterías');
  assert.deepEqual([de('Tablet'), de('Teléfono')], [
    { nivel: 64, cargando: false, porHora: null, minutos: null, poca: false }, { nivel: 30, cargando: true, porHora: null, minutos: null, poca: false }]);
  tablet.mandar({ tipo: 'bateria', nivel: 'mucha', cargando: 1 });
  await pausa(150);
  assert.equal(de('Tablet').nivel, 64, 'lo que no sirve se ignora');
  assert.equal(telefono.recibidos.length, antes, 'a los dispositivos no les llega nada');
  tablet.close();
  await hasta(() => de('Tablet') === null, 'desconectada, no se muestra');
}));
