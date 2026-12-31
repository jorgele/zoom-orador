// ==================================================================
// Lo que comparten el panel (puente.html) y los dispositivos (dispositivo.html).
// El servidor lo inserta adentro de cada página (ver servidor/paginas.js).
// Sintaxis ES2016, como dispositivo.html: tiene que andar en tablets viejas.
// Cada página pone lo suyo:
//   enviar(orden) → true si salió (false: sin conexión)
//   avisar(texto) → un aviso para quien la está usando
// ==================================================================
const $ = id => document.getElementById(id);
const todos = (selector, funcion) => { Array.prototype.forEach.call(document.querySelectorAll(selector), funcion); };
// Volver a mostrar una animación desde el principio
function animar(elemento, clase) {
  elemento.classList.remove(clase);
  void elemento.offsetWidth;
  elemento.classList.add(clase);
}

// ---- Cronómetro ----
// Modos: 'asc' hacia adelante, 'reg' regresiva, 'hora' regresiva hasta una hora. Al pasarse muestra el
// exceso (+mm:ss). Se cuenta en la página a partir del tiempo transcurrido que manda el servidor.
let crono = null, cronoRecibido = 0;
function recibirCrono(c) { crono = c; cronoRecibido = performance.now(); }

const dosCifras = n => String(n).padStart(2, '0');
// Hasta 59:59 se muestra mm:ss; desde una hora, h:mm:ss (90 minutos = 1:30:00)
function mmss(ms) {
  const s = Math.floor(ms / 1000), min = Math.floor(s / 60);
  return s >= 3600 ? `${Math.floor(s / 3600)}:${dosCifras(min % 60)}:${dosCifras(s % 60)}` : `${dosCifras(min)}:${dosCifras(s % 60)}`;
}
// Lo que marca en este momento: el texto, si se pasó del tiempo y por cuánto (ms)
function leerCrono() {
  const c = crono;
  if (!c) return { texto: '00:00', pasado: false, excedido: 0 };
  const dt = performance.now() - cronoRecibido;
  const t = c.corriendo ? c.transcurrido + dt : c.transcurrido;
  if (c.modo === 'asc') {
    // Con tiempo asignado, al pasarlo se ve como tiempo excedido (sin dejar de contar)
    const pasado = c.objetivo > 0 && t >= c.objetivo;
    return { texto: mmss(t), pasado, excedido: pasado ? t - c.objetivo : 0 };
  }
  let restante = c.duracion - t;
  if (c.modo === 'hora' && !c.corriendo && c.transcurrido === 0) { // todavía sin iniciar: cuánto falta para esa hora
    if (c.falta == null) return { texto: '--:--', pasado: false, excedido: 0 };
    restante = c.falta - dt;
  }
  if (restante > 0) return { texto: mmss(Math.ceil(restante / 1000) * 1000), pasado: false, excedido: 0 };
  return { texto: '+' + mmss(-restante), pasado: true, excedido: -restante };
}
// El reloj de quien lo maneja (panel y asistente), con su estado abajo
function mostrarReloj(reloj, nota) {
  const c = crono, l = leerCrono();
  reloj.textContent = l.texto;
  todos('.dibujoReloj', d => { d.textContent = l.texto; d.classList.toggle('largo', l.texto.length > 6); });
  reloj.classList.toggle('largo', l.texto.length > 6); // con horas: un poco más chico para que entre
  reloj.classList.toggle('pasado', l.pasado);
  nota.textContent = !c ? '' : (c.corriendo ? 'En marcha' : c.transcurrido ? 'En pausa' : 'Detenido')
    + (c.modo === 'hora' && c.hora ? ` · termina a las ${c.hora}` : '')
    + (c.modo === 'asc' && c.objetivo > 0 ? ` · tiempo asignado ${mmss(c.objetivo)}` : '')
    + (l.pasado ? ' · tiempo excedido' : '');
}

// Modo del cronómetro: al cambiarlo (o su valor) queda detenido y en cero
const modoElegido = () => document.querySelector('input[name="modo"]:checked').value;
function mostrarCamposModo() {
  $('cfgReg').hidden = modoElegido() !== 'reg';
  $('cfgHora').hidden = modoElegido() !== 'hora';
  $('cfgAsc').hidden = modoElegido() !== 'asc';
}
function configurarCrono() {
  mostrarCamposModo();
  enviar({ tipo: 'crono', accion: 'configurar', modo: modoElegido(), minutos: $('minutos').value, hora: $('horaFin').value });
}
todos('input[name="modo"], #minutos, #horaFin', x => { x.onchange = configurarCrono; });
// Tiempo asignado del modo Cronómetro (opcional): se cambia sin detener el cronómetro; vacío = sin objetivo
function enviarObjetivo() {
  const segundos = (parseInt($('objMin').value, 10) || 0) * 60 + (parseInt($('objSeg').value, 10) || 0);
  enviar({ tipo: 'crono', accion: 'objetivo', segundos });
}
$('objMin').onchange = $('objSeg').onchange = enviarObjetivo;
$('objQuitar').onclick = () => { $('objMin').value = $('objSeg').value = ''; enviarObjetivo(); };
// Reflejar lo que tiene el servidor (por ejemplo, al recargar la página), sin pisar lo que se está escribiendo
function sincronizarModo() {
  const c = crono, escribiendo = id => document.activeElement === $(id);
  document.querySelector(`input[name="modo"][value="${c.modo}"]`).checked = true;
  if (c.modo === 'reg' && !escribiendo('minutos')) $('minutos').value = Math.round(c.duracion / 60000);
  if (c.hora && !escribiendo('horaFin')) $('horaFin').value = c.hora;
  if (!escribiendo('objMin') && !escribiendo('objSeg')) {
    const s = Math.round((c.objetivo || 0) / 1000);
    $('objMin').value = s ? Math.floor(s / 60) : '';
    $('objSeg').value = s ? dosCifras(s % 60) : '';
  }
  mostrarCamposModo();
}
$('cronoIniciar').onclick = () => {
  if (modoElegido() === 'hora' && !$('horaFin').value) return avisar('Poné la hora de finalización antes de iniciar.');
  enviar({ tipo: 'crono', accion: 'iniciar' });
};
$('cronoParar').onclick = () => enviar({ tipo: 'crono', accion: 'parar' });
$('cronoReiniciar').onclick = () => enviar({ tipo: 'crono', accion: 'reiniciar' });

