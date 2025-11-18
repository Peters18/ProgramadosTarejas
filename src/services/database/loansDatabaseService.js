const { fetchOData } = require('../sap/sapPurchaseOrdersService');
const DatabaseService = require('../databaseService');

/**
 * Servicio para manejo de préstamos (Refactorizado)
 * Usa procedimientos almacenados en lugar de queries directos
 */

/**
 * Convertir fecha de SAP a formato PostgreSQL
 */
function convertSAPDate(sapDate) {
  if (!sapDate) return null;
  
  // Formato /Date(timestamp)/
  if (sapDate.startsWith('/Date(') && sapDate.endsWith(')/')) {
    const timestamp = parseInt(sapDate.match(/\/Date\((\d+)\)\//)[1]);
    return new Date(timestamp).toISOString().split('T')[0];
  }
  
  // Formato DD.MM.YYYY HH:mm:ss UTC-X
  if (sapDate.includes('.')) {
    const [datePart, timePart] = sapDate.split(' ');
    const [day, month, year] = datePart.split('.');
    return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  }
  
  return null;
}

/**
 * Generar filtro para OData de préstamos
 */
function generateFilter() {
  const now = new Date();
  const today = now.toLocaleDateString('en-CA', { timeZone: 'America/Tegucigalpa' });
  
  return `(CLAST_CHANGE_DATE_TIME ge '${today}T00:00:00') and (Cs1ANsE53483ACF9DF999 eq '102')`;
}

/**
 * Consumir OData para obtener préstamos
 */
async function fetchLoans() {
  try {
    console.log('[INFO] Iniciando consumo de préstamos desde SAP ByDesign...');
    
    const params = {
      select: 'CSELLER,TSELLER,CBUYER,CINVOICE_UUID,CREF_CIV,Cs1ANsE53483ACF9DF999,Ts1ANsE53483ACF9DF999,CLAST_CHANGE_DATE_TIME,CCREATION_DATE,CINVOICE_DATE,Cs1ANsFB2AB090CED0608,Ts1ANsFB2AB090CED0608,CINVOICING_PERIOD_START_DATE,CINVOICING_PERIOD_END_DATE,KCGROSS_AMOUNT,KCNET_AMOUNT',
      filter: generateFilter(),
      top: 999999
    };
    
    const data = await fetchOData(params);
    console.log(`[INFO] Datos obtenidos correctamente. Total de registros: ${data.length}`);
    
    return data;
  } catch (error) {
    console.error('[ERROR] Error consumiendo préstamos:', error.message);
    throw error;
  }
}

/**
 * Guardar préstamos usando procedimientos almacenados (Job Manual)
 */
async function saveLoansManual(loans) {
  try {
    console.log('[INFO] Guardando préstamos (modo manual)...');
    
    // El job manual simplemente ejecuta el automático
    return await saveLoansAutomatic(loans);
  } catch (error) {
    console.error('[ERROR] Error guardando préstamos manual:', error.message);
    throw error;
  }
}

/**
 * Guardar préstamos usando procedimientos almacenados (Job Automático)
 */
async function saveLoansAutomatic(loans) {
  try {
    console.log('[INFO] Guardando préstamos (modo automático)...');
    
    if (!loans || loans.length === 0) {
      console.log('[INFO] No hay préstamos para procesar');
      return { updated: 0, inserted: 0 };
    }
    
    let updatedCount = 0;
    let insertedCount = 0;
    
    for (const loan of loans) {
      try {
        const loanData = {
          company: loan.CBUYER || '',
          prestamo_id: loan.CREF_CIV || '',
          factura_id: loan.CINVOICE_UUID || '',
          c_proveedor: loan.CSELLER || '',
          n_proveedor: loan.TSELLER || '',
          f_creacion: convertSAPDate(loan.CCREATION_DATE),
          f_invoice: convertSAPDate(loan.CINVOICE_DATE),
          f_modificacion: convertSAPDate(loan.CLAST_CHANGE_DATE_TIME),
          f_inicial: convertSAPDate(loan.CINVOICING_PERIOD_START_DATE),
          f_final: convertSAPDate(loan.CINVOICING_PERIOD_END_DATE),
          category_id: parseInt(loan.Cs1ANsE53483ACF9DF999) || 0,
          category_text: loan.Ts1ANsE53483ACF9DF999 || '',
          prestamo_type_id: parseInt(loan.Cs1ANsFB2AB090CED0608) || 0,
          prestamo_type_text: loan.Ts1ANsFB2AB090CED0608 || '',
          monto_neto: parseFloat(loan.KCNET_AMOUNT) || 0,
          monto_bruto: parseFloat(loan.KCGROSS_AMOUNT) || 0
        };
        
        // Verificar si el préstamo existe
        const exists = await DatabaseService.checkLoanExists(loanData.prestamo_id);
        
        if (exists) {
          // Actualizar préstamo existente
          const updated = await DatabaseService.updateLoan(loanData);
          if (updated > 0) {
            updatedCount++;
          }
        } else {
          // Insertar nuevo préstamo
          const inserted = await DatabaseService.insertLoan(loanData);
          if (inserted > 0) {
            insertedCount++;
          }
        }
        
      } catch (error) {
        console.error(`[ERROR] Error procesando préstamo ${loan.CREF_CIV}:`, error.message);
        // Continuar con el siguiente préstamo
      }
    }
    
    console.log(`[INFO] Préstamos procesados: ${updatedCount} actualizados, ${insertedCount} insertados`);
    return { updated: updatedCount, inserted: insertedCount };
    
  } catch (error) {
    console.error('[ERROR] Error guardando préstamos automático:', error.message);
    throw error;
  }
}

/**
 * Limpiar backups antiguos de préstamos
 */
async function cleanupOldBackups() {
  try {
    console.log('[INFO] Limpiando backups antiguos de préstamos...');
    
    // Usar la función de utilidad para limpiar backups
    const cleanedCount = await DatabaseService.cleanupOldBackups();
    
    if (cleanedCount > 0) {
      console.log(`[INFO] ${cleanedCount} backups antiguos eliminados`);
    } else {
      console.log('[INFO] No hay backups antiguos para limpiar');
    }
    
    return cleanedCount;
  } catch (error) {
    console.error('[ERROR] Error limpiando backups de préstamos:', error.message);
    throw error;
  }
}

/**
 * Procesar préstamos (función principal)
 */
async function processLoans() {
  try {
    console.log('[INFO] Iniciando procesamiento de préstamos...');
    
    // Obtener préstamos desde SAP
    const loans = await fetchLoans();
    
    if (loans.length === 0) {
      console.log('[INFO] No se encontraron préstamos para procesar');
      return { updated: 0, inserted: 0 };
    }
    
    // Guardar préstamos
    const result = await saveLoansAutomatic(loans);
    
    // Limpiar backups antiguos
    await cleanupOldBackups();
    
    console.log(`[INFO] Procesamiento de préstamos completado: ${result.updated} actualizados, ${result.inserted} insertados`);
    return result;
    
  } catch (error) {
    console.error('[ERROR] Error procesando préstamos:', error.message);
    throw error;
  }
}

module.exports = {
  convertSAPDate,
  generateFilter,
  fetchLoans,
  saveLoansManual,
  saveLoansAutomatic,
  cleanupOldBackups,
  processLoans
};
