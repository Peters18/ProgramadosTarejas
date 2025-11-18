const axios = require('axios');
const { pg } = require('../../config');
const { Pool } = require('pg');

const pool = new Pool(pg);

// Configuración de la API de SAP ByDesign
const SAP_BYD_CONFIG = {
  baseUrl: 'http://192.168.10.18:8089',
  endpoint: '/SoapPurchaseOrder'
};

/**
 * Obtener órdenes que necesitan actualización en SAP ByDesign
 * Usando procedimiento almacenado para evitar queries quemados
 */
async function getOrdersForSAPUpdate() {
  try {
    console.log('Consultando órdenes que necesitan actualización en SAP ByDesign...');
    
    // Usar función almacenada (no CALL, sino SELECT)
    const query = `SELECT * FROM get_orders_for_sap_update()`;
    const result = await pool.query(query);
    
    console.log(`Encontradas ${result.rows.length} órdenes para actualizar en SAP`);
    return result.rows;
  } catch (error) {
    console.error('Error obteniendo órdenes para SAP:', error.message);
    throw error;
  }
}

/**
 * Actualizar pedido en SAP ByDesign
 */
async function updatePurchaseOrderInSAP(purchaseOrderId, etaNaviera, location) {
  try {
    console.log(`Actualizando pedido ${purchaseOrderId} en SAP ByDesign...`);
    
    const url = `${SAP_BYD_CONFIG.baseUrl}${SAP_BYD_CONFIG.endpoint}`;
    const params = {
      purchaseOrderId: purchaseOrderId,
      etaNaviera: etaNaviera,
      location: location
    };
    
    console.log(`URL: ${url}`);
    console.log(`Parámetros:`, params);
    
    const response = await axios.post(url, null, { params });
    
    console.log(`Respuesta de SAP ByDesign para pedido ${purchaseOrderId}:`, {
      status: response.status,
      statusText: response.statusText,
      data: response.data
    });
    
    if (response.status === 200) {
      console.log(`Pedido ${purchaseOrderId} actualizado exitosamente en SAP ByDesign`);
      return { success: true, data: response.data };
    } else {
      console.warn(`Error actualizando pedido ${purchaseOrderId} en SAP ByDesign - Status: ${response.status}`);
      return { success: false, error: `HTTP ${response.status}` };
    }
    
  } catch (error) {
    console.error(`Error actualizando pedido ${purchaseOrderId} en SAP ByDesign:`, error.message);
    if (error.response) {
      console.error('Detalles del error:', {
        status: error.response.status,
        statusText: error.response.statusText,
        data: error.response.data
      });
    }
    return { success: false, error: error.message };
  }
}

/**
 * Procesar actualización de todos los pedidos en SAP ByDesign
 */
async function processSAPUpdateForAllOrders() {
  try {
    console.log('Iniciando actualización de pedidos en SAP ByDesign...');
    
    // Obtener órdenes que necesitan actualización
    const orders = await getOrdersForSAPUpdate();
    
    if (orders.length === 0) {
      console.log('No hay órdenes que necesiten actualización en SAP ByDesign');
      return { processed: 0, success: 0, failed: 0 };
    }
    
    console.log(`Procesando actualización para ${orders.length} órdenes en SAP ByDesign`);
    
    let successCount = 0;
    let failedCount = 0;
    
    for (const order of orders) {
      try {
        const { ordernumber, tracking_eta, tracking_location } = order;
        
        console.log(`\n--- Actualizando orden ${ordernumber} en SAP ByDesign ---`);
        console.log(`ETA: ${tracking_eta}, Location: ${tracking_location}`);
        
        // Actualizar en SAP ByDesign
        const result = await updatePurchaseOrderInSAP(ordernumber, tracking_eta, tracking_location);
        
        if (result.success) {
          successCount++;
          console.log(`Pedido ${ordernumber} actualizado exitosamente en SAP ByDesign`);
        } else {
          failedCount++;
          console.log(`Error actualizando pedido ${ordernumber} en SAP ByDesign: ${result.error}`);
        }
        
        // Pausa entre requests para no sobrecargar la API
        await new Promise(resolve => setTimeout(resolve, 1000));
        
      } catch (error) {
        console.error(`Error procesando pedido ${order.ordernumber}:`, error.message);
        failedCount++;
      }
    }
    
    console.log(`\nActualización en SAP ByDesign completada: ${successCount} exitosos, ${failedCount} fallidos`);
    return { processed: orders.length, success: successCount, failed: failedCount };
    
  } catch (error) {
    console.error('Error procesando actualización en SAP ByDesign:', error.message);
    throw error;
  }
}

