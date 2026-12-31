# Zoom → Pantalla del orador

> Qué trajo cada versión: [registro de cambios](CHANGELOG.md).

Muestra al orador, en un navegador de la red local:

- **Participantes** (3/4 de la pantalla): arriba y resaltados, los que levantaron la mano
  (en orden de llegada) y los que tienen otra reacción; abajo, el resto por orden alfabético.
- **Cronómetro** (minutos:segundos), manejado desde el anfitrión, con tres modos: hacia
  adelante, cuenta regresiva (N minutos) y hasta una hora de fin. Al pasarse del tiempo muestra
  el exceso en rojo (`+mm:ss`) y la pantalla destella en rojo cada 30 segundos.
- **Mensajes** cortos (hasta 128 caracteres) del anfitrión al orador; el panel solo aparece
  si hay un mensaje.

Con **Solo cronómetro** (en el panel o en un asistente) el orador ve nada más que el cronómetro, en
grande, y los mensajes: para las asignaciones en las que no hacen falta los participantes. No
desconecta la reunión, y también sirve sin ninguna reunión ni cuenta de Zoom. Si está prendida la opción
**Pantalla compartida**, mientras se comparte algo el reloj sube y la pantalla se ve debajo.

El cronómetro puede ir **arriba o abajo** de los participantes, con la pantalla apaisada o vertical
(en "Ajustes de la pantalla del orador"). El panel muestra además **cuánta batería** le queda a cada
tablet o teléfono conectado, salvo los iPhone, los iPad y Firefox, que no la informan.

El orador también puede ver **a quien está comentando** y **la pantalla que se comparte**, sin sonido, en una
ventana grande que aparece sobre la lista y se va sola. Son dos opciones separadas, apagadas de entrada (en
"Ajustes de la pantalla del orador"), y hace falta conectarse con la cuenta de Zoom.

En la lista no aparecen ni el anfitrión de la reunión ni la conexión del propio programa.

## Conectarse a la reunión abierta (sin credenciales)

No hace falta crear credenciales de Zoom (para eso hay que ser administrador de la cuenta): con
**Conectarse a la reunión abierta**, se entra a la reunión como siempre, con la aplicación de Zoom de
esta PC, se abre **Participantes** y Zoom Orador lee esa lista (nombres, manos y micrófonos) con la
accesibilidad de Windows. La ventana de la reunión puede quedar detrás de otras,
pero no achicada a la ventanita flotante. Mientras se comparte la pantalla, Zoom esconde la lista: vuelve
sola al terminar. De esta forma no se puede ver el video.

## Instalar

**Lo más fácil:** seguir los pasos de https://jorgele.github.io/zoom-orador (instalación en un paso).

O a mano:

