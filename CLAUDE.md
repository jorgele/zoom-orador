# Zoom → Orador — contexto del proyecto

Programa para Windows 11 que muestra a un **orador** (en una tablet/teléfono de la red local) solo
los participantes de una reunión de Zoom, con las manos levantadas arriba, más un cronómetro y
mensajes que manejan el **anfitrión** (puente) y los **asistentes**. Todo en español rioplatense.

## Arquitectura
- `server.js` (Node 24, ESM; se empaqueta a `app.cjs` con esbuild): solo el arranque y el cierre. El programa está en
  `servidor/`, un archivo por tema, y es la única fuente de verdad del estado (lista, cronómetro, mensaje, tamaños).
  Reparte el estado COMPLETO por WebSocket a todos, cuando algo cambió.
  - Base: `programa.js` (carpetas, versión, puertos, registro), `util.js`, `archivos.js` (JSON de `privado/`), `windows.js` (abrir
    y frenar programas, PowerShell), `red.js` (IP), `certificados.js`, `paginas.js`.
  - Estado: `zoom.js` (conexión, lista y reunión abierta), `pantalla.js` (cronómetro, mensaje, tamaños), `cuentas.js`, `dispositivos.js`, `baterias.js`, `video.js`.
  - Entradas y salidas: `rutas.js` (HTTP), `websocket.js`, `conexiones.js`, `entrada.js` (leer lo que llega), `ordenes.js` (qué puede
    pedir cada rol), `reparto.js` (qué recibe cada uno), `cambios.js` (avisar que algo cambió, sin importarse en círculo).
  - Windows: `motor.js` (Edge oculto), `lector-zoom.js`, `aviso-lectura.js`, `bandeja.js`, `escritorio.js` (ventana y avisos), `actualizar.js`, `recuperar.js`.
  - HTTP `127.0.0.1:3000` → solo esta PC: `/puente`, `/motor`, `/info`, `/config`, `/firma`.
  - HTTPS `:3443` → red local, SOLO IPs privadas: `/` y `/asistente` (misma página `dispositivo.html`),
    `/certificado`, `/certificado.crt`, `/diag` (diagnóstico de los teléfonos → `registro.txt`).
- **Motor** (`public/motor.html`): la ÚNICA página que habla con Zoom (Meeting SDK Web 6.10.5,
  vista componente, desde source.zoom.us). El servidor lo abre en un **Edge headless** con perfil
  `privado/motor-perfil-<puerto>`, lo vigila y lo reabre (reentra solo a la reunión pedida). Al cerrar
  el programa: primero ordena "salir" de la reunión y después mata Edge (evita "Panel orador" fantasma).
  Perfil se limpia en cada arranque salvo la caché web (SDK ~8 MB).
- **`public/comun.js`**: lo que comparten el panel y los dispositivos (cronómetro, mensaje, tamaños, qué ve el orador, compartir). El
  servidor lo inserta en la página, donde dice `<script src="comun.js"></script>`. Cada página pone su `enviar` (devuelve si
  había conexión) y su `avisar`. Los botones repetidos van por atributo: `data-escala`/`data-que`, `data-solo`. Es ES2016.
- **Puente** (`public/puente.html`): solo tablero (sin SDK). Se puede recargar/cerrar sin afectar nada.
- **Dispositivos** (`public/dispositivo.html`): orador (solo ve) o asistente (cronómetro, mensajes,
  alerta, destacar, tamaños). El ROL lo asigna el anfitrión al aprobar y lo impone el servidor en cada
  orden. Identidad = id aleatorio en localStorage (el servidor guarda solo su SHA-256) + código de 4 cifras.
  1.3.0: cada aprobado tiene `nombre` (coloquial, lo pone el anfitrión al aprobar o con "Cambiar nombre";
  el dispositivo lo propone mientras espera con `{tipo:'nombre'}` y lo guarda en localStorage `orador_nombre`)
  y `equipo` (tipo de aparato detectado). `rol`/`pendiente` llevan `nombre` y `servidor` (os.hostname()).
  `privado/red.json` guarda la última IP: si cambia y hay aprobados, el panel avisa (`cambioIP`), porque
  localStorage es por origen (IP) y los dispositivos pierden su identidad.
