const axios = require('axios');
const { sap } = require('../../config');

/**
 * Generar filtro dinámico según el tipo de job
 */
function generateFilter(jobType = 'manual') {
  const baseFilter = "(CBUYER eq '1000000' or CBUYER eq '2000000')and(CCR_IDENTITY eq 'VCISNEROS' or CCR_IDENTITY eq 'PEREZMARIO' or CCR_IDENTITY eq 'EBAIDE' or CCR_IDENTITY eq 'CANODORIAN' or CCR_IDENTITY eq 'AGPADILLA' or CCR_IDENTITY eq 'WMEZA')"; //and(CLFCYCLE_ST eq '1' or CLFCYCLE_ST eq '6' or CLFCYCLE_ST eq '7' or CLFCYCLE_ST eq '9' or CLFCYCLE_ST eq '5')";
  
  if (jobType === 'automatic') {
    // Para job automático: usar fecha actual en zona horaria local (Tegucigalpa)
    const now = new Date();
    const todayStr = now.toLocaleDateString('en-CA', { timeZone: 'America/Tegucigalpa' }); // Formato: '2025-08-12'
    const dateFilter = `(CLAST_CHANGE_DATETIME ge '${todayStr}:T00:00:00')`;
    console.log(`Job automático: usando fecha actual (Tegucigalpa): ${todayStr}`);
    return `${dateFilter}and${baseFilter}`;
  } else {
    // Para job manual: usar filtro amplio (todos los registros desde Octubre 2023)
    const dateFilter = "(CCREATION_DATE ge datetime'2023-10-12T00:00:00')";
    return `${dateFilter}and${baseFilter}`;
  }
}

/**
 * Consumir OData desde SAP ByDesign sin paginación
 */
async function fetchOData(params = {}) {
  try {
    const {
      select = 'CPRD_CATEGORY,CREF_PCT_ID,TREF_PCT_ID,CCR_IDENTITY,Cs1ANs26362F642F5A76D,Cs1ANs8507679B3DAE611,CBUYER,CCREATION_DATE,CLAST_CHANGE_DATETIME,CPO_ID,Cs1ANs3DE4395E6F97DCA,Cs1ANs392082D6E2AC832,C1TDYD4QLVCE2AN701HEODPT6GQ,C1SA2GAUQC4GB296NL33SWJDHCI,Cs1ANs5F8A5296EFFB78F,CPRD_UUID,TPRD_UUID,CSELLER,TSELLER,RCINVD_AMT,KCDLVD_QTY,KCQUANTITY,CDEL_ST_DTE,KCNET_PRC_AMT,Ts1ANs219C5E8EE105553,Cs1ANs3ADE83D2D92B598,TLFCYCLE_ST,Cs1ANs668369B84131722,C1PUNR959WHOWOZMTD5V11H1Q7N',
      filter = null, // Ahora se genera dinámicamente
      jobType = 'manual', // Nuevo parámetro para determinar el tipo de job
      top = 999999,
      format = 'json',
      language = 'ES'
    } = params;

    // Generar filtro dinámico si no se proporciona
    const finalFilter = filter || generateFilter(jobType);

    const baseURL = sap.url;
    const servicePath = '/sap/byd/odata/ana_businessanalytics_analytics.svc';
    const entity = 'RPZA1B4A21AEF2C41C597075EQueryResults';

    console.log(`Consumiendo OData desde: ${baseURL}${servicePath}/${entity}`);
    console.log(`Tipo de job: ${jobType}`);
    console.log(`Parámetros: select=${select.substring(0, 50)}..., filter=${finalFilter.substring(0, 50)}..., top=${top}`);

    // Configurar axios con autenticación básica
    const axiosInstance = axios.create({
      baseURL: baseURL,
      auth: {
        username: sap.user,
        password: sap.password
      },
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      }
    });

    // Construir parámetros de la consulta
    const queryParams = {
      $select: select,
      $filter: finalFilter,
      $top: top,
      $format: format,
      'sap-language': language
    };

    // Realizar la petición OData
    const response = await axiosInstance.get(`${servicePath}/${entity}`, {
      params: queryParams
    });

    console.log(`Datos obtenidos correctamente. Total de registros: ${response.data.d?.results?.length || 0}`);
    return response.data;

  } catch (error) {
    console.error('Error consumiendo OData:', error.message);
    if (error.response) {
      console.error('Detalles del error:', {
        status: error.response.status,
        statusText: error.response.statusText,
        data: error.response.data
      });
    }
    throw error;
  }
}

/**
 * Consumir datos de órdenes de compra sin paginación
 */
async function fetchPurchaseOrders(jobType = 'manual') {
  try {
    console.log(`Iniciando consumo de órdenes de compra sin paginación (Job: ${jobType})...`);
    
    const data = await fetchOData({
      select: 'CPRD_CATEGORY,CREF_PCT_ID,TREF_PCT_ID,CCR_IDENTITY,Cs1ANs26362F642F5A76D,Cs1ANs8507679B3DAE611,CBUYER,CCREATION_DATE,CLAST_CHANGE_DATETIME,CPO_ID,Cs1ANs3DE4395E6F97DCA,Cs1ANs392082D6E2AC832,C1TDYD4QLVCE2AN701HEODPT6GQ,C1SA2GAUQC4GB296NL33SWJDHCI,Cs1ANs5F8A5296EFFB78F,CPRD_UUID,TPRD_UUID,CSELLER,TSELLER,RCINVD_AMT,KCDLVD_QTY,KCQUANTITY,CDEL_ST_DTE,KCNET_PRC_AMT,Ts1ANs219C5E8EE105553,Cs1ANs3ADE83D2D92B598,TLFCYCLE_ST,Cs1ANs668369B84131722,C1PUNR959WHOWOZMTD5V11H1Q7N',
      jobType: jobType, // Pasar el tipo de job para generar el filtro correcto
      top: 999999
    });

    console.log(`Consumo completado. Total de órdenes: ${data.d.results.length}`);
    return data;

  } catch (error) {
    console.error('Error consumiendo órdenes de compra:', error.message);
    throw error;
  }
}

/**
 * Dispatcher para diferentes tipos de datos
 */
async function fetchSAPData(dataType, jobType = 'manual') {
  switch (dataType) {
    case 'purchase_orders':
    case 'orders':
      return await fetchPurchaseOrders(jobType);
    default:
      throw new Error(`Tipo de datos no soportado: ${dataType}`);
  }
}

module.exports = {
  fetchOData,
  fetchPurchaseOrders,
  fetchSAPData,
  generateFilter
}; 