// ---- Mensaje al orador ----
const contarLetras = () => { $('letras').textContent = $('textoMensaje').value.length; };
$('textoMensaje').oninput = contarLetras;
$('formMensaje').onsubmit = e => {
  e.preventDefault();
  const texto = $('textoMensaje').value.trim();
  if (!texto || !enviar({ tipo: 'mensaje', texto })) return; // sin conexión: lo escrito no se pierde
  $('textoMensaje').value = '';
  contarLetras();
};
$('quitarMensaje').onclick = () => enviar({ tipo: 'borrarMensaje' });
$('destacarMensaje').onclick = () => enviar({ tipo: 'destacar' });
$('llamarAtencion').onclick = () => enviar({ tipo: 'alerta' });
function mostrarMensajeEn(caja, mensaje) {
  caja.hidden = !mensaje;
  caja.textContent = mensaje ? 'Mostrando: ' + mensaje.texto : '';
}

// ---- Qué se ve y de qué tamaño en la pantalla del orador ----
// Botones de tamaño: data-escala="mas | menos | normal" (la letra) y además data-que="crono" (el reloj)
todos('[data-escala]', b => { b.onclick = () => enviar({ tipo: 'escala', que: b.dataset.que, accion: b.dataset.escala }); });
const porciento = escala => Math.round((escala || 1) * 100) + '%';
// Interruptor de la hora actual: si no hay conexión, vuelve a como estaba
function conectarHoraActual(interruptor) {
  interruptor.onchange = () => {
    if (!enviar({ tipo: 'horaActual', valor: interruptor.checked })) interruptor.checked = !interruptor.checked;
  };
}
// Dónde va el cronómetro respecto de los participantes: data-posicion="arriba | abajo | auto"
todos('[data-posicion]', b => { b.onclick = () => enviar({ tipo: 'posCrono', valor: b.dataset.posicion }); });
function marcarPosicion(posCrono) {
  todos('[data-posicion]', b => b.setAttribute('aria-pressed', String(b.dataset.posicion === posCrono)));
  todos('.modoVista', c => { c.dataset.pos = posCrono; }); // el dibujo también lo muestra
}
// Botones "Participantes" y "Solo cronómetro": data-solo="no | si"
todos('[data-solo]', b => { b.onclick = () => enviar({ tipo: 'soloCrono', valor: b.dataset.solo === 'si' }); });
// El cartel de esos botones (.modoVista) cambia de color, de texto y de dibujo: tiene que notarse en qué modo se está
function marcarVista(soloCrono) {
  const nombre = soloCrono ? 'Solo cronómetro' : 'Participantes y cronómetro';
  todos('.modoVista', c => c.classList.toggle('esSolo', soloCrono));
  todos('.modoNombre', n => { if (n.textContent !== nombre) n.textContent = nombre; });
  todos('[data-solo]', b => b.setAttribute('aria-pressed', String((b.dataset.solo === 'si') === soloCrono)));
}

// ---- Cuántos participantes hay, el pico de esta sesión y a qué hora fue ----
// Al terminar queda a la vista el pico, hasta que se conecta otra reunión (empieza de cero)
function mostrarConexiones(m) {
  const pico = m.pico || { cuantos: 0 }, hora = new Date(pico.momento || 0);
  $('conexiones').hidden = !m.conectado && !pico.cuantos;
  $('conexiones').textContent = (m.conectado ? `Participantes: ${m.participantes.length}` : '')
    + (pico.cuantos ? `${m.conectado ? ' · p' : 'P'}ico: ${pico.cuantos} (${dosCifras(hora.getHours())}:${dosCifras(hora.getMinutes())})` : '');
}

// ---- Compartir el programa: enlace a su página (desde ahí se instala en otra PC) ----
$('compartirEnlace').hidden = !navigator.share;
$('compartirEnlace').onclick = () => {
  navigator.share({ title: 'Zoom Orador', url: $('enlaceProyecto').value,
    text: 'Zoom Orador: muestra al orador en una tablet la lista de participantes de Zoom, las manos levantadas y un cronómetro. Se instala desde acá:' })
    .catch(() => {});
};
$('copiarEnlace').onclick = () => {
  const campo = $('enlaceProyecto');
  const listo = () => { $('compartirOk').textContent = 'Enlace copiado ✓ Pegalo en un mensaje o correo.'; };
  const aMano = () => {
    campo.focus({ preventScroll: true }); campo.select(); campo.setSelectionRange(0, 999);
    try { document.execCommand('copy'); listo(); } catch (e) { $('compartirOk').textContent = 'Mantené apretado el enlace para copiarlo.'; }
  };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(campo.value).then(listo, aMano);
  else aMano();
};
