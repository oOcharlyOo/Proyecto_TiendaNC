# Arranque verificado de la tienda despues de reiniciar el equipo.
# Espera a Docker, libera los puertos, levanta los contenedores y comprueba que se pueda entrar.
# No borra contenedores ajenos ni volumenes. Bitacora: scripts\logs\arranque.log
# Solo caracteres ASCII: Windows PowerShell 5.1 no lee bien UTF-8 sin BOM.

$ErrorActionPreference = 'Continue'
$raiz = Split-Path -Parent $PSScriptRoot
Set-Location $raiz

$carpetaLog = Join-Path $PSScriptRoot 'logs'
if (-not (Test-Path $carpetaLog)) { New-Item -ItemType Directory $carpetaLog | Out-Null }
$log = Join-Path $carpetaLog 'arranque.log'
if ((Test-Path $log) -and (Get-Item $log).Length -gt 1MB) { Move-Item $log "$log.anterior" -Force }

function Write-Bitacora([string]$texto) {
    $linea = '{0}  {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $texto
    Write-Host $linea
    Add-Content -Path $log -Value $linea -Encoding utf8
}

function Test-Docker {
    docker info --format '{{.ServerVersion}}' 2>$null | Out-Null
    return ($LASTEXITCODE -eq 0)
}

function Test-Url([string]$url) {
    try {
        $r = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 8
        return ($r.StatusCode -eq 200)
    } catch { return $false }
}

function Test-RedBackend {
    $redes = docker inspect leyenda-backend --format '{{range $k,$v := .NetworkSettings.Networks}}{{if $v.IPAddress}}{{$k}} {{end}}{{end}}' 2>$null
    $puertos = docker port leyenda-backend 8080 2>$null
    return ([bool]"$redes".Trim() -and [bool]$puertos)
}

# Contenedores que no son de la tienda y le quitan sus puertos (se detienen, no se borran).
function Stop-Intrusos {
    foreach ($puerto in 8080, 8081, 5432) {
        $nombres = docker ps --filter "publish=$puerto" --format '{{.Names}}' 2>$null
        foreach ($n in $nombres) {
            if ($n -and $n -notlike 'leyenda-*') {
                Write-Bitacora "El contenedor '$n' ocupa el puerto $puerto; se detiene."
                docker stop $n | Out-Null
            }
        }
    }
}

Write-Bitacora '=== Arranque de la tienda ==='

# 1. Docker
if (-not (Test-Docker)) {
    $exe = Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'
    if ((Test-Path $exe) -and -not (Get-Process 'Docker Desktop' -ErrorAction SilentlyContinue)) {
        Write-Bitacora 'Abriendo Docker Desktop...'
        Start-Process $exe
    }
    $limite = (Get-Date).AddMinutes(6)
    while (-not (Test-Docker)) {
        if ((Get-Date) -gt $limite) { Write-Bitacora 'ERROR: Docker no respondio en 6 minutos.'; exit 1 }
        Start-Sleep -Seconds 5
    }
}
Write-Bitacora 'Docker listo.'
# Docker reinicia contenedores por su cuenta al abrir; darle un momento antes de revisar.
Start-Sleep -Seconds 15

# 2. Levantar y verificar (hasta 3 intentos)
for ($intento = 1; $intento -le 3; $intento++) {
    Stop-Intrusos
    Write-Bitacora "Intento ${intento}: levantando contenedores..."
    $salida = cmd /c "docker compose up -d --no-build 2>&1"
    if ($LASTEXITCODE -ne 0) {
        Write-Bitacora ('compose fallo: ' + (($salida | Select-Object -Last 3) -join ' | '))
        cmd /c "docker compose up -d --no-build --no-deps database minio backend frontend tunnel db-backup ollama 2>&1" | Out-Null
    }

    if (-not (Test-RedBackend)) {
        Write-Bitacora 'El backend quedo sin red o sin puerto; se vuelve a crear.'
        Stop-Intrusos
        cmd /c "docker compose up -d --no-build --no-deps --force-recreate backend 2>&1" | Out-Null
    }

    $limite = (Get-Date).AddSeconds(150)
    while ((Get-Date) -lt $limite) {
        if ((Test-RedBackend) -and (Test-Url 'http://localhost:8081/') -and (Test-Url 'http://localhost:8081/configFinanzas')) {
            Write-Bitacora 'OK: la tienda responde en http://localhost:8081'
            if (Test-Url 'https://api.laleyendadeldulce.com/configFinanzas') {
                Write-Bitacora 'OK: el acceso por internet responde.'
            } else {
                Write-Bitacora 'AVISO: el acceso por internet aun no responde; se reinicia el tunel.'
                docker restart leyenda-cloudflared-tunnel | Out-Null
            }
            exit 0
        }
        Start-Sleep -Seconds 5
    }

    Write-Bitacora 'Sin respuesta; se recrean backend y frontend.'
    cmd /c "docker compose up -d --no-build --no-deps --force-recreate backend frontend 2>&1" | Out-Null
}

Write-Bitacora 'ERROR: la tienda no respondio despues de 3 intentos. Estado:'
docker ps -a --filter name=leyenda --format '{{.Names}}: {{.Status}}' | ForEach-Object { Write-Bitacora "  $_" }
exit 1
