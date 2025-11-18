const DatabaseService = require('../databaseService');

/**
 * Servicio para manejo de amortizaciones de préstamos (Refactorizado)
 * Usa procedimientos almacenados en lugar de queries directos
 */

/**
 * Calcular amortización de préstamo
 * @param {Object} params - Parámetros del préstamo
 * @returns {Array} Tabla de amortización
 */
function calculateAmortization({ loanNumber, principal, interestRate, originalInterestRate, gracePeriod, totalPeriods, paymentType, days, startDate, endDate, disbursementDays = 0, roundingMode, roundingModeCode = 100 }) {
  const amortization = [];
  let remainingBalance = principal;
  // Tasa mensual: TEA/12 (en decimal)
  const monthlyRate = (interestRate / 12);
  
  // Calcular TEA (Tasa Efectiva Anual)
  const TEA = ((Math.pow(1 + monthlyRate, 12) - 1) * 100);
  
  // Normalizar modo de redondeo: aceptar string legacy o código numérico (100, 200)
  // 100: floor_fixed_then_last_with_remainder (por defecto)
  // 200: ceil_all_equals_last_smaller
  let roundingModeNormalized = 'floor_fixed_then_last_with_remainder';
  if (typeof roundingMode === 'string') {
    roundingModeNormalized = roundingMode;
  } else if (typeof roundingModeCode === 'number') {
    roundingModeNormalized = (roundingModeCode === 200)
      ? 'ceil_all_equals_last_smaller'
      : 'floor_fixed_then_last_with_remainder';
  }
  
  // Utilidades de fechas
  const toDate = (d) => d ? new Date(d) : null;
  const addMonths = (date, months) => {
    const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
    const targetMonth = d.getUTCMonth() + months;
    const y = d.getUTCFullYear() + Math.floor(targetMonth / 12);
    const m = ((targetMonth % 12) + 12) % 12;
    const day = d.getUTCDate();
    // Manejo fin de mes: si el día no existe, usar último día del mes
    const lastDayOfTargetMonth = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const safeDay = Math.min(day, lastDayOfTargetMonth);
    return new Date(Date.UTC(y, m, safeDay));
  };
  const diffDays = (a, b) => {
    const ms = b.getTime() - a.getTime();
    return Math.round(ms / (1000 * 60 * 60 * 24));
  };
  
  const hasDates = !!startDate;
  const startDateObj = hasDates ? toDate(startDate) : null;
  const endDateObj = hasDates && endDate ? toDate(endDate) : null;
  
  // Precalcular fechas de inicio/fin por período si hay fechas
  const periodDates = [];
  if (hasDates) {
    // startDate es la fecha de vencimiento de la primera cuota
    // Necesitamos calcular todas las fechas de vencimiento (18 de cada mes)
    let currentDueDate = startDateObj;
    
    for (let period = 1; period <= totalPeriods; period++) {
      let periodStartDate, periodEndDate;
      
      if (period === 1) {
        // Primer período: calcular fecha de inicio basada en la fecha de vencimiento
        if (days === 0) {
          // days = 0: restar 1 mes de la fecha de vencimiento para obtener fecha de inicio
          periodStartDate = addMonths(currentDueDate, -1);
          periodEndDate = currentDueDate;
        } else {
          // days = 28-31: restar el número de días de la fecha de vencimiento
          periodStartDate = new Date(currentDueDate.getTime() - (days * 24 * 60 * 60 * 1000));
          periodEndDate = currentDueDate;
        }
      } else if (period === totalPeriods && endDateObj) {
        // Último período: usar endDate como fecha de vencimiento
        // El inicio siempre debe ser el fin del período anterior (currentDueDate)
        // Esto asegura continuidad en la secuencia de períodos
        periodStartDate = currentDueDate;
        periodEndDate = endDateObj;
      } else {
        // Períodos intermedios: avanzar por meses desde la fecha de vencimiento anterior
        periodStartDate = currentDueDate;
        periodEndDate = addMonths(currentDueDate, 1);
      }
      
      periodDates.push({ periodStartDate, periodEndDate });
      currentDueDate = periodEndDate;
    }
  }
  
  // Para Saldos Insolutos: calcular cuota fija y acumular decimales
  let fixedCapitalPayment = 0;
  let decimalAccumulator = 0;
  
  // Para Cuotas Niveladas: calcular cuota fija
  let levelPayment = 0;
  
  if (paymentType === 1) {
    // Cuotas Niveladas: calcular cuota fija una sola vez
    const paymentPeriods = totalPeriods - gracePeriod;
    levelPayment = principal * (monthlyRate * Math.pow(1 + monthlyRate, paymentPeriods)) / (Math.pow(1 + monthlyRate, paymentPeriods) - 1);
  } else if (paymentType === 2) {
    // Saldos Insolutos: calcular cuota fija y acumular decimales
    const paymentPeriods = totalPeriods - gracePeriod;
    const exactCapitalPayment = principal / paymentPeriods;
    if (roundingModeNormalized === 'ceil_all_equals_last_smaller') {
      // Redondear hacia arriba cada cuota (entero), última ajusta a la baja
      fixedCapitalPayment = Math.ceil(exactCapitalPayment);
      // No usamos acumulador aquí; la última cuota cierra el saldo remanente
      decimalAccumulator = 0;
    } else {
      // floor_fixed_then_last_with_remainder (por defecto)
      fixedCapitalPayment = Math.floor(exactCapitalPayment); // Redondear hacia abajo (sin decimales)
      decimalAccumulator = (exactCapitalPayment - fixedCapitalPayment) * paymentPeriods; // Acumular decimales
    }
  }
  
  for (let period = 1; period <= totalPeriods; period++) {
    const isGracePeriod = period <= gracePeriod;
    let interest, capitalPayment, totalPayment;
    // Días del período según el comportamiento del campo days
    let daysInPeriod;
    let periodStartDateStr = null;
    let periodEndDateStr = null;
    
    if (hasDates) {
      const { periodStartDate, periodEndDate } = periodDates[period - 1];
      periodStartDateStr = periodStartDate.toISOString().slice(0, 10);
      periodEndDateStr = periodEndDate.toISOString().slice(0, 10);
      
      if (days === 0) {
        // days = 0: Calcular días reales entre fechas (18 de cada mes)
        daysInPeriod = diffDays(periodStartDate, periodEndDate);
        if (period === 1 && disbursementDays) {
          daysInPeriod += disbursementDays;
        }
      } else if (days >= 28 && days <= 31) {
        // days = 28-31: Sumar días fijos entre cada cuota
        daysInPeriod = days;
        if (period === 1 && disbursementDays) {
          daysInPeriod += disbursementDays;
        }
      } else {
        // Fallback: usar días reales calculados
        daysInPeriod = diffDays(periodStartDate, periodEndDate);
        if (period === 1 && disbursementDays) {
          daysInPeriod += disbursementDays;
        }
      }
    } else {
      // Sin fechas: usar el valor de days o 30 por defecto
      daysInPeriod = days || 30;
    }
    // Tasa del período proporcional a los días (base 30 días)
    const periodRate = hasDates ? (monthlyRate * (daysInPeriod / 30)) : monthlyRate;
    
    if (paymentType === 1) {
      // Cuotas Niveladas
      if (isGracePeriod) {
        // Solo interés durante período de gracia
        interest = (hasDates ? remainingBalance * periodRate : remainingBalance * monthlyRate);
        capitalPayment = 0;
        totalPayment = interest;
      } else {
        // Cuota nivelada normal (usar la cuota precalculada)
        interest = (hasDates ? remainingBalance * periodRate : remainingBalance * monthlyRate);
        capitalPayment = levelPayment - interest;
        totalPayment = levelPayment;
      }
    } else {
      // Saldos Insolutos
      if (isGracePeriod) {
        // Durante gracia: interés sobre saldo inicial (no sobre saldo restante)
        interest = (hasDates ? principal * periodRate : principal * monthlyRate);
        capitalPayment = 0;
        totalPayment = interest;
      } else {
        // Después de gracia: cuota fija a capital + interés sobre saldo restante
        interest = (hasDates ? remainingBalance * periodRate : remainingBalance * monthlyRate);
        if (roundingModeNormalized === 'ceil_all_equals_last_smaller') {
          // Todas las cuotas con ceil, última cierra saldo
          if (period === totalPeriods) {
            capitalPayment = remainingBalance; // cerrar saldo
          } else {
            capitalPayment = Math.min(fixedCapitalPayment, remainingBalance);
          }
        } else {
          // floor + remanente en la última
          capitalPayment = fixedCapitalPayment;
        }
        totalPayment = fixedCapitalPayment + interest;
        
        // En la última cuota, sumar los decimales acumulados
        if (period === totalPeriods) {
          if (roundingModeNormalized === 'ceil_all_equals_last_smaller') {
            capitalPayment = remainingBalance; // puede ser menor
          } else {
            capitalPayment = fixedCapitalPayment + decimalAccumulator;
          }
          totalPayment = capitalPayment + interest;
        }
      }
    }
    
    remainingBalance -= capitalPayment;
    
    amortization.push({
      period,
      isGracePeriod,
      remainingBalance: Math.max(0, remainingBalance),
      interest: Math.round(interest * 100) / 100,
      capitalPayment: Math.round(capitalPayment * 100) / 100,
      totalPayment: Math.round((capitalPayment + interest) * 100) / 100,
      principalAmount: principal,
      interestRate: originalInterestRate,
      paymentType,
      TEA: Math.round(TEA * 100) / 100,
      days: daysInPeriod,
      periodStartDate: periodStartDateStr,
      periodEndDate: periodEndDateStr,
      roundingMode: roundingModeNormalized,
      roundingModeCode: roundingModeNormalized === 'ceil_all_equals_last_smaller' ? 200 : 100
    });
  }
  
  return amortization;
}

