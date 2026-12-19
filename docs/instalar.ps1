# Instalador de Zoom Orador (un solo paso).
# Uso (Windows + R, pegar y Enter):
#   powershell -NoProfile -c "irm https://jorgele.github.io/zoom-orador/instalar.ps1 | iex"
#
# Baja la ultima version publicada en GitHub, la instala en la carpeta de programas del usuario
# (sin permisos de administrador) y la abre. El programa crea solo sus accesos directos y se
# actualiza solo. Si ya estaba instalado, lo actualiza conservando cuentas y dispositivos
# (carpeta "privado").
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'   # sin esto la descarga es muy lenta en Windows PowerShell
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $Host.UI.RawUI.WindowTitle = 'Instalando Zoom Orador'

  $url = if ($env:ZO_ZIP) { $env:ZO_ZIP } else { 'https://github.com/jorgele/zoom-orador/releases/latest/download/ZoomOrador.zip' }
  $destino = if ($env:ZO_DESTINO) { $env:ZO_DESTINO } else { Join-Path $env:LOCALAPPDATA 'Programs\ZoomOrador' }
  $puerto = if ($env:PORT) { $env:PORT } else { '3000' }
  $temp = Join-Path $env:TEMP ('ZoomOrador-' + [Guid]::NewGuid().ToString('N'))

  # Textos con acentos escritos como \u00f3 (el archivo queda en ASCII: se lee igual con cualquier codificacion)
  function T([string]$s) { [regex]::Unescape($s) }
  function Paso([string]$t) { Write-Host "  $t" -ForegroundColor Cyan }
  Write-Host ''
  Write-Host (T '  Zoom Orador - instalaci\u00f3n') -ForegroundColor White
  Write-Host '  -------------------------'

  try {
    # Ya esta abierto? Entonces solo se muestra su panel (no se puede reemplazar mientras funciona)
    try {
      Invoke-WebRequest "http://localhost:$puerto/mostrar" -UseBasicParsing -TimeoutSec 3 | Out-Null
      Write-Host ''
      Write-Host (T '  Zoom Orador ya est\u00e1 instalado y abierto: se muestra su panel.') -ForegroundColor Green
      Write-Host (T '  (Se actualiza solo desde el panel cuando hay una versi\u00f3n nueva.)')
      Start-Sleep 5
      return
    } catch { }

    Paso (T 'Descargando la \u00faltima versi\u00f3n...')
    New-Item -ItemType Directory -Force $temp | Out-Null
    $zip = Join-Path $temp 'ZoomOrador.zip'
    Invoke-WebRequest $url -OutFile $zip -UseBasicParsing

    Paso 'Descomprimiendo...'
    $archivos = Join-Path $temp 'archivos'
    New-Item -ItemType Directory -Force $archivos | Out-Null
    & (Join-Path $env:SystemRoot 'System32\tar.exe') -xf $zip -C $archivos
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo descomprimir el programa.' }
    foreach ($f in 'node.exe', 'app.cjs', 'public\puente.html') {
      if (-not (Test-Path (Join-Path $archivos $f))) { throw (T "La descarga est\u00e1 incompleta (falta $f).") }
    }

    Paso "Instalando en ${destino}..."
    New-Item -ItemType Directory -Force $destino | Out-Null
    # Se reemplaza solo el programa; la carpeta "privado" (cuentas, dispositivos) no se toca
    Get-ChildItem $archivos | ForEach-Object { Copy-Item $_.FullName $destino -Recurse -Force }

    Paso 'Abriendo Zoom Orador...'
    # El programa pasa enseguida a segundo plano y crea los accesos directos "Zoom Orador"
    Start-Process (Join-Path $destino 'node.exe') -ArgumentList ('"' + (Join-Path $destino 'app.cjs') + '"') -WorkingDirectory $destino -WindowStyle Hidden

    Write-Host ''
    Write-Host (T '  \u00a1Listo! Zoom Orador qued\u00f3 instalado.') -ForegroundColor Green
    Write-Host '  - En unos segundos se abre su ventana.'
    Write-Host (T '  - Su \u00edcono queda junto al reloj de Windows.')
    Write-Host (T '  - Para abrirlo otro d\u00eda: "Zoom Orador" en el escritorio o en el men\u00fa Inicio.')
    Write-Host (T '  - Si Windows pregunta por el acceso a la red, toc\u00e1 Permitir (redes privadas).') -ForegroundColor Yellow
    Start-Sleep 4
  } catch {
    Write-Host ''
    Write-Host "  No se pudo instalar: $($_.Exception.Message)" -ForegroundColor Red
    Write-Host (T '  Revis\u00e1 la conexi\u00f3n a internet y prob\u00e1 de nuevo, o us\u00e1 la descarga del archivo .zip.')
    Read-Host (T '  Presion\u00e1 Enter para cerrar')
  } finally {
    # Si no se puede borrar algo temporal no importa (y la ventana igual tiene que cerrarse sola)
    try { Remove-Item $temp -Recurse -Force -ErrorAction Stop } catch { }
  }
}
# Termina sin error: asi Windows Terminal cierra la ventana sola
$global:LASTEXITCODE = 0
