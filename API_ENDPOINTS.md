# API Endpoints - ProgramadorTareasJS

Documentación completa de los endpoints disponibles en la API de préstamos y amortizaciones.

## Base URL

```
http://localhost:3000
```

## Endpoints de Préstamos

### 1. Ejecutar Proceso de Préstamos (Manual)

**POST** `/api/loans/execute`

Dispara el job de préstamos (UPDATE/INSERT). Idempotente a nivel de datos.

**Request:**
```json
No requiere body
```

**Response 200:**
```json
{
  "success": true,
  "message": "Proceso ejecutado",
  "result": {},
  "timestamp": "2025-01-15T10:30:00.000Z",
  "source": "api"
}
```

**Response 500:**
```json
{
  "success": false,
  "message": "Error ejecutando el proceso",
  "error": "Error message",
  "timestamp": "2025-01-15T10:30:00.000Z"
}
```

---

### 2. Estado del Servicio

**GET** `/api/loans/status`

Verifica el estado del servicio de préstamos.

**Response 200:**
```json
{
  "success": true,
  "message": "Servicio de préstamos funcionando correctamente",
  "status": "active",
  "timestamp": "2025-01-15T10:30:00.000Z",
  "version": "1.0.0"
}
```

---

## Endpoints de Amortización

### 3. Calcular Amortización de Préstamo

**POST** `/api/loans/amortization`

Calcula la tabla de amortización para préstamos con cuotas niveladas o saldos insolutos.

**Request Body:**
```json
{
  "loanNumber": "LOAN-001",
  "principal": 100000,
  "interestRate": 12.5,
  "totalPeriods": 24,
  "startDate": "2025-08-18",
  "endDate": "2028-07-18",
  "company": "COMPANY-001",
  "gracePeriod": 3,
  "paymentType": 1,
  "days": 30,
  "disbursementDays": 5,
  "roundingModeCode": 100
}
```

**Parámetros Requeridos:**
- `loanNumber` (string): Número del préstamo
- `principal` (number): Monto principal del préstamo
- `interestRate` (number): Tasa de interés anual (porcentaje)
- `totalPeriods` (integer): Total de períodos del préstamo
- `startDate` (string, date): Fecha de vencimiento de la primera cuota (YYYY-MM-DD)
- `endDate` (string, date): Fecha de vencimiento de la última cuota (YYYY-MM-DD)
- `company` (string): Company del préstamo

**Parámetros Opcionales:**
- `gracePeriod` (integer): Períodos de gracia (solo interés). Default: 0
- `paymentType` (integer): Tipo de cuota. 1 = Cuotas Niveladas, 2 = Saldos Insolutos. Default: 1
- `days` (integer): Modo de cálculo de días. 0 = calcular días reales entre fechas, 28-31 = días fijos entre cuotas. Default: 30
- `disbursementDays` (integer): Días de desembolso a sumar a la primera cuota. Default: 0
- `roundingModeCode` (integer): Modo de redondeo para Saldos Insolutos. 100 o 200. Default: 100

**Response 200:**
```json
{
  "success": true,
  "message": "Amortización calculada y guardada exitosamente",
  "loanNumber": "LOAN-001",
  "amortization": [
    {
      "period": 1,
      "isGracePeriod": false,
      "remainingBalance": 95000,
      "interest": 1041.67,
      "capitalPayment": 5000,
      "totalPayment": 6041.67
    }
  ],
  "database": {
    "success": true,
    "message": "Amortización guardada para préstamo LOAN-001",
    "periods": 24,
    "paidPreserved": 0
  },
  "summary": {
    "totalPeriods": 24,
    "gracePeriods": 3,
    "paymentPeriods": 21,
    "totalInterest": 25000,
    "totalPayment": 125000
  },
  "timestamp": "2025-01-15T10:30:00.000Z"
}
```

**Response 400:**
```json
{
  "success": false,
  "message": "Faltan parámetros requeridos: loanNumber, principal, interestRate, totalPeriods, startDate, endDate, company",
  "timestamp": "2025-01-15T10:30:00.000Z"
}
```

**Ejemplo cURL:**
```bash
curl -X POST http://localhost:3000/api/loans/amortization \
  -H "Content-Type: application/json" \
  -d '{
    "loanNumber": "LOAN-001",
    "principal": 100000,
    "interestRate": 12.5,
    "totalPeriods": 24,
    "startDate": "2025-08-18",
    "endDate": "2028-07-18",
    "company": "COMPANY-001",
    "gracePeriod": 3,
    "paymentType": 1,
    "days": 30
  }'
```

