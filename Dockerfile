FROM node:22-alpine

# Configurar zona horaria e instalar redis-cli
ENV TZ=America/Tegucigalpa
RUN apk add --no-cache tzdata redis

WORKDIR /app

# Copiar archivos de dependencias
COPY package*.json ./

# Instalar dependencias
RUN npm ci --only=production

# Copiar código fuente
COPY . .

# Hacer el script de inicio ejecutable
RUN chmod +x ./start.sh

# Exponer puerto
EXPOSE 3000

# Comando para ejecutar la aplicación
CMD ["npm", "start"] 