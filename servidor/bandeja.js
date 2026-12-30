// Aspecto de "aplicación de Windows" sin ejecutables propios (Smart App Control bloquea los .exe
// sin firma): todo usa programas firmados que ya están en la PC.
//  - Ícono junto al reloj (bandeja del sistema): un PowerShell oculto con Windows Forms.
//    Se comunica con el programa por líneas de texto (entrada y salida estándar):
//      programa → bandeja: "estado <texto>", "reunion 0|1", "activar", "aviso <texto>", "salir"
//      bandeja → programa: "abrir" (no hay ventana del panel abierta), "salir"
//    Si el programa se cierra (o se cae), la bandeja lo nota y se cierra sola.
//  - Ventana del panel: Edge en "modo aplicación" (sin pestañas ni barra de direcciones).
//  - Ícono del programa: se dibuja con System.Drawing y se guarda como .ico (accesos directos)
//    y .png (ícono de la ventana del panel).
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { CARPETA, LANZADOR, enPrivado } from './programa.js';
import { comillas, conversarConScript, ejecutar, ejecutarScript } from './windows.js';

// Dibujo del ícono: cuadrado azul redondeado con una lista; el primer renglón con un punto amarillo
// (la mano levantada que sube arriba de todo).
const DIBUJO = String.raw`
Add-Type -AssemblyName System.Drawing
function Dibujar([int]$t) {
  $b = New-Object System.Drawing.Bitmap $t, $t
  $g = [System.Drawing.Graphics]::FromImage($b)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.Clear([System.Drawing.Color]::Transparent)
  $w = $t - 1; $d = [Math]::Max(2, $t * 0.42)
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $p.AddArc(0, 0, $d, $d, 180, 90); $p.AddArc($w - $d, 0, $d, $d, 270, 90)
  $p.AddArc($w - $d, $w - $d, $d, $d, 0, 90); $p.AddArc(0, $w - $d, $d, $d, 90, 90); $p.CloseFigure()
  $g.FillPath((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 26, 95, 180))), $p)
  $blanco = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::White)
  $amarillo = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 255, 196, 30))
  for ($i = 0; $i -lt 3; $i++) {
    $h = $t * 0.15; $y = $t * 0.2 + $i * $t * 0.225
    $g.FillEllipse($(if ($i -eq 0) { $amarillo } else { $blanco }), $t * 0.16, $y, $h, $h)
    $g.FillRectangle($blanco, $t * 0.38, $y + $h * 0.2, $t * 0.46, $h * 0.6)
  }
  $g.Dispose()
  return $b
}
`;

// Crea zoom-orador.ico en la carpeta del programa y devuelve el PNG grande (para la ventana)
export async function crearIcono(carpeta) {
  const tamaños = [16, 24, 32, 48, 64, 256];
  const salida = await ejecutarScript(DIBUJO + `
foreach ($t in @(${tamaños.join(',')})) {
  $m = New-Object System.IO.MemoryStream
  (Dibujar $t).Save($m, [System.Drawing.Imaging.ImageFormat]::Png)
  [Console]::Out.WriteLine([Convert]::ToBase64String($m.ToArray()))
}`, { maxBuffer: 8 * 1024 * 1024 });
  const pngs = salida.trim().split(/\s+/).map(b => Buffer.from(b, 'base64'));
  if (pngs.length !== tamaños.length) throw new Error('no se pudo dibujar el ícono');
  // Formato .ico con imágenes PNG adentro (Windows Vista en adelante)
  const cabecera = Buffer.alloc(6 + 16 * pngs.length);
  cabecera.writeUInt16LE(0, 0); cabecera.writeUInt16LE(1, 2); cabecera.writeUInt16LE(pngs.length, 4);
  let desplazamiento = cabecera.length;
  pngs.forEach((png, i) => {
    const o = 6 + 16 * i, t = tamaños[i];
    cabecera.writeUInt8(t >= 256 ? 0 : t, o); cabecera.writeUInt8(t >= 256 ? 0 : t, o + 1);
    cabecera.writeUInt16LE(1, o + 4); cabecera.writeUInt16LE(32, o + 6);
    cabecera.writeUInt32LE(png.length, o + 8); cabecera.writeUInt32LE(desplazamiento, o + 12);
    desplazamiento += png.length;
  });
  const destino = path.join(carpeta, 'zoom-orador.ico');
  fs.writeFileSync(destino + '.nuevo', Buffer.concat([cabecera, ...pngs]));
  fs.renameSync(destino + '.nuevo', destino);
  return pngs[pngs.length - 1];
}

