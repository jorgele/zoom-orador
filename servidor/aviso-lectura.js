// Cuándo avisar que se dejó de leer la reunión abierta en la app de Zoom (modo 'app'). El aviso trae el panel
// al frente, así que tiene que salir solo cuando hace falta que alguien haga algo:
//  - sí: se estaba leyendo y se achicó la reunión, se cerró "Participantes" o se cerró Zoom.
//  - no: se está compartiendo la pantalla. Zoom esconde la lista y la devuelve al terminar; el panel al frente
//    lo verían todos.
//  - no todavía: nadie está mirando la lista ("solo cronómetro"). Se avisa al volver a mostrarla.
// Al empezar y al terminar de compartir, Zoom tarda un momento en acomodar sus ventanas: por eso se espera
// un poco antes de avisar, y algo más si recién se terminó de compartir.
const ESPERA = 3000, ESPERA_AL_TERMINAR = 8000, REPETIR = 60000;

// seMira(): ¿se está viendo la lista? · avisar(): la primera vez · repetir(): cada minuto mientras siga igual
export function vigilarLectura({ seMira, avisar, repetir }) {
  let seLeyo = false, estado = ''; // seLeyo: la lista se llegó a leer (antes de eso no hay nada que avisar)
  let porAvisar = null, repeticion = null;
  function callar() {
    clearTimeout(porAvisar); clearInterval(repeticion);
    porAvisar = repeticion = null;
  }
  function revisar(espera) {
    if (!seLeyo || estado === 'ok' || estado === 'compartiendo' || !seMira()) return callar();
    if (porAvisar || repeticion) return; // ya se avisó, o está por avisarse
    porAvisar = setTimeout(() => {
      porAvisar = null;
      repeticion = setInterval(repetir, REPETIR);
      avisar();
    }, espera);
  }
  return {
    // Cada lectura nueva: 'ok', 'compartiendo' u otro (no se puede leer)
    lectura(nuevo) {
      const compartia = estado === 'compartiendo';
      estado = nuevo;
      if (estado === 'ok') seLeyo = true;
      revisar(compartia ? ESPERA_AL_TERMINAR : ESPERA);
    },
    vista() { revisar(0); }, // cambió lo que ve el orador
    olvidar() { seLeyo = false; estado = ''; callar(); },
  };
}
