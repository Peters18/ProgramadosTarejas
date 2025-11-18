const axios = require('axios');
const { searates, pg } = require('../../config');
const { Pool } = require('pg');

const pool = new Pool(pg);

/**
 * Obtener datos de órdenes que necesitan tracking
 */
async function getOrdersForTracking() {
  try {
    console.log('Consultando órdenes que necesitan tracking...');
    
    const query = `
      SELECT 
        T1.ordernumber,
        T1.masterblnumber,
        T1."shippingcode",
        T1."JsonResponse",
        T1."SearatesStatus",
        T1.tracking_location,
        T1.tracking_eta
      FROM "SAP_Maestro_Purchase_Orders" AS T1  
      WHERE T1.balance > 0 
        AND T1.shippingcode IS NOT NULL 
        AND (T1."SearatesStatus" <> 'DELIVERED' OR T1."SearatesStatus" IS NULL)
      GROUP BY T1.ordernumber, T1.masterblnumber, T1."shippingcode", T1."SearatesStatus", T1.tracking_location, T1.tracking_eta
      ORDER BY T1.ordernumber DESC
    `;
    
    const result = await pool.query(query);
    console.log(`Encontradas ${result.rows.length} órdenes para tracking`);
    
    return result.rows;
  } catch (error) {
    console.error('Error obteniendo órdenes para tracking:', error.message);
    throw error;
  }
}

/**
 * Consumir API de Searates para obtener información de tracking
 */
async function fetchTrackingInfo(blnumber, shippingcode) {
  try {
    console.log(`Consultando tracking para BL: ${blnumber}, Shipping Code: ${shippingcode}`);
    
    const url = `${searates.baseUrl}`;
    const params = {
      api_key: searates.apiKey,
      number: blnumber,
      sealine: shippingcode
    };
    
    console.log(`URL de tracking: ${url}`);
    console.log(`Parámetros: number=${blnumber}, sealine=${shippingcode}`);
    
    const response = await axios.get(url, { params });
    
    console.log(`Respuesta de API para BL ${blnumber}:`, {
      status: response.status,
      dataStatus: response.data?.status,
      hasData: !!response.data
    });
    
    if (response.data && response.data.status === 'success') {
      console.log(`Tracking obtenido exitosamente para BL: ${blnumber}`);
      return response.data;
    } else {
      console.warn(`No se pudo obtener tracking para BL: ${blnumber} - Status: ${response.data?.status || 'sin datos'}`);
      return null;
    }
    
  } catch (error) {
    console.error(`Error obteniendo tracking para BL ${blnumber}:`, error.message);
    if (error.response) {
      console.error('Detalles del error:', {
        status: error.response.status,
        statusText: error.response.statusText,
        data: error.response.data
      });
    }
    return null;
  }
}

/**
 * Extraer ubicación actual del contenedor basado en el nodo containers -> events
 */
