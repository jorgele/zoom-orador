# Registro de cambios

Lo que trajo cada versión de Zoom Orador, de la más nueva a la más vieja.

Los números de versión tienen tres partes, por ejemplo **1.7.0**:
- El **primero** sube con un cambio grande que no es compatible con lo anterior.
- El **del medio** sube con funciones nuevas.
- El **último** sube con arreglos y retoques chicos.

Las descargas de cada versión están en [Releases](https://github.com/jorgele/zoom-orador/releases).

## 1.13.0 — 31/12/2026
- **Video de la reunión en la pantalla del orador**: puede ver a **quien está comentando** y la **pantalla que se comparte**
  (por ejemplo, la letra de una canción). Aparecen en una ventana grande que flota sobre la lista, con una animación, y se van
  solas. Si coinciden, la persona queda en chico, en una esquina.
  - Son dos opciones separadas, en "Ajustes de la pantalla del orador". Vienen apagadas y quedan como las dejes.
  - Va **sin sonido**. Si alguien levanta la mano, su nombre aparece arriba de la ventana.
  - En **Solo cronómetro** se ve la pantalla compartida, si está prendida: el reloj sube y queda de fondo, y la pantalla
    va debajo, en grande. Ahí no aparecen ni quien comenta ni las manos levantadas.
  - Hace falta conectarse con la cuenta de Zoom. Con "Reunión abierta" las dos opciones se ven apagadas y, al
    tocarlas, dicen por qué. El **?** de cada una explica cómo conseguir las credenciales.
  - Al prenderlas con la reunión en curso, Zoom Orador vuelve a entrar a la reunión: la lista tarda unos segundos en volver.
- **El anfitrión de la reunión ya no aparece** en la lista de participantes ni se cuenta.
- Seguridad: alguien conectado al mismo Wi-Fi, sin estar aprobado, podía hacer que el programa se cerrara. Ya no.

## 1.12.0 — 30/12/2026
- **Posición del cronómetro**: en "Ajustes de la pantalla del orador" (panel y asistente) se elige si va **arriba** o
  **abajo** de los participantes, con la pantalla apaisada o vertical. El mensaje va al lado del reloj. "Automática" lo deja
  como hasta ahora: al costado si la pantalla es ancha y abajo si es vertical. Cada congregación recuerda la suya.
- **Batería de los dispositivos**: el panel muestra cuánta le queda a cada tablet o teléfono conectado y si se está cargando.
  Después de un rato, también cuánto baja por hora y para cuánto alcanza. Se pone en rojo con 20 % o menos, o si al ritmo que
  va le queda menos de una hora. Los iPhone, los iPad y Firefox no la informan: ahí dice "sin dato".
- **Al compartir la pantalla el panel ya no salta al frente.** Conectado a la reunión abierta, Zoom esconde la lista de
  participantes mientras se comparte: ahora el programa se da cuenta, no avisa y espera a que vuelva. Si la reunión se achica
  o se cierra "Participantes", avisa como siempre.

## 1.11.0 — 30/12/2026
- **Participantes y pico**: arriba, en el panel y en el asistente, un cuadrito dice cuántos participantes hay, el máximo que
  hubo a la vez y a qué hora fue. Empieza de cero en cada sesión.
- **La conexión de Zoom Orador ya no aparece** en la lista de participantes ni se cuenta, al conectarse con una cuenta.
- **Reunión guardada**: al elegir la congregación aparecen el número y el código de su última reunión, y un desplegable
  con las anteriores. Antes, con el número ya puesto, las otras no se veían. Se guardan solas al tocar "Conectar".

## 1.10.1 — 30/12/2026
- **Se nota en qué modo estás**: en el panel y en el asistente, un cartel dice qué ve el orador ahora, con un dibujo de su
  pantalla. Es celeste con participantes y cronómetro, y ámbar con solo cronómetro.

## 1.10.0 — 30/12/2026
- **Solo cronómetro**: para las asignaciones en las que no hace falta ver a los participantes, el orador ve nada más que
  el reloj, en grande, y los mensajes. Se cambia con un toque desde el panel o un asistente, sin desconectar la reunión:
  la lista vuelve en el momento. También sirve sin ninguna reunión y sin haber cargado una cuenta de Zoom.
- **Lista de dispositivos más limpia**: se ven solo los que están conectados. Los demás aprobados quedan plegados en
  "Recordados, sin conectar", con la fecha hasta la que se los recuerda, y entran solos cuando vuelven a conectarse.
- Los dispositivos se recuerdan **45 días** desde la última vez que se conectaron. Pasado ese tiempo hay que aprobarlos de
  nuevo (con el nombre y el rol que tenían ya propuestos). Para los que ya estaban aprobados, el plazo empieza ahora.
- El modo experimental ("Usar la app de Zoom de esta PC") ahora se llama **Conectarse a la reunión abierta (sin
  credenciales)**. Funciona igual que antes.
- **Conectar un dispositivo**: un solo botón, que muestra en la misma ventana el código QR y la dirección para escribirla.
- El **recorrido de bienvenida** ahora muestra en pantalla cada parte que explica, aunque todavía no haya una cuenta o una
  reunión. Al actualizar no vuelve a salir: si hay una función nueva importante, aparece solo su tarjeta, una única vez.
- Arreglado: con una cuenta de Zoom, después de escribir un mensaje no se podía volver a conectar la reunión hasta recargar
  el panel (el selector de congregación quedaba vacío).
- Si justo se corta la conexión al mandar un mensaje, el texto escrito ya no se pierde.
- iPhone y iPad: el dispositivo sigue siendo reconocido aunque Safari borre los datos guardados por la página.
- Un mensaje destacado muy largo ya no se corta en pantallas chicas: la letra se achica hasta que entra.

## 1.9.2 — 26/12/2026
- **Más seguro**: un pedido inválido desde otro equipo de la red ya no puede cerrar el programa.
- Si el programa se cierra por un error inesperado, **se vuelve a abrir solo** y retoma la reunión, el cronómetro y
  el mensaje.
- Las cuentas de Zoom y los dispositivos se guardan con una copia: un corte de luz ya no los borra. Si el archivo está
  ocupado por otro programa, el panel lo avisa en lugar de cerrarse.
- Modo app de Zoom: si hay varias personas con el mismo nombre (por ejemplo, dos "iPhone"), aparecen todas y se ven
  todas sus manos levantadas.
- El registro de la vez anterior queda guardado (`registro-anterior.txt`), para poder ver qué pasó.

## 1.9.1 — 20/12/2026
- Recorrido de ayuda: con una reunión ya conectada, el paso "Conectar la reunión" señala el botón
  "Desconectar de la reunión" en lugar de quedar flotando en el medio.

## 1.9.0 — 20/12/2026
- Al conectar un dispositivo con el **código QR**, la ventana del QR muestra enseguida su ficha para ponerle nombre
  y elegir si es orador o asistente (antes el QR la tapaba). Al aprobarlo, la ventana se cierra sola.
- Si se conecta un **dispositivo que ya había estado** (por ejemplo, uno que se quitó), su ficha viene con el
  nombre y el rol que tenía.

## 1.8.0 — 20/12/2026
- **Compartir Zoom Orador**: enlace a la página de instalación, con botón para copiarlo y, en teléfonos y tablets,
  para mandarlo por WhatsApp, correo, etc. Está al pie del panel y en los ajustes (⚙) del orador y del asistente.

## 1.7.0 — 20/12/2026
- **Tiempo asignado** opcional en el modo Cronómetro (minutos y segundos): el reloj sigue subiendo y, al pasar
  ese tiempo, se pone en rojo, dice "tiempo excedido" y destella. Se puede cambiar sin detener el cronómetro.
- Los ajustes (letra, reloj, hora actual y cronómetro) quedan **guardados para cada cuenta de Zoom y para el
  modo experimental**, y se mantienen al reiniciar o actualizar el programa.
- Las **reuniones usadas** (número y código) quedan guardadas: se eligen de una lista y el código se completa solo.
- La pantalla del orador no se agranda con el pellizco, y el cronómetro y los nombres nunca se salen de la pantalla.

## 1.6.3 — 20/12/2026
- El texto de estado del cronómetro ("detenido", "fin…") es más chico y acompaña el tamaño del reloj.

## 1.6.2 — 20/12/2026
- Cronómetro, estado y hora actual más juntos en la pantalla del orador.
- El botón del panel dice "Desconectar de la reunión" en cualquier modo.

## 1.6.1 — 20/12/2026
- **Botón de ajustes (⚙)** en la pantalla del orador: se abre manteniéndolo apretado 2 segundos. Permite cambiar
  el nombre del dispositivo, pantalla completa, tamaños, instalar el certificado y recargar.
- El cronómetro muestra horas desde los 60 minutos (1:30:00).
- Si la reunión está conectada pero no hay nadie, el orador lo ve así en vez de "Esperando la reunión".

## 1.6.0 — 20/12/2026
- **Hora actual** opcional debajo del cronómetro (se activa desde el panel o un asistente).
- La pantalla del orador pasa a pantalla completa al tocarla.
- Modo app de Zoom: no muestra micrófono a quien no conectó el audio, ni los títulos "Sala de espera" / "Unido",
  ni a quienes esperan.
- El recorrido de ayuda no vuelve a salir si se lo salta.
- Al anclar el panel en la barra de tareas conserva el ícono de Zoom Orador.

## 1.5.1 — 19/12/2026
- Modo experimental: si se deja de poder leer la reunión, aviso en rojo en el panel, notificación de Windows y el
  panel vuelve al frente.

## 1.5.0 — 19/12/2026
- **Modo experimental**: usar la app de Zoom de esta PC, sin credenciales de Zoom. Se entra a la reunión con la
  aplicación de Zoom, se abre Participantes y Zoom Orador lee esa lista.

## 1.4.1 — 19/12/2026
- Tutorial de Zoom: qué hacer si Zoom dice "You don't have permission to create apps".

## 1.4.0 — 19/12/2026
- Botones (i) con explicaciones en cada sección del panel.
- Recorrido guiado la primera vez (y con el botón "❓ Ayuda").

## 1.3.2 — 19/12/2026
- Tutorial para crear las credenciales de Zoom corregido según las pantallas actuales de Zoom.

## 1.3.1 — 19/12/2026
- Tutorial paso a paso para crear las credenciales de Zoom (botón "¿Cómo consigo estos datos?").

## 1.3.0 — 19/12/2026
- Los dispositivos tienen nombre: se lo pone el anfitrión al aprobarlo (o lo propone el dispositivo) y se puede
  cambiar después.
- El panel muestra los dispositivos por nombre; cada dispositivo muestra el suyo arriba.
- Aviso si cambió la dirección IP de la PC.

## 1.2.1 — 19/12/2026
- Corrige el ícono junto al reloj, que no respondía al clic derecho.
- Corrige el aviso "hay una versión nueva en la carpeta" que aparecía recién instalado.

## 1.2.0 — 19/12/2026
- Sin ventana negra: el programa funciona en segundo plano, con su ícono junto al reloj.
- El panel se abre en una ventana propia, y siempre la misma.
- Cada congregación recuerda el tamaño de la letra, el del cronómetro y el modo del cronómetro.
- Ícono propio en la ventana y en los accesos directos.

## 1.1.0 — 19/12/2026
Primera versión publicada.
- Varias cuentas de Zoom (una por congregación): se elige al conectar y cada una recuerda su reunión.
- Actualizaciones automáticas desde GitHub con un clic desde el panel.
- Accesos directos en el escritorio y en el menú Inicio.
