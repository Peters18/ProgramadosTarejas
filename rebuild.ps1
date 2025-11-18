# Script para rebuild completo sin cache
Write-Host "Iniciando rebuild completo sin cache..." -ForegroundColor Yellow

Write-Host "Deteniendo contenedores..." -ForegroundColor Blue
docker-compose down

Write-Host "Reconstruyendo imagen sin cache..." -ForegroundColor Blue
docker-compose build --no-cache

Write-Host "Levantando contenedores..." -ForegroundColor Blue
docker-compose up -d

Write-Host "Limpiando Redis..." -ForegroundColor Blue
Start-Sleep -Seconds 2
docker exec programadortareasjs-redis-1 redis-cli FLUSHALL

Write-Host "Reiniciando aplicación para recrear tareas..." -ForegroundColor Blue
docker-compose restart app

Write-Host "Rebuild completado!" -ForegroundColor Green
Write-Host "Bull Board: http://localhost:3000/admin/queues" -ForegroundColor Cyan
Write-Host "Panel de Control: http://localhost:3000/admin/control" -ForegroundColor Cyan

Write-Host "Verificando logs..." -ForegroundColor Blue
Start-Sleep -Seconds 5
docker-compose logs app --tail=30 