function extractCurrentLocation(trackingData) {
  try {
    if (!trackingData?.data?.containers || !trackingData?.data?.locations) {
      console.log('No hay datos de containers o locations disponibles');
      return { location: 'UNKNOWN', eta: null };
    }

    const containers = trackingData.data.containers;
    const locations = trackingData.data.locations || [];
    const route = trackingData.data.route; // Mantener para ETA

    // Tomar el primer contenedor siempre
    if (containers.length === 0) {
      console.log('No hay contenedores disponibles');
      return { location: 'UNKNOWN', eta: null };
    }

    const firstContainer = containers[0];
    const events = firstContainer.events || [];

    console.log(`Procesando contenedor: ${firstContainer.number} con ${events.length} eventos`);

    // Determinar la ubicación actual basada en eventos con actual: true
    let currentLocationId = null;

    // Buscar eventos de abajo hacia arriba (más recientes primero)
    for (let i = events.length - 1; i >= 0; i--) {
      const event = events[i];
      if (event.actual === true && event.location) {
        currentLocationId = event.location;
        console.log(`Evento actual encontrado: ${event.description} en ubicación ${event.location}`);
        break;
      }
    }

    // Si no hay evento con actual: true, usar el último evento con fecha
    if (currentLocationId === null && events.length > 0) {
      const lastEvent = events[events.length - 1];
      if (lastEvent.location) {
        currentLocationId = lastEvent.location;
        console.log(`Usando último evento: ${lastEvent.description} en ubicación ${lastEvent.location}`);
      }
    }

    // Buscar la ubicación real en el array locations
    let currentLocation = 'UNKNOWN';
    if (currentLocationId !== null) {
      const locationObj = locations.find(loc => loc.id === currentLocationId);
      if (locationObj) {
        // Concatenar name, state y country
        const name = locationObj.name || '';
        const state = locationObj.state || '';
        const country = locationObj.country || '';
        
        // Construir ubicación con los campos disponibles
        const locationParts = [name, state, country].filter(part => part.trim() !== '');
        currentLocation = locationParts.join('/');
      }
    }

    // Para el ETA, SIEMPRE usar pod.date (puerto de descarga) como solicitas
    let eta = null;
    if (route?.pod?.date) {
      eta = route.pod.date;
    }

    console.log(`Ubicación actual extraída: ${currentLocation}, ETA (pod): ${eta}`);
    return { location: currentLocation, eta };

  } catch (error) {
    console.error('Error extrayendo ubicación actual:', error.message);
    return { location: 'UNKNOWN', eta: null };
  }
}

/**
 * Determinar el estado de tracking basado en la ubicación actual
 */
function determineTrackingStatus(currentLocation, trackingData) {
  try {
    if (!trackingData?.data?.metadata?.status) {
      return 'UNKNOWN';
    }
    
    const apiStatus = trackingData.data.metadata.status;
    
    // Mapear estados de la API a nuestros estados
    switch (apiStatus) {
      case 'PLANNED':
        return 'PLANNED';
      case 'IN_TRANSIT':
        return 'IN_TRANSIT';
      case 'DELIVERED':
        return 'DELIVERED';
      default:
        return 'UNKNOWN';
    }
    
  } catch (error) {
    console.error('Error determinando estado de tracking:', error.message);
    return 'UNKNOWN';
  }
}

/**
 * Validar si el tracking debe ser actualizado
 */
function shouldUpdateTracking(trackingData, currentDBSearatesStatus, currentDBLocation, currentDBEta) {
  try {
    if (!trackingData) {
      console.log('Respuesta de API inválida o vacía');
      return { shouldUpdate: false, isError: true };
    }

    // Si la respuesta no es exitosa, solo guardar el JSON pero no actualizar tracking
    if (!trackingData.status || trackingData.status !== 'success') {
      console.log(`Respuesta de API no exitosa: ${trackingData.status || 'sin status'}`);
      return { shouldUpdate: false, isError: true };
    }

    // Extraer información actual de la API
    const { location: currentLocation, eta: currentEta } = extractCurrentLocation(trackingData);
    const newStatus = determineTrackingStatus(currentLocation, trackingData);
    
    console.log(`Datos de API: Status=${newStatus}, Location=${currentLocation}, ETA=${currentEta}`);
    console.log(`Datos en DB: SearatesStatus=${currentDBSearatesStatus}, Location=${currentDBLocation}, ETA=${currentDBEta}`);
    
    // Actualizar si:
    // 1. El estado cambió
    // 2. La ubicación cambió
    // 3. El ETA cambió
    // 4. No hay estado en DB (primera vez)
    const statusChanged = currentDBSearatesStatus !== newStatus;
    const locationChanged = currentDBLocation !== currentLocation;
    const etaChanged = currentDBEta !== currentEta;
    const isFirstTime = !currentDBSearatesStatus;
    
    if (statusChanged || locationChanged || etaChanged || isFirstTime) {
      console.log(`Actualización necesaria: statusChanged=${statusChanged}, locationChanged=${locationChanged}, etaChanged=${etaChanged}, isFirstTime=${isFirstTime}`);
      return { shouldUpdate: true, isError: false };
    }
    
    console.log('No se requiere actualización - datos sin cambios');
    return { shouldUpdate: false, isError: false };
    
  } catch (error) {
    console.error('Error validando condiciones de tracking:', error.message);
    return { shouldUpdate: false, isError: true };
  }
}