- `certificados.js`: autoridad propia (10 años) con **Name Constraints** (solo IPs privadas y localhost)
  + certificado de servidor (800 días, se renueva si cambia la IP). `VERSION_CERT = 3`.

## Datos privados: `privado/`
`config.json` (`{cuentas:[{id,nombre,sdkKey,sdkSecret,reunion,clave,nombreReunion}], ultima}`: una
cuenta de Zoom por congregación; el formato viejo `{sdkKey,sdkSecret}` se convierte solo en "Cuenta principal";
`/info` nunca devuelve el secret; el motor pide `/firma?reunion=&cuenta=`), `certificado.json` (con clave privada), `dispositivos.json`,
`registro.txt`, `motor-perfil-*`. Para compartir el programa: borrar `privado/`. Las versiones viejas
tenían esos archivos en la raíz: se mudan solos al arrancar.

## Funciones ya hechas
Lista ordenada (manos por orden de llegada → otras reacciones → resto alfabético; hasta 2 líneas por
nombre con mano; vuelve arriba si aparece una mano nueva), micrófono 🎤/🔇 (`p.audio`/`p.muted` del SDK),
cronómetro 3 modos (asc / regresiva / hora de fin; exceso en rojo +mm:ss y destello cada 30 s),
mensaje ≤128 car. con cuadro flotante destacado 10 s (deja ver 2 filas) + "destacar de nuevo",
"llamar la atención" (destello rojo en orador, aviso discreto en asistentes/puente), tamaño de letra y
de cronómetro compartidos, barra del orador oculta (mantener apretado 2 s, se oculta a los 20 s),
Wake Lock + video de respaldo, QR para conectar dispositivos, aprobación/rechazo/quitar/cambiar rol,
latido WS cada 5 s en ambos sentidos (página abandona conexión muda a los 12 s), recarga automática
de páginas si cambia la versión del programa, aviso en el puente si hay versión nueva en disco.

## Seguridad (revisada y probada con ataques reales)
Puerto 3000 solo localhost con chequeo de Host/Origin; red solo IPs privadas (`esPrivada`, sin
adaptadores virtuales); dispositivos sin aprobar no reciben datos ni pueden ordenar; límites por IP
(2 pendientes, 20 conexiones, 30 diag/min); lista de Zoom validada (nombre ≤120, sin caracteres de
control, ≤2000); CSP en páginas de red; nombres siempre con textContent.

## Construir y distribuir
- `npm start` (desarrollo) · `npm run build` → `dist/ZoomOrador` (node.exe oficial FIRMADO + `app.cjs`
  + `public/` + `Iniciar Zoom Orador.cmd`). NO usar un .exe SEA: Smart App Control lo bloquea.
- Repo PÚBLICO `github.com/jorgele/zoom-orador` (commits con el correo noreply de GitHub, nunca
  uno personal). Publicar: subir `version` en package.json, agregar su sección arriba en `CHANGELOG.md` (español, para el usuario), commit, `git tag -a vX.Y.Z -m "notas"`,
  push de main y la etiqueta → `.github/workflows/publicar.yml` sube `ZoomOrador.zip` (instalar) y
  `actualizacion.zip` (app.cjs + public + lanzador) a Releases.
- `actualizar.js`: el programa empaquetado (versión inyectada por esbuild `__VERSION_APP__`; con
  `npm start` = "desarrollo", sin actualizar) busca la última release al arrancar y cada 6 h; el
  puente ofrece "Actualizar ahora" (solo fuera de reunión): descomprime con `tar.exe`, reemplaza
  archivos, mata el cmd padre, abre el lanzador de nuevo con `ZO_REINICIO=1` y sale. Crea accesos
  directos (escritorio + menú Inicio) la primera vez (`privado/accesos.txt`).
