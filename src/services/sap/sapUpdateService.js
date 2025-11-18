const { processSAPUpdateForAllOrders, processSAPUpdateForOrder } = require('./sapByDesignService');

/**
 * Ejecutar job manual de actualización en SAP ByDesign
 */
async function executeManualSAPUpdate() {
  try {
    console.log('Ejecutando job manual de actualización en SAP ByDesign...');
    
    const result = await processSAPUpdateForAllOrders();
    
    console.log(`Job manual de SAP ByDesign completado: ${result.processed} procesados, ${result.success} exitosos, ${result.failed} fallidos`);
    
    return {
      success: true,
      message: 'Actualización en SAP ByDesign ejecutada',
      result,
      timestamp: new Date().toISOString()
    };
  } catch (error) {
    console.error('Error ejecutando job manual de SAP ByDesign:', error.message);
    throw error;
  }
}

/**
 * Ejecutar job automático de actualización en SAP ByDesign
 */
async function executeAutomaticSAPUpdate() {
  try {
    console.log('Ejecutando job automático de actualización en SAP ByDesign...');
    
    const result = await processSAPUpdateForAllOrders();
    
    console.log(`Job automático de SAP ByDesign completado: ${result.processed} procesados, ${result.success} exitosos, ${result.failed} fallidos`);
    
    return {
      success: true,
      message: 'Actualización automática en SAP ByDesign ejecutada',
      result,
      timestamp: new Date().toISOString()
    };
  } catch (error) {
    console.error('Error ejecutando job automático de SAP ByDesign:', error.message);
    throw error;
  }
}

/**
 * Ejecutar actualización en SAP ByDesign para un pedido específico
 */
async function executeSAPUpdateForOrder(ordernumber) {
  try {
    console.log(`Ejecutando actualización en SAP ByDesign para pedido: ${ordernumber}`);
    
    const result = await processSAPUpdateForOrder(ordernumber);
    
    if (result.success) {
      console.log(`Actualización completada para pedido ${ordernumber}`);
      return {
        success: true,
        message: result.message,
        ordernumber: ordernumber,
        timestamp: new Date().toISOString()
      };
    } else {
      console.log(`Error en actualización para pedido ${ordernumber}: ${result.message}`);
      return {
        success: false,
        message: result.message,
        ordernumber: ordernumber
      };
    }
  } catch (error) {
    console.error(`Error actualizando pedido ${ordernumber} en SAP ByDesign:`, error.message);
    throw error;
  }
}

module.exports = {
  executeManualSAPUpdate,
  executeAutomaticSAPUpdate,
  executeSAPUpdateForOrder
};
