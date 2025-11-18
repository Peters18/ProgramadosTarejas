const express = require('express');
const path = require('path');
const { mainQueue } = require('./queues');
const { createBullBoard } = require('@bull-board/api');
const { BullMQAdapter } = require('@bull-board/api/bullMQAdapter');
const { ExpressAdapter } = require('@bull-board/express');
const { createStoredProcedures } = require('./services/database/purchaseOrdersDatabaseService');
const { createSAPUpdateProcedures } = require('./services/sap/sapByDesignService');
const DatabaseService = require('./services/databaseService');
const { executeManualPurchaseOrders, executeAutomaticPurchaseOrders } = require('./services/execution/purchaseOrdersExecutionService');
const { executeManualTracking, executeAutomaticTracking, executeTrackingForOrder, executeLimitedTracking } = require('./services/execution/trackingExecutionService');
const { executeManualSAPUpdate, executeAutomaticSAPUpdate, executeSAPUpdateForOrder } = require('./services/sap/sapUpdateService');

const { executeManualLoans, executeAutomaticLoans } = require('./services/execution/loansExecutionService');
const { createAmortizationTable } = require('./services/business/amortizationServiceRefactored');
const loansRouter = require('./routes/loans');
// Swagger deps
const swaggerUi = require('swagger-ui-express');
const swaggerJsdoc = require('swagger-jsdoc');

const app = express();

