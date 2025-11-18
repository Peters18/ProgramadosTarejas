const axios = require('axios');
const { searates } = require('../../config');
const DatabaseService = require('../databaseService');

/**
 * Servicio para integración con Searates API (Refactorizado)
 * Usa procedimientos almacenados en lugar de queries directos
 */

/**
 * Ordenar recursivamente las claves de un objeto JSON
 * Esto garantiza que el JSON se guarde siempre en el mismo orden en PostgreSQL
 * En el nivel raíz, preserva el orden: status -> message -> data
 */
function sortJsonKeys(obj, isRoot = false) {
  if (obj === null || obj === undefined) {
    return obj;
  }
  
  // Si es un array, ordenar recursivamente cada elemento
  if (Array.isArray(obj)) {
    return obj.map(item => sortJsonKeys(item, false));
  }
  
  // Si no es un objeto, devolverlo tal cual
  if (typeof obj !== 'object') {
    return obj;
  }
  
  // Si es el nivel raíz y tiene status/message/data, usar ese orden
  if (isRoot && obj.status && obj.message && obj.data) {
    return {
      status: obj.status,
      message: obj.message,
      data: sortJsonKeys(obj.data, false)
    };
  }
  
  // Ordenar las claves del objeto alfabéticamente
  const sortedKeys = Object.keys(obj).sort();
  const sortedObj = {};
  
  for (const key of sortedKeys) {
    sortedObj[key] = sortJsonKeys(obj[key], false);
  }
  
  return sortedObj;
}

/**
 * Crear respuesta JSON ordenada con estructura consistente
 * Orden: status -> message -> data
 */
function createOrderedResponse(status, message, data) {
  const response = {
    status: status,
    message: message,
    data: data ? sortJsonKeys(data) : null
  };
  
  return response;
}

/**
 * Obtener datos de órdenes que necesitan tracking usando procedimiento almacenado
 */
async function getOrdersForTracking() {
  try {
    console.log('Consultando órdenes que necesitan tracking...');
    
    const orders = await DatabaseService.getOrdersForTracking();
    console.log(`Encontradas ${orders.length} órdenes para tracking`);
    
    return orders;
  } catch (error) {
    console.error('Error obteniendo órdenes para tracking:', error.message);
    throw error;
  }
}

/**
 * Obtener órdenes limitadas para tracking usando procedimiento almacenado
 */
async function getOrdersForTrackingLimited(limit) {
  try {
    console.log(`Consultando ${limit} órdenes para tracking (modo prueba)...`);
    
    const orders = await DatabaseService.getOrdersForTrackingLimited(limit);
    console.log(`Encontradas ${orders.length} órdenes para tracking (prueba)`);
    
    return orders;
  } catch (error) {
    console.error('Error obteniendo órdenes limitadas para tracking:', error.message);
    throw error;
  }
}

/**
 * Consumir API de Searates para obtener información de tracking
 */
async function fetchTrackingInfo(blnumber, shippingcode) {
  try {
    console.log(`[INFO] Consultando Searates para BL: ${blnumber}, Shipping: ${shippingcode}`);
    
    const url = `${searates.baseUrl}`;
    const params = {
      api_key: searates.apiKey,
      number: blnumber,
      sealine: shippingcode
    };
    
    console.log(`[INFO] URL de tracking: ${url}`);
    console.log(`[INFO] Parámetros: number=${blnumber}, sealine=${shippingcode}`);
    
    const response = await axios.get(url, { 
      params,
      timeout: 30000
    });
    
    console.log(`[INFO] Respuesta de Searates recibida para BL: ${blnumber}`, {
      status: response.status,
      dataStatus: response.data?.status,
      hasData: !!response.data
    });
    
    if (response.data && response.data.status === 'success') {
      console.log(`[INFO] Tracking obtenido exitosamente para BL: ${blnumber}`);
      return {
        success: true,
        data: response.data
      };
    } else {
      console.warn(`[WARN] No se pudo obtener tracking para BL: ${blnumber} - Status: ${response.data?.status || 'sin datos'}`);
      return {
        success: false,
        error: `Status: ${response.data?.status || 'sin datos'}`,
        data: response.data
      };
    }
    
  } catch (error) {
    console.error(`[ERROR] Error consultando Searates para BL ${blnumber}:`, error.message);
    if (error.response) {
      console.error('[ERROR] Detalles del error:', {
        status: error.response.status,
        statusText: error.response.statusText,
        data: error.response.data
      });
    }
    return {
      success: false,
      error: error.message,
      data: null
    };
  }
}

