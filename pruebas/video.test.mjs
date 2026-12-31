// El video para el orador: quién lo pide y a quién le llega, y de punta a punta con un Zoom simulado (sin sonido, nunca
// del anfitrión, y sin tapar la lista cuando se corta).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { abrirPrograma, abrirNavegador, hasta, pausa, CON_CUENTA, IP_PRIVADA } from './ayuda.mjs';

const navegador = await abrirNavegador();
after(() => navegador?.close());
const conPrograma = (opciones, prueba) => async () => { const p = await abrirPrograma(opciones); try { await prueba(p); } finally { for (const c of navegador?.contexts() || []) await c.close(); await p.cerrar(); } };
const APAGADO = { persona: false, pantalla: false };

test('lo prende solo el panel, queda guardado, y el pedido de un orador llega al motor con su dirección verdadera', conPrograma({ privado: CON_CUENTA }, async p => {
  const panel = await p.panel(), orador = await p.dispositivo('orador'), asistente = await p.dispositivo('asistente');
  let motor = await p.motor();
  assert.deepEqual([panel.estado.video, panel.estado.hayVideo], [APAGADO, APAGADO], 'apagado de entrada');
  for (const ws of [orador, asistente]) ws.mandar({ tipo: 'video', que: 'pantalla', valor: true });
  for (const que of ['otra', '__proto__', null]) panel.mandar({ tipo: 'video', que, valor: true });
  await pausa(150);
  assert.deepEqual(panel.estado.video, APAGADO);
  panel.mandar({ tipo: 'video', que: 'pantalla', valor: true });
  await hasta(() => orador.estado.video.pantalla && !orador.estado.video.persona, 'que se prenda uno solo');
  assert.deepEqual(motor.recibio('video').at(-1), { tipo: 'video', accion: 'opciones', persona: false, pantalla: true });

  const oculta = '0a1b2c3d-1111-2222-3333-444455556666.local';
  asistente.mandar({ tipo: 'verVideo', sdp: 'del asistente' });
  orador.mandar({ tipo: 'verVideo', sdp: 7 });
  orador.mandar({ tipo: 'verVideo', sdp: `candidato ${oculta}` });
  const pedido = await hasta(() => motor.recibio('video').find(m => m.accion === 'oferta'), 'el pedido');
  const { ip } = pedido.sdp.match(/^candidato (?<ip>(\d+\.){3}\d+)$/)?.groups || {};
  assert.ok(ip, `sin direcciones escondidas: ${pedido.sdp}`);
  motor.mandar({ tipo: 'video', accion: 'respuesta', para: 999, sdp: 'a nadie' });
  motor.mandar({ tipo: 'video', accion: 'respuesta', para: pedido.de, sdp: `respuesta ${oculta}` });
  await hasta(() => orador.recibio('video').length, 'la respuesta');
  assert.deepEqual([orador.recibio('video').map(m => m.sdp), asistente.recibio('video')], [[`respuesta ${ip}`], []]);

  motor.mandar({ tipo: 'video', accion: 'hay', persona: 'sí', pantalla: true });
  await hasta(() => orador.estado.hayVideo.pantalla, 'que avise que hay');
  assert.equal(orador.estado.hayVideo.persona, false);
  // Con la reunión abierta no hay video: a la tablet le llega apagado (si no, lo pediría sin parar) y no se lo puede tocar
  panel.mandar({ tipo: 'zoom', accion: 'conectar', modo: 'app' });
  await hasta(() => panel.estado.zoom.modo === 'app' && !orador.estado.video.pantalla, 'que se apague');
  assert.deepEqual([orador.estado.video, orador.estado.hayVideo], [APAGADO, APAGADO]);
  const ofertas = () => motor.recibio('video').filter(m => m.accion === 'oferta').length, antes = ofertas();
  orador.mandar({ tipo: 'verVideo', sdp: 'otra vez' });
  panel.mandar({ tipo: 'video', que: 'persona', valor: true });
  await pausa(200);
  assert.equal(ofertas(), antes);
  panel.mandar({ tipo: 'zoom', accion: 'salir' });
  await hasta(() => orador.estado.video.pantalla, 'que vuelva como estaba');
  assert.equal(orador.estado.video.persona, false);
  orador.close();
  await hasta(() => motor.recibio('video').some(m => m.accion === 'cortar' && m.de === pedido.de), 'que se corte al irse');
  motor.close();
  await hasta(() => !panel.estado.motorListo, 'que se vaya el motor');
  assert.deepEqual(panel.estado.hayVideo, APAGADO, 'sin motor no hay video');

  await p.parar(); await p.arrancar();
  motor = await p.motor();
  await hasta(() => motor.recibio('video').some(m => m.accion === 'opciones' && m.pantalla && !m.persona), 'que se acuerde al reabrir');
}));