- `ZO_ACTUALIZACIONES=<url>` simula la API de GitHub; `SIN_ACCESOS=1`; `DESTINO=` y `VERSION_APP=`
  en build.mjs para armar copias de prueba en el scratchpad (probado así de punta a punta).
- 1.2.0 (`bandeja.js`): empaquetado corre con `--fondo` (se relanza detached sin consola; todo
  execFile con windowsHide), ícono de bandeja = PowerShell -EncodedCommand con WinForms (stdin/stdout
  por líneas; AppActivate('Zoom Orador') trae la ventana: el título del puente SIEMPRE empieza así),
  panel = Edge `--app` con perfil `privado/panel-perfil-<puerto>`; al arrancar espera 3,5 s (8 s tras
  actualizar) a que se reconecte una ventana existente antes de abrir otra; 2ª instancia → GET
  `/mostrar`. Ícono generado en runtime (`zoom-orador.ico`, `/icono.png`) porque el actualizador
  1.1.0 solo copia app.cjs+public+lanzador. Lanzador .cmd termina con `exit` (lo abren con cmd /K).
  Accesos directos: node.exe app.cjs minimizado (marca `|2` en accesos.txt).
- Ajustes por cuenta (`cuenta.ajustes`: escala, escalaCrono, modo, minutos, hora): se guardan
  (1 s de espera) en la cuenta en uso o la última; se aplican al conectar (crono solo si está en cero).
- 1.3.1: `public/tutorial-zoom.html` (`/tutorial-zoom`, solo local): paso a paso para crear la app de Zoom;
  el panel lo abre con window.open en otra ventana (botón "¿Cómo consigo estos datos?"). Toda página nueva
  va también en `PAGINAS` de build.mjs y en `cargarPaginas()` de `servidor/paginas.js`.
- 1.4.0 (ayuda en puente.html, script aparte al final): botones `.info` con `data-ayuda` (texto plano; la
  "i" va por CSS para no ensuciar el nombre accesible) abren `#burbuja`; recorrido `#recorrido` con pasos
  `{sel, t, p, o}` (`o` = texto si la sección no está a la vista; sin `o` y oculta → se saltea). Sale solo la
  primera vez (localStorage `zo_recorrido` del perfil del panel) y con "❓ Ayuda".
- 1.5.0 MODO EXPERIMENTAL "app de Zoom" (`lector-zoom.js`): sin credenciales; PowerShell oculto con C# (Add-Type)
  lee por UI Automation (RawViewWalker) la List "Lista de participantes…/Participants list" de la ventana
  `ConfMultiTabContentWndClass` de Zoom.exe cada 1 s → JSON por stdout. Cada ListItem: nombre = primer Text,
  estados en su Name ("Mano levantada", "silenciado"/"no silenciado", "(Anfitrión, yo)" → se excluye). Achicada a
  la ventanita flotante (`ZPFloatVideoWndClass`) Zoom no expone nada. En `servidor/zoom.js`: `lector`, `usarReunionAbierta()`,
  `dejarReunionAbierta()`, `zoom.modo='app'`; mientras tanto se ignora al motor. Panel: botones `.usarApp`; funciona sin cuentas.
  Probado en reunión real (Zoom en español). Falta probar: Zoom en inglés y listas largas (¿filas virtualizadas?).
- 1.5.1: si en modo app se deja de leer (estaba 'conectado'): recuadro rojo `#avisoApp` en el panel + `alertarSinLeer()` →
  bandeja `alerta` (globo de advertencia + clase C# `Frente`: restaura y trae al frente la ventana "Zoom Orador…" con
  AttachThreadInput, o la hace parpadear) + abre el panel si no hay; repite el globo cada 60 s. SOLO en modo app.
  Ventana de Participantes desacoplada (`ZPlistPopupContainerWndClass`) se lee igual, incluso minimizada.
  Ojo: la bandeja solo existe empaquetado → probar avisos con build.mjs DESTINO=scratchpad y ZO_CONSOLA=1.