// Script del ícono junto al reloj
const BANDEJA = DIBUJO + String.raw`
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName Microsoft.VisualBasic
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[System.Windows.Forms.Application]::EnableVisualStyles()
# Traer al frente una ventana aunque esté minimizada. Windows no deja que un programa en segundo plano
# tome el frente: se "engancha" momentáneamente al hilo de la ventana activa (AttachThreadInput).
# Si igual no se puede, el botón de la barra de tareas parpadea hasta que lo toquen.
Add-Type @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class Frente {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, IntPtr p);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool unir);
  [DllImport("user32.dll")] static extern bool FlashWindowEx(ref FLASHWINFO f);
  [StructLayout(LayoutKind.Sequential)] struct FLASHWINFO { public uint cbSize; public IntPtr hwnd; public uint dwFlags; public uint uCount; public uint dwTimeout; }
  // El panel se llama "Zoom Orador…" (el tutorial también, pero ese dice "credenciales")
  public static bool Traer(bool parpadear) {
    IntPtr v = IntPtr.Zero;
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      var s = new StringBuilder(256); GetWindowText(h, s, 256); var t = s.ToString();
      if (t.StartsWith("Zoom Orador") && t.IndexOf("credenciales") < 0) { v = h; return false; }
      return true;
    }, IntPtr.Zero);
    if (v == IntPtr.Zero) return false;
    if (IsIconic(v)) ShowWindow(v, 9); // restaurar
    uint yo = GetCurrentThreadId(), activo = GetWindowThreadProcessId(GetForegroundWindow(), IntPtr.Zero);
    bool unido = activo != yo && AttachThreadInput(yo, activo, true);
    BringWindowToTop(v); SetForegroundWindow(v);
    if (unido) AttachThreadInput(yo, activo, false);
    if (parpadear && GetForegroundWindow() != v) {
      var f = new FLASHWINFO { hwnd = v, dwFlags = 3 | 12, uCount = 0, dwTimeout = 0 }; // parpadea hasta que la activen
      f.cbSize = (uint)Marshal.SizeOf(typeof(FLASHWINFO)); FlashWindowEx(ref f);
    }
    return true;
  }
}
'@

# Identidad propia de la ventana del panel en la barra de tareas. Es una ventana de Edge: sin esto,
# al anclarla Windows la toma por Edge (ícono y programa de Edge). Con un AppUserModelID propio y el
# comando, nombre e ícono para "volver a abrir", el ancla queda como Zoom Orador.
Add-Type @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class Identidad {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("shell32.dll")] static extern int SHGetPropertyStoreForWindow(IntPtr h, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out IPropertyStore ps);
  [StructLayout(LayoutKind.Sequential, Pack=4)] public struct PROPERTYKEY { public Guid fmtid; public uint pid; }
  [StructLayout(LayoutKind.Explicit)] public struct PROPVARIANT { [FieldOffset(0)] public ushort vt; [FieldOffset(8)] public IntPtr p; [FieldOffset(16)] public IntPtr p2; }
  [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IPropertyStore {
    int GetCount(out uint c); int GetAt(uint i, out PROPERTYKEY k); int GetValue(ref PROPERTYKEY k, out PROPVARIANT v);
    int SetValue(ref PROPERTYKEY k, ref PROPVARIANT v); int Commit();
  }
  static readonly Guid FMT = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3");
  [DllImport("ole32.dll")] static extern int PropVariantClear(ref PROPVARIANT v);
  // ¿La ventana ya tiene este identificador? (Edge podría cambiarlo: se revisa siempre)
  static bool Tiene(IPropertyStore ps, string id) {
    var k = new PROPERTYKEY { fmtid = FMT, pid = 5 }; PROPVARIANT v;
    if (ps.GetValue(ref k, out v) != 0) return false;
    try { return v.vt == 31 && Marshal.PtrToStringUni(v.p) == id; } finally { PropVariantClear(ref v); }
  }
  static void Poner(IPropertyStore ps, uint pid, string valor) {
    var k = new PROPERTYKEY { fmtid = FMT, pid = pid };
    var v = new PROPVARIANT { vt = 31, p = Marshal.StringToCoTaskMemUni(valor) }; // VT_LPWSTR
    try { ps.SetValue(ref k, ref v); } finally { Marshal.FreeCoTaskMem(v.p); }
  }
  // Marca las ventanas "Zoom Orador…" que no tienen la identidad. Devuelve cuántas marcó.
  public static int Marcar(string id, string comando, string icono, string nombre) {
    var nuevas = new List<IntPtr>();
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      var s = new StringBuilder(256); GetWindowText(h, s, 256); var t = s.ToString();
      if (t.StartsWith("Zoom Orador") && t.IndexOf("credenciales") < 0) nuevas.Add(h);
      return true;
    }, IntPtr.Zero);
    int n = 0;
    foreach (var h in nuevas) {
      var iid = typeof(IPropertyStore).GUID; IPropertyStore ps;
      if (SHGetPropertyStoreForWindow(h, ref iid, out ps) != 0 || ps == null) continue;
      try {
        if (Tiene(ps, id)) continue;
        // Primero lo de "volver a abrir" y al final el identificador
        Poner(ps, 2, comando); Poner(ps, 3, icono); Poner(ps, 4, nombre); Poner(ps, 5, id);
        ps.Commit(); n++;
      } catch { } finally { Marshal.ReleaseComObject(ps); }
    }
    return n;
  }
}
'@
$script:idComando = $env:ZO_RELANZAR; $script:idIcono = $env:ZO_ICONO; $script:vueltas = 0
function MarcarVentanas {
  if (-not $script:idComando) { return }
  try { [void][Identidad]::Marcar('ZoomOrador.Panel', $script:idComando, $script:idIcono, 'Zoom Orador') } catch { }
}

$n = New-Object System.Windows.Forms.NotifyIcon
$n.Icon = [System.Drawing.Icon]::FromHandle((Dibujar 32).GetHicon())
$n.Text = 'Zoom Orador'
$menu = New-Object System.Windows.Forms.ContextMenuStrip
$itEstado = $menu.Items.Add('Iniciando…'); $itEstado.Enabled = $false
[void]$menu.Items.Add('-')
$itAbrir = $menu.Items.Add('Abrir el panel')
$itAbrir.Font = New-Object System.Drawing.Font($itAbrir.Font, [System.Drawing.FontStyle]::Bold)
$itSalir = $menu.Items.Add('Salir de Zoom Orador')
$n.ContextMenuStrip = $menu
$n.Visible = $true

$script:enReunion = $false
$script:ultimoAbrir = [DateTime]::MinValue
function Decir([string]$t) { [Console]::Out.WriteLine($t); [Console]::Out.Flush() }
# Traer al frente la ventana del panel; si no hay ninguna, pedir que se abra
function Activar([bool]$parpadear = $false) {
  $ok = $false
  try { $ok = [Frente]::Traer($parpadear) } catch { }
  if (-not $ok) { try { [Microsoft.VisualBasic.Interaction]::AppActivate('Zoom Orador'); $ok = $true } catch { } }
  if (-not $ok -and ([DateTime]::Now - $script:ultimoAbrir).TotalSeconds -gt 5) { $script:ultimoAbrir = [DateTime]::Now; Decir 'abrir' }
}
$itAbrir.add_Click({ Activar })
$n.add_MouseClick({ param($s, $e) if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) { Activar } })
$n.add_BalloonTipClicked({ Activar })
$itSalir.add_Click({
  if ($script:enReunion) {
    $r = [System.Windows.Forms.MessageBox]::Show("Hay una reunión de Zoom en curso: si salís, el panel sale de la reunión y la pantalla del orador deja de actualizarse.` + '`n`n' + String.raw`¿Salir igual?", 'Zoom Orador', 'YesNo', 'Warning')
    if ($r -ne [System.Windows.Forms.DialogResult]::Yes) { return }
  }
  Decir 'salir'
})

function Terminar { $n.Visible = $false; $n.Dispose(); [System.Windows.Forms.Application]::Exit() }
# Lectura de órdenes sin bloquear: [Console]::In.ReadLineAsync() en Windows PowerShell espera
# de verdad (congela el ícono y su menú). Un StreamReader propio lee en segundo plano.
$script:lector = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), (New-Object System.Text.UTF8Encoding $false))
$script:tarea = $script:lector.ReadLineAsync()
$reloj = New-Object System.Windows.Forms.Timer
$reloj.Interval = 200
$reloj.add_Tick({
  if ((++$script:vueltas % 5) -eq 0) { MarcarVentanas } # cada 1 s: la ventana del panel puede abrirse o reabrirse
  while ($script:tarea.IsCompleted) {
    $l = $script:tarea.Result
    if ($null -eq $l) { $reloj.Stop(); Terminar; return }  # el programa se cerró
    $i = $l.IndexOf(' ')
    $orden = if ($i -lt 0) { $l } else { $l.Substring(0, $i) }
    $dato = if ($i -lt 0) { '' } else { $l.Substring($i + 1) }
    switch ($orden) {
      'estado'  { $itEstado.Text = $dato; $t = "Zoom Orador: $dato"; if ($t.Length -gt 63) { $t = $t.Substring(0, 62) + '…' }; $n.Text = $t }
      'reunion' { $script:enReunion = ($dato -eq '1') }
      'activar' { Activar }
      'aviso'   { $n.ShowBalloonTip(6000, 'Zoom Orador', $dato, [System.Windows.Forms.ToolTipIcon]::Info) }
      'alerta'  { $n.ShowBalloonTip(10000, 'Zoom Orador: atención', $dato, [System.Windows.Forms.ToolTipIcon]::Warning); Activar $true }
      'salir'   { $reloj.Stop(); Terminar; return }
    }
    $script:tarea = $script:lector.ReadLineAsync()
  }
})
$reloj.Start()
[System.Windows.Forms.Application]::Run()
`;

