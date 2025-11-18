const { fetchSAPData } = require('../sap/sapPurchaseOrdersService');
const { saveSAPDataManual, saveSAPDataAutomatic, truncateTable, restoreTrackingData } = require('../database/purchaseOrdersDatabaseService');

/**
 * Ejecutar job manual de órdenes de compra (TRUNCATE + INSERT)
 */
async function executeManualPurchaseOrders() {
  try {
    console.log('Ejecutando job manual de órdenes de compra...');
    
    const sapData = await fetchSAPData('purchase_orders', 'manual');
    
    if (sapData?.d?.results?.length > 0) {
      console.log(`Procesando ${sapData.d.results.length} órdenes de compra`);
      
      // Job Manual: TRUNCATE + INSERT + Restaurar Tracking
      console.log('Ejecutando TRUNCATE inteligente para job manual...');
      await truncateTable('purchase_orders');
      
      for (const item of sapData.d.results) {
        await saveSAPDataManual('purchase_orders', item);
      }
      
      // Restaurar datos de tracking desde el backup
      console.log('Restaurando datos de tracking...');
      await restoreTrackingData();
      
      console.log(`Job manual completado: ${sapData.d.results.length} registros procesados (TRUNCATE + INSERT + Restauración)`);
      
      return { 
        processed: sapData.d.results.length,
        success: true,
        message: 'Órdenes de compra procesadas exitosamente (TRUNCATE + INSERT)'
      };
    } else {
      console.log('No se encontraron órdenes de compra para procesar');
      return { 
        processed: 0, 
        success: true,
        message: 'No hay órdenes para procesar' 
      };
    }
  } catch (error) {
    console.error('Error ejecutando job manual de órdenes:', error.message);
    throw error;
  }
}

/**
 * Ejecutar job automático de órdenes de compra (UPDATE/INSERT)
 */
async function executeAutomaticPurchaseOrders() {
  try {
    console.log('Ejecutando job automático de órdenes de compra...');
    
    const sapData = await fetchSAPData('purchase_orders', 'automatic');
    
    if (sapData?.d?.results?.length > 0) {
      console.log(`Procesando ${sapData.d.results.length} órdenes de compra`);
      
      // Job Automático: UPDATE/INSERT
      for (const item of sapData.d.results) {
        await saveSAPDataAutomatic('purchase_orders', item);
      }
      
      console.log(`Job automático completado: ${sapData.d.results.length} registros procesados (UPDATE/INSERT)`);
      
      return { 
        processed: sapData.d.results.length,
        success: true,
        message: 'Órdenes de compra procesadas exitosamente (UPDATE/INSERT)'
      };
    } else {
      console.log('No se encontraron órdenes de compra para procesar');
      return { 
        processed: 0, 
        success: true,
        message: 'No hay órdenes para procesar' 
      };
    }
  } catch (error) {
    console.error('Error ejecutando job automático de órdenes:', error.message);
    throw error;
  }
}

module.exports = {
  executeManualPurchaseOrders,
  executeAutomaticPurchaseOrders
};