// Zoom, simulado: dibuja la pantalla compartida en un recuadro chico y a quien habla en un video, como el de verdad
const ZOOM = `(() => {
  const ev = {}, gente = [{ userId: 1, displayName: 'Panel orador' }, { userId: 2, displayName: 'Salón', isHost: true, audio: 'c', muted: false, bVideoOn: true },
    ...['Ana', 'Beto', 'Caro', 'Dani', 'Eva'].map((displayName, i) => ({ userId: 3 + i, displayName, audio: 'c', muted: false, bVideoOn: true }))];
  const lienzo = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; let n = 0;
    setInterval(() => { if (window.zoom.quieta) return; const x = c.getContext('2d'); x.fillStyle = 'hsl(' + (n++ * 7 % 360) + ',60%,40%)'; x.fillRect(0, 0, w, h); }, 60); return c; };
  function dibujar() {
    const sombra = document.getElementById('zoom').appendChild(document.createElement('div')).attachShadow({ mode: 'open' });
    sombra.innerHTML = '<style>.react-draggable{position:absolute;left:300px;top:0;width:400px;height:225px} canvas{width:100%;height:100%} video{width:320px;height:180px}</style><video muted autoplay></video><div class="react-draggable"></div>';
    sombra.querySelector('video').srcObject = lienzo(640, 360).captureStream(15);
    sombra.querySelector('div').append(lienzo(1280, 720));
  }
  window.zoom = { gente, avisar: (e, x) => (ev[e] || []).forEach(f => f(x)) };
  window.ZoomMtgEmbedded = { createClient: () => ({ init: async o => { await window.zoom.alIniciar?.(); window.zoom.vista = o.customize.video.defaultViewType; }, join: async () => { await window.zoom.alEntrar?.(); dibujar(); }, stopAudio: async () => {},
    leaveMeeting: async () => window.zoom.avisar('connection-change', { state: 'Closed' }), getCurrentUser: () => gente[0], getAttendeeslist: () => gente, on: (e, f) => (ev[e] = ev[e] || []).push(f) }) };
})();`;
const falta = !navegador ? 'falta Playwright (o un navegador)' : !IP_PRIVADA && 'falta una IP privada';

// El panel, el motor con ese Zoom y una tablet vertical, ya en la reunión
async function enReunion(p) {
  const errores = [], abrir = async (ruta, viewport) => {
    const contexto = await navegador.newContext({ viewport }), pagina = await contexto.newPage();
    pagina.on('pageerror', e => errores.push(`${ruta}: ${e.message}`));
    await contexto.route('https://source.zoom.us/**', r => r.fulfill({ contentType: 'text/javascript', body: r.request().url().includes('zoom-meeting-embedded') ? ZOOM : '' }));
    await pagina.goto(p.local + ruta);
    return pagina;
  };
  const panel = await p.panel(), motor = await abrir('/motor', { width: 2000, height: 1300 }), orador = await abrir('/', { width: 800, height: 1280 });
  await hasta(() => panel.estado.motorListo && panel.estado.oradores === 1, 'que se conecten');
  panel.mandar({ tipo: 'zoom', accion: 'conectar', cuenta: 'a1', reunion: '123' });
  await hasta(() => panel.estado.participantes.length === 5, 'la lista');
  return { panel, motor, orador, errores };
}