/**
 * Actualizar tabla con información de tracking (respuesta exitosa)
 */
async function updateTrackingInfo(ordernumber, trackingData) {
  try {
    console.log(`Actualizando tracking para orden: ${ordernumber}`);
    
    // Extraer información del tracking
    const { location: currentLocation, eta: currentEta } = extractCurrentLocation(trackingData);
    const newStatus = determineTrackingStatus(currentLocation, trackingData);
    
    const query = `
      UPDATE "SAP_Maestro_Purchase_Orders" 
      SET 
        "SearatesStatus" = $1,
        "tracking_location" = $2,
        "tracking_eta" = $3,
        "JsonResponse" = $4,
        "UpdateDateSearates" = NOW()
      WHERE ordernumber = $5
    `;
    
    // Preservar el orden original del JSON como viene de la API
    // Crear un objeto con el orden exacto de las propiedades
    const orderedResponse = {
      status: trackingData.status,
      message: trackingData.message,
      data: trackingData.data
    };
    const jsonResponse = JSON.stringify(orderedResponse);
    const params = [newStatus, currentLocation, currentEta, jsonResponse, ordernumber];
    
    console.log(`Actualizando con: status=${newStatus}, location=${currentLocation}, eta=${currentEta}`);
    console.log(`JSON preservado con orden original, tamaño: ${jsonResponse.length} caracteres`);
    
    await pool.query(query, params);
    console.log(`Tracking actualizado exitosamente para orden: ${ordernumber}`);
    
  } catch (error) {
    console.error(`Error actualizando tracking para orden ${ordernumber}:`, error.message);
    throw error;
  }
}

/**
 * Guardar solo el JSON de respuesta (para errores o respuestas no exitosas)
 */
async function saveJsonResponseOnly(ordernumber, trackingData) {
  try {
    console.log(`Guardando solo JSON de respuesta para orden: ${ordernumber}`);
    
    const query = `
      UPDATE "SAP_Maestro_Purchase_Orders" 
      SET 
        "JsonResponse" = $1,
        "UpdateDateSearates" = NOW()
      WHERE ordernumber = $2
    `;
    
    // Preservar el orden original del JSON como viene de la API
    const orderedResponse = {
      status: trackingData.status,
      message: trackingData.message,
      data: trackingData.data
    };
    const jsonResponse = JSON.stringify(orderedResponse);
    const params = [jsonResponse, ordernumber];
    
    console.log(`Guardando JSON de respuesta (error/no exitosa), tamaño: ${jsonResponse.length} caracteres`);
    
    await pool.query(query, params);
    console.log(`JSON de respuesta guardado para orden: ${ordernumber}`);
    
  } catch (error) {
    console.error(`Error guardando JSON de respuesta para orden ${ordernumber}:`, error.message);
    throw error;
  }
}

/**
 * Procesar tracking para todas las órdenes pendientes
 */