// Arranca el ícono junto al reloj. Si se cierra solo (por ejemplo, se reinició el Explorador de
// Windows), se vuelve a abrir. Devuelve { enviar(linea), cerrar() }.
// relanzar: comando que abre el programa (para el ancla de la barra de tareas); icono: ruta del .ico
export function iniciarBandeja({ alAbrir, alSalir, registro, relanzar = '', icono = '' }) {
  let proceso = null, cerrada = false, reintentos = 0;
  const ultimo = {}; // lo que muestra: se repite si la bandeja se reinicia
  const enviar = linea => {
    const limpia = String(linea).replace(/[\r\n]+/g, ' ');
    const orden = limpia.split(' ')[0];
    if (['estado', 'reunion'].includes(orden)) ultimo[orden] = limpia;
    if (proceso && proceso.stdin.writable) proceso.stdin.write(limpia + '\n', 'utf8');
  };
  const lanzar = () => {
    proceso = conversarConScript(BANDEJA, {
      extra: ['-STA', '-WindowStyle', 'Hidden'],
      env: { ZO_RELANZAR: relanzar, ZO_ICONO: icono ? icono + ',0' : '' },
      alLinea(linea) {
        if (linea === 'abrir') alAbrir();
        if (linea === 'salir') alSalir();
      },
      alTerminar(codigo, errores) {
        proceso = null;
        if (cerrada) return;
        registro(`El ícono de la bandeja se cerró (código ${codigo}${errores ? ': ' + errores.replace(/\s+/g, ' ').trim() : ''})`);
        if (++reintentos <= 5) setTimeout(() => { lanzar(); Object.values(ultimo).forEach(enviar); }, 3000);
      },
    });
  };
  lanzar();
  return { enviar, cerrar: () => { cerrada = true; enviar('salir'); } };
}