test('de punta a punta: la ventana flota, deja ver las manos, y nunca muestra al anfitrión', { skip: falta }, conPrograma({ privado: CON_CUENTA }, async p => {
  const { panel, motor, orador, errores } = await enReunion(p);
  assert.ok(!panel.estado.participantes.some(x => /Salón|Panel/.test(x.nombre)), 'ni el anfitrión ni el programa');
  assert.equal(await motor.evaluate(() => window.zoom.vista), 'minimized', 'sin video no se lo pide a Zoom');

  // Se prende con la reunión en curso: el motor vuelve a entrar solo, ahora con video
  panel.mandar({ tipo: 'video', que: 'pantalla', valor: true });
  await hasta(async () => await motor.evaluate(() => window.zoom?.vista).catch(() => '') === 'speaker' && panel.estado.participantes.length === 5, 'que vuelva a entrar', 10000);
  const seVe = id => orador.evaluate(i => !document.getElementById(i).hidden, id);
  const medir = () => orador.evaluate(() => { const r = i => { const e = document.getElementById(i), b = e.getBoundingClientRect(); return e.hidden ? null : [b.left, b.top, b.right, b.bottom].map(Math.round); };
    return { manos: r('tira'), nombres: [...document.querySelectorAll('#tira li:not([hidden]) .nombre')].map(x => x.textContent), pantalla: r('marcoPantalla'), persona: r('marcoPersona') }; });
  await hasta(() => seVe('marcoPantalla'), 'la pantalla compartida', 10000);
  await pausa(900); // la animación
  const sola = await medir();
  assert.equal(sola.manos, null, 'sin manos, nada arriba');
  const [x0, y0, x1, y1] = sola.pantalla;
  assert.ok(Math.abs(x0 + x1 - 800) <= 2 && Math.abs(y0 + y1 - 1280) <= 2 && x1 - x0 > 680 && x0 > 20, `centrada y grande, con margen: ${sola.pantalla}`);
  assert.ok(Math.abs((x1 - x0) / (y1 - y0) - 16 / 9) < 0.03, 'sin deformarse');
  assert.deepEqual(await orador.evaluate(() => [pcVideo.getReceivers().map(r => r.track.kind), /m=audio/.test(pcVideo.remoteDescription.sdp)]), [['video', 'video'], false], 'nunca el sonido');

  // Manos levantadas: en vertical entran sin mover la imagen; acostada, la imagen les deja lugar
  await motor.evaluate(() => { for (const i of [3, 4]) window.zoom.gente[i].bRaiseHand = true; window.zoom.avisar('user-updated'); });
  await hasta(async () => (await medir()).nombres.length === 2, 'las manos');
  await pausa(600);
  assert.deepEqual((await medir()).pantalla, sola.pantalla);
  await orador.setViewportSize({ width: 1280, height: 800 });
  await motor.evaluate(() => { for (const g of window.zoom.gente) g.bRaiseHand = g.userId > 1; window.zoom.avisar('user-updated'); });
  await hasta(async () => (await medir()).nombres.length === 5, 'todas las manos');
  await pausa(600);
  const llena = await medir();
  assert.ok(!llena.nombres.includes('Salón'));
  assert.ok(llena.pantalla[1] >= llena.manos[3] && llena.pantalla[3] < 800, `no se pisan: ${JSON.stringify(llena)}`);
  await motor.evaluate(() => { for (const g of window.zoom.gente) g.bRaiseHand = false; window.zoom.avisar('user-updated'); });
  await hasta(async () => !(await medir()).manos, 'que se vayan las manos');

  // Quien comenta: el anfitrión nunca. Con la pantalla compartida va en chico; al silenciarse, se va
  panel.mandar({ tipo: 'video', que: 'persona', valor: true });
  await motor.evaluate(() => window.zoom.avisar('active-speaker', [{ userId: 2 }]));
  await pausa(1500);
  assert.equal(await seVe('marcoPersona'), false, 'habla el salón');
  await motor.evaluate(() => window.zoom.avisar('active-speaker', [{ userId: 3 }]));
  await hasta(() => seVe('marcoPersona'), 'quien comenta');
  await pausa(600);
  const dos = await medir();
  assert.ok(dos.persona[2] - dos.persona[0] < 400 && dos.pantalla[2] - dos.pantalla[0] > 1000, 'la persona, en chico');
  panel.mandar({ tipo: 'video', que: 'pantalla', valor: false });
  await hasta(async () => { const m = await medir(); return !m.pantalla && m.persona && m.persona[2] - m.persona[0] > 1000; }, 'sola, en grande');
  await motor.evaluate(() => { window.zoom.gente[2].muted = true; });
  await hasta(async () => !await seVe('marcoPersona') && !await seVe('videoFondo'), 'que se vaya al silenciarse');
  await motor.evaluate(() => { window.zoom.gente[2].muted = false; });
  await hasta(() => seVe('marcoPersona'), 'que vuelva');

  // Se corta la conexión: la última imagen no queda tapando la lista
  await p.parar();
  await hasta(async () => !await seVe('videoFondo'), 'que se vaya la ventana');
  assert.equal(await orador.evaluate(() => pcVideo), null);
  assert.deepEqual(errores, []);
}));