/**
 * Extraer información de tracking de la respuesta de Searates
 */
function extractTrackingInfo(searatesResponse) {
  try {
    // searatesResponse.data ya contiene { status, message, data }
    if (!searatesResponse || !searatesResponse.data || !searatesResponse.data.data) {
      return {
        status: 'NO_DATA',
        location: null,
        eta: null
      };
    }
    
    const apiData = searatesResponse.data;  // { status: 'success', message: 'OK', data: {...} }
    const trackingData = apiData.data;       // Los datos reales de tracking
    
    // Usar el status del metadata como el estado principal
    if (trackingData.metadata && trackingData.metadata.status) {
      let location = null;
      let eta = null;
      let message = null;
      
      // Obtener ubicación actual del contenedor (evento actual más reciente)
      if (trackingData.containers && trackingData.containers.length > 0) {
        const container = trackingData.containers[0];
        if (container.events && container.events.length > 0) {
          // Filtrar eventos actuales (actual: true) y ordenar por order_id descendente
          const actualEvents = container.events
            .filter(event => event.actual === true)
            .sort((a, b) => b.order_id - a.order_id);
          
          // Si hay eventos actuales, tomar el de mayor order_id
          // Si no hay eventos actuales, tomar el último evento en general
          const currentEvent = actualEvents.length > 0 
            ? actualEvents[0] 
            : container.events.sort((a, b) => b.order_id - a.order_id)[0];
          
          const currentLocationId = currentEvent.location;
          const currentLocation = trackingData.locations.find(loc => loc.id === currentLocationId);
          
          if (currentLocation) {
            const locationParts = [currentLocation.name, currentLocation.state, currentLocation.country]
              .filter(part => part && part.trim() !== '')
              .map(part => part.trim());
            location = locationParts.join('/');
          }
        }
      }
      
      // Obtener puerto de despacho (prepol) y puerto de destino (postpod)
      let placeOfDispatch = null;
      let destination = null;
      
      if (trackingData.route && trackingData.locations) {
        // Puerto de despacho (prepol)
        if (trackingData.route.prepol && trackingData.route.prepol.location) {
          const prepolLocation = trackingData.locations.find(loc => loc.id === trackingData.route.prepol.location);
          if (prepolLocation) {
            const prepolParts = [prepolLocation.name, prepolLocation.state, prepolLocation.country]
              .filter(part => part && part.trim() !== '')
              .map(part => part.trim());
            placeOfDispatch = prepolParts.join('/');
          }
        }
        
        // Puerto de destino (postpod)
        if (trackingData.route.postpod && trackingData.route.postpod.location) {
          const postpodLocation = trackingData.locations.find(loc => loc.id === trackingData.route.postpod.location);
          if (postpodLocation) {
            const postpodParts = [postpodLocation.name, postpodLocation.state, postpodLocation.country]
              .filter(part => part && part.trim() !== '')
              .map(part => part.trim());
            destination = postpodParts.join('/');
          }
        }
      }
      
      // Obtener información de contenedores
      let containers = [];
      if (trackingData.containers && trackingData.containers.length > 0) {
        containers = trackingData.containers.map(container => ({
          number: container.number,
          size_type: container.size_type
        }));
        console.log(`[INFO] Encontrados ${containers.length} contenedores:`, containers);
      } else {
        console.log('[INFO] No se encontraron contenedores en el JSON');
      }
      
      // ETA del POD (mantener para fecha estimada de llegada)
      if (trackingData.route && trackingData.route.pod && trackingData.route.pod.date) {
        eta = trackingData.route.pod.date;
      }

      // Fallbacks si no existe fecha ETA directa
      if (!eta && trackingData.route && trackingData.route.pod && trackingData.route.pod.predictive_eta) {
        eta = trackingData.route.pod.predictive_eta;
      }

      if (!eta && trackingData.route && trackingData.route.postpod) {
        if (trackingData.route.postpod.date) {
          eta = trackingData.route.postpod.date;
        } else if (trackingData.route.postpod.predictive_eta) {
          eta = trackingData.route.postpod.predictive_eta;
        }
      }
      
      // Extraer message de la respuesta de Searates
      if (apiData.message) {
        message = apiData.message;
      }
      
      return {
        status: trackingData.metadata.status,
        location: location || 'UNKNOWN',
        eta: eta,
        placeOfDispatch: placeOfDispatch,
        destination: destination,
        containers: containers,
        message: message
      };
    }
    
    return {
      status: 'NO_EVENTS',
      location: null,
      eta: null,
      placeOfDispatch: null,
      destination: null,
      containers: [],
      message: null
    };
    
  } catch (error) {
    console.error('[ERROR] Error extrayendo información de tracking:', error.message);
    return {
      status: 'ERROR',
      location: null,
      eta: null,
      placeOfDispatch: null,
      destination: null,
      containers: [],
      message: null
    };
  }
}