---

### 4. Obtener Amortización de un Préstamo

**GET** `/api/loans/amortization/:loanNumber?company=COMPANY-001`

Obtiene la amortización completa de un préstamo.

**Parámetros:**
- `loanNumber` (path): Número del préstamo
- `company` (query, requerido): Company del préstamo

**Response 200:**
```json
{
  "success": true,
  "message": "Amortización encontrada para préstamo LOAN-001",
  "loanNumber": "LOAN-001",
  "amortization": [
    {
      "period": 1,
      "isGracePeriod": false,
      "remainingBalance": 95000,
      "interest": 1041.67,
      "capitalPayment": 5000,
      "totalPayment": 6041.67,
      "principalAmount": 100000,
      "interestRate": 12.5,
      "paymentType": 1,
      "TEA": 12.5,
      "days": 30,
      "paid": false,
      "valid": true,
      "dueDate": "2025-08-18",
      "company": "COMPANY-001"
    }
  ],
  "summary": {
    "loanNumber": "LOAN-001",
    "totalPeriods": 24,
    "gracePeriods": 3,
    "paymentPeriods": 21,
    "totalInterest": 25000,
    "totalPayment": 125000,
    "principalAmount": 100000,
    "interestRate": 12.5,
    "paymentType": 1,
    "createdAt": "2025-01-15T10:30:00.000Z"
  },
  "timestamp": "2025-01-15T10:30:00.000Z"
}
```

**Ejemplo cURL:**
```bash
curl -X GET "http://localhost:3000/api/loans/amortization/LOAN-001?company=COMPANY-001"
```

---

### 5. Obtener Cuotas Pagadas

**GET** `/api/loans/amortization/:loanNumber/paid?company=COMPANY-001`

Obtiene solo las cuotas pagadas de un préstamo.

**Parámetros:**
- `loanNumber` (path): Número del préstamo
- `company` (query, requerido): Company del préstamo

**Response 200:**
```json
{
  "success": true,
  "message": "Cuotas pagadas obtenidas",
  "loanNumber": "LOAN-001",
  "paidInstallments": [
    {
      "period": 1,
      "paid": true,
      "capital": 5000,
      "interest": 1041.67,
      "totalQuota": 6041.67,
      "capitalBalance": 95000,
      "rate": 12.5,
      "TEA": 12.5,
      "days": 30,
      "dueDate": "2025-08-18",
      "company": "COMPANY-001",
      "payments": [
        {
          "id": 1,
          "payDate": "2025-08-20",
          "prestamoId": "LOAN-001",
          "quotaNumber": 1,
          "capital": 5000,
          "interest": 1041.67,
          "valid": true,
          "invoiceResult": "SUCCESS"
        }
      ]
    }
  ],
  "timestamp": "2025-01-15T10:30:00.000Z"
}
```

**Ejemplo cURL:**
```bash
curl -X GET "http://localhost:3000/api/loans/amortization/LOAN-001/paid?company=COMPANY-001"
```

---

### 6. Obtener Cuotas Pendientes

**GET** `/api/loans/amortization/:loanNumber/pending?company=COMPANY-001`

Obtiene solo las cuotas pendientes de un préstamo.

**Parámetros:**
- `loanNumber` (path): Número del préstamo
- `company` (query, requerido): Company del préstamo

**Response 200:**
```json
{
  "success": true,
  "message": "Cuotas pendientes obtenidas",
  "loanNumber": "LOAN-001",
  "pendingInstallments": [
    {
      "period": 2,
      "paid": false,
      "capital": 5000,
      "interest": 987.50,
      "totalQuota": 5987.50,
      "capitalBalance": 90000,
      "rate": 12.5,
      "TEA": 12.5,
      "days": 30,
      "dueDate": "2025-09-18",
      "company": "COMPANY-001",
      "payments": []
    }
  ],
  "timestamp": "2025-01-15T10:30:00.000Z"
}
```

**Ejemplo cURL:**
```bash
curl -X GET "http://localhost:3000/api/loans/amortization/LOAN-001/pending?company=COMPANY-001"
```

---

### 7. Obtener Todas las Cuotas (Pagadas y Pendientes)

**GET** `/api/loans/amortization/:loanNumber/all?company=COMPANY-001`