/**
 * Guardar tabla de amortización en PostgreSQL usando procedimientos almacenados
 * @param {string} loanNumber - Número del préstamo
 * @param {Array} amortization - Tabla de amortización
 * @param {Object} loanParams - Parámetros del préstamo
 * @returns {Promise<Object>} Resultado de la operación
 */
async function saveAmortizationToDatabase(loanNumber, amortization, loanParams) {
  try {
    const company = loanParams.company;
    
    // Obtener cuotas pagadas existentes usando procedimiento almacenado
    const paidInstallments = await DatabaseService.getPaidInstallments(loanNumber, company);
    
    const paidInstallmentsMap = new Map();
    paidInstallments.forEach(row => {
      paidInstallmentsMap.set(row.quota_number, {
        capital: parseFloat(row.capital),
        interest: parseFloat(row.interest),
        totalQuota: parseFloat(row.total_quota),
        capitalBalance: parseFloat(row.capital_balance),
        rate: parseFloat(row.rate),
        TEA: parseFloat(row.TEA),
        days: parseInt(row.days)
      });
    });
    
    // Marcar amortizaciones anteriores como inválidas usando procedimiento almacenado
    await DatabaseService.invalidatePreviousAmortizations(loanNumber, company);
    
    // Insertar nueva amortización usando transacción
    await DatabaseService.executeQuery('BEGIN');
    
    try {
      for (const [index, payment] of amortization.entries()) {
        const period = index + 1;
        const isPaid = paidInstallmentsMap.has(period);
        const originalData = paidInstallmentsMap.get(period);
        
        const insertQuery = `
          INSERT INTO "Maestro_Amortizaciones" (
            prestamo_number, quota_number, fecha_vencimiento, days, capital, interest, 
            total_quota, capital_balance, rate, "TEA", valid, "Paid", company
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
        `;
        
        // Calcular fecha de vencimiento
        // Usar cadena 'YYYY-MM-DD' directamente para evitar desfases por zona horaria
        const dueDate = payment.periodEndDate || null;
        
        const values = [
          loanNumber,
          period,
          dueDate,
          isPaid ? originalData.days : payment.days,
          isPaid ? originalData.capital : payment.capitalPayment,
          isPaid ? originalData.interest : payment.interest,
          isPaid ? originalData.totalQuota : payment.totalPayment,
          isPaid ? originalData.capitalBalance : payment.remainingBalance,
          isPaid ? originalData.rate : loanParams.originalInterestRate,
          isPaid ? originalData.TEA : payment.TEA,
          true,
          isPaid,
          company
        ];
        
        await DatabaseService.executeQuery(insertQuery, values);
      }
      
      await DatabaseService.executeQuery('COMMIT');
      console.log(`Amortización guardada exitosamente para préstamo ${loanNumber}`);
      
      return {
        success: true,
        message: `Amortización guardada para préstamo ${loanNumber}`,
        periods: amortization.length,
        paidPreserved: paidInstallmentsMap.size
      };
      
    } catch (error) {
      await DatabaseService.executeQuery('ROLLBACK');
      throw error;
    }
    
  } catch (error) {
    console.error('Error guardando amortización:', error.message);
    throw error;
  }
}