test('el video llega aunque se lo prenda fuera de la reunión o mientras se conecta', { skip: falta }, conPrograma({ privado: CON_CUENTA }, async p => {
  const { panel, motor, errores } = await enReunion(p), mirar = f => motor.evaluate(f).catch(() => null); // puede estar recargándose
  const conectar = () => panel.mandar({ tipo: 'zoom', accion: 'conectar', cuenta: 'a1', reunion: '123' }), prender = valor => panel.mandar({ tipo: 'video', que: 'pantalla', valor });
  const conVideo = que => hasta(async () => await mirar(() => window.zoom?.vista) === 'speaker' && panel.estado.zoom.estado === 'conectado' && panel.estado.hayVideo.pantalla, que, 15000);
  await motor.evaluate(() => window.zoom.avisar('connection-change', { state: 'Closed' }));
  await hasta(() => panel.estado.zoom.estado === 'desconectado', 'que termine la reunión');
  prender(true);
  await hasta(() => panel.estado.video.pantalla, 'que se prenda');
  conectar();
  await conVideo('después de una reunión que terminó sola');
  for (const cuando of ['alIniciar', 'alEntrar']) {
    prender(false);
    await motor.evaluate(() => { window.vieja = true; });
    panel.mandar({ tipo: 'zoom', accion: 'salir' });
    await hasta(async () => await mirar(() => !window.vieja && !!window.zoom) && panel.estado.motorListo && panel.estado.zoom.estado === 'desconectado', 'que salga', 10000);
    await motor.evaluate(c => { window.zoom[c] = () => new Promise(r => { window.seguir = r; }); }, cuando);
    conectar();
    await hasta(() => mirar(() => !!window.seguir), `que esté conectando (${cuando})`);
    prender(true);
    await hasta(() => mirar(() => quiere.pantalla), 'que le llegue al motor');
    await motor.evaluate(() => { window.seguir(); });
    await conVideo(cuando);
  }
  assert.deepEqual(errores, []);
}));

test('una tablet que llega con una imagen quieta la ve, y una con un navegador viejo sigue andando sin video', { skip: falta }, conPrograma({ privado: { 'config.json': { ...CON_CUENTA['config.json'], video: { persona: false, pantalla: true } } } }, async p => {
  const { panel, motor, orador, errores } = await enReunion(p), seVe = () => orador.evaluate(() => !document.getElementById('marcoPantalla').hidden);
  await hasta(seVe, 'la pantalla compartida', 10000);
  await motor.evaluate(() => { window.zoom.quieta = true; });
  await pausa(1500);
  await orador.reload();
  await hasta(seVe, 'la imagen quieta', 12000);
  // La barra del orador queda por encima del video
  assert.ok(await orador.evaluate(() => { const z = i => +getComputedStyle(document.getElementById(i)).zIndex; return z('barraOrador') > z('videoFondo'); }));

  await orador.addInitScript(() => { delete RTCPeerConnection.prototype.addTransceiver; });
  await orador.reload();
  panel.mandar({ tipo: 'mensaje', texto: 'Sigue andando' });
  await hasta(() => orador.evaluate(() => document.getElementById('mensaje').textContent.includes('Sigue andando') && document.querySelectorAll('#lista li').length === 5), 'la lista y el mensaje');
  assert.deepEqual([await seVe(), errores], [false, []]);
}));