Obtiene todas las cuotas de un préstamo, tanto pagadas como pendientes, ordenadas por período.

**Parámetros:**
- `loanNumber` (path): Número del préstamo
- `company` (query, requerido): Company del préstamo

**Response 200:**
```json
{
  "success": true,
  "message": "Cuotas pagadas y pendientes obtenidas",
  "loanNumber": "LOAN-001",
  "paidInstallments": [
    {
      "period": 1,
      "paid": true,
      "capital": 5000,
      "interest": 1041.67,
      "totalQuota": 6041.67,
      "capitalBalance": 95000,
      "rate": 12.5,
      "TEA": 12.5,
      "days": 30,
      "dueDate": "2025-08-18",
      "company": "COMPANY-001",
      "payments": [
        {
          "id": 1,
          "payDate": "2025-08-20",
          "prestamoId": "LOAN-001",
          "quotaNumber": 1,
          "capital": 5000,
          "interest": 1041.67,
          "valid": true,
          "invoiceResult": "SUCCESS"
        }
      ]
    }
  ],
  "pendingInstallments": [
    {
      "period": 2,
      "paid": false,
      "capital": 5000,
      "interest": 987.50,
      "totalQuota": 5987.50,
      "capitalBalance": 90000,
      "rate": 12.5,
      "TEA": 12.5,
      "days": 30,
      "dueDate": "2025-09-18",
      "company": "COMPANY-001",
      "payments": []
    }
  ],
  "summary": {
    "loanNumber": "LOAN-001",
    "totalInstallments": 24,
    "paidCount": 1,
    "pendingCount": 23,
    "totalPaidAmount": 6041.67,
    "totalPendingAmount": 137712.50,
    "totalPaidCapital": 5000,
    "totalPendingCapital": 115000,
    "totalPaidInterest": 1041.67,
    "totalPendingInterest": 22712.50
  },
  "timestamp": "2025-01-15T10:30:00.000Z"
}
```

**Ejemplo cURL:**
```bash
curl -X GET "http://localhost:3000/api/loans/amortization/LOAN-001/all?company=COMPANY-001"
```

---

### 8. Marcar Cuotas como Pagadas

**POST** `/api/loans/amortization/:loanNumber/mark-paid`

Marca una o más cuotas como pagadas.

**Parámetros:**
- `loanNumber` (path): Número del préstamo

**Request Body:**
```json
{
  "periods": [1, 2, 3]
}
```

**Response 200:**
```json
{
  "success": true,
  "message": "3 cuotas marcadas como pagadas",
  "updatedCount": 3,
  "timestamp": "2025-01-15T10:30:00.000Z"
}
```

**Ejemplo cURL:**
```bash
curl -X POST http://localhost:3000/api/loans/amortization/LOAN-001/mark-paid \
  -H "Content-Type: application/json" \
  -d '{
    "periods": [1, 2, 3]
  }'
```

---

### 9. Subir Excel de Amortización Pre-calculada

**POST** `/api/loans/amortization/upload`

Permite subir un archivo Excel o CSV con la tabla de amortización ya calculada.

**Formato del Request:**
- Content-Type: `multipart/form-data`
- Campos requeridos:
  - `excelFile`: Archivo Excel/CSV (.xlsx, .xls, .csv)
  - `loanNumber`: Número del préstamo
  - `company`: Company del préstamo

**Estructura del Archivo Excel/CSV:**

El archivo debe tener las siguientes columnas (en el orden indicado o con estos nombres exactos):

| Columna | Descripción | Requerido |
|---------|-------------|-----------|
| Cuota | Número de cuota | Sí |
| Fecha Vencimiento | Fecha de vencimiento (YYYY-MM-DD) | Sí |
| Días | Días del período | Sí |
| Capital | Pago de capital | Sí |
| Interés | Pago de interés | Sí |
| Total Cuota | Total de la cuota | Sí |
| Saldo Insoluto / Saldo / Balance | Saldo pendiente | Sí (cualquiera de estos nombres) |
| Tasa | Tasa de interés | Sí |
| TEA | Tasa Efectiva Anual | Sí |
| Paid | Indica si está pagada (true/false, 1/0, si/sí/yes/y/x) | No |

