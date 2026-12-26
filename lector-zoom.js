// ---- Modo experimental: leer la app de Zoom de esta PC (sin credenciales del SDK) ----
// Quien maneja la PC entra a la reunión con la aplicación de Zoom, como cualquier participante,
// y abre el panel "Participantes". Un proceso de PowerShell oculto lee ese panel cada segundo con
// UI Automation (la accesibilidad de Windows, la misma que usan los lectores de pantalla) y manda
// una línea JSON por lectura. Acá se interpreta cada fila (nombre, mano levantada, micrófono).
//
// Depende de cómo Zoom describe cada fila (en español o en inglés). Ejemplo real (Zoom 6.x):
//   "Familia Ejemplo,(Invitado), Audio de la computadora silenciado,Vídeo desactivado,Mano levantada, Press tab for more options"

import { spawn } from 'node:child_process';

const CSHARP = String.raw`
using System; using System.Text; using System.Diagnostics; using System.Threading;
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
  // La lista se llama "Lista de participantes…" / "Participants list…"
  static AutomationElement BuscarLista(AutomationElement e, int nivel) {
    if (nivel > 30) return null;
    var c = e.Current;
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
    foreach (AutomationElement w in AutomationElement.RootElement.FindAll(TreeScope.Children, Condition.TrueCondition)) {
      int pid; string clase;
      try { pid = w.Current.ProcessId; clase = w.Current.ClassName; } catch { continue; }
      if (!pids.Contains(pid)) continue;
      if (clase == "ConfMultiTabContentWndClass") reunion = true;
      if (clase == "ZPFloatVideoWndClass") flotante = true;
      if (clase == "ZPPTMainFrmWndClassEx") continue; // ventana principal de Zoom (chat, contactos…)
      if (lista == null) lista = BuscarLista(w, 0);
    }
    if (lista == null) return "{\"estado\":\"" + (reunion ? "sinPanel" : flotante ? "flotante" : "sinReunion") + "\"}";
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
  return { seccion, nombre, mano: RE_MANO.test(resto), mic, yo: RE_YO.test(resto.split(',').slice(0, 3).join(',')) };
}

// Id numérico estable a partir del nombre (las pantallas lo usan para identificar filas)
const idDe = t => { let h = 0; for (const ch of t) h = (h * 31 + ch.codePointAt(0)) >>> 0; return h; };

// Arranca el lector. alLeer({ estado, participantes }) se llama solo cuando algo cambia.
// estado: 'ok' | 'sinZoom' | 'sinReunion' | 'flotante' | 'sinPanel' | 'error'
export function iniciarLector({ alLeer, registro, entorno }) {
  let proceso = null, detenido = false, reintentos = 0, anterior = '';
  const manoDesde = new Map(); // nombre (y número, si se repite) → momento en que levantó la mano (para el orden de llegada)

  function procesar(linea) {
    let d;
    try { d = JSON.parse(linea); } catch { return; }
    reintentos = 0;
    let participantes = [];
    if (d.estado === 'ok') {
      const ahora = Date.now();
      const personas = [];
      let enEspera = false; // las filas debajo de "Sala de espera (n)" todavía no entraron a la reunión
      for (const fila of d.filas || []) {
        const p = interpretarFila(fila);
        if (p.seccion) { enEspera = p.seccion === 'espera'; continue; }
        if (enEspera || !p.nombre || p.yo) continue; // "yo" = esta PC
        personas.push(p);
      }
      // Puede haber varios con el mismo nombre (dos "iPhone"). Zoom no da otra cosa para distinguirlos:
      // se numeran, primero los que tienen la mano levantada, así la segunda mano cuenta como nueva
      const repetidos = new Map(); // nombre → cuántos van
      for (const p of [...personas.filter(x => x.mano), ...personas.filter(x => !x.mano)]) {
        const van = (repetidos.get(p.nombre) || 0) + 1;
        repetidos.set(p.nombre, van);
        const clave = van === 1 ? p.nombre : `${p.nombre}\n${van}`; // salto de línea: ningún nombre lo tiene
        if (p.mano && !manoDesde.has(clave)) manoDesde.set(clave, ahora);
        if (!p.mano) manoDesde.delete(clave);
        participantes.push({ id: idDe(clave), nombre: p.nombre, mano: p.mano, manoDesde: manoDesde.get(clave) || null, reaccion: 0, mic: p.mic });
      }
    }
    const texto = JSON.stringify([d.estado, d.detalle || '', participantes]);
    if (texto === anterior) return;
    anterior = texto;
    alLeer({ estado: d.estado, detalle: d.detalle || '', participantes });
  }

  function arrancar() {
    if (detenido) return;
    proceso = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')],
      { windowsHide: true, env: entorno, stdio: ['pipe', 'pipe', 'pipe'] });
    let resto = '', errores = '';
    proceso.stdin.on('error', () => { /* ya cerrado */ });
    proceso.stdout.setEncoding('utf8');
    proceso.stdout.on('data', d => {
      resto += d;
      let i;
      while ((i = resto.indexOf('\n')) >= 0) { procesar(resto.slice(0, i).trim()); resto = resto.slice(i + 1); }
    });
    proceso.stderr.on('data', d => { errores = (errores + d).slice(-500); });
    const alTerminar = codigo => {
      proceso = null;
      if (detenido) return;
      registro(`El lector de la app de Zoom se cerró (código ${codigo})${errores ? ': ' + errores.trim().split('\n')[0] : ''}`);
      if (++reintentos > 5) { alLeer({ estado: 'error', detalle: 'No se pudo leer la app de Zoom', participantes: [] }); return; }
      setTimeout(arrancar, 2000);
    };
    proceso.on('exit', alTerminar);
    proceso.on('error', e => { if (proceso && !proceso.pid) { errores = e.message; alTerminar('no se pudo abrir'); } });
  }
  arrancar();
  return {
    detener() { detenido = true; if (proceso) { try { proceso.stdin.end(); proceso.kill(); } catch { /* ya cerrado */ } } },
  };
}