/**
 * Obtener amortización de la base de datos usando procedimiento almacenado
 * @param {string} loanNumber - Número del préstamo
 * @returns {Promise<Array>} Tabla de amortización
 */
async function getAmortizationFromDatabase(loanNumber, company) {
  try {
    const amortization = await DatabaseService.getValidAmortization(loanNumber, company);
    
    return amortization.map(row => ({
      period: row.quota_number,
      isGracePeriod: row.capital === 0 && row.interest > 0,
      remainingBalance: parseFloat(row.capital_balance),
      interest: parseFloat(row.interest),
      capitalPayment: parseFloat(row.capital),
      totalPayment: parseFloat(row.total_quota),
      principalAmount: parseFloat(row.capital_balance) + parseFloat(row.capital),
      interestRate: parseFloat(row.rate),
      paymentType: 1, // Se puede determinar basado en la lógica
      TEA: parseFloat(row.TEA),
      days: parseInt(row.days),
      paid: row.Paid,
      valid: row.valid,
      dueDate: row.fecha_vencimiento,
      company: row.company
    }));
  } catch (error) {
    console.error('Error obteniendo amortización:', error.message);
    throw error;
  }
}

/**
 * Obtener cuotas pagadas usando procedimiento almacenado
 * @param {string} loanNumber - Número del préstamo
 * @returns {Promise<Array>} Cuotas pagadas
 */