**Ejemplo de CSV:**
```csv
Cuota,Fecha Vencimiento,Días,Capital,Interés,Total Cuota,Saldo,Tasa,TEA,Paid
1,2025-01-15,30,1000,50,1050,99000,0.5,12.5,true
2,2025-02-15,30,1000,49.5,1049.5,98000,0.5,12.5,false
```

**Response 200:**
```json
{
  "success": true,
  "message": "Amortización cargada exitosamente: 12 cuotas",
  "data": {
    "loanNumber": "LOAN-001",
    "totalInstallments": 12,
    "totalAmount": 12600,
    "firstInstallment": "2025-01-15",
    "lastInstallment": "2025-12-15",
    "fileType": "CSV"
  },
  "timestamp": "2025-01-15T10:30:00.000Z"
}
```

**Response 400:**
```json
{
  "success": false,
  "message": "Error procesando archivo Excel o CSV",
  "error": "Faltan las siguientes columnas requeridas: Tasa, TEA",
  "timestamp": "2025-01-15T10:30:00.000Z"
}
```

**Ejemplo cURL:**
```bash
curl -X POST http://localhost:3000/api/loans/amortization/upload \
  -F "excelFile=@amortizacion.xlsx" \
  -F "loanNumber=LOAN-001" \
  -F "company=COMPANY-001"
```

**Ejemplo con CSV:**
```bash
curl -X POST http://localhost:3000/api/loans/amortization/upload \
  -F "excelFile=@amortizacion.csv" \
  -F "loanNumber=LOAN-001" \
  -F "company=COMPANY-001"
```

---

## Códigos de Estado HTTP

| Código | Descripción |
|--------|-------------|
| 200 | Operación exitosa |
| 400 | Parámetros inválidos o faltantes |
| 404 | Recurso no encontrado |
| 500 | Error interno del servidor |

---

## Notas Importantes

### Campo `company`
- El campo `company` es **requerido** en todos los endpoints de amortización
- Se utiliza para filtrar y organizar las amortizaciones por empresa
- Debe coincidir con el `company` almacenado en la base de datos

### Pagos por Cuota
- Cada cuota puede tener uno o más pagos asociados
- Los pagos se obtienen de la tabla `SAP_Maestro_Pagos_Prestamos`
- Solo se incluyen pagos con `valid = true`
- Los pagos se agrupan por `quota_number`

### Tipos de Cuota
- **Tipo 1 (Cuotas Niveladas)**: Cuota fija que incluye capital e interés
- **Tipo 2 (Saldos Insolutos)**: Cuota variable basada en el saldo pendiente

### Modos de Redondeo
- **100**: Redondeo estándar
- **200**: Redondeo alternativo (solo para Saldos Insolutos)

### Subida de Excel/CSV
- El archivo Excel/CSV **reemplaza completamente** la amortización existente
- No se preservan cuotas pagadas al subir un archivo
- El archivo debe tener al menos 2 filas (header + datos)
- El tamaño máximo del archivo es 10MB

---

## Swagger UI

Para ver la documentación interactiva de la API, accede a:

```
http://localhost:3000/api-docs
```

---

## Ejemplos de Uso Completo

### Flujo Completo: Crear y Consultar Amortización

```bash
# 1. Calcular y guardar amortización
curl -X POST http://localhost:3000/api/loans/amortization \
  -H "Content-Type: application/json" \
  -d '{
    "loanNumber": "LOAN-001",
    "principal": 100000,
    "interestRate": 12.5,
    "totalPeriods": 24,
    "startDate": "2025-08-18",
    "endDate": "2028-07-18",
    "company": "COMPANY-001",
    "gracePeriod": 3,
    "paymentType": 1,
    "days": 30
  }'

# 2. Obtener todas las cuotas
curl -X GET "http://localhost:3000/api/loans/amortization/LOAN-001/all?company=COMPANY-001"

# 3. Marcar cuotas como pagadas
curl -X POST http://localhost:3000/api/loans/amortization/LOAN-001/mark-paid \
  -H "Content-Type: application/json" \
  -d '{
    "periods": [1, 2, 3]
  }'

# 4. Consultar cuotas pagadas
curl -X GET "http://localhost:3000/api/loans/amortization/LOAN-001/paid?company=COMPANY-001"

# 5. Consultar cuotas pendientes
curl -X GET "http://localhost:3000/api/loans/amortization/LOAN-001/pending?company=COMPANY-001"
```

---

## Soporte

Para más información o reportar problemas, consulta la documentación técnica o contacta al equipo de desarrollo.