// Middleware para parsear JSON
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Swagger setup
const swaggerDefinition = {
  openapi: '3.0.3',
  info: {
    title: 'ProgramadorTareasJS API',
    version: '1.0.0',
    description: 'API loca para ejecutar procesos (Loans, etc.)',
  },
  servers: [
    { url: `http://${process.env.SERVER_URL || 'localhost:3000'}`, description: 'Server' }
  ],
  tags: [
    { name: 'Loans', description: 'Procesos de préstamos' }
  ],
  paths: {
    '/api/loans/execute': {
      post: {
        tags: ['Loans'],
        summary: 'Ejecutar proceso de préstamos (manual)',
        description: 'Dispara el job de préstamos (UPDATE/INSERT). Idempotente a nivel de datos.',
        responses: {
          '200': {
            description: 'Proceso ejecutado correctamente',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    message: { type: 'string' },
                    result: { type: 'object' },
                    timestamp: { type: 'string', format: 'date-time' },
                    source: { type: 'string' }
                  }
                }
              }
            }
          },
          '500': {
            description: 'Error ejecutando el proceso',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    message: { type: 'string' },
                    error: { type: 'string' },
                    timestamp: { type: 'string', format: 'date-time' }
                  }
                }
              }
            }
          }
        }
      }
    },
    '/api/loans/status': {
      get: {
        tags: ['Loans'],
        summary: 'Estado del servicio de préstamos',
        responses: {
          '200': {
            description: 'Servicio activo',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    message: { type: 'string' },
                    status: { type: 'string', enum: ['active'] },
                    timestamp: { type: 'string', format: 'date-time' },
                    version: { type: 'string' }
                  }
                }
              }
            }
          }
        }
      }
    },
    '/api/loans/amortization': {
      post: {
        tags: ['Loans'],
        summary: 'Calcular amortización de préstamo',
        description: 'Calcula la tabla de amortización para préstamos con cuotas niveladas o saldos insolutos',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['loanNumber', 'principal', 'interestRate', 'totalPeriods', 'startDate', 'endDate', 'company'],
                properties: {
                  loanNumber: { 
                    type: 'string', 
                    description: 'Número del préstamo',
                    example: 'LOAN-001'
                  },
                  principal: { 
                    type: 'number', 
                    description: 'Monto principal del préstamo',
                    example: 100000
                  },
                  interestRate: { 
                    type: 'number', 
                    description: 'Tasa de interés anual (porcentaje)',
                    example: 12.5
                  },
                  gracePeriod: { 
                    type: 'integer', 
                    description: 'Períodos de gracia (solo interés)',
                    example: 3,
                    default: 0
                  },
                  totalPeriods: { 
                    type: 'integer', 
                    description: 'Total de períodos del préstamo',
                    example: 24
                  },
                  paymentType: { 
                    type: 'integer', 
                    enum: [1, 2],
                    description: 'Tipo de cuota: 1 (Cuotas Niveladas) o 2 (Saldos Insolutos)',
                    example: 1,
                    default: 1
                  },
                  days: { 
                    type: 'integer', 
                    description: 'Modo de cálculo de días: 0=calcular días reales entre fechas, 28-31=días fijos entre cuotas',
                    example: 30,
                    default: 30,
                    minimum: 0,
                    maximum: 31
                  },
                  startDate: {
                    type: 'string',
                    format: 'date',
                    description: 'Fecha de vencimiento de la primera cuota (YYYY-MM-DD)',
                    example: '2025-08-18'
                  },
                  endDate: {
                    type: 'string',
                    format: 'date',
                    description: 'Fecha de vencimiento de la última cuota (YYYY-MM-DD)',
                    example: '2028-07-18'
                  },
                  disbursementDays: {
                    type: 'integer',
                    description: 'Días de desembolso a sumar a la primera cuota',
                    example: 5,
                    default: 0
                  },
                  roundingModeCode: {
                    type: 'integer',
                    description: 'Modo de redondeo para Saldos Insolutos',
                    enum: [100, 200],
                    example: 100,
                    default: 100
                  },
                  company: {
                    type: 'string',
                    description: 'Company del préstamo',
                    example: 'COMPANY-001'
                  }
                }
              }
            }
          }
        },
        responses: {
          '200': {
            description: 'Amortización calculada exitosamente',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    message: { type: 'string' },
                    loanNumber: { type: 'string' },
                    amortization: {
                      type: 'array',
                      items: {
                        type: 'object',
                        properties: {
                          period: { type: 'integer' },
                          isGracePeriod: { type: 'boolean' },
                          remainingBalance: { type: 'number' },
                          interest: { type: 'number' },
                          capitalPayment: { type: 'number' },
                          totalPayment: { type: 'number' }
                        }
                      }
                    },
                    summary: {
                      type: 'object',
                      properties: {
                        totalPeriods: { type: 'integer' },
                        gracePeriods: { type: 'integer' },
                        paymentPeriods: { type: 'integer' },
                        totalInterest: { type: 'number' },
                        totalPayment: { type: 'number' }
                      }
                    },
                    timestamp: { type: 'string', format: 'date-time' }
                  }
                }
              }
            }
          },
          '400': {
            description: 'Parámetros inválidos',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    message: { type: 'string' },
                    timestamp: { type: 'string', format: 'date-time' }
                  }
                }
              }
            }
          },
          '500': {
            description: 'Error interno del servidor',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    message: { type: 'string' },
                    error: { type: 'string' },
                    timestamp: { type: 'string', format: 'date-time' }
                  }
                }
              }
            }
          }
        }
      }
    },
    '/api/loans/amortization/{loanNumber}/all': {
      get: {
        tags: ['Loans'],
        summary: 'Obtener todas las cuotas (pagadas y pendientes)',
        description: 'Obtiene todas las cuotas de un préstamo, tanto pagadas como pendientes, ordenadas por período',
        parameters: [
          {
            name: 'loanNumber',
            in: 'path',
            required: true,
            description: 'Número del préstamo',
            schema: {
              type: 'string',
              example: 'LOAN-001'
            }
          },
          {
            name: 'company',
            in: 'query',
            required: true,
            description: 'Company del préstamo',
            schema: {
              type: 'string',
              example: 'COMPANY-001'
            }
          }
        ],
        responses: {
          '200': {
            description: 'Cuotas obtenidas exitosamente',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    message: { type: 'string' },
                    loanNumber: { type: 'string' },
                    paidInstallments: {
                      type: 'array',
                      description: 'Solo las cuotas pagadas'
                    },
                    pendingInstallments: {
                      type: 'array',
                      description: 'Solo las cuotas pendientes'
                    },
                    summary: {
                      type: 'object',
                      properties: {
                        loanNumber: { type: 'string' },
                        totalInstallments: { type: 'integer' },
                        paidCount: { type: 'integer' },
                        pendingCount: { type: 'integer' },
                        totalPaidAmount: { type: 'number' },
                        totalPendingAmount: { type: 'number' },
                        totalPaidCapital: { type: 'number' },
                        totalPendingCapital: { type: 'number' },
                        totalPaidInterest: { type: 'number' },
                        totalPendingInterest: { type: 'number' }
                      }
                    },
                    timestamp: { type: 'string', format: 'date-time' }
                  }
                }
              }
            }
          },
          '400': {
            description: 'Parámetros inválidos',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    message: { type: 'string' },
                    timestamp: { type: 'string', format: 'date-time' }
                  }
                }
              }
            }
          },
          '500': {
            description: 'Error interno del servidor',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    message: { type: 'string' },
                    error: { type: 'string' },
                    timestamp: { type: 'string', format: 'date-time' }
                  }
                }
              }
            }
          }
        }
      }
    },
    '/api/loans/amortization/upload': {
      post: {
        tags: ['Loans'],
        summary: 'Subir Excel de amortización pre-calculada',
        description: 'Permite subir un archivo Excel o CSV con la tabla de amortización ya calculada. Encabezados requeridos: Cuota, Fecha Vencimiento, Días, Capital, Interés, Total Cuota, y uno de [Saldo Insoluto | Saldo | Balance], Tasa, TEA. Campo opcional por fila: Paid (true/false, 1/0, si/sí/yes/y/x).',
        requestBody: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: {
                type: 'object',
                required: ['excelFile', 'loanNumber', 'company'],
                properties: {
                  excelFile: {
                    type: 'string',
                    format: 'binary',
                    description: 'Archivo Excel/CSV (.xlsx, .xls, .csv) con la tabla de amortización'
                  },
                  loanNumber: {
                    type: 'string',
                    description: 'Número del préstamo',
                    example: 'LOAN-001'
                  },
                  company: {
                    type: 'string',
                    description: 'Company del préstamo',
                    example: 'COMPANY-001'
                  }
                }
              }
            }
          }
        },
        responses: {
          '200': {
            description: 'Archivo procesado exitosamente',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    message: { type: 'string' },
                    data: {
                      type: 'object',
                      properties: {
                        loanNumber: { type: 'string' },
                        totalInstallments: { type: 'integer' },
                        totalAmount: { type: 'number' },
                        firstInstallment: { type: 'string', format: 'date' },
                        lastInstallment: { type: 'string', format: 'date' },
                        fileType: { type: 'string', enum: ['CSV', 'Excel'] }
                      }
                    },
                    timestamp: { type: 'string', format: 'date-time' }
                  }
                }
              }
            }
          },
          '400': {
            description: 'Error en el archivo Excel o datos faltantes',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    message: { type: 'string' },
                    error: { type: 'string' },
                    timestamp: { type: 'string', format: 'date-time' }
                  }
                }
              }
            }
          },
          '500': {
            description: 'Error interno del servidor',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    message: { type: 'string' },
                    error: { type: 'string' },
                    timestamp: { type: 'string', format: 'date-time' }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
};