/**
 * Verificar si se debe actualizar la información de tracking
 */
function shouldUpdateTracking(currentData, newData) {
  if (!currentData) {
    return { shouldUpdate: true, isError: false };
  }

  // Si no hay datos nuevos o el status es error, marcar como error
  if (!newData || !newData.status || newData.status === 'NO_DATA' || newData.status === 'NO_EVENTS' || newData.status === 'ERROR') {
    return { shouldUpdate: false, isError: true };
  }

  const normalizeText = (value) => {
    if (value === null || value === undefined) {
      return null;
    }
    return typeof value === 'string' ? value.trim() : value;
  };

  const normalizeDate = (value) => {
    if (!value) {
      return null;
    }
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
      return value.toISOString().replace('T', ' ').slice(0, 19);
    }
    const stringValue = value.toString().trim();
    return stringValue.replace('T', ' ').slice(0, 19);
  };

  const currentStatus = currentData.SearatesStatus;
  const newStatus = newData.status;

  // Si el estado actual es DELIVERED, no actualizar
  if (currentStatus === 'DELIVERED') {
    console.log('[INFO] Estado actual es DELIVERED, no se actualiza');
    return { shouldUpdate: false, isError: false };
  }

  // Si hay un nuevo estado y es diferente, actualizar
  if (newStatus && newStatus !== currentStatus) {
    console.log(`[INFO] Estado cambió de ${currentStatus} a ${newStatus}, se actualiza`);
    return { shouldUpdate: true, isError: false };
  }

  // Si hay nueva ubicación y es diferente, actualizar
  const currentLocation = normalizeText(currentData.tracking_location);
  const newLocation = normalizeText(newData.location);

  if (newLocation && newLocation !== currentLocation) {
    console.log(`[INFO] Ubicación cambió de ${currentLocation} a ${newLocation}, se actualiza`);
    return { shouldUpdate: true, isError: false };
  }

  // Comparar ETA
  const currentEta = normalizeDate(currentData.tracking_eta);
  const newEta = normalizeDate(newData.eta);

  if (newEta && newEta !== currentEta) {
    console.log(`[INFO] ETA cambió de ${currentEta} a ${newEta}, se actualiza`);
    return { shouldUpdate: true, isError: false };
  }

  // Comparar puerto de despacho
  const currentPlace = normalizeText(currentData.place_of_dispatch);
  const newPlace = normalizeText(newData.placeOfDispatch);

  if (newPlace && newPlace !== currentPlace) {
    console.log(`[INFO] place_of_dispatch cambió de ${currentPlace} a ${newPlace}, se actualiza`);
    return { shouldUpdate: true, isError: false };
  }

  // Comparar destino
  const currentDestination = normalizeText(currentData.destination);
  const newDestination = normalizeText(newData.destination);

  if (newDestination && newDestination !== currentDestination) {
    console.log(`[INFO] destination cambió de ${currentDestination} a ${newDestination}, se actualiza`);
    return { shouldUpdate: true, isError: false };
  }

  // Comparar message
  const currentMessage = normalizeText(currentData.message);
  const newMessage = normalizeText(newData.message);

  if (newMessage && newMessage !== currentMessage) {
    console.log(`[INFO] message cambió de ${currentMessage} a ${newMessage}, se actualiza`);
    return { shouldUpdate: true, isError: false };
  }

  // Verificar contenedores (siempre forzar actualización para intentar guardar tamaños)
  const hasContainerUpdates = Array.isArray(newData.containers) && newData.containers.some(container => container.number && container.size_type);
  if (hasContainerUpdates) {
    console.log('[INFO] Información de contenedores disponible, se forzará actualización');
    return { shouldUpdate: true, isError: false };
  }

  console.log('[INFO] No hay cambios en tracking');
  return { shouldUpdate: false, isError: false };
}