test('en "solo cronómetro" la pantalla compartida va debajo del reloj, y nada de los participantes', { skip: falta }, conPrograma({ privado: { 'config.json': { ...CON_CUENTA['config.json'], video: { persona: true, pantalla: false } } } }, async p => {
  const { panel, motor, orador, errores } = await enReunion(p);
  const medir = () => orador.evaluate(() => { const r = i => { const b = document.getElementById(i).getBoundingClientRect(); return b.height && b.width ? [b.left, b.top, b.right, b.bottom].map(Math.round) : null; }, fondo = getComputedStyle(document.getElementById('videoFondo'));
    return { reloj: r('reloj'), hora: r('horaActual'), bloque: r('lateral'), mensaje: r('mensaje'), destacado: r('mensajeFlotante'), ventana: r('marcoPantalla'), ajenos: ['marcoPersona', 'tira', 'participantes'].filter(r), fondo: fondo.backdropFilter, filtros: ['reloj', 'horaActual'].map(i => getComputedStyle(document.getElementById(i)).filter) }; });
  const quieta = async () => { let a = '', b = JSON.stringify(await medir()); while (a !== b) { a = b; await pausa(250); b = JSON.stringify(await medir()); } return JSON.parse(b); };
  // Con la opción apagada, igual que siempre: ni quien comenta ni las manos ni lo que se comparte
  await motor.evaluate(() => { window.zoom.gente[4].bRaiseHand = true; window.zoom.avisar('user-updated'); window.zoom.avisar('active-speaker', [{ userId: 3 }]); });
  panel.mandar({ tipo: 'horaActual', valor: true });
  panel.mandar({ tipo: 'soloCrono', valor: true });
  await hasta(() => panel.estado.hayVideo.persona && panel.estado.hayVideo.pantalla && orador.evaluate(() => soloCrono), 'que haya qué mostrar', 10000);
  await pausa(1200);
  const antes = await quieta();
  assert.deepEqual([antes.ventana, antes.ajenos, antes.filtros], [null, [], ['none', 'none']]);

  // Prendida, en vertical: el reloj bien arriba y la ventana, grande, en el medio de lo que queda libre
  panel.mandar({ tipo: 'video', que: 'pantalla', valor: true });
  await hasta(async () => (await medir()).ventana, 'la pantalla compartida', 10000);
  const vertical = await quieta(), centrada = m => Math.abs((m.ventana[1] - m.bloque[3]) - (1280 - m.ventana[3])) <= 2;
  assert.ok(vertical.reloj[1] < 30 && vertical.reloj[1] < antes.reloj[1] && vertical.hora[3] <= vertical.bloque[3], `el reloj, arriba: ${JSON.stringify(vertical)}`);
  assert.ok(centrada(vertical) && vertical.ventana[2] - vertical.ventana[0] > 730, `la ventana, centrada: ${JSON.stringify(vertical)}`);
  assert.deepEqual([vertical.ajenos, vertical.fondo], [[], 'none']);
  assert.ok(vertical.filtros.every(f => /blur\([1-7]\.?\d*px\)/.test(f)), `de fondo, apenas difuminado: ${vertical.filtros}`);

  // Un mensaje: ni el cuadro grande ni el chico tapan el reloj, que no se mueve; la ventana les hace lugar
  panel.mandar({ tipo: 'mensaje', texto: 'Quedan cinco minutos' });
  await hasta(async () => (await medir()).destacado, 'el mensaje destacado');
  await pausa(700); // la animación
  const grande = await medir();
  assert.ok(grande.destacado[1] >= grande.hora[3] && grande.destacado[3] <= 1280, `no tapa el reloj: ${JSON.stringify(grande)}`);
  await orador.click('#mensajeFlotante');
  await hasta(async () => !(await medir()).destacado, 'que se achique');
  const chico = await quieta();
  assert.deepEqual([grande.reloj, chico.reloj], [vertical.reloj, vertical.reloj], 'el reloj no se mueve');
  assert.ok(chico.mensaje[1] >= chico.hora[3] && chico.mensaje[3] < chico.ventana[1] && centrada(chico), `el mensaje, debajo del reloj: ${JSON.stringify(chico)}`);

  // Acostada: una franja con todo al costado, y la ventana debajo, lo más grande que entra
  await orador.setViewportSize({ width: 1280, height: 800 });
  const acostada = await quieta();
  assert.ok(acostada.hora[0] > acostada.reloj[2] - 2 && acostada.mensaje[0] > acostada.hora[2], `al costado: ${JSON.stringify(acostada)}`);
  assert.ok(Math.max(acostada.reloj[3], acostada.mensaje[3]) <= acostada.ventana[1] + 25 && acostada.ventana[3] - acostada.ventana[1] > 600 && acostada.ventana[3] < 800, `grande: ${JSON.stringify(acostada)}`);

  // Se apaga: el reloj vuelve a su tamaño y a su lugar
  panel.mandar({ tipo: 'mensaje', texto: '' });
  await orador.setViewportSize({ width: 800, height: 1280 });
  panel.mandar({ tipo: 'video', que: 'pantalla', valor: false });
  await hasta(async () => !(await medir()).ventana, 'que se vaya la ventana');
  assert.deepEqual(await quieta(), antes);
  assert.deepEqual(errores, []);
}));