async function getPaidInstallments(loanNumber, company) {
  try {
    const paidInstallments = await DatabaseService.getPaidInstallments(loanNumber, company);
    const paymentsMap = await DatabaseService.getPaymentsByQuota(loanNumber);
    
    return paidInstallments.map(row => {
      const quotaNumber = row.quota_number;
      const payments = paymentsMap.get(quotaNumber) || [];
      
      return {
        period: quotaNumber,
        paid: row.Paid,
        capital: parseFloat(row.capital),
        interest: parseFloat(row.interest),
        totalQuota: parseFloat(row.total_quota),
        capitalBalance: parseFloat(row.capital_balance),
        rate: parseFloat(row.rate),
        TEA: parseFloat(row.TEA),
        days: parseInt(row.days),
        dueDate: row.fecha_vencimiento,
        company: row.company,
        payments: payments
      };
    });
  } catch (error) {
    console.error('Error obteniendo cuotas pagadas:', error.message);
    throw error;
  }
}

/**
 * Obtener cuotas pendientes usando procedimiento almacenado
 * @param {string} loanNumber - Número del préstamo
 * @returns {Promise<Array>} Cuotas pendientes
 */
async function getPendingInstallments(loanNumber, company) {
  try {
    const pendingInstallments = await DatabaseService.getPendingInstallments(loanNumber, company);
    const paymentsMap = await DatabaseService.getPaymentsByQuota(loanNumber);
    
    return pendingInstallments.map(row => {
      const quotaNumber = row.quota_number;
      const payments = paymentsMap.get(quotaNumber) || [];
      
      return {
        period: quotaNumber,
        paid: row.Paid,
        capital: parseFloat(row.capital),
        interest: parseFloat(row.interest),
        totalQuota: parseFloat(row.total_quota),
        capitalBalance: parseFloat(row.capital_balance),
        rate: parseFloat(row.rate),
        TEA: parseFloat(row.TEA),
        days: parseInt(row.days),
        dueDate: row.fecha_vencimiento,
        company: row.company,
        payments: payments
      };
    });
  } catch (error) {
    console.error('Error obteniendo cuotas pendientes:', error.message);
    throw error;
  }
}

/**
 * Marcar cuotas como pagadas usando procedimiento almacenado
 * @param {string} loanNumber - Número del préstamo
 * @param {Array} periods - Array de números de cuota a marcar como pagadas
 * @returns {Promise<Object>} Resultado de la operación
 */
async function markInstallmentsAsPaid(loanNumber, periods) {
  try {
    const updatedCount = await DatabaseService.markInstallmentsAsPaid(loanNumber, periods);
    
    return {
      success: true,
      message: `${updatedCount} cuotas marcadas como pagadas`,
      updatedCount
    };
  } catch (error) {
    console.error('Error marcando cuotas como pagadas:', error.message);
    throw error;
  }
}

/**
 * Crear tabla de amortizaciones si no existe
 * @returns {Promise<void>}
 */
async function createAmortizationTable() {
  try {
    const tableExists = await DatabaseService.tableExists('Maestro_Amortizaciones');
    
    if (!tableExists) {
      const createTableQuery = `
        CREATE TABLE IF NOT EXISTS "Maestro_Amortizaciones" (
          "ID" integer NOT NULL GENERATED ALWAYS AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 2147483647 CACHE 1 ),
          prestamo_number character varying(30) COLLATE pg_catalog."default" NOT NULL,
          quota_number integer,
          fecha_vencimiento date,
          days integer,
          capital numeric(18,4),
          interest numeric(18,4),
          total_quota numeric(18,4),
          capital_balance numeric(18,4),
          rate numeric(18,4),
          "TEA" numeric(18,4),
          valid boolean,
          "Paid" boolean,
          company text,
          CONSTRAINT "Maestro_Amortizaciones_pkey" PRIMARY KEY ("ID")
        );
      `;
      
      await DatabaseService.executeQuery(createTableQuery);
      console.log('Tabla Maestro_Amortizaciones creada exitosamente');
    } else {
      console.log('Tabla Maestro_Amortizaciones ya existe');
    }
  } catch (error) {
    console.error('Error creando tabla de amortizaciones:', error.message);
    throw error;
  }
}

module.exports = {
  calculateAmortization,
  saveAmortizationToDatabase,
  getAmortizationFromDatabase,
  getPaidInstallments,
  getPendingInstallments,
  markInstallmentsAsPaid,
  createAmortizationTable
};
