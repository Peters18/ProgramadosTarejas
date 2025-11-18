const { processTrackingForAllOrders, processTrackingForOrder, processTrackingForLimitedOrders } = require('../external/searatesServiceRefactored');

/**
 * Ejecutar job manual de tracking de contenedores
 */
async function executeManualTracking() {
  try {
    console.log('Ejecutando job manual de tracking de contenedores...');
    
    const result = await processTrackingForAllOrders();
    
    console.log(`Job manual de tracking completado: ${result.processed} procesados, ${result.success} exitosos, ${result.failed} fallidos`);
    
    return {
      success: true,
      message: 'Job manual de tracking ejecutado exitosamente',
      result,
      timestamp: new Date().toISOString()
    };
  } catch (error) {
    console.error('Error ejecutando job manual de tracking:', error.message);
    throw error;
  }
}

/**
 * Ejecutar job automático de tracking de contenedores
 */
async function executeAutomaticTracking() {
  try {
    console.log('Ejecutando job automático de tracking de contenedores...');
    
    const result = await processTrackingForAllOrders();
    
    console.log(`Job automático de tracking completado: ${result.processed} procesados, ${result.success} exitosos, ${result.failed} fallidos`);
    
    return {
      success: true,
      message: 'Job automático de tracking ejecutado exitosamente',
      result,
      timestamp: new Date().toISOString()
    };
  } catch (error) {
    console.error('Error ejecutando job automático de tracking:', error.message);
    throw error;
  }
}

/**
 * Ejecutar tracking para una orden específica
 */
async function executeTrackingForOrder(ordernumber) {
  try {
    console.log(`Ejecutando tracking para orden específica: ${ordernumber}`);
    
    const result = await processTrackingForOrder(ordernumber);
    
    if (result.success) {
      console.log(`Tracking completado para orden ${ordernumber}`);
      return {
        success: true,
        message: result.message,
        ordernumber: ordernumber,
        timestamp: new Date().toISOString()
      };
    } else {
      console.log(`Error en tracking para orden ${ordernumber}: ${result.message}`);
      return {
        success: false,
        message: result.message,
        ordernumber: ordernumber
      };
    }
  } catch (error) {
    console.error(`Error procesando tracking para orden ${ordernumber}:`, error.message);
    throw error;
  }
}

/**
 * Ejecutar tracking limitado para pruebas
 */
async function executeLimitedTracking(limit = 3) {
  try {
    console.log(`Ejecutando job de tracking limitado (${limit} BLs)...`);
    
    const result = await processTrackingForLimitedOrders(limit);
    
    console.log(`Job de tracking limitado completado: ${result.processed} procesados, ${result.success} exitosos, ${result.failed} fallidos`);
    
    return {
      success: true,
      message: `Job de tracking limitado ejecutado (${limit} BLs)`,
      result,
      timestamp: new Date().toISOString()
    };
  } catch (error) {
    console.error('Error ejecutando job de tracking limitado:', error.message);
    throw error;
  }
}

module.exports = {
  executeManualTracking,
  executeAutomaticTracking,
  executeTrackingForOrder,
  executeLimitedTracking
};