const swaggerOptions = {
  definition: swaggerDefinition,
  apis: []
};

const swaggerSpec = swaggerJsdoc(swaggerOptions);
app.get('/docs-json', (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  res.send(swaggerSpec);
});
app.use('/docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec, { explorer: true }));

// Montar rutas Loans
app.use('/api/loans', loansRouter);

console.log('Iniciando aplicación...');

// Crear procedimientos almacenados al iniciar
createStoredProcedures().catch(error => {
  console.error('Error creando procedimientos almacenados:', error.message);
});
createSAPUpdateProcedures().catch(error => {
  console.error('Error creando procedimientos de SAP ByDesign:', error.message);
});
createAmortizationTable().catch(error => {
  console.error('Error creando tabla de amortización:', error.message);
});
DatabaseService.initializeProcedures().catch(error => {
  console.error('Error inicializando procedimientos de base de datos:', error.message);
});

// Middleware para CSS personalizado
app.use('/admin/queues/custom.css', (req, res) => {
  res.setHeader('Content-Type', 'text/css');
  res.send(`
    /* Personalización de Bull Board */
    .bull-board {
      font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
    }
    
    .bull-board .header {
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      color: white;
      padding: 20px;
      border-radius: 8px;
      margin-bottom: 20px;
    }
    
    .bull-board .job-item {
      border: 1px solid #e0e0e0;
      border-radius: 8px;
      margin: 10px 0;
      padding: 15px;
      background: white;
      box-shadow: 0 2px 4px rgba(0,0,0,0.1);
      transition: all 0.3s ease;
    }
    
    .bull-board .job-item:hover {
      box-shadow: 0 4px 8px rgba(0,0,0,0.15);
      transform: translateY(-2px);
    }
    
    .bull-board .job-status {
      padding: 4px 8px;
      border-radius: 4px;
      font-size: 12px;
      font-weight: bold;
    }
    
    .bull-board .job-status.active {
      background-color: #4CAF50;
      color: white;
    }
    
    .bull-board .job-status.failed {
      background-color: #f44336;
      color: white;
    }
    
    .bull-board .job-status.completed {
      background-color: #2196F3;
      color: white;
    }
    
    .bull-board .job-status.waiting {
      background-color: #FF9800;
      color: white;
    }
    
    .bull-board .custom-actions {
      margin-top: 10px;
    }
    
    .bull-board .custom-actions button {
      margin: 0 5px;
      padding: 6px 12px;
      border: none;
      border-radius: 4px;
      cursor: pointer;
      font-size: 12px;
      transition: all 0.3s ease;
    }
    
    .bull-board .custom-actions .stop-btn {
      background-color: #f44336;
      color: white;
    }
    
    .bull-board .custom-actions .stop-btn:hover {
      background-color: #d32f2f;
    }
    
    .bull-board .custom-actions .delete-btn {
      background-color: #9c27b0;
      color: white;
    }
    
    .bull-board .custom-actions .delete-btn:hover {
      background-color: #7b1fa2;
    }
    
    /* Mejorar la tabla de jobs */
    .bull-board table {
      border-collapse: collapse;
      width: 100%;
      background: white;
      border-radius: 8px;
      overflow: hidden;
      box-shadow: 0 2px 4px rgba(0,0,0,0.1);
    }
    
    .bull-board th {
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      color: white;
      padding: 12px;
      text-align: left;
    }
    
    .bull-board td {
      padding: 12px;
      border-bottom: 1px solid #e0e0e0;
    }
    
    .bull-board tr:hover {
      background-color: #f5f5f5;
    }
  `);
});

// Bull Board setup con personalización
const serverAdapter = new ExpressAdapter();
serverAdapter.setBasePath('/admin/queues');

// Configuración personalizada de Bull Board
createBullBoard({
  queues: [new BullMQAdapter(mainQueue)],
  serverAdapter,
  options: {
    // Personalizar la interfaz
    uiConfig: {
      boardPath: '/admin/queues',
      // Agregar botones personalizados
      customActions: {
        'stop-job': {
          label: 'Detener Job',
          action: async (job) => {
            try {
              await job.moveToFailed(new Error('Job detenido manualmente'), '0');
              return { success: true, message: 'Job detenido exitosamente' };
            } catch (error) {
              return { success: false, message: error.message };
            }
          }
        },
        'delete-job': {
          label: 'Eliminar Job',
          action: async (job) => {
            try {
              await job.remove();
              return { success: true, message: 'Job eliminado exitosamente' };
            } catch (error) {
              return { success: false, message: error.message };
            }
          }
        }
      }
    }
  }
});

app.use('/admin/queues', serverAdapter.getRouter());

console.log('Bull Board configurado con personalización');



// Endpoint para ejecutar job manual de órdenes de compra
app.post('/admin/execute-manual-job', async (req, res) => {
  try {
    const result = await executeManualPurchaseOrders();
    res.json({ 
      success: true,
      message: result.message,
      result,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('Error ejecutando job manual:', error.message);
    res.status(500).json({ error: 'Error ejecutando job manual' });
  }
});

// Endpoint para ejecutar job manual de tracking
app.post('/admin/execute-tracking-job', async (req, res) => {
  try {
    const result = await executeManualTracking();
    res.json({ 
      success: true,
      message: result.message,
      result,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('Error ejecutando job manual de tracking:', error.message);
    res.status(500).json({ error: 'Error ejecutando job manual de tracking' });
  }
});

// Endpoint para procesar tracking de una orden específica
app.post('/admin/tracking/:ordernumber', async (req, res) => {
  try {
    const { ordernumber } = req.params;
    const result = await executeTrackingForOrder(ordernumber);
    
    if (result.success) {
      res.json({ 
        success: true,
        message: result.message,
        ordernumber: ordernumber,
        timestamp: new Date().toISOString()
      });
    } else {
      res.status(400).json({ 
        success: false,
        error: result.message,
        ordernumber: ordernumber
      });
    }
  } catch (error) {
    console.error('Error procesando tracking:', error.message);
    res.status(500).json({ error: 'Error procesando tracking' });
  }
});

// Endpoint para ejecutar tracking limitado (pruebas)
app.post('/admin/execute-tracking-test', async (req, res) => {
  try {
    const limit = req.body.limit || 3; // Por defecto 3 BLs
    const result = await executeLimitedTracking(limit);
    
    res.json({
      success: true,
      message: result.message,
      result,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('Error ejecutando job de tracking limitado:', error.message);
    res.status(500).json({
      success: false,
      message: 'Error ejecutando job de tracking limitado',
      error: error.message
    });
  }
});

// Endpoint para ejecutar actualización en SAP ByDesign manual
app.post('/admin/execute-sap-update-job', async (req, res) => {
  try {
    const result = await executeManualSAPUpdate();
    
    res.json({
      success: true,
      message: result.message,
      result,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('Error ejecutando actualización en SAP ByDesign:', error.message);
    res.status(500).json({
      success: false,
      message: 'Error ejecutando actualización en SAP ByDesign',
      error: error.message
    });
  }
});

// Endpoint para ejecutar tarea secuencial (tracking + SAP update) manual
app.post('/admin/execute-sequential-job', async (req, res) => {
  try {
    console.log('Ejecutando tarea secuencial manual: tracking + SAP update...');
    
    // Paso 1: Ejecutar tracking
    console.log('Paso 1/2: Ejecutando tracking...');
    const trackingResult = await executeManualTracking();
    console.log(`Tracking completado: ${trackingResult.result.processed} procesados, ${trackingResult.result.success} exitosos, ${trackingResult.result.failed} fallidos`);
    
    // Paso 2: Ejecutar SAP update
    console.log('Paso 2/2: Ejecutando actualización en SAP ByDesign...');
    const sapUpdateResult = await executeManualSAPUpdate();
    console.log(`SAP ByDesign completado: ${sapUpdateResult.result.processed} procesados, ${sapUpdateResult.result.success} exitosos, ${sapUpdateResult.result.failed} fallidos`);
    
    res.json({
      success: true,
      message: 'Tarea secuencial completada exitosamente',
      result: {
        tracking: trackingResult,
        sapUpdate: sapUpdateResult,
        summary: {
          totalProcessed: trackingResult.result.processed + sapUpdateResult.result.processed,
          totalSuccess: trackingResult.result.success + sapUpdateResult.result.success,
          totalFailed: trackingResult.result.failed + sapUpdateResult.result.failed
        }
      },
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('Error ejecutando tarea secuencial:', error.message);
    res.status(500).json({
      success: false,
      message: 'Error ejecutando tarea secuencial',
      error: error.message
    });
  }
});

// Endpoint para ejecutar solo la actualización de SAP (manual)
app.post('/admin/execute-sap-update-only', async (req, res) => {
  try {
    console.log('Ejecutando actualización de SAP ByDesign (solo)...');
    
    const sapUpdateResult = await executeManualSAPUpdate();
    console.log(`SAP ByDesign completado: ${sapUpdateResult.result.processed} procesados, ${sapUpdateResult.result.success} exitosos, ${sapUpdateResult.result.failed} fallidos`);
    
    res.json({
      success: true,
      message: 'Actualización de SAP ByDesign completada exitosamente',
      result: sapUpdateResult,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('Error ejecutando actualización de SAP ByDesign:', error.message);
    res.status(500).json({
      success: false,
      message: 'Error ejecutando actualización de SAP ByDesign',
      error: error.message
    });
  }
});

// Endpoint para actualizar un pedido específico en SAP ByDesign
app.post('/admin/sap-update/:ordernumber', async (req, res) => {
  try {
    const { ordernumber } = req.params;
    const result = await executeSAPUpdateForOrder(ordernumber);
    
    if (result.success) {
      res.json({ 
        success: true,
        message: result.message,
        ordernumber: ordernumber,
        timestamp: new Date().toISOString()
      });
    } else {
      res.status(400).json({ 
        success: false,
        error: result.message,
        ordernumber: ordernumber
      });
    }
  } catch (error) {
    console.error('Error actualizando pedido en SAP ByDesign:', error.message);
    res.status(500).json({ error: 'Error actualizando pedido en SAP ByDesign' });
  }
});



// Endpoint para ejecutar job manual de préstamos
app.post('/admin/execute-loans-job', async (req, res) => {
  try {
    const result = await executeManualLoans();
    
    res.json({
      success: true,
      message: 'Job manual de préstamos ejecutado exitosamente',
      result,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('Error ejecutando job manual de préstamos:', error.message);
    res.status(500).json({
      success: false,
      message: 'Error ejecutando job manual de préstamos',
      error: error.message
    });
  }
});

// Endpoints de préstamos movidos a src/routes/loans.js

// Endpoint movido a src/routes/loans.js

// Endpoint PÚBLICO para consultar amortización existente
app.get('/api/loans/amortization/:loanNumber', async (req, res) => {
  try {
    const { loanNumber } = req.params;
    
    if (!loanNumber) {
      return res.status(400).json({
        success: false,
        message: 'Número de préstamo requerido',
        timestamp: new Date().toISOString()
      });
    }

    const amortization = await getAmortizationFromDatabase(loanNumber);
    
    if (amortization.length === 0) {
      return res.status(404).json({
        success: false,
        message: `No se encontró amortización para el préstamo ${loanNumber}`,
        timestamp: new Date().toISOString()
      });
    }

    // Calcular resumen
    const summary = {
      loanNumber,
      totalPeriods: amortization.length,
      gracePeriods: amortization.filter(p => p.isGracePeriod).length,
      paymentPeriods: amortization.filter(p => !p.isGracePeriod).length,
      totalInterest: amortization.reduce((sum, payment) => sum + payment.interest, 0),
      totalPayment: amortization.reduce((sum, payment) => sum + payment.totalPayment, 0),
      principalAmount: amortization[0].principalAmount,
      interestRate: amortization[0].interestRate,
      paymentType: amortization[0].paymentType,
      createdAt: amortization[0].createdAt
    };

    res.json({
      success: true,
      message: `Amortización encontrada para préstamo ${loanNumber}`,
      loanNumber,
      amortization,
      summary,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('[ERROR] Error consultando amortización:', error.message);
    res.status(500).json({
      success: false,
      message: 'Error consultando amortización',
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Endpoint PÚBLICO para consultar cuotas pagadas
app.get('/api/loans/amortization/:loanNumber/paid', async (req, res) => {
  try {
    const { loanNumber } = req.params;
    
    if (!loanNumber) {
      return res.status(400).json({
        success: false,
        message: 'Número de préstamo requerido',
        timestamp: new Date().toISOString()
      });
    }

    const paidInstallments = await getPaidInstallments(loanNumber);
    
    // Calcular resumen
    const summary = {
      loanNumber,
      totalPaid: paidInstallments.length,
      totalPaidAmount: paidInstallments.reduce((sum, payment) => sum + payment.totalQuota, 0),
      totalPaidCapital: paidInstallments.reduce((sum, payment) => sum + payment.capital, 0),
      totalPaidInterest: paidInstallments.reduce((sum, payment) => sum + payment.interest, 0)
    };

    res.json({
      success: true,
      message: `Cuotas pagadas encontradas para préstamo ${loanNumber}`,
      loanNumber,
      paidInstallments,
      summary,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('[ERROR] Error consultando cuotas pagadas:', error.message);
    res.status(500).json({
      success: false,
      message: 'Error consultando cuotas pagadas',
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Endpoint PÚBLICO para consultar cuotas pendientes
app.get('/api/loans/amortization/:loanNumber/pending', async (req, res) => {
  try {
    const { loanNumber } = req.params;
    
    if (!loanNumber) {
      return res.status(400).json({
        success: false,
        message: 'Número de préstamo requerido',
        timestamp: new Date().toISOString()
      });
    }

    const pendingInstallments = await getPendingInstallments(loanNumber);
    
    // Calcular resumen
    const summary = {
      loanNumber,
      totalPending: pendingInstallments.length,
      totalPendingAmount: pendingInstallments.reduce((sum, payment) => sum + payment.totalQuota, 0),
      totalPendingCapital: pendingInstallments.reduce((sum, payment) => sum + payment.capital, 0),
      totalPendingInterest: pendingInstallments.reduce((sum, payment) => sum + payment.interest, 0)
    };

    res.json({
      success: true,
      message: `Cuotas pendientes encontradas para préstamo ${loanNumber}`,
      loanNumber,
      pendingInstallments,
      summary,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('[ERROR] Error consultando cuotas pendientes:', error.message);
    res.status(500).json({
      success: false,
      message: 'Error consultando cuotas pendientes',
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Endpoint PÚBLICO para marcar cuotas como pagadas
app.post('/api/loans/amortization/:loanNumber/mark-paid', async (req, res) => {
  try {
    const { loanNumber } = req.params;
    const { periods } = req.body; // Array de números de cuota a marcar como pagadas
    
    if (!loanNumber) {
      return res.status(400).json({
        success: false,
        message: 'Número de préstamo requerido',
        timestamp: new Date().toISOString()
      });
    }

    if (!periods || !Array.isArray(periods) || periods.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Array de períodos requerido',
        timestamp: new Date().toISOString()
      });
    }

    const result = await markInstallmentsAsPaid(loanNumber, periods);
    
    res.json({
      success: true,
      message: `Cuotas marcadas como pagadas para préstamo ${loanNumber}`,
      loanNumber,
      markedPeriods: periods,
      result,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('[ERROR] Error marcando cuotas como pagadas:', error.message);
    res.status(500).json({
      success: false,
      message: 'Error marcando cuotas como pagadas',
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Endpoint PÚBLICO para obtener todas las cuotas (pagadas y pendientes)
app.get('/api/loans/amortization/:loanNumber/all', async (req, res) => {
  try {
    const { loanNumber } = req.params;
    
    if (!loanNumber) {
      return res.status(400).json({
        success: false,
        message: 'Número de préstamo requerido',
        timestamp: new Date().toISOString()
      });
    }

    // Obtener cuotas pagadas y pendientes en paralelo
    const [paidInstallments, pendingInstallments] = await Promise.all([
      getPaidInstallments(loanNumber),
      getPendingInstallments(loanNumber)
    ]);
    
    // Calcular resúmenes
    const totalInstallments = paidInstallments.length + pendingInstallments.length;
    const summary = {
      loanNumber,
      totalInstallments,
      paidCount: paidInstallments.length,
      pendingCount: pendingInstallments.length,
      totalPaidAmount: paidInstallments.reduce((sum, payment) => sum + payment.totalQuota, 0),
      totalPendingAmount: pendingInstallments.reduce((sum, payment) => sum + payment.totalQuota, 0),
      totalPaidCapital: paidInstallments.reduce((sum, payment) => sum + payment.capital, 0),
      totalPendingCapital: pendingInstallments.reduce((sum, payment) => sum + payment.capital, 0),
      totalPaidInterest: paidInstallments.reduce((sum, payment) => sum + payment.interest, 0),
      totalPendingInterest: pendingInstallments.reduce((sum, payment) => sum + payment.interest, 0)
    };

    res.json({
      success: true,
      message: `Cuotas pagadas y pendientes encontradas para préstamo ${loanNumber}`,
      loanNumber,
      paidInstallments,
      pendingInstallments,
      summary,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('[ERROR] Error consultando todas las cuotas:', error.message);
    res.status(500).json({
      success: false,
      message: 'Error consultando todas las cuotas',
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Endpoints adicionales para control de jobs
app.get('/admin/jobs/:jobId/stop', async (req, res) => {
  try {
    const { jobId } = req.params;
    const job = await mainQueue.getJob(jobId);
    
    if (!job) {
      return res.status(404).json({ error: 'Job no encontrado' });
    }
    
    await job.moveToFailed(new Error('Job detenido manualmente'), '0');
    res.json({ message: 'Job detenido exitosamente' });
  } catch (error) {
    console.error('Error deteniendo job:', error.message);
    res.status(500).json({ error: 'Error deteniendo job' });
  }
});

app.delete('/admin/jobs/:jobId', async (req, res) => {
  try {
    const { jobId } = req.params;
    const job = await mainQueue.getJob(jobId);
    
    if (!job) {
      return res.status(404).json({ error: 'Job no encontrado' });
    }
    
    await job.remove();
    res.json({ message: 'Job eliminado exitosamente' });
  } catch (error) {
    console.error('Error eliminando job:', error.message);
    res.status(500).json({ error: 'Error eliminando job' });
  }
});

app.get('/admin/jobs', async (req, res) => {
  try {
    const jobs = await mainQueue.getJobs(['active', 'waiting', 'delayed', 'failed']);
    const jobsWithStatus = await Promise.all(jobs.map(async job => ({
      id: job.id,
      name: job.name,
      status: await job.getState(),
      data: job.data,
      progress: job.progress,
      timestamp: job.timestamp
    })));
    res.json(jobsWithStatus);
  } catch (error) {
    console.error('Error obteniendo jobs:', error.message);
    res.status(500).json({ error: 'Error obteniendo jobs' });
  }
});

// Endpoint para promover jobs de forma controlada
app.post('/admin/jobs/:jobId/promote', async (req, res) => {
  try {
    const { jobId } = req.params;
    const job = await mainQueue.getJob(jobId);
    
    if (!job) {
      return res.status(404).json({ error: 'Job no encontrado' });
    }
    
    // Crear un nuevo job con la misma configuración pero sin reintentos
    const promotedJob = await mainQueue.add(`${job.name}-promoted`, job.data, {
      attempts: 1,          // Solo 1 intento, sin reintentos
      removeOnComplete: true,
      removeOnFail: false,
      jobId: `promoted-${Date.now()}` // ID único
    });
    
    res.json({ 
      message: 'Job promovido exitosamente', 
      jobId: promotedJob.id,
      jobName: promotedJob.name 
    });
  } catch (error) {
    console.error('Error promoviendo job:', error.message);
    res.status(500).json({ error: 'Error promoviendo job' });
  }
});

// Configuración de jobs para órdenes de compra, tracking y facturas de proveedor
const jobs = [
  // Jobs MANUALES - Solo se ejecutan cuando lo solicitas
  {
    name: 'fetch-sap-purchase-orders-manual',
    data: { type: 'purchase_orders' },
    repeat: null // Sin programación automática
  },
  {
    name: 'fetch-searates-tracking-manual',
    data: { type: 'tracking' },
    repeat: null // Sin programación automática
  },

  {
    name: 'fetch-sap-loans-manual',
    data: { type: 'loans' },
    repeat: null // Sin programación automática
  },
  // Jobs AUTOMÁTICOS - Se ejecutan automáticamente
  {
    name: 'fetch-sap-purchase-orders-daily',
    data: { type: 'purchase_orders' },
    repeat: { cron: '0 20 * * *' } // Cada día a las 8:00 PM
  },
  {
    name: 'tracking-and-update-sap-sequential',
    data: { type: 'tracking_and_sap_update' },
    repeat: { cron: '0 7 * * 1,3,5' } // Lunes, miércoles y viernes a las 7:00 AM - Ejecuta tracking y luego SAP update
  },

  {
    name: 'fetch-sap-loans-daily',
    data: { type: 'loans' },
    repeat: { cron: '0 10 * * *' } // Cada día a las 10:00 AM
  }
];

console.log('Jobs configurados:', jobs.length);

// Función para crear jobs de forma asíncrona
async function createJobs() {
  try {
    console.log('Iniciando creación de jobs recurrentes...');
    
    for (const job of jobs) {
      // Solo crear jobs que tengan programación automática
      if (job.repeat) {
        console.log(`Creando job automático: ${job.name}`);
        await mainQueue.add(job.name, job.data, { 
          repeat: job.repeat,
          attempts: 1,          // Solo 1 intento, sin reintentos
          removeOnComplete: 10, // Mantener solo los últimos 10 jobs completados
          removeOnFail: 5       // Mantener solo los últimos 5 jobs fallidos
        });
        console.log(`Job automático programado: ${job.name} - ${job.repeat.cron}`);
      } else {
        console.log(`Job manual disponible: ${job.name} (se ejecuta solo cuando lo solicitas)`);
      }
    }
    
    console.log('Jobs configurados exitosamente');
  } catch (error) {
    console.error('Error creando jobs:', error.message);
    console.error('Stack trace:', error.stack);
  }
}

console.log('Configurando worker...');

// Worker para procesar los jobs
const { Worker } = require('bullmq');
const worker = new Worker(
  'main-queue',
  async (job) => {
    const { type } = job.data;
    console.log(`Procesando job: ${job.name} - Tipo: ${type}`);
    
    try {
      if (type === 'tracking') {
        // Procesar jobs de tracking
        console.log('Procesando job de tracking...');
        const result = await executeAutomaticTracking();
        console.log(`Job de tracking completado: ${result.result.processed} procesados, ${result.result.success} exitosos, ${result.result.failed} fallidos`);
      } else if (type === 'sap_update') {
        // Procesar jobs de actualización en SAP ByDesign
        console.log('Procesando job de actualización en SAP ByDesign...');
        const result = await executeAutomaticSAPUpdate();
        console.log(`Job de SAP ByDesign completado: ${result.result.processed} procesados, ${result.result.success} exitosos, ${result.result.failed} fallidos`);
      } else if (type === 'tracking_and_sap_update') {
        // Procesar jobs secuenciales: tracking primero, luego SAP update
        console.log('Procesando job secuencial: tracking + SAP update...');
        
        // Paso 1: Ejecutar tracking
        console.log('Paso 1/2: Ejecutando tracking...');
        const trackingResult = await executeAutomaticTracking();
        console.log(`Tracking completado: ${trackingResult.result.processed} procesados, ${trackingResult.result.success} exitosos, ${trackingResult.result.failed} fallidos`);
        
        // Paso 2: Ejecutar SAP update
        console.log('Paso 2/2: Ejecutando actualización en SAP ByDesign...');
        const sapUpdateResult = await executeAutomaticSAPUpdate();
        console.log(`SAP ByDesign completado: ${sapUpdateResult.result.processed} procesados, ${sapUpdateResult.result.success} exitosos, ${sapUpdateResult.result.failed} fallidos`);
        
        console.log(`Job secuencial completado: Tracking (${trackingResult.result.processed} procesados) + SAP Update (${sapUpdateResult.result.processed} procesados)`);

      } else if (type === 'loans') {
        // Procesar jobs de préstamos
        console.log('Procesando job de préstamos...');
        const isManualJob = job.name.includes('manual');
        
        if (isManualJob) {
          const result = await executeManualLoans();
          console.log(`Job manual de préstamos completado: ${job.name} - ${(result.updated || 0) + (result.inserted || 0)} préstamos procesados (UPDATE/INSERT)`);
        } else {
          const result = await executeAutomaticLoans();
          console.log(`Job automático de préstamos completado: ${job.name} - ${(result.updated || 0) + (result.inserted || 0)} préstamos procesados (UPDATE/INSERT)`);
        }
      } else {
        // Procesar jobs de SAP (órdenes de compra)
        const isManualJob = job.name.includes('manual');
        
        if (isManualJob) {
          const result = await executeManualPurchaseOrders();
          console.log(`Job manual completado exitosamente: ${job.name} - ${result.processed} registros procesados (TRUNCATE + INSERT)`);
        } else {
          const result = await executeAutomaticPurchaseOrders();
          console.log(`Job automático completado exitosamente: ${job.name} - ${result.processed} registros procesados (UPDATE/INSERT)`);
        }
      }
      
    } catch (error) {
      console.error(`Error procesando job ${job.name}:`, error.message);
      throw error; // Re-lanzar para que BullMQ maneje el reintento
    }
  },
  { 
    connection: require('./config').redis,
    removeOnComplete: 10, // Mantener solo los últimos 10 jobs completados
    removeOnFail: 5,      // Mantener solo los últimos 5 jobs fallidos
    attempts: 1,          // Solo 1 intento, sin reintentos
    backoff: {
      type: 'exponential',
      delay: 2000
    }
  }
);

console.log('Worker configurado');

// Manejar eventos del worker
worker.on('completed', (job) => {
  console.log(`Job completado: ${job.name}`);
});

worker.on('failed', (job, err) => {
  console.error(`Job falló: ${job.name}`, err.message);
});

// Iniciar servidor y crear jobs
app.listen(3000, async () => {
  console.log('API y Bull Board corriendo en http://localhost:3000/admin/queues');
  console.log('Jobs programados para órdenes de compra:');
  jobs.forEach(job => {
    if (job.repeat) {
      console.log(`   - ${job.name}: ${job.repeat.cron} (automático)`);
    } else {
      console.log(`   - ${job.name}: Manual (se ejecuta solo cuando lo solicitas)`);
    }
  });
  
  console.log('Programando creación de jobs en 3 segundos...');
  setTimeout(createJobs, 3000);
}); 

// Página de control personalizada
app.get('/admin/control', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/admin-control.html'));
});
 