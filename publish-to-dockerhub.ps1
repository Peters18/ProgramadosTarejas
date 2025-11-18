# Script para publicar ProgramadorTareasJS en Docker Hub
# Autor: Tu nombre
# Fecha: $(Get-Date)

param(
    [Parameter(Mandatory=$true)]
    [string]$DockerHubUsername,
    
    [Parameter(Mandatory=$true)]
    [string]$ImageTag = "latest",
    
    [Parameter(Mandatory=$false)]
    [string]$DockerHubPassword
)

Write-Host "Iniciando proceso de publicacion a Docker Hub..." -ForegroundColor Green

# Verificar que Docker este ejecutandose
try {
    docker version | Out-Null
    Write-Host "Docker esta ejecutandose" -ForegroundColor Green
} catch {
    Write-Host "Error: Docker no esta ejecutandose. Por favor, inicia Docker Desktop." -ForegroundColor Red
    exit 1
}

# Verificar que estemos logueados en Docker Hub
Write-Host "Verificando login en Docker Hub..." -ForegroundColor Yellow
try {
    docker info | Select-String "Username" | Out-Null
    Write-Host "Ya estas logueado en Docker Hub" -ForegroundColor Green
} catch {
    Write-Host "No estas logueado en Docker Hub. Ejecutando login..." -ForegroundColor Yellow
    
    if ($DockerHubPassword) {
        echo $DockerHubPassword | docker login -u $DockerHubUsername --password-stdin
    } else {
        docker login -u $DockerHubUsername
    }
    
    if ($LASTEXITCODE -ne 0) {
        Write-Host "Error: No se pudo hacer login en Docker Hub" -ForegroundColor Red
        exit 1
    }
}

# Construir la imagen
Write-Host "Construyendo imagen Docker..." -ForegroundColor Yellow
$ImageName = "${DockerHubUsername}/programadortareasjs"
docker build -t "${ImageName}:${ImageTag}" .

if ($LASTEXITCODE -ne 0) {
    Write-Host "Error: Fallo la construccion de la imagen" -ForegroundColor Red
    exit 1
}

Write-Host "Imagen construida exitosamente: ${ImageName}:${ImageTag}" -ForegroundColor Green

# Subir la imagen a Docker Hub
Write-Host "Subiendo imagen a Docker Hub..." -ForegroundColor Yellow
docker push "${ImageName}:${ImageTag}"

if ($LASTEXITCODE -ne 0) {
    Write-Host "Error: Fallo la subida de la imagen" -ForegroundColor Red
    exit 1
}

Write-Host "Imagen subida exitosamente a Docker Hub!" -ForegroundColor Green
Write-Host "Tu imagen esta disponible en: https://hub.docker.com/r/${DockerHubUsername}/programadortareasjs" -ForegroundColor Cyan

# Mostrar comandos para que otros usen la imagen
Write-Host ""
Write-Host "Comandos para que tus companeros usen la imagen:" -ForegroundColor Yellow
Write-Host "docker pull ${ImageName}:${ImageTag}" -ForegroundColor White
Write-Host "docker run -p 3000:3000 ${ImageName}:${ImageTag}" -ForegroundColor White

Write-Host ""
Write-Host "Publicacion completada!" -ForegroundColor Green