// Edge (o Chrome) en "modo aplicación": una ventana propia, sin pestañas ni barra de direcciones
export function abrirVentana(navegador, url, perfil) {
  return spawn(navegador, [
    `--app=${url}`, `--user-data-dir=${perfil}`, '--window-size=1060,900',
    '--no-first-run', '--no-default-browser-check', '--disable-sync', '--disable-extensions',
    '--disable-features=Translate,msEdgeSidebarV2,EdgeCollections',
  ], { stdio: 'ignore', detached: true });
}

// Accesos directos "Zoom Orador" en el escritorio y en el menú Inicio (una vez, o si se movió la carpeta)
// Devuelve true si los creó.
export async function crearAccesos() {
  const marca = enPrivado('accesos.txt');
  const [icono, node, app] = ['zoom-orador.ico', 'node.exe', 'app.cjs'].map(f => path.join(CARPETA, f));
  const firma = `${LANZADOR}|2`; // "|2": accesos de la versión 1.2.0 (ícono propio, sin ventana)
  try { if (fs.readFileSync(marca, 'utf8') === firma) return false; } catch { /* no estaban */ }
  if (!fs.existsSync(node) || !fs.existsSync(app)) return false;
  await ejecutar('powershell.exe', ['-NoProfile', '-Command', [
    '$s = New-Object -ComObject WScript.Shell',
    "foreach ($d in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) {",
    "  $l = $s.CreateShortcut((Join-Path $d 'Zoom Orador.lnk'))",
    // node.exe directo y minimizado: el programa enseguida pasa a segundo plano
    `  $l.TargetPath = ${comillas(node)}`,
    `  $l.Arguments = ${comillas('"' + app + '"')}`,
    '  $l.WindowStyle = 7',
    `  $l.WorkingDirectory = ${comillas(CARPETA)}`,
    fs.existsSync(icono) ? `  $l.IconLocation = ${comillas(icono)}` : '',
    "  $l.Description = 'Zoom Orador'",
    '  $l.Save()',
    '}',
  ].join('\n')]);
  fs.writeFileSync(marca, firma);
  return true;
}
