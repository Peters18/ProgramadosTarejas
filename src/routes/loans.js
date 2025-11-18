const express = require('express');
const multer = require('multer');
const router = express.Router();

const { 
  calculateAmortization, 
  saveAmortizationToDatabase, 
  getAmortizationFromDatabase,
  getPaidInstallments,
  getPendingInstallments,
  markInstallmentsAsPaid
} = require('../services/business/amortizationServiceRefactored');

const ExcelAmortizationService = require('../services/business/excelAmortizationService');

// Configurar multer para subida de archivos
const upload = multer({ 
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024 // 10MB límite
  },
  fileFilter: (req, file, cb) => {
    // Permitir archivos Excel y CSV
    if (file.mimetype === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
        file.mimetype === 'application/vnd.ms-excel' ||
        file.mimetype === 'text/csv' ||
        file.mimetype === 'application/csv' ||
        file.originalname.endsWith('.xlsx') ||
        file.originalname.endsWith('.xls') ||
        file.originalname.endsWith('.csv')) {
      cb(null, true);
    } else {
      cb(new Error('Solo se permiten archivos Excel (.xlsx, .xls) o CSV (.csv)'), false);
    }
  }
});

router.post('/execute', async (req, res) => {
  try {
    const { executeManualLoans } = require('../services/execution/loansExecutionService');
    const result = await executeManualLoans();
    res.json({ success: true, message: 'Proceso ejecutado', result, timestamp: new Date().toISOString(), source: 'api' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error ejecutando el proceso', error: error.message, timestamp: new Date().toISOString() });
  }
});

router.get('/status', async (_req, res) => {
  res.json({ success: true, message: 'Servicio de préstamos funcionando correctamente', status: 'active', timestamp: new Date().toISOString(), version: '1.0.0' });
});

router.post('/amortization', async (req, res) => {
  try {
    const {
      loanNumber, 
      principal, 
      interestRate, 
      gracePeriod, 
      totalPeriods, 
      paymentType = 1,
      days = 30,
      startDate,
      endDate,
      disbursementDays = 0,
      roundingModeCode = 100,
      company
    } = req.body;

    if (!loanNumber || !principal || !interestRate || !totalPeriods || !startDate || !endDate || !company) {
      return res.status(400).json({ success: false, message: 'Faltan parámetros requeridos: loanNumber, principal, interestRate, totalPeriods, startDate, endDate, company', timestamp: new Date().toISOString() });
    }

    const loanParams = {
      loanNumber,
      principal: parseFloat(principal),
      interestRate: parseFloat(interestRate) / 100,
      originalInterestRate: parseFloat(interestRate),
      gracePeriod: parseInt(gracePeriod) || 0,
      totalPeriods: parseInt(totalPeriods),
      paymentType,
      days: days !== undefined ? parseInt(days) : 30,
      startDate,
      endDate,
      disbursementDays: parseInt(disbursementDays) || 0,
      roundingModeCode: parseInt(roundingModeCode) || 100,
      company
    };

    const amortization = calculateAmortization(loanParams);
    const saveResult = await saveAmortizationToDatabase(loanNumber, amortization, loanParams);

    res.json({
      success: true,
      message: 'Amortización calculada y guardada exitosamente',
      loanNumber,
      amortization,
      database: saveResult,
      summary: {
        totalPeriods: amortization.length,
        gracePeriods: gracePeriod || 0,
        paymentPeriods: amortization.length - (gracePeriod || 0),
        totalInterest: amortization.reduce((sum, p) => sum + p.interest, 0),
        totalPayment: amortization.reduce((sum, p) => sum + p.totalPayment, 0)
      },
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error calculando amortización', error: error.message, timestamp: new Date().toISOString() });
  }
});

router.get('/amortization/:loanNumber', async (req, res) => {
  try {
    const { loanNumber } = req.params;
    const { company } = req.query;
    
    if (!loanNumber || !company) {
      return res.status(400).json({ success: false, message: 'Número de préstamo y company requeridos', timestamp: new Date().toISOString() });
    }
    const amortization = await getAmortizationFromDatabase(loanNumber, company);
    if (amortization.length === 0) {
      return res.status(404).json({ success: false, message: `No se encontró amortización para el préstamo ${loanNumber}`, timestamp: new Date().toISOString() });
    }
    const summary = {
      loanNumber,
      totalPeriods: amortization.length,
      gracePeriods: amortization.filter(p => p.isGracePeriod).length,
      paymentPeriods: amortization.filter(p => !p.isGracePeriod).length,
      totalInterest: amortization.reduce((sum, p) => sum + p.interest, 0),
      totalPayment: amortization.reduce((sum, p) => sum + p.totalPayment, 0),
      principalAmount: amortization[0].principalAmount,
      interestRate: amortization[0].interestRate,
      paymentType: amortization[0].paymentType,
      createdAt: amortization[0].createdAt
    };
    res.json({ success: true, message: `Amortización encontrada para préstamo ${loanNumber}`, loanNumber, amortization, summary, timestamp: new Date().toISOString() });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error consultando amortización', error: error.message, timestamp: new Date().toISOString() });
  }
});

router.get('/amortization/:loanNumber/paid', async (req, res) => {
  try {
    const { loanNumber } = req.params;
    const { company } = req.query;
    
    if (!loanNumber || !company) {
      return res.status(400).json({ success: false, message: 'Número de préstamo y company requeridos', timestamp: new Date().toISOString() });
    }
    const paidInstallments = await getPaidInstallments(loanNumber, company);
    res.json({ success: true, message: 'Cuotas pagadas obtenidas', loanNumber, paidInstallments, timestamp: new Date().toISOString() });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error obteniendo cuotas pagadas', error: error.message, timestamp: new Date().toISOString() });
  }
});

router.get('/amortization/:loanNumber/pending', async (req, res) => {
  try {
    const { loanNumber } = req.params;
    const { company } = req.query;
    
    if (!loanNumber || !company) {
      return res.status(400).json({ success: false, message: 'Número de préstamo y company requeridos', timestamp: new Date().toISOString() });
    }
    const pendingInstallments = await getPendingInstallments(loanNumber, company);
    res.json({ success: true, message: 'Cuotas pendientes obtenidas', loanNumber, pendingInstallments, timestamp: new Date().toISOString() });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error obteniendo cuotas pendientes', error: error.message, timestamp: new Date().toISOString() });
  }
});

router.post('/amortization/:loanNumber/mark-paid', async (req, res) => {
  try {
    const { loanNumber } = req.params;
    const { periods } = req.body;
    if (!loanNumber) {
      return res.status(400).json({ success: false, message: 'Número de préstamo requerido', timestamp: new Date().toISOString() });
    }
    if (!Array.isArray(periods) || periods.length === 0) {
      return res.status(400).json({ success: false, message: 'Debes proporcionar un array de períodos', timestamp: new Date().toISOString() });
    }
    const result = await markInstallmentsAsPaid(loanNumber, periods);
    res.json({ success: true, ...result, timestamp: new Date().toISOString() });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error marcando cuotas como pagadas', error: error.message, timestamp: new Date().toISOString() });
  }
});

router.get('/amortization/:loanNumber/all', async (req, res) => {
  try {
    const { loanNumber } = req.params;
    const { company } = req.query;
    
    if (!loanNumber || !company) {
      return res.status(400).json({ success: false, message: 'Número de préstamo y company requeridos', timestamp: new Date().toISOString() });
    }
    const paidInstallments = await getPaidInstallments(loanNumber, company);
    const pendingInstallments = await getPendingInstallments(loanNumber, company);

    const summary = {
      loanNumber,
      totalInstallments: paidInstallments.length + pendingInstallments.length,
      paidCount: paidInstallments.length,
      pendingCount: pendingInstallments.length,
      totalPaidAmount: paidInstallments.reduce((sum, i) => sum + i.totalQuota, 0),
      totalPendingAmount: pendingInstallments.reduce((sum, i) => sum + i.totalQuota, 0),
      totalPaidCapital: paidInstallments.reduce((sum, i) => sum + i.capital, 0),
      totalPendingCapital: pendingInstallments.reduce((sum, i) => sum + i.capital, 0),
      totalPaidInterest: paidInstallments.reduce((sum, i) => sum + i.interest, 0),
      totalPendingInterest: pendingInstallments.reduce((sum, i) => sum + i.interest, 0)
    };

    res.json({ success: true, message: 'Cuotas pagadas y pendientes obtenidas', loanNumber, paidInstallments, pendingInstallments, summary, timestamp: new Date().toISOString() });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error obteniendo cuotas', error: error.message, timestamp: new Date().toISOString() });
  }
});

// Endpoint para subir Excel de amortización
router.post('/amortization/upload', upload.single('excelFile'), async (req, res) => {
  try {
    console.log('[INFO] Endpoint de subida de Excel de amortización llamado');
    
    // Validar que se subió un archivo
    if (!req.file) {
      return res.status(400).json({ 
        success: false, 
        message: 'No se proporcionó archivo Excel o CSV', 
        timestamp: new Date().toISOString() 
      });
    }
    
    // Validar que se proporcionó el número de préstamo y company
    const { loanNumber, company } = req.body;
    if (!loanNumber) {
      return res.status(400).json({ 
        success: false, 
        message: 'Número de préstamo requerido en el campo loanNumber', 
        timestamp: new Date().toISOString() 
      });
    }
    if (!company) {
      return res.status(400).json({ 
        success: false, 
        message: 'Company requerido en el campo company', 
        timestamp: new Date().toISOString() 
      });
    }
    
    console.log(`[INFO] Procesando archivo para préstamo: ${loanNumber}, company: ${company}, archivo: ${req.file.originalname}`);
    
    // Procesar el archivo (Excel o CSV)
    const result = await ExcelAmortizationService.processExcelAmortization(
      req.file.buffer, 
      loanNumber,
      req.file.originalname,
      company
    );
    
    if (result.success) {
      res.json({
        success: true,
        message: result.message,
        data: result.data,
        timestamp: new Date().toISOString()
      });
    } else {
      res.status(400).json({
        success: false,
        message: 'Error procesando archivo Excel o CSV',
        error: result.error,
        timestamp: new Date().toISOString()
      });
    }
    
  } catch (error) {
    console.error('[ERROR] Error en endpoint de subida de Excel:', error);
    res.status(500).json({ 
      success: false, 
      message: 'Error interno del servidor', 
      error: error.message, 
      timestamp: new Date().toISOString() 
    });
  }
});

module.exports = router;