1. Descargar **`ZoomOrador.zip`** de la última versión en
   [Releases](https://github.com/jorgele/zoom-orador/releases/latest).
2. Antes de descomprimirlo: clic derecho → *Propiedades* → marcar **Desbloquear** (si aparece) → *Aceptar*.
3. *Extraer todo* en una carpeta fija (por ejemplo `Documentos\ZoomOrador`) y abrir
   **`Iniciar Zoom Orador.cmd`**. La primera vez crea los accesos directos **Zoom Orador** en el
   escritorio y en el menú Inicio; de ahí en más se abre con ellos.

El programa funciona en segundo plano, sin ventanas negras: su ícono queda **junto al reloj** de
Windows. Clic en el ícono: abre (o trae al frente) la ventana del panel. Clic derecho: estado de la
reunión, *Abrir el panel* y *Salir de Zoom Orador* (sale de la reunión y cierra todo). Cerrar la
ventana del panel no detiene nada. Abrirlo de nuevo, o que se reinicie, reusa la misma ventana.

**Actualizaciones:** el programa se fija solo si hay una versión nueva (al arrancar y cada 6 horas).
Si la hay, el puente muestra **Actualizar ahora**: descarga la versión nueva y se reinicia solo, sin
tocar las cuentas ni los dispositivos aprobados. Solo se puede actualizar fuera de una reunión.

## Uso

1. Abrir **Zoom Orador**. Se abre la ventana del panel (el "puente").
2. **Solo la primera vez:** agregar la cuenta de Zoom de cada congregación que use la PC (un nombre,
   el *Client ID* y el *Client Secret* de su app de Zoom). Al conectar se elige la congregación, y
   el programa recuerda de cada una el número de reunión, el tamaño de la letra y del cronómetro y
   el modo del cronómetro de la última vez. Se agregan o modifican con
   *Cuentas de Zoom* debajo del formulario de conexión.
3. Poner el número y el código de la reunión y tocar **Conectar** (si hay sala de espera,
   admitir a "Panel orador").
4. En el dispositivo del orador, abrir la dirección `https://192.168.x.x:3443` que muestra
   el puente. La primera vez el navegador avisa "conexión no privada": tocar
   *Configuración avanzada → Continuar*. Para que no avise más, mantener apretado 2 segundos
   el ⚙ de la pantalla del orador, tocar **Instalar** en *Certificado de seguridad* (o abrir `/certificado`) y seguir los
   pasos para Android, iPhone/iPad, Windows o Mac. Se hace una vez por dispositivo.
5. **Aprobar el dispositivo** (solo la primera vez): el dispositivo ve un código de 4 cifras y
   el puente muestra arriba "Un dispositivo nuevo quiere conectarse" con el mismo código.
   Ponerle un **nombre** para reconocerlo (quien tiene el dispositivo puede proponerlo mientras
   espera) y elegir **Aceptar como orador** (solo ve la pantalla), **Aceptar como asistente** (maneja
   el cronómetro y los mensajes, sin acceso a Zoom) o **Rechazar**. El dispositivo entra
   siempre en el rol asignado; el servidor lo impone. Los aprobados quedan en
   `dispositivos.json`. El panel muestra los que están conectados (los demás quedan plegados en
   *Recordados, sin conectar*) y se les puede cambiar el nombre o el rol, o quitarlos (se les cierra la
   sesión). Se recuerdan **45 días** desde la última vez que se conectaron: mientras tanto entran solos;
   después hay que aprobarlos de nuevo. Cada dispositivo muestra su nombre arriba. Si cambia
   la IP de la PC, el panel avisa: hay que volver a escanear el QR (conviene reservarle una IP fija
   en el router).
6. Desde el puente (o un asistente) se manejan el cronómetro y los mensajes, y el botón
   **🔴 Llamar la atención** hace destellar en rojo la pantalla del orador.

La pantalla del orador evita que el dispositivo se apague o suspenda mientras está abierta
(Wake Lock; en navegadores viejos pide tocar la pantalla una vez).

Si Windows pregunta por el firewall, permitir el acceso solo en **redes privadas**.

## Crear la app en Zoom (una vez por cuenta)

1. https://marketplace.zoom.us con **la misma cuenta que abre las reuniones**.
2. *Developers* (menú de la izquierda, al final) → botón azul *+* → *General app → Create*.
3. En *Features → Embed*, activar **Meeting SDK**.
4. Copiar *Client ID* y *Client Secret* (panel *App credentials*).

## Datos privados: carpeta `privado/`

Todo lo tuyo está en `ZoomOrador/privado/`: `config.json` (credenciales de Zoom), `certificado.json`
(autoridad del certificado, con clave privada), `dispositivos.json`, `registro.txt` y el perfil del
motor. **Para compartir el programa con otra persona, borrá la carpeta `privado`**: el programa
la vuelve a crear vacía y pide sus propias credenciales. (Las versiones anteriores guardaban
estos archivos junto al programa; al arrancar se mudan solos a `privado/`.)

## Seguridad

- **Puente** (`http://localhost:3000`): solo escucha en la propia PC; el tráfico no sale de ella.
  Solo acepta pedidos de su propia página (protección contra sitios web maliciosos y
  DNS rebinding).
- **Orador** (`https://IP:3443`): cifrado. La PC crea una autoridad propia (10 años), **restringida
  a direcciones privadas y `localhost`** (aunque alguien robara su clave, no serviría para
  ningún sitio de internet), y con
  ella firma el certificado del servidor (800 días, se renueva solo si cambia la IP), todo en
  `certificado.json`. Los dispositivos del orador instalan solo la autoridad
  (`/certificado.crt`). Desde la red, un orador solo ve; un asistente maneja el
  cronómetro, los mensajes y qué ve el orador.
  `certificado.json` contiene claves privadas: no compartirlo.
- **Credenciales**: en `config.json`, en texto plano. Limitar el acceso a la carpeta al
  usuario del anfitrión. Si se filtran, regenerar el secret en el Marketplace.
- `node.exe` es el oficial de Node.js con su firma digital, por eso Windows
  *Smart App Control* no lo bloquea.
- **Desde la red** solo se sirven la página de los dispositivos y la del certificado, y solo por
  direcciones privadas. Un dispositivo sin aprobar no recibe ningún dato ni puede dar órdenes;
  el rol (orador/asistente) lo controla el servidor en cada orden.
- **Límites**: como mucho 2 solicitudes de aprobación en espera por dirección (10 en total),
  20 conexiones por dirección y 30 mensajes de diagnóstico por minuto por dirección.
- **Participantes de Zoom**: lo que llega de ellos es su nombre, su estado y, si se prende el video, su
  imagen (nunca el sonido). El servidor los
  valida (campos conocidos, nombre de hasta 120 caracteres, sin caracteres de control, máximo
  2000 personas) y las pantallas los muestran siempre como texto, nunca como HTML.
- **Política de contenido (CSP)** en las páginas de la red: no pueden cargar nada de afuera ni
  conectarse a otro lugar que no sea esta PC.

## Para desarrolladores

```powershell
npm install
npm start        # correr sin empaquetar
npm test         # pruebas automáticas (carpeta pruebas/)
npm run en-vivo  # prueba guiada con una reunión de Zoom de verdad y un celular
npm run build    # genera dist/ZoomOrador
npm run build:zip  # además dist/ZoomOrador.zip y dist/actualizacion.zip
```

**Publicar una versión:** subir `version` en `package.json`, hacer commit y después:

```powershell
git tag -a v1.2.0 -m "Qué cambió en esta versión"
git push origin main v1.2.0
```

GitHub Actions (`.github/workflows/publicar.yml`) arma el programa y lo publica en Releases; los
programas instalados lo ven en unas horas (o con *Buscar actualizaciones* al pie del puente).

- `servidor/actualizar.js`: busca la última versión en GitHub, descarga `actualizacion.zip` (app.cjs,
  public/ y el lanzador; el `node.exe` no se toca), reemplaza los archivos y reinicia la ventana.
  Para probar: `ZO_ACTUALIZACIONES` (otra dirección en lugar de la API de GitHub). Con `npm start` no
  se busca nada.
- `servidor/bandeja.js`: ícono junto al reloj (PowerShell oculto con Windows Forms, órdenes por texto),
  ventana del panel (Edge `--app`), accesos directos (`SIN_ACCESOS=1` para no crearlos) e ícono del
  programa (dibujado con System.Drawing → `.ico`).
  El programa empaquetado se reabre a sí mismo con `--fondo` (sin consola). Para verlo en una
  ventana con sus mensajes: `ZO_CONSOLA=1`. Sin bandeja: `SIN_BANDEJA=1`.

- `server.js`: arranque y cierre del programa. Lo demás está en `servidor/`, un archivo por tema: `zoom.js`
  (conexión y lista), `pantalla.js` (cronómetro, mensaje y tamaños), `dispositivos.js`, `cuentas.js`,
  `rutas.js` (HTTP y firma JWT), `websocket.js`, `ordenes.js` (qué puede pedir cada uno), etcétera.
- `public/motor.html`: la ÚNICA página que habla con Zoom (Meeting SDK, vista componente, sin
  audio, y con video solo si alguna de las dos opciones está prendida). El programa la abre en un **Edge oculto** (perfil en `motor-perfil/`), la vigila
  y la reabre si se cae; si había una reunión pedida, vuelve a entrar solo. Al cerrar la ventana
  negra se cierra también (sale de la reunión). Los motores huérfanos se cierran al arrancar.
- `public/puente.html`: tablero del anfitrión. No habla con Zoom: manda órdenes ("conectar a tal
  reunión", "salir") y muestra el estado. Se puede recargar o cerrar sin afectar la reunión, al
  orador ni al asistente. Puede haber varias pestañas abiertas.
- Plan B (si el motor oculto diera problemas): que el puente vuelva a manejar Zoom en su
  pestaña y, al recargarse, re-entre solo a la misma reunión con los datos guardados.
- `public/dispositivo.html`: página única de los dispositivos de la red. Muestra la vista de
  orador o de asistente según el rol que asignó el anfitrión (lo decide el servidor), y cambia
  de vista sin recargar. Se reconecta sola (latido cada 5 s, al volver a primer plano y al
  recuperar la red).
- `servidor/archivos.js`: lee y guarda los JSON de `privado/` sin riesgo (escritura completa o nada, copia `.copia`; si uno
  está dañado se recupera de la copia y queda aparte como `.danado`).
- `public/comun.js`: lo que comparten el panel y los dispositivos; el servidor lo inserta en cada página.
- `registro.txt`: registro de conexiones y diagnóstico de los dispositivos. Al arrancar, el anterior pasa a
  `registro-anterior.txt`.
- Un error inesperado en segundo plano queda en el registro y el programa se reabre solo, retomando la reunión, el
  cronómetro y el mensaje (como mucho 3 veces en 5 minutos).
- Variables: `PORT` (3000), `PORT_SEGURO` (3443), `NO_ABRIR=1` (no abrir el navegador).
