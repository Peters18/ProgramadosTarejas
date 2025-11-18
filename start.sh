#!/bin/sh

echo "=== Iniciando ProgramadorTareasJS ==="
echo "Esperando que Redis esté listo..."

# Esperar a que Redis esté disponible
until redis-cli -h redis -p 6379 ping > /dev/null 2>&1; do
    echo "Redis no está listo aún, esperando..."
    sleep 2
done

echo "Redis está listo!"
echo "Limpiando Redis para evitar jobs duplicados..."

# Limpiar Redis
redis-cli -h redis -p 6379 FLUSHALL

if [ $? -eq 0 ]; then
    echo "Redis limpiado exitosamente"
else
    echo "Error limpiando Redis, pero continuando..."
fi

echo "Iniciando aplicación..."
node src/index.js
