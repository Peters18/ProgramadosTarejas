const { processLoans } = require('../sap/sapLoansService');

/**
 * Ejecutar job manual de préstamos (UPDATE/INSERT - igual que automático)
 */
async function executeManualLoans() {
  try {
    console.log('=== EJECUTANDO JOB MANUAL DE PRÉSTAMOS ===');
    console.log('Fecha y hora:', new Date().toLocaleString('es-ES', { timeZone: 'America/Tegucigalpa' }));
    
    const result = await processLoans(true); // true = manual (UPDATE/INSERT)
    
    console.log('=== RESULTADO DEL JOB MANUAL ===');
    console.log('Estado:', result.success ? 'EXITOSO' : 'FALLIDO');
    console.log('Préstamos procesados:', result.processed || 0);
    if (result.updated) {
      console.log('Préstamos actualizados:', result.updated);
    }
    if (result.inserted) {
      console.log('Préstamos insertados:', result.inserted);
    }
    if (result.message) {
      console.log('Mensaje:', result.message);
    }
    
    return result;
    
  } catch (error) {
    console.error('=== ERROR EN JOB MANUAL DE PRÉSTAMOS ===');
    console.error('Error:', error.message);
    throw error;
  }
}

/**
 * Ejecutar job automático de préstamos (UPDATE)
 */
async function executeAutomaticLoans() {
  try {
    console.log('=== EJECUTANDO JOB AUTOMÁTICO DE PRÉSTAMOS ===');
    console.log('Fecha y hora:', new Date().toLocaleString('es-ES', { timeZone: 'America/Tegucigalpa' }));
    
    const result = await processLoans(false); // false = automático (UPDATE)
    
    console.log('=== RESULTADO DEL JOB AUTOMÁTICO ===');
    console.log('Estado:', result.success ? 'EXITOSO' : 'FALLIDO');
    console.log('Préstamos procesados:', result.processed || 0);
    if (result.updated) {
      console.log('Préstamos actualizados:', result.updated);
    }
    if (result.inserted) {
      console.log('Préstamos insertados:', result.inserted);
    }
    if (result.message) {
      console.log('Mensaje:', result.message);
    }
    
    return result;
    
  } catch (error) {
    console.error('=== ERROR EN JOB AUTOMÁTICO DE PRÉSTAMOS ===');
    console.error('Error:', error.message);
    throw error;
  }
}

module.exports = {
  executeManualLoans,
  executeAutomaticLoans
};
