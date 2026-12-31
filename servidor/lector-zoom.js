// ---- Reunión abierta: leer la app de Zoom de esta PC (sin credenciales del SDK) ----
// Quien maneja la PC entra a la reunión con la aplicación de Zoom, como cualquier participante,
// y abre el panel "Participantes". Un proceso de PowerShell oculto lee ese panel cada segundo con
// UI Automation (la accesibilidad de Windows, la misma que usan los lectores de pantalla) y manda
// una línea JSON por lectura. Acá se interpreta cada fila (nombre, mano levantada, micrófono).
//
// Depende de cómo Zoom describe cada fila (en español o en inglés). Ejemplo real (Zoom 6.x):
//   "Familia Ejemplo,(Invitado), Audio de la computadora silenciado,Vídeo desactivado,Mano levantada, Press tab for more options"

import { conversarConScript } from './windows.js';
import { leerObjeto, sinControl } from './util.js';

const CSHARP = String.raw`
using System; using System.Text; using System.Text.RegularExpressions; using System.Diagnostics; using System.Threading;
using System.Collections.Generic; using System.Windows.Automation;
public static class LectorZoom {
  static readonly TreeWalker W = TreeWalker.RawViewWalker;
  static string J(string s) {
    var b = new StringBuilder("\"");
    foreach (char c in s ?? "") {
      if (c == '"' || c == '\\') b.Append('\\').Append(c);
      else if (c < ' ') b.AppendFormat("\\u{0:x4}", (int)c);
      else b.Append(c);
    }
    return b.Append('"').ToString();
  }
  // Mientras se comparte la pantalla, Zoom esconde la ventana de la reunión (y con ella la lista) y deja su barra
  // flotante, que tiene el botón para dejar de compartir. Se la reconoce por la clase de la ventana o por ese botón.
  static bool compartiendo;
  static readonly Regex DejarDeCompartir = new Regex(
    @"^(stop shar(e|ing)|detener (el )?uso compartido|detener (la )?compartici[oó]n|dejar de compartir)\s*([,(]|$)", RegexOptions.IgnoreCase);
  // La lista se llama "Lista de participantes…" / "Participants list…"
  static AutomationElement BuscarLista(AutomationElement e, int nivel) {
    if (nivel > 30) return null;
    var c = e.Current;
    if (DejarDeCompartir.IsMatch(c.Name ?? "")) compartiendo = true;
    if (c.ControlType == ControlType.List && (c.Name ?? "").IndexOf("participant", StringComparison.OrdinalIgnoreCase) >= 0) return e;
    for (var h = W.GetFirstChild(e); h != null; h = W.GetNextSibling(h)) { var r = BuscarLista(h, nivel + 1); if (r != null) return r; }
    return null;
  }
  static void Filas(AutomationElement e, int nivel, List<AutomationElement> r) {
    if (nivel > 6) return;
    for (var h = W.GetFirstChild(e); h != null; h = W.GetNextSibling(h)) {
      if (h.Current.ControlType == ControlType.ListItem) r.Add(h); else Filas(h, nivel + 1, r);
    }
  }
  // El nombre exacto está en el primer texto de la fila (la descripción completa puede tener comas)
  static string PrimerTexto(AutomationElement e, int nivel) {
    if (nivel > 6) return null;
    for (var h = W.GetFirstChild(e); h != null; h = W.GetNextSibling(h)) {
      var c = h.Current;
      if (c.ControlType == ControlType.Text && !string.IsNullOrEmpty(c.Name)) return c.Name;
      var t = PrimerTexto(h, nivel + 1); if (t != null) return t;
    }
    return null;
  }
  public static string Leer() {
    var pids = new HashSet<int>();
    foreach (var p in Process.GetProcessesByName("Zoom")) pids.Add(p.Id);
    if (pids.Count == 0) return "{\"estado\":\"sinZoom\"}";
    bool reunion = false, flotante = false; AutomationElement lista = null;
    compartiendo = false; var ventanas = new List<string>();
    foreach (AutomationElement w in AutomationElement.RootElement.FindAll(TreeScope.Children, Condition.TrueCondition)) {
      int pid; string clase;
      try { pid = w.Current.ProcessId; clase = w.Current.ClassName; } catch { continue; }
      if (!pids.Contains(pid)) continue;
      ventanas.Add(clase);
      if (clase == "ZPFloatToolbarClass") compartiendo = true;
      if (clase == "ConfMultiTabContentWndClass") reunion = true;
      if (clase == "ZPFloatVideoWndClass") flotante = true;
      if (clase == "ZPPTMainFrmWndClassEx") continue; // ventana principal de Zoom (chat, contactos…)
      if (lista == null) lista = BuscarLista(w, 0);
    }
    if (lista == null) return "{\"estado\":\"" + (compartiendo ? "compartiendo" : reunion ? "sinPanel" : flotante ? "flotante" : "sinReunion")
      + "\",\"ventanas\":" + J(string.Join(", ", ventanas)) + "}";
    var filas = new List<AutomationElement>(); Filas(lista, 0, filas);
    var b = new StringBuilder("{\"estado\":\"ok\",\"filas\":[");
    for (int i = 0; i < filas.Count; i++) {
      string completo, nombre;
      try { completo = filas[i].Current.Name; nombre = PrimerTexto(filas[i], 0); } catch { continue; }
      if (b[b.Length - 1] == '}') b.Append(',');
      b.Append("{\"n\":").Append(J(nombre)).Append(",\"c\":").Append(J(completo)).Append('}');
    }
    return b.Append("]}").ToString();
  }
  public static void Correr(int ms) {
    // Si el programa se cierra (se corta la entrada), este proceso termina solo
    new Thread(() => { while (Console.In.ReadLine() != null) { } Environment.Exit(0); }) { IsBackground = true }.Start();
    var t = new Thread(() => {
      while (true) {
        string linea;
        try { linea = Leer(); } catch (Exception ex) { linea = "{\"estado\":\"error\",\"detalle\":" + J(ex.Message) + "}"; }
        Console.Out.WriteLine(linea); Console.Out.Flush();
        Thread.Sleep(ms);
      }
    });
    t.SetApartmentState(ApartmentState.MTA); // UI Automation desde un hilo sin ventanas
    t.Start(); t.Join();
  }
}`;

const SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -ReferencedAssemblies UIAutomationClient, UIAutomationTypes, WindowsBase -TypeDefinition @'
${CSHARP}
'@
[LectorZoom]::Correr(1000)
`;

// ---- Interpretar cada fila (español o inglés) ----
const RE_MANO = /mano levantada|raised hand|hand raised/i;
const RE_SIN_AUDIO = /sin audio|no audio|audio not connected|not connected to audio/i;
const RE_ABIERTO = /no silenciad|unmuted|not muted/i;
const RE_CERRADO = /silenciad|muted/i;
const RE_ESPERA = /sala de espera|waiting room/i;
const RE_YO = /\((?:[^)]*[,\s])?(yo|me)(?:[,\s][^)]*)?\)/i; // "(Anfitrión, yo)" / "(Host, me)"
const RE_ANFITRION = /\((?:[^)]*[,\s])?(anfitri[oó]n|host)(?:[,\s][^)]*)?\)/i; // no "(Coanfitrión)" ni "(Co-host)"

export function interpretarFila({ n, c }) {
  const completo = String(c || '');
  const nombre = String(n || completo.split(',')[0] || '').trim();
  // Lo que sigue al nombre: roles entre paréntesis y estados separados por comas
  const resto = completo.startsWith(nombre) ? completo.slice(nombre.length) : completo;
  // Solo se marca el micrófono si Zoom dice claramente "silenciado" o "no silenciado":
  // quien no conectó el audio no tiene ninguno de los dos (no se muestra nada)
  let mic = 'sin';
  if (RE_SIN_AUDIO.test(resto)) mic = 'sin';
  else if (RE_ABIERTO.test(resto)) mic = 'abierto';
  else if (RE_CERRADO.test(resto)) mic = 'cerrado';
  // Títulos de sección de la lista ("Sala de espera (1)", "Unido (13)"): no son personas
  const seccion = /^[^()]+\(\d+\)$/.test(nombre) && !/audio|v[ií]deo|mano|hand|\(/i.test(resto)
    ? (RE_ESPERA.test(nombre) ? 'espera' : 'reunion') : null;
  const roles = resto.split(',').slice(0, 3).join(',');
  return { seccion, nombre, mano: RE_MANO.test(resto), mic, yo: RE_YO.test(roles), anfitrion: RE_ANFITRION.test(roles) };
}

// Id numérico estable a partir del nombre (las pantallas lo usan para identificar filas)
const idDe = t => { let h = 0; for (const ch of t) h = (h * 31 + ch.codePointAt(0)) >>> 0; return h; };

// Personas de la reunión, a partir de las filas de la lista (sin esta PC, el anfitrión ni la sala de espera)
export function personasDe(filas) {
  const personas = [];
  let enEspera = false; // las filas debajo de "Sala de espera (n)" todavía no entraron a la reunión
  for (const fila of filas) {
    const p = interpretarFila(fila);
    if (p.seccion) enEspera = p.seccion === 'espera';
    else if (!enEspera && p.nombre && !p.yo && !p.anfitrion) personas.push(p); // "yo" = esta PC
  }
  return personas;
}

// Arranca el lector. alLeer({ estado, detalle, participantes }) se llama solo cuando algo cambia.
// estado: 'ok' | 'sinZoom' | 'sinReunion' | 'flotante' | 'sinPanel' | 'compartiendo' | 'error'
export function iniciarLector({ alLeer, registro }) {
  let proceso = null, detenido = false, reintentos = 0, anterior = '', estadoAnterior = '';
  const manoDesde = new Map(); // nombre (y número, si se repite) → momento en que levantó la mano (para el orden de llegada)

  // Puede haber varios con el mismo nombre (dos "iPhone"). Zoom no da otra cosa para distinguirlos:
  // se numeran, primero los que tienen la mano levantada, así la segunda mano cuenta como nueva
  function numerar(personas) {
    const ahora = Date.now(), repetidos = new Map(); // nombre → cuántos van
    return [...personas.filter(p => p.mano), ...personas.filter(p => !p.mano)].map(({ nombre, mano, mic }) => {
      const van = (repetidos.get(nombre) || 0) + 1;
      repetidos.set(nombre, van);
      const clave = van === 1 ? nombre : `${nombre}\n${van}`; // salto de línea: ningún nombre lo tiene
      if (!mano) manoDesde.delete(clave);
      else if (!manoDesde.has(clave)) manoDesde.set(clave, ahora);
      return { id: idDe(clave), nombre, mano, manoDesde: manoDesde.get(clave) || null, reaccion: 0, mic };
    });
  }
  function procesar(linea) {
    const d = leerObjeto(linea);
    if (!d) return;
    reintentos = 0;
    const lectura = { estado: d.estado, detalle: d.detalle || '', participantes: d.estado === 'ok' ? numerar(personasDe(d.filas || [])) : [] };
    const texto = JSON.stringify(lectura);
    if (texto === anterior) return;
    anterior = texto;
    // Qué ventanas tenía Zoom cuando no se pudo leer (solo el tipo, sin títulos): si Zoom las cambia, acá se ve
    if (d.ventanas && d.estado !== estadoAnterior) registro(`Ventanas de Zoom (${d.estado}): ${sinControl(d.ventanas).slice(0, 400)}`);
    estadoAnterior = d.estado;
    alLeer(lectura);
  }
  function arrancar() {
    if (detenido) return;
    proceso = conversarConScript(SCRIPT, {
      alLinea: procesar,
      alTerminar(codigo, errores) {
        proceso = null;
        if (detenido) return;
        registro(`El lector de la app de Zoom se cerró (código ${codigo})${errores ? ': ' + errores.trim().split('\n')[0] : ''}`);
        if (++reintentos > 5) alLeer({ estado: 'error', detalle: 'el lector se cerró varias veces', participantes: [] });
        else setTimeout(arrancar, 2000);
      },
    });
  }
  arrancar();
  return {
    detener() { detenido = true; if (proceso) { try { proceso.stdin.end(); proceso.kill(); } catch { /* ya cerrado */ } } },
  };
}