- 1.6.0: hora actual opcional bajo el crono (`horaActual` compartido, orden `{tipo:'horaActual',valor}`,
  se guarda en `cuenta.ajustes`; interruptor en puente y asistente; 65% del crono). Orador: pantalla completa al
  primer toque (+ botón ⛶ en la barra). Modo app: mic solo si dice "silenciado"/"no silenciado"; se saltean los
  títulos "Sala de espera (n)"/"Unido (n)" y la gente en sala de espera. Recorrido: "Saltar" y lo visto se guardan
  también en `config.recorridoVisto` (`/recorrido`), porque el Edge del panel se mata a la fuerza y pierde localStorage.
  Ancla en la barra de tareas: la bandeja pone a la ventana "Zoom Orador…" AppUserModelID `ZoomOrador.Panel` +
  RelaunchCommand (node.exe app.cjs) + ícono .ico (clase C# `Identidad`, cada 1 s). Probado leyendo las propiedades.
- 1.6.1: orador vacío y conectado: "Reunión conectada · todavía no hay participantes". Botón ⚙ (`#botonAjustes`,
  abajo a la derecha, casi transparente; se abre SOLO manteniéndolo 2 s, con aro que se llena) → `#ajustesDisp`: nombre
  (orden `{tipo:'renombrarme'}`, cualquier aprobado, solo el suyo), pantalla completa, letra/reloj, pantalla encendida,
  certificado, recargar. En el asistente el ⚙ va en la cabecera y abre con un toque.
  Cronómetro desde 60 min: h:mm:ss (`mmss` en dispositivo y puente); clase `.largo` lo achica si el texto pasa de 6 caracteres.
- 1.6.2: bloque del crono más compacto (estado pegado, hora al 50%, todo con --escalaCrono); botón del puente
  siempre "Desconectar de la reunión". Versiones: SIEMPRE X.Y.Z numérico (actualizar.js compara con split('.').map(Number);
  nada de letras). Cambios chicos → último número.
- 1.6.3: estado del crono = 17% del tamaño de los números (más chico que la hora, 50%). Ojo: horizontal con reloj al 200% los números no entran (venía de antes).
- 1.7.0: sin zoom con pellizco (viewport user-scalable=no + touch-action). Topes por ancho: nombres con
  `min(..., vw)`; el bloque del crono se achica solo (`ajustarCrono()` pone --escalaCrono en #crono si no entra).
  Modo Cronómetro con tiempo asignado opcional (`crono.objetivo` ms; orden `{tipo:'crono',accion:'objetivo',segundos}`,
  no detiene; al pasarlo: rojo, "tiempo excedido", destellos). Ajustes por PERFIL: cada cuenta (`cuenta.ajustes`) y el
  modo app (`config.ajustesApp`); `cambiarPerfil()` al conectar; al arrancar se aplica `config.ultimoPerfil`.
  Antes no se aplicaban al arrancar (se perdían al actualizar). `cuenta.reuniones` = [{reunion, clave}] (12, recientes
  primero) → datalist en el puente; elegir un número completa el código.
- 1.8.0: "🔗 Compartir Zoom Orador" → https://jorgele.github.io/zoom-orador/ (Copiar + navigator.share si hay):
  en el pie del puente (`#compartir`), en la hoja ⚙ de orador/asistente (`#ajCompartir`) y acceso abajo en el asistente.
- 1.9.0: ventana del QR: si llega un pendiente, el QR (`#qrParte`) se oculta y `#pendientes` se MUEVE a
  `#qrPendientes` (`ubicarPendientes()`); al aprobar/rechazar se cierra sola; al cerrarla vuelve a su lugar.
  Quitados → `privado/dispositivos-anteriores.json` (huella, nombre, rol; 50): si vuelve a pedir acceso, ficha
  "dispositivo conocido" con nombre puesto y su rol marcado ★. Tras un cambio de IP NO se reconoce (localStorage por origen).
- 1.9.2 (robustez): todo JSON de `privado/` pasa por `archivos.js` (`leerJSON`/`guardarJSON`: nunca tira error, escribe
  aparte + fsync + rename, copia `.copia`, dañado → `.danado`; si no se pudo leer, no guarda encima). Lo que llega por red
  se lee SIEMPRE con `leerObjeto`/`leerRuta` (null si no sirve; lo de los dispositivos, con `leerPlano`: sin objetos adentro) y los pedidos HTTP van envueltos en `atender()`; toda
  conexión WS tiene 'error' en `servidor/websocket.js`; todo `spawn` necesita su 'error'. Con `--fondo`, `uncaughtException` →
  `reabrir()`: guarda `en-curso.json` (zoomDeseado, crono, mensaje, modo app), abre otra copia con `ZO_CAIDAS` (momentos) y
  esa lo retoma en `recuperar()`; máx. 3 en 5 min. Modo app: nombres repetidos se numeran (los que tienen mano primero).
- 1.10.0 "Solo cronómetro": `soloCrono` compartido (orden `{tipo:'soloCrono',valor}`, puente y asistente; el orador no). No toca Zoom ni
  lo conecta/desconecta; momentáneo (no va en `ajustes`; sí en `en-curso.json`). Orador: clase `.solo` en `#vistaOrador` (reloj base 26vw;
  `ajustarCrono()` ahí mide también el alto) y `.destacando` mientras está el cuadro del mensaje (reloj arriba, sin tapar);
  `achicarHastaEntrar()` para mensajes largos. Puente: `#modoPantalla`; con `soloCrono` y sin reunión esconde lo de Zoom salvo `pedirZoom`.
  Funciona sin cuentas: perfil de ajustes propio 'crono' (`config.ajustesCrono`, ver `PERFILES_PROPIOS`). En modo app no se alerta si se deja
  de leer mientras no se ve la lista (`sinLeer`): se alerta al volver a mostrarla.
  Dispositivos: `a.visto` (última conexión, margen 1 h) en `dispositivos.json`; `olvidarViejos()` a los `DIAS_RECUERDO` (45) → pasa a
  `dispositivos-anteriores.json`. El panel muestra conectados; el resto en `#recordados`, plegado. El id del dispositivo se repite en la
  cookie `zo_id` (la escribe la página, la renueva `renovarIdentidad()`), porque Safari borra localStorage a los ~7 días sin uso; no da acceso.
  El "modo experimental" / "app de Zoom" pasa a llamarse para el usuario "Conectarse a la reunión abierta (sin credenciales)" / "Reunión
  abierta": es el modo más usado. En el código sigue siendo `modo:'app'`, `.usarApp`, `ajustesApp`.
  Recorrido al actualizar: no se repite. Una función nueva que valga la pena lleva `novedad` (número siguiente) y `tn` en su paso de `PASOS`:
  a quien ya lo hizo le sale solo esa tarjeta, una vez (`config.novedadVista`), nunca con una reunión en curso. Usarlo con moderación.
- 1.10.1: cartel `.modoVista` (panel y asistente) con lo que ve el orador: `.esSolo` cambia color, `.modoNombre` y el dibujo `.dibujo`
  (.dibujoReloj = el reloj de verdad). Lo pinta `marcarVista()` de comun.js; los colores están en cada página.
- 1.11.0: `cuenta.reuniones` se elige en el desplegable `#guardadas` (reemplaza al datalist, que se filtraba por lo ya escrito).
  Se guardan al tocar Conectar con la cuenta; la reunión abierta no guarda número ni código.
- 1.11.0: `pico` {cuantos, momento} en zoom.js, en cero al conectar; `#conexiones` lo muestra (`mostrarConexiones()`). La conexión propia la
  saca `sinLaPropia()` en el servidor: `propio` del motor o, si falta, el nombre. Falta confirmarlo en una reunión real.
- 1.12.0: `posCrono` compartido ('auto' | 'arriba' | 'abajo'; orden `{tipo:'posCrono',valor}`, panel y asistente; va en `ajustes`). Orador: clases `.franja`
  y `.arriba` en `#vistaOrador` (nunca con `.solo`); `ajustarCrono()` ahí limita el bloque a la mitad del alto. Botones `data-posicion` (comun.js).
- 1.12.0: `baterias.js`: cada página manda `{tipo:'bateria',nivel,cargando}` (`getBattery`, solo Chromium) al entrar y al cambiar; en memoria, por huella.
  La ve solo el panel (`bateria` en `dispositivosPublicos()`, null = no informa); el ritmo sale de las bajadas de la última hora.
- 1.12.0: estado `compartiendo` del lector (ventana `ZPFloatToolbarClass` o un botón "Detener uso compartido"/"Stop share") → `zoom.compartiendo`, sin alarma.
  Cuándo avisar lo decide `aviso-lectura.js` (espera 3 s; 8 s al terminar de compartir). Al dejar de leer, el registro anota "Ventanas de Zoom (…)".
  Confirmado en una reunión real (Zoom 7.2.5 en español, 31/12/2026). Al empezar a compartir hay ~1 s de "sinPanel" antes de que aparezca la barra: por eso la
  espera. `CptHost.exe` sigue abierto sin compartir: no sirve para detectarlo. Para simular a Zoom: copia de powershell.exe llamada Zoom.exe con esas ventanas.
- 1.13.0 VIDEO (`servidor/video.js`; el resto en `motor.html` y `dispositivo.html`): `pantalla.video` {persona, pantalla} (orden `{tipo:'video',que,valor}`,
  solo el panel; se guarda en `config.video`, igual para todas las cuentas) y `hayVideo` (lo que Zoom manda ahora). El motor captura lo que Zoom dibuja en su
  página (persona = pista del `<video>`; compartida = `captureStream()` del `<canvas>`, agrandando su recuadro; con algo quieto no salen imágenes: `sacarDe()` repite la última cada medio segundo, en un Worker) y lo manda directo a cada orador por WebRTC;
  por el WS pasan solo los SDP (`verVideo` → motor → `video`), con los nombres `.local` cambiados por la IP verdadera. Nunca audio. El motor inicia el SDK sin
  videos ('minimized') si no se usan; si se prenden con la reunión en curso, se recarga y reentra (`defaultViewType` se elige solo al iniciar).
  "Quien comenta" (`quienComenta()`): el `active-speaker` con cámara y micrófono, nunca el anfitrión. Dispositivo: `#videoFondo` con `#marcoPantalla`,
  `#marcoPersona` y `#tira` (manos levantadas); mide `ubicarVentanas()`; sin conexión las ventanas se van. En modo app: opciones apagadas (`#videoOrador.apagado`,
  con `aria-disabled`: al tocarlas, la burbuja dice por qué) y un "?" siempre a la vista en cada una (`data-con-cuenta`).
  En "Solo cronómetro" se ve solo la compartida: `subirReloj()` pone `.compartida` en `#vistaOrador` y desliza los números. En vertical, el reloj y el mensaje van bien
  arriba, con el alto que ocupan (tope: `altoReloj`), y la ventana en el medio del lugar libre; con poco alto (`.enFila`), una franja de alto fijo (mínimo 18 %
  por la escala) con el estado y la hora al costado. Si cambia lo que ocupan, `reacomodar()`. Ahí se difumina solo el reloj, y se sigue leyendo.
  Medido en una reunión real (31/12/2026): ~20 imágenes/s a 1920 de ancho en una tablet por Wi-Fi; la demora es casi toda de Zoom. La persona llega chica mientras se comparte.
- 1.13.0: el anfitrión no está en la lista: `anfitrion` (`isHost` del SDK) lo saca `soloParticipantes()`; en modo app, el lector por "(Anfitrión)"/"(Host)" (los coanfitriones quedan).
- Variables: `PORT`, `PORT_SEGURO`, `NO_ABRIR=1`, `SIN_MOTOR=1`, `ZO_CONSOLA=1`, `SIN_BANDEJA=1`.

## Cómo probar (lecciones aprendidas)
- **`npm test`** (carpeta `pruebas/`, unos 15 s): correrlo SIEMPRE antes de un commit y sumar una prueba por cada error arreglado. Abre el
  programa en carpetas temporales y puertos libres. Las de páginas necesitan Playwright (no es dependencia: sin él se saltean); las de la red,
  una IP privada: en la nube, `unshare -n python3 pruebas/con-red.py npm test`. `empaquetado.test.mjs` arma el programa y simula PowerShell (Linux).
- **`npm run en-vivo`** (`pruebas/en-vivo.mjs`, solo en la PC con Windows): prueba guiada con una reunión real y un celular. Arma el programa en
  una carpeta temporal (puertos 3001/3444, datos propios, sin accesos directos), da 20 pasos y detecta solo cuándo se cumple cada uno. Correrla en
  segundo plano y seguir `salida.txt`; `node pruebas/en-vivo.mjs listo|saltear|terminar` (`listo`: pasos que solo puede confirmar una persona).
  `npm run en-vivo -- cambios`: la versión corta, con lo último que cambió (`CAMBIOS` en ese archivo: reescribirla en cada versión). La salida tiene nombres reales: no va al repo.
- **Nunca probar desde `dist/`** (es la carpeta que usa el usuario): copiar `app.cjs`+`public` a una
  carpeta del scratchpad y usar puertos 3093/3493.
- El servidor carga las páginas en memoria al arrancar: tras editar páginas, reiniciar el servidor de prueba.
- Pruebas reales con Edge headless (`--ignore-certificate-errors --remote-debugging-port`) por CDP,
  un `--user-data-dir` distinto por "dispositivo". Arrancarlos con `about:blank` (si no, hay pendientes extra).
- Páginas de dispositivos y `comun.js`: sintaxis compatible ES2016 (verificar con acorn); polyfills en un script ES5 aparte.
- A mano en Linux: `SIN_MOTOR=1 NO_ABRIR=1` y un WS a `/ws?rol=motor` (Origin localhost) que mande `zoomEstado` y `lista` (ver `pruebas/ayuda.mjs`).
- Cerrar al final pestañas del navegador integrado: si queda una en `/puente` ocupa conexiones.

## A tener en cuenta
- Repo público: nada de datos reales (nombres, congregaciones, IP, correos) en código, ejemplos ni en este archivo.
- Dos dispositivos con la misma IP fija parecen un bug del programa: descartarlo primero.
- Android congela pestañas en segundo plano (un teléfono = un navegador = un rol).

## Pendiente / ideas
- Modo compatibilidad para navegadores viejos (pedido el 31/12/2026, sin apuro): la página actual queda para los modernos y, si se conecta uno viejo, se le da
  una versión más simple. Primer caso: en una tablet de varios años no se puede cambiar el tamaño del cronómetro. Causa muy probable (Chrome anterior al 79):
  `clamp()`/`min()` junto con `var()` no cae al renglón anterior como se pensó, porque el navegador recién descubre que no lo entiende al calcular, y queda el
  tamaño heredado; se separa con `@supports (width: min(1px, 2px))`. Falta confirmarlo con un navegador de esa época y revisar el resto (el video, sobre todo).
- Probar en reunión real: cierre limpio (sin "Panel orador" repetidos) y micrófonos.
- Plan B si falla el motor oculto: que el puente maneje Zoom en su pestaña y reentre solo al recargar.