async function processTrackingForAllOrders() {
  try {
    console.log('Iniciando procesamiento de tracking para todas las órdenes...');
    
    // Obtener órdenes que necesitan tracking
    const orders = await getOrdersForTracking();
    
    if (orders.length === 0) {
      console.log('No hay órdenes que necesiten tracking');
      return { processed: 0, success: 0, failed: 0 };
    }
    
    console.log(`Procesando tracking para ${orders.length} órdenes`);
    
    let successCount = 0;
    let failedCount = 0;
    
    for (const order of orders) {
      try {
        const { masterblnumber, shippingcode, ordernumber, SearatesStatus, tracking_location, tracking_eta } = order;
        
        // Obtener información de tracking
        const trackingData = await fetchTrackingInfo(masterblnumber, shippingcode);
        
        if (trackingData) {
          // Validar si se debe actualizar
          const updateResult = shouldUpdateTracking(trackingData, SearatesStatus, tracking_location, tracking_eta);
          
          if (updateResult.shouldUpdate) {
            // Actualizar tabla con la información de tracking completa
            await updateTrackingInfo(ordernumber, trackingData);
            successCount++;
            console.log(`Tracking actualizado para orden ${ordernumber} - BL: ${masterblnumber}`);
          } else if (updateResult.isError) {
            // Guardar solo el JSON de respuesta (error)
            await saveJsonResponseOnly(ordernumber, trackingData);
            failedCount++;
            console.log(`JSON de respuesta guardado para orden ${ordernumber} - BL: ${masterblnumber} (error)`);
          } else {
            // No hay cambios, pero guardar el JSON de respuesta
            await saveJsonResponseOnly(ordernumber, trackingData);
            failedCount++;
            console.log(`Tracking no actualizado para orden ${ordernumber} - BL: ${masterblnumber} (sin cambios, JSON guardado)`);
          }
        } else {
          failedCount++;
        }
        
        // Pausa entre requests para no sobrecargar la API
        await new Promise(resolve => setTimeout(resolve, 1000));
        
      } catch (error) {
        console.error(`Error procesando tracking para orden ${order.ordernumber}:`, error.message);
        failedCount++;
      }
    }
    
    console.log(`Procesamiento completado: ${successCount} exitosos, ${failedCount} fallidos`);
    return { processed: orders.length, success: successCount, failed: failedCount };
    
  } catch (error) {
    console.error('Error procesando tracking:', error.message);
    throw error;
  }
}

/**
 * Procesar tracking para una orden específica
 */
async function processTrackingForOrder(ordernumber) {
  try {
    console.log(`Procesando tracking para orden específica: ${ordernumber}`);
    
    // Obtener información de la orden
    const query = `
      SELECT 
        ordernumber,
        masterblnumber,
        "shippingcode",
        "SearatesStatus",
        tracking_location,
        tracking_eta
      FROM "SAP_Maestro_Purchase_Orders" 
      WHERE ordernumber = $1 
        AND balance > 0 
        AND "shippingcode" IS NOT NULL
        AND masterblnumber IS NOT NULL
      LIMIT 1
    `;
    
    const result = await pool.query(query, [ordernumber]);
    
    if (result.rows.length === 0) {
      console.log(`No se encontró orden válida para tracking: ${ordernumber}`);
      return { success: false, message: 'Orden no encontrada o no válida para tracking' };
    }
    
    const order = result.rows[0];
    const { masterblnumber, shippingcode, SearatesStatus, tracking_location, tracking_eta } = order;
    
    // Obtener información de tracking
    const trackingData = await fetchTrackingInfo(masterblnumber, shippingcode);
    
    if (trackingData) {
      // Validar si se debe actualizar
      const updateResult = shouldUpdateTracking(trackingData, SearatesStatus, tracking_location, tracking_eta);
      
      if (updateResult.shouldUpdate) {
        // Actualizar tabla con la información de tracking completa
        await updateTrackingInfo(ordernumber, trackingData);
        return { success: true, message: 'Tracking actualizado exitosamente' };
      } else if (updateResult.isError) {
        // Guardar solo el JSON de respuesta (error)
        await saveJsonResponseOnly(ordernumber, trackingData);
        return { success: false, message: 'Respuesta de API guardada (error/no exitosa)' };
      } else {
        // No hay cambios, pero guardar el JSON de respuesta
        await saveJsonResponseOnly(ordernumber, trackingData);
        return { success: false, message: 'Tracking obtenido pero no requiere actualización (JSON guardado)' };
      }
    } else {
      return { success: false, message: 'No se pudo obtener información de tracking' };
    }
    
  } catch (error) {
    console.error(`Error procesando tracking para orden ${ordernumber}:`, error.message);
    return { success: false, message: error.message };
  }
}

/**
 * Procesar tracking para un número limitado de órdenes (para pruebas)
 */