/**
 * Actualizar tamaños de contenedores
 */
async function updateContainerSizes(ordernumber, containers) {
  try {
    console.log(`[INFO] updateContainerSizes llamado para orden ${ordernumber} con ${containers.length} contenedores`);
    
    if (!containers || containers.length === 0) {
      console.log('[INFO] No hay contenedores para actualizar');
      return { success: true, message: 'No hay contenedores para actualizar' };
    }
    
    let updatedCount = 0;
    
    for (const container of containers) {
      console.log(`[INFO] Procesando contenedor: ${container.number} - ${container.size_type}`);
      
      if (container.number && container.size_type) {
        const updated = await DatabaseService.updateContainerSizeFromTracking({
          ordernumber,
          containernumber: container.number,
          containerSize: container.size_type
        });

        if (updated > 0) {
          console.log(`[INFO] Tamaño de contenedor ${container.number} actualizado a ${container.size_type}`);
          updatedCount += updated;
        } else {
          console.log(`[INFO] Tamaño de contenedor ${container.number} ya estaba actualizado`);
        }
      } else {
        console.log(`[WARN] Contenedor sin número o tamaño:`, container);
      }
    }
    
    return { success: true, message: `${updatedCount} contenedores actualizados` };
    
  } catch (error) {
    console.error(`[ERROR] Error actualizando tamaños de contenedores para orden ${ordernumber}:`, error.message);
    throw error;
  }
}

/**
 * Actualizar información de tracking en la base de datos
 */
async function updateTrackingInfo(ordernumber, trackingInfo, searatesResponse) {
  try {
    // La respuesta de Searates ya viene con la estructura correcta
    // Ordenar con status -> message -> data en el nivel raíz
    const orderedResponse = sortJsonKeys(searatesResponse.data, true);
    
    await DatabaseService.updateTrackingInfoFromSearates({
      ordernumber,
      status: trackingInfo.status,
      location: trackingInfo.location,
      eta: trackingInfo.eta,
      jsonResponse: JSON.stringify(orderedResponse),
      placeOfDispatch: trackingInfo.placeOfDispatch,
      destination: trackingInfo.destination,
      message: trackingInfo.message
    });
    
    // Actualizar tamaños de contenedores si existen
    if (trackingInfo.containers && trackingInfo.containers.length > 0) {
      console.log(`[INFO] Iniciando actualización de ${trackingInfo.containers.length} contenedores para orden ${ordernumber}`);
      try {
        const containerResult = await updateContainerSizes(ordernumber, trackingInfo.containers);
        console.log(`[INFO] Resultado actualización contenedores:`, containerResult.message);
      } catch (error) {
        console.error(`[WARN] Error actualizando contenedores para orden ${ordernumber}:`, error.message);
        // No lanzar error, solo registrar warning
      }
    } else {
      console.log(`[INFO] No hay contenedores para actualizar en orden ${ordernumber}`);
    }
    
    console.log(`[INFO] Tracking actualizado para orden ${ordernumber}: ${trackingInfo.status}`);
    return { success: true, message: 'Tracking actualizado exitosamente' };
    
  } catch (error) {
    console.error(`[ERROR] Error actualizando tracking para orden ${ordernumber}:`, error.message);
    throw error;
  }
}