/**
 * Procesar actualización de un pedido específico en SAP ByDesign
 */
async function processSAPUpdateForOrder(ordernumber) {
  try {
    console.log(`Actualizando pedido específico en SAP ByDesign: ${ordernumber}`);
    
    // Obtener información del pedido
    const query = `
      SELECT 
        ordernumber,
        tracking_eta,
        tracking_location
      FROM "SAP_Maestro_Purchase_Orders" 
      WHERE ordernumber = $1 
        AND tracking_eta IS NOT NULL
        AND tracking_location IS NOT NULL
      LIMIT 1
    `;
    
    const result = await pool.query(query, [ordernumber]);
    
    if (result.rows.length === 0) {
      console.log(`No se encontró pedido válido para actualizar: ${ordernumber}`);
      return { success: false, message: 'Pedido no encontrado o sin datos de tracking' };
    }
    
    const order = result.rows[0];
    const { tracking_eta, tracking_location } = order;
    
    // Actualizar en SAP ByDesign
    const updateResult = await updatePurchaseOrderInSAP(ordernumber, tracking_eta, tracking_location);
    
    if (updateResult.success) {
      return { success: true, message: 'Pedido actualizado exitosamente en SAP ByDesign' };
    } else {
      return { success: false, message: `Error actualizando en SAP ByDesign: ${updateResult.error}` };
    }
    
  } catch (error) {
    console.error(`Error actualizando pedido ${ordernumber} en SAP ByDesign:`, error.message);
    return { success: false, message: error.message };
  }
}

/**
 * Crear procedimiento almacenado para obtener órdenes que necesitan actualización en SAP
 */
async function createSAPUpdateProcedures() {
  try {

    const procedureQuery = `
      CREATE OR REPLACE FUNCTION get_orders_for_sap_update()
      RETURNS TABLE (
        ordernumber VARCHAR,
        tracking_eta TIMESTAMP,
        tracking_location VARCHAR
      ) AS $$
      BEGIN
        RETURN QUERY
        SELECT 
          T0.ordernumber::VARCHAR,
          T0.tracking_eta::TIMESTAMP,
          T0.tracking_location::VARCHAR
        FROM "SAP_Maestro_Purchase_Orders" AS T0
        WHERE CAST(T0."UpdateDateSearates" AS DATE) = CURRENT_DATE
        GROUP BY T0.ordernumber, T0.tracking_eta, T0.tracking_location
        ORDER BY T0.ordernumber DESC;
      END;
      $$ LANGUAGE plpgsql;
    `;
    
    await pool.query(procedureQuery);
    console.log('Procedimientos almacenados para SAP ByDesign creados exitosamente');
    
    // Verificar que el procedimiento se creó correctamente
    console.log('Verificando que el procedimiento existe...');
    const checkQuery = `
      SELECT routine_name 
      FROM information_schema.routines 
      WHERE routine_name = 'get_orders_for_sap_update' 
      AND routine_schema = 'public'
    `;
    const checkResult = await pool.query(checkQuery);
    
    if (checkResult.rows.length > 0) {
      console.log('Procedimiento get_orders_for_sap_update verificado exitosamente');
    } else {
      console.log('El procedimiento no se creó correctamente');
    }
    
  } catch (error) {
    console.error(' Error creando procedimientos para SAP ByDesign:', error.message);
    console.error(' Detalles del error:', error);
    throw error;
  }
}

module.exports = {
  getOrdersForSAPUpdate,
  updatePurchaseOrderInSAP,
  processSAPUpdateForAllOrders,
  processSAPUpdateForOrder,
  createSAPUpdateProcedures
};