async function processTrackingForLimitedOrders(limit = 3) {
  try {
    console.log(`Procesando tracking para ${limit} órdenes (modo prueba)...`);
    
    // Obtener órdenes que necesitan tracking con límite
    const query = `
      SELECT 
        T1.ordernumber,
        T1.masterblnumber,
        T1."shippingcode",
        T1."JsonResponse",
        T1."SearatesStatus",
        T1.tracking_location,
        T1.tracking_eta
      FROM "SAP_Maestro_Purchase_Orders" AS T1  
      WHERE T1.balance > 0 
        AND T1.shippingcode IS NOT NULL 
        AND (T1."SearatesStatus" <> 'DELIVERED' OR T1."SearatesStatus" IS NULL)
      GROUP BY T1.ordernumber, T1.masterblnumber, T1."shippingcode", T1."SearatesStatus", T1.tracking_location, T1.tracking_eta
      ORDER BY T1.ordernumber DESC
      LIMIT $1
    `;
    
    const result = await pool.query(query, [limit]);
    const orders = result.rows;
    
    if (orders.length === 0) {
      console.log('No hay órdenes que necesiten tracking');
      return { processed: 0, success: 0, failed: 0 };
    }
    
    console.log(`Procesando tracking para ${orders.length} órdenes (prueba)`);
    
    let successCount = 0;
    let failedCount = 0;
    
    for (const order of orders) {
      try {
        const { masterblnumber, shippingcode, ordernumber, SearatesStatus, tracking_location, tracking_eta } = order;
        
        console.log(`\n--- Procesando orden ${ordernumber} - BL: ${masterblnumber} ---`);
        
        // Obtener información de tracking
        const trackingData = await fetchTrackingInfo(masterblnumber, shippingcode);
        
        if (trackingData) {
          // Validar si se debe actualizar
          const updateResult = shouldUpdateTracking(trackingData, SearatesStatus, tracking_location, tracking_eta);
          
                     if (updateResult.shouldUpdate) {
             // Actualizar tabla con la información de tracking completa
             await updateTrackingInfo(ordernumber, trackingData);
             successCount++;
             console.log(`[INFO] Tracking actualizado para orden ${ordernumber} - BL: ${masterblnumber}`);
           } else if (updateResult.isError) {
             // Guardar solo el JSON de respuesta (error)
             await saveJsonResponseOnly(ordernumber, trackingData);
             failedCount++;
             console.log(`[WARN] JSON de respuesta guardado para orden ${ordernumber} - BL: ${masterblnumber} (error)`);
           } else {
             // No hay cambios, pero guardar el JSON de respuesta
             await saveJsonResponseOnly(ordernumber, trackingData);
             failedCount++;
             console.log(`[INFO] Tracking no actualizado para orden ${ordernumber} - BL: ${masterblnumber} (sin cambios, JSON guardado)`);
           }
         } else {
           console.log(`[ERROR] No se pudo obtener tracking para orden ${ordernumber} - BL: ${masterblnumber}`);
           failedCount++;
         }
        
        // Pausa entre requests para no sobrecargar la API
        await new Promise(resolve => setTimeout(resolve, 2000));
        
             } catch (error) {
         console.error(`[ERROR] Error procesando tracking para orden ${order.ordernumber}:`, error.message);
         failedCount++;
       }
     }
     
     console.log(`[INFO] Procesamiento completado: ${successCount} exitosos, ${failedCount} fallidos`);
    return { processed: orders.length, success: successCount, failed: failedCount };
    
  } catch (error) {
    console.error('Error procesando tracking limitado:', error.message);
    throw error;
  }
}

module.exports = {
  getOrdersForTracking,
  fetchTrackingInfo,
  updateTrackingInfo,
  saveJsonResponseOnly,
  shouldUpdateTracking,
  processTrackingForAllOrders,
  processTrackingForOrder,
  processTrackingForLimitedOrders,
  extractCurrentLocation,
  determineTrackingStatus
}; 