/**
 * Guardar solo la respuesta JSON (para errores o sin cambios)
 */
async function saveJsonResponseOnly(ordernumber, searatesResponse) {
  try {
    // Si hay datos de Searates, guardarlos ordenados
    let orderedResponse;
    if (searatesResponse && searatesResponse.data) {
      orderedResponse = sortJsonKeys(searatesResponse.data, true);
    } else {
      // Si no hay datos, guardar un objeto de error
      orderedResponse = createOrderedResponse(
        'ERROR',
        searatesResponse?.error || 'No se pudo obtener información de tracking',
        null
      );
    }
    
    // Extraer message de la respuesta si existe
    let message = null;
    if (searatesResponse && searatesResponse.data && searatesResponse.data.message) {
      message = searatesResponse.data.message;
    }
    
    await DatabaseService.saveTrackingJsonResponse({
      ordernumber,
      jsonResponse: JSON.stringify(orderedResponse),
      message
    });
    
    // También actualizar contenedores si hay datos de Searates
    if (searatesResponse && searatesResponse.data && searatesResponse.data.data && searatesResponse.data.data.containers) {
      const containers = searatesResponse.data.data.containers.map(container => ({
        number: container.number,
        size_type: container.size_type
      }));
      
      if (containers.length > 0) {
        console.log(`[INFO] Actualizando contenedores desde saveJsonResponseOnly para orden ${ordernumber}`);
        try {
          await updateContainerSizes(ordernumber, containers);
        } catch (error) {
          console.error(`[WARN] Error actualizando contenedores en saveJsonResponseOnly para orden ${ordernumber}:`, error.message);
        }
      }
    }
    
    console.log(`[INFO] Respuesta JSON guardada para orden ${ordernumber}`);
    return { success: true, message: 'Respuesta JSON guardada' };
    
  } catch (error) {
    console.error(`[ERROR] Error guardando respuesta JSON para orden ${ordernumber}:`, error.message);
    throw error;
  }
}

/**
 * Procesar tracking para todas las órdenes
 */
async function processTrackingForAllOrders() {
  try {
    console.log('[INFO] Iniciando procesamiento de tracking para todas las órdenes...');
    
    const orders = await getOrdersForTracking();
    
    if (orders.length === 0) {
      console.log('[INFO] No hay órdenes que necesiten tracking');
      return { processed: 0, success: 0, failed: 0 };
    }
    
    console.log(`[INFO] Procesando tracking para ${orders.length} órdenes`);
    
    let successCount = 0;
    let failedCount = 0;
    
    for (const order of orders) {
      try {
        const result = await processTrackingForOrder(order.ordernumber);
        if (result.success) {
          successCount++;
        } else {
          failedCount++;
        }
      } catch (error) {
        console.error(`[ERROR] Error procesando orden ${order.ordernumber}:`, error.message);
        failedCount++;
      }
    }
    
    console.log(`[INFO] Procesamiento completado: ${successCount} exitosos, ${failedCount} fallidos`);
    return { processed: orders.length, success: successCount, failed: failedCount };
    
  } catch (error) {
    console.error('[ERROR] Error procesando tracking para todas las órdenes:', error.message);
    throw error;
  }
}

/**
 * Procesar tracking para una orden específica
 */