test('con la reunión abierta, las opciones de video se ven apagadas y, al tocarlas, dicen por qué', { skip: !navegador && 'falta Playwright (o un navegador)' }, conPrograma({ privado: CON_CUENTA }, async p => {
  const panel = await p.panel(), contexto = await navegador.newContext({ viewport: { width: 1100, height: 900 } }), pagina = await contexto.newPage(), errores = [];
  pagina.on('pageerror', e => errores.push(e.message));
  await pagina.addInitScript(() => { localStorage.setItem('zo_recorrido', '1'); localStorage.setItem('zo_novedad', '99'); });
  await pagina.goto(p.local + '/puente');
  await pagina.click('summary:has-text("Ajustes de la pantalla del orador")');
  await pagina.click('label[for=verPantalla]');
  await hasta(() => panel.estado.video.pantalla, 'que se prenda');
  const ver = () => pagina.evaluate(() => [...document.querySelectorAll('[data-video]')].map(x => [x.checked, x.getAttribute('aria-disabled')]));
  assert.deepEqual(await ver(), [[false, 'false'], [true, 'false']]);
  await pagina.evaluate(() => mostrarControles({ ...ultimo, zoom: { ...ultimo.zoom, modo: 'app', estado: 'conectado', detalle: '' } }));
  assert.deepEqual(await ver(), [[false, 'true'], [false, 'true']]);
  await pagina.evaluate(() => document.querySelector('#videoOrador').scrollIntoView({ block: 'center' }));
  await pausa(200); // al desplazarse la página, la ayuda se cierra
  assert.equal(await pagina.isVisible('#burbuja'), false, 'sin tocar nada, ningún cartel');
  for (const tocar of ['#verPersona', 'label[for=verPantalla]']) {
    await pagina.click(tocar);
    assert.equal(await pagina.textContent('#burbuja'), 'Solo disponible al conectarte con tu cuenta de Zoom');
    await pagina.keyboard.press('Escape');
  }
  await pausa(150);
  assert.deepEqual([await ver(), panel.estado.video], [[[false, 'true'], [false, 'true']], { persona: false, pantalla: true }], 'no cambia nada');
  assert.equal(await pagina.locator('#videoOrador .duda').count(), 2, 'un "?" por opción');
  await pagina.click('#videoOrador .duda');
  assert.match(await pagina.textContent('#burbuja'), /Client ID y Client Secret/);
  // Entra completa en cualquier ventana, y con el teclado se llega a su botón
  await pagina.keyboard.press('Escape');
  for (const alto of [900, 700, 560, 400]) for (const donde of ['start', 'center', 'end']) {
    await pagina.setViewportSize({ width: 1100, height: alto });
    await pagina.evaluate(b => document.querySelector('#videoOrador .duda').scrollIntoView({ block: b }), donde);
    await pausa(120);
    await pagina.evaluate(() => document.querySelector('#videoOrador .duda').click());
    const [arriba, abajo, foco] = await pagina.evaluate(() => { const b = document.getElementById('burbuja'), r = b.getBoundingClientRect(); return [r.top, r.bottom, b.contains(document.activeElement)]; });
    assert.ok(arriba >= 0 && abajo <= alto && foco, `${alto} ${donde}: ${arriba} a ${abajo}`);
    await pagina.keyboard.press('Escape');
    assert.equal(await pagina.evaluate(() => document.activeElement.className.includes('duda')), true, 'el foco vuelve');
  }
  await pagina.click('#videoOrador .duda');
  await pagina.evaluate(() => { window.open = url => { window.abierta = url; return window; }; });
  await pagina.click('#burbuja button');
  assert.equal(await pagina.evaluate(() => window.abierta), '/tutorial-zoom');
  assert.deepEqual(errores, []);
}));