async function processTrackingForOrder(ordernumber) {
  try {
    console.log(`[INFO] Procesando tracking para orden ${ordernumber}...`);
    
    // Obtener datos de la orden
    const orderResult = await DatabaseService.getPurchaseOrderForTracking(ordernumber);
    
    if (!orderResult || orderResult.length === 0) {
      return { success: false, message: `Orden ${ordernumber} no encontrada` };
    }
    
    const orderRow = orderResult[0];
    const order = {
      ordernumber: orderRow.ordernumber,
      masterblnumber: orderRow.masterblnumber,
      shippingcode: orderRow.shippingcode,
      JsonResponse: orderRow.json_response,
      SearatesStatus: orderRow.searates_status,
      tracking_location: orderRow.tracking_location,
      tracking_eta: orderRow.tracking_eta,
      place_of_dispatch: orderRow.place_of_dispatch,
      destination: orderRow.destination,
      message: orderRow.message
    };
    
    if (!order.masterblnumber || !order.shippingcode) {
      return { success: false, message: `Orden ${ordernumber} no tiene BL o shipping code` };
    }
    
    // Consultar Searates
    const searatesResponse = await fetchTrackingInfo(order.masterblnumber, order.shippingcode);
    
    if (!searatesResponse.success) {
      // Guardar respuesta de error
      await saveJsonResponseOnly(ordernumber, searatesResponse);
      return { success: false, message: `Error consultando Searates: ${searatesResponse.error}` };
    }
    
    // Extraer información de tracking
    const trackingInfo = extractTrackingInfo(searatesResponse);
    
    // Verificar si se debe actualizar
    const shouldUpdate = shouldUpdateTracking(order, trackingInfo);
    
    if (shouldUpdate.shouldUpdate) {
      await updateTrackingInfo(ordernumber, trackingInfo, searatesResponse);
      return { success: true, message: 'Tracking actualizado exitosamente' };
    } else if (shouldUpdate.isError) {
      await saveJsonResponseOnly(ordernumber, searatesResponse);
      return { success: false, message: 'No se pudo obtener información de tracking' };
    } else {
      await saveJsonResponseOnly(ordernumber, searatesResponse);
      return { success: true, message: 'No hay cambios en tracking' };
    }
    
  } catch (error) {
    console.error(`[ERROR] Error procesando tracking para orden ${ordernumber}:`, error.message);
    return { success: false, message: error.message };
  }
}

/**
 * Procesar tracking para un número limitado de órdenes (para pruebas)
 */
async function processTrackingForLimitedOrders(limit = 3) {
  try {
    console.log(`[INFO] Procesando tracking para ${limit} órdenes (modo prueba)...`);
    
    const orders = await getOrdersForTrackingLimited(limit);
    
    if (orders.length === 0) {
      console.log('[INFO] No hay órdenes que necesiten tracking');
      return { processed: 0, success: 0, failed: 0 };
    }
    
    console.log(`[INFO] Procesando tracking para ${orders.length} órdenes (prueba)`);
    
    let successCount = 0;
    let failedCount = 0;
    
    for (const order of orders) {
      try {
        const result = await processTrackingForOrder(order.ordernumber);
        if (result.success) {
          successCount++;
        } else {
          failedCount++;
        }
      } catch (error) {
        console.error(`[ERROR] Error procesando orden ${order.ordernumber}:`, error.message);
        failedCount++;
      }
    }
    
    console.log(`[INFO] Procesamiento completado: ${successCount} exitosos, ${failedCount} fallidos`);
    return { processed: orders.length, success: successCount, failed: failedCount };
    
  } catch (error) {
    console.error('[ERROR] Error procesando tracking limitado:', error.message);
    throw error;
  }
}

module.exports = {
  getOrdersForTracking,
  getOrdersForTrackingLimited,
  fetchTrackingInfo,
  extractTrackingInfo,
  shouldUpdateTracking,
  updateTrackingInfo,
  saveJsonResponseOnly,
  processTrackingForAllOrders,
  processTrackingForOrder,
  processTrackingForLimitedOrders
};
