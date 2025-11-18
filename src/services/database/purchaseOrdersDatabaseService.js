const { Pool } = require('pg');
const { pg } = require('../../config');

const pool = new Pool(pg);

// Función para convertir fecha de SAP a formato PostgreSQL
function parseSAPDate(dateString) {
  if (!dateString || dateString === 'null' || dateString === 'undefined') {
    return null;
  }
  
  try {
    // Manejar formato JSON Date de SAP: "/Date(1739923200000)/"
    if (typeof dateString === 'string' && dateString.startsWith('/Date(') && dateString.endsWith(')/')) {
      const timestamp = parseInt(dateString.replace('/Date(', '').replace(')/', ''));
      if (!isNaN(timestamp)) {
        return new Date(timestamp);
      }
    }
    
    // Manejar timestamp en milisegundos como string
    if (typeof dateString === 'string' && /^\d{10,13}$/.test(dateString)) {
      const timestamp = parseInt(dateString);
      if (!isNaN(timestamp)) {
        // Si tiene 10 dígitos, es en segundos, convertir a milisegundos
        const milliseconds = timestamp.toString().length === 10 ? timestamp * 1000 : timestamp;
        return new Date(milliseconds);
      }
    }
    
    // Intentar parsear otros formatos de fecha de SAP
    const date = new Date(dateString);
    if (isNaN(date.getTime())) {
      return null;
    }
    return date;
  } catch (error) {
    console.warn(`Error parseando fecha: ${dateString}`, error.message);
    return null;
  }
}

// Función para crear procedimientos almacenados
async function createStoredProcedures() {
  try {
    console.log('Creando procedimientos almacenados...');

    // Procedimiento para TRUNCATE e INSERT (Job Manual)
    const truncateAndInsertProcedure = `
      CREATE OR REPLACE FUNCTION truncate_and_insert_purchase_orders()
      RETURNS void AS $$
      BEGIN
        -- Truncar la tabla
        TRUNCATE TABLE "SAP_Maestro_Purchase_Orders" RESTART IDENTITY;
        
        -- Nota: Los INSERT se harán desde Node.js después del TRUNCATE
        RAISE NOTICE 'Tabla truncada exitosamente';
      END;
      $$ LANGUAGE plpgsql;
    `;

    // Procedimiento para UPDATE por fecha (Job Automático)
    const updateByDateProcedure = `
      CREATE OR REPLACE FUNCTION update_purchase_orders_by_date(
        p_company text,
        p_createdate timestamp,
        p_updatedate timestamp,
        p_contractnumberreference text,
        p_contractdescriptionreference text,
        p_ordernumber text,
        p_masterblnumber text,
        p_blnumber text,
        p_invoicenumberreference text,
        p_containernumber text,
        p_orderstatus text,
        p_status_text text,
        p_createdbyuser text,
        p_suppliercode text,
        p_suppliername text,
        p_productcode text,
        p_productdescription text,
        p_productcategory text,
        p_currency text,
        p_productnetprice double precision,
        p_quantityrequested double precision,
        p_quantitydelivered double precision,
        p_delivereddate timestamp,
        p_etd timestamp,
        p_etainitial timestamp,
        p_etaprojected timestamp,
        p_etashipping timestamp,
        p_location_text text,
        p_shippingcode text,
        p_container_size text,
        p_place_of_dispatch text,
        p_destination text
      )
      RETURNS void AS $$
      BEGIN
        -- Actualizar registro existente por ordernumber + productcode (clave compuesta para líneas de pedido)
        UPDATE "SAP_Maestro_Purchase_Orders" SET
          company = p_company,
          createdate = p_createdate,
          updatedate = p_updatedate,
          contractnumberreference = p_contractnumberreference,
          contractdescriptionreference = p_contractdescriptionreference,
          masterblnumber = p_masterblnumber,
          blnumber = p_blnumber,
          invoicenumberreference = p_invoicenumberreference,
          containernumber = p_containernumber,
          orderstatus = p_orderstatus,
          status_text = p_status_text,
          createdbyuser = p_createdbyuser,
          suppliercode = p_suppliercode,
          suppliername = p_suppliername,
          productcode = p_productcode,
          productdescription = p_productdescription,
          productcategory = p_productcategory,
          currency = p_currency,
          productnetprice = p_productnetprice,
          quantityrequested = p_quantityrequested,
          quantitydelivered = p_quantitydelivered,
          delivereddate = p_delivereddate,
          etd = p_etd,
          etainitial = p_etainitial,
          etaprojected = p_etaprojected,
          etashipping = p_etashipping,
          location_text = p_location_text,
          shippingcode = p_shippingcode,
          container_size = p_container_size,
          place_of_dispatch = p_place_of_dispatch,
          destination = p_destination
        WHERE ordernumber = p_ordernumber AND productcode = p_productcode;
        
        -- Si no se actualizó ningún registro, insertar nuevo
        IF NOT FOUND THEN
          INSERT INTO "SAP_Maestro_Purchase_Orders" (
            company, createdate, updatedate, contractnumberreference, contractdescriptionreference,
            ordernumber, masterblnumber, blnumber, invoicenumberreference, containernumber,
            orderstatus, status_text, createdbyuser, suppliercode, suppliername,
            productcode, productdescription, productcategory, currency, productnetprice,
            quantityrequested, quantitydelivered, delivereddate, etd, etainitial,
            etaprojected, etashipping, location_text, shippingcode, container_size, place_of_dispatch, destination
          ) VALUES (
            p_company, p_createdate, p_updatedate, p_contractnumberreference, p_contractdescriptionreference,
            p_ordernumber, p_masterblnumber, p_blnumber, p_invoicenumberreference, p_containernumber,
            p_orderstatus, p_status_text, p_createdbyuser, p_suppliercode, p_suppliername,
            p_productcode, p_productdescription, p_productcategory, p_currency, p_productnetprice,
            p_quantityrequested, p_quantitydelivered, p_delivereddate, p_etd, p_etainitial,
            p_etaprojected, p_etashipping, p_location_text, p_shippingcode, p_container_size, p_place_of_dispatch, p_destination
          );
        END IF;
      END;
      $$ LANGUAGE plpgsql;
    `;

    // Ejecutar procedimientos
    await pool.query(truncateAndInsertProcedure);
    await pool.query(updateByDateProcedure);
    
    console.log('Procedimientos almacenados creados exitosamente');
  } catch (error) {
    console.error('Error creando procedimientos almacenados:', error.message);
    throw error;
  }
}

// Función para guardar datos de SAP específicos en la tabla existente (Job Manual)
async function saveSAPDataManual(dataType, data) {
  const tables = {
    'purchase_orders': 'SAP_Maestro_Purchase_Orders',
    'orders': 'SAP_Maestro_Purchase_Orders'
  };

  const tableName = tables[dataType];
  if (!tableName) {
    throw new Error(`Tipo de datos no soportado: ${dataType}`);
  }

  // Guardar datos directamente en la tabla existente
  try {
    console.log(`Guardando datos en tabla: ${tableName} (MODO MANUAL - TRUNCATE + INSERT)`);

    if (!data || typeof data !== 'object') {
      throw new Error('Los datos deben ser un objeto válido');
    }

    // Mapear campos de SAP OData a la tabla existente según la clase C#
    const mappedData = {
      company: data.CBUYER || null,                                    // Company -> CBUYER
      createdate: parseSAPDate(data.CCREATION_DATE),                   // CreateDate -> CCREATION_DATE
      updatedate: parseSAPDate(data.CLAST_CHANGE_DATETIME),            // UpdateDate -> CLAST_CHANGE_DATETIME
      contractnumberreference: data.CREF_PCT_ID || null,               // ContractNumberReference -> CREF_PCT_ID
      contractdescriptionreference: data.TREF_PCT_ID || null,          // ContractDescriptionReference -> TREF_PCT_ID
      ordernumber: data.CPO_ID || null,                                // OrderNumber -> CPO_ID
      masterblnumber: data.Cs1ANs3ADE83D2D92B598 || null,             // MasterBLNumber -> Cs1ANs3ADE83D2D92B598
      blnumber: data.Cs1ANs392082D6E2AC832 || null,                   // BLNumber -> Cs1ANs392082D6E2AC832
      invoicenumberreference: data.Cs1ANs3DE4395E6F97DCA || null,     // InvoiceNumberReference -> Cs1ANs3DE4395E6F97DCA
      containernumber: data.Cs1ANs5F8A5296EFFB78F || null,            // ContainerNumber -> Cs1ANs5F8A5296EFFB78F
      orderstatus: data.TLFCYCLE_ST || null,                          // OrderStatus -> TLFCYCLE_ST
      status_text: data.Ts1ANs219C5E8EE105553 || null,                // Status -> Ts1ANs219C5E8EE105553
      createdbyuser: data.CCR_IDENTITY || null,                        // CreatedByUser -> CCR_IDENTITY
      suppliercode: data.CSELLER || null,                              // SupplierCode -> CSELLER
      suppliername: data.TSELLER || null,                              // SupplierName -> TSELLER
      productcode: data.CPRD_UUID || null,                             // ProductCode -> CPRD_UUID
      productdescription: data.TPRD_UUID || null,                      // ProductDescription -> TPRD_UUID
      productcategory: data.CPRD_CATEGORY || null,                     // ProductCategory -> CPRD_CATEGORY
      currency: data.RCINVD_AMT ? data.RCINVD_AMT.toString() : null,  // Currency -> RCINVD_AMT
      productnetprice: parseFloat(data.KCNET_PRC_AMT) || 0,           // ProductNetPrice -> KCNET_PRC_AMT
      quantityrequested: parseFloat(data.KCQUANTITY) || 0,             // QuantityRequested -> KCQUANTITY
      quantitydelivered: parseFloat(data.KCDLVD_QTY) || 0,            // QuantityDelivered -> KCDLVD_QTY
      delivereddate: parseSAPDate(data.CDEL_ST_DTE),                   // DeliveredDate -> CDEL_ST_DTE
      etd: parseSAPDate(data.Cs1ANs8507679B3DAE611),                  // ETD -> Cs1ANs8507679B3DAE611
      etainitial: parseSAPDate(data.Cs1ANs26362F642F5A76D),           // ETAInitial -> Cs1ANs26362F642F5A76D
      etaprojected: parseSAPDate(data.C1TDYD4QLVCE2AN701HEODPT6GQ),   // ETAProjected -> C1TDYD4QLVCE2AN701HEODPT6GQ
      etashipping: parseSAPDate(data.C1SA2GAUQC4GB296NL33SWJDHCI),    // ETAShipping -> C1SA2GAUQC4GB296NL33SWJDHCI
      location_text: data.C1PUNR959WHOWOZMTD5V11H1Q7N || null,        // location_text -> C1PUNR959WHOWOZMTD5V11H1Q7N
      shippingcode: data.Cs1ANs668369B84131722 || null,               // shippingcode -> Cs1ANs668369B84131722
      container_size: null,                                            // container_size -> TODO: Mapear desde SAP
      place_of_dispatch: null,                                        // place_of_dispatch -> TODO: Mapear desde SAP
      destination: null                                               // destination -> TODO: Mapear desde SAP
    };

    // Filtrar campos que no son null
    const validFields = Object.entries(mappedData)
      .filter(([key, value]) => value !== null && value !== undefined)
      .reduce((obj, [key, value]) => {
        obj[key] = value;
        return obj;
      }, {});

    if (Object.keys(validFields).length === 0) {
      console.warn('No hay datos válidos para guardar');
      return;
    }

    const keys = Object.keys(validFields);
    const values = Object.values(validFields);

    // Construir query dinámico para insertar solo campos válidos
    const query = `
      INSERT INTO "${tableName}" (${keys.map(key => `"${key}"`).join(',')}) 
      VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')})
    `;

    await pool.query(query, values);
    console.log(`Datos guardados exitosamente en ${tableName} (INSERT)`);

  } catch (error) {
    console.error(`Error guardando datos en ${tableName}:`, error.message);
    throw error;
  }
}

// Función para guardar datos de SAP específicos en la tabla existente (Job Automático)
async function saveSAPDataAutomatic(dataType, data) {
  const tables = {
    'purchase_orders': 'SAP_Maestro_Purchase_Orders',
    'orders': 'SAP_Maestro_Purchase_Orders'
  };

  const tableName = tables[dataType];
  if (!tableName) {
    throw new Error(`Tipo de datos no soportado: ${dataType}`);
  }

  // Guardar datos directamente en la tabla existente
  try {
    console.log(`Guardando datos en tabla: ${tableName} (MODO AUTOMÁTICO - UPDATE/INSERT)`);

    if (!data || typeof data !== 'object') {
      throw new Error('Los datos deben ser un objeto válido');
    }

    // Mapear campos de SAP OData a la tabla existente según la clase C#
    const mappedData = {
      company: data.CBUYER || null,                                    // Company -> CBUYER
      createdate: parseSAPDate(data.CCREATION_DATE),                   // CreateDate -> CCREATION_DATE
      updatedate: parseSAPDate(data.CLAST_CHANGE_DATETIME),            // UpdateDate -> CLAST_CHANGE_DATETIME
      contractnumberreference: data.CREF_PCT_ID || null,               // ContractNumberReference -> CREF_PCT_ID
      contractdescriptionreference: data.TREF_PCT_ID || null,          // ContractDescriptionReference -> TREF_PCT_ID
      ordernumber: data.CPO_ID || null,                                // OrderNumber -> CPO_ID
      masterblnumber: data.Cs1ANs3ADE83D2D92B598 || null,             // MasterBLNumber -> Cs1ANs3ADE83D2D92B598
      blnumber: data.Cs1ANs392082D6E2AC832 || null,                   // BLNumber -> Cs1ANs392082D6E2AC832
      invoicenumberreference: data.Cs1ANs3DE4395E6F97DCA || null,     // InvoiceNumberReference -> Cs1ANs3DE4395E6F97DCA
      containernumber: data.Cs1ANs5F8A5296EFFB78F || null,            // ContainerNumber -> Cs1ANs5F8A5296EFFB78F
      orderstatus: data.TLFCYCLE_ST || null,                          // OrderStatus -> TLFCYCLE_ST
      status_text: data.Ts1ANs219C5E8EE105553 || null,                // Status -> Ts1ANs219C5E8EE105553
      createdbyuser: data.CCR_IDENTITY || null,                        // CreatedByUser -> CCR_IDENTITY
      suppliercode: data.CSELLER || null,                              // SupplierCode -> CSELLER
      suppliername: data.TSELLER || null,                              // SupplierName -> TSELLER
      productcode: data.CPRD_UUID || null,                             // ProductCode -> CPRD_UUID
      productdescription: data.TPRD_UUID || null,                      // ProductDescription -> TPRD_UUID
      productcategory: data.CPRD_CATEGORY || null,                     // ProductCategory -> CPRD_CATEGORY
      currency: data.RCINVD_AMT ? data.RCINVD_AMT.toString() : null,  // Currency -> RCINVD_AMT
      productnetprice: parseFloat(data.KCNET_PRC_AMT) || 0,           // ProductNetPrice -> KCNET_PRC_AMT
      quantityrequested: parseFloat(data.KCQUANTITY) || 0,             // QuantityRequested -> KCQUANTITY
      quantitydelivered: parseFloat(data.KCDLVD_QTY) || 0,            // QuantityDelivered -> KCDLVD_QTY
      delivereddate: parseSAPDate(data.CDEL_ST_DTE),                   // DeliveredDate -> CDEL_ST_DTE
      etd: parseSAPDate(data.Cs1ANs8507679B3DAE611),                  // ETD -> Cs1ANs8507679B3DAE611
      etainitial: parseSAPDate(data.Cs1ANs26362F642F5A76D),           // ETAInitial -> Cs1ANs26362F642F5A76D
      etaprojected: parseSAPDate(data.C1TDYD4QLVCE2AN701HEODPT6GQ),   // ETAProjected -> C1TDYD4QLVCE2AN701HEODPT6GQ
      etashipping: parseSAPDate(data.C1SA2GAUQC4GB296NL33SWJDHCI),    // ETAShipping -> C1SA2GAUQC4GB296NL33SWJDHCI
      location_text: data.C1PUNR959WHOWOZMTD5V11H1Q7N || null,        // location_text -> C1PUNR959WHOWOZMTD5V11H1Q7N
      shippingcode: data.Cs1ANs668369B84131722 || null,               // shippingcode -> Cs1ANs668369B84131722
      // NOTA: container_size, place_of_dispatch, destination, message NO se incluyen en job automático
      // porque no vienen de SAP y solo se llenan durante tracking
    };

    // Filtrar campos que no son null
    const validFields = Object.entries(mappedData)
      .filter(([key, value]) => value !== null && value !== undefined)
      .reduce((obj, [key, value]) => {
        obj[key] = value;
        return obj;
      }, {});

    if (Object.keys(validFields).length === 0) {
      console.warn('No hay datos válidos para guardar');
      return;
    }

    // Llamar al procedimiento almacenado para UPDATE/INSERT
    const procedureQuery = `
      SELECT update_purchase_orders_by_date(
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
        $11, $12, $13, $14, $15, $16, $17, $18, $19, $20,
        $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31, $32
      )
    `;

    const values = [
      validFields.company, validFields.createdate, validFields.updatedate,
      validFields.contractnumberreference, validFields.contractdescriptionreference,
      validFields.ordernumber, validFields.masterblnumber, validFields.blnumber,
      validFields.invoicenumberreference, validFields.containernumber,
      validFields.orderstatus, validFields.status_text, validFields.createdbyuser,
      validFields.suppliercode, validFields.suppliername, validFields.productcode,
      validFields.productdescription, validFields.productcategory, validFields.currency,
      validFields.productnetprice, validFields.quantityrequested, validFields.quantitydelivered,
      validFields.delivereddate, validFields.etd, validFields.etainitial,
      validFields.etaprojected, validFields.etashipping, validFields.location_text,
      validFields.shippingcode, validFields.container_size, validFields.place_of_dispatch,
      validFields.destination
    ];

    await pool.query(procedureQuery, values);
    console.log(`Datos procesados exitosamente en ${tableName} (UPDATE/INSERT)`);

  } catch (error) {
    console.error(`Error guardando datos en ${tableName}:`, error.message);
    throw error;
  }
}

// Función para ejecutar TRUNCATE inteligente (Job Manual)
async function truncateTable(dataType) {
  const tables = {
    'purchase_orders': 'SAP_Maestro_Purchase_Orders',
    'orders': 'SAP_Maestro_Purchase_Orders'
  };

  const tableName = tables[dataType];
  if (!tableName) {
    throw new Error(`Tipo de datos no soportado: ${dataType}`);
  }

  try {
    console.log(`Iniciando TRUNCATE inteligente en tabla: ${tableName}`);
    
    // Crear backup antes del TRUNCATE
    const backupTableName = await backupTrackingData();
    
    // Truncar tabla principal
    await pool.query(`TRUNCATE TABLE "${tableName}" RESTART IDENTITY`);
    
    // Limpiar backups antiguos
    await cleanupOldBackups();
    
    console.log(`TRUNCATE inteligente completado. Backup disponible en: ${backupTableName}`);
  } catch (error) {
    console.error(`Error en TRUNCATE inteligente de tabla ${tableName}:`, error.message);
    throw error;
  }
}

/**
 * Crear backup de datos de tracking antes del TRUNCATE
 */
async function backupTrackingData() {
  try {
    console.log('Creando backup de datos de tracking...');
    
    // Crear tabla de backup con timestamp
    const backupTableName = `SAP_Maestro_Purchase_Orders_Backup_${new Date().toISOString().split('T')[0].replace(/-/g, '')}`;
    
    const createBackupTable = `
      CREATE TABLE IF NOT EXISTS "${backupTableName}" AS 
      SELECT * FROM "SAP_Maestro_Purchase_Orders"
      WHERE "SearatesStatus" IS NOT NULL 
         OR "tracking_location" IS NOT NULL 
         OR "tracking_eta" IS NOT NULL
         OR "JsonResponse" IS NOT NULL
         OR "container_size" IS NOT NULL
         OR "place_of_dispatch" IS NOT NULL
         OR "destination" IS NOT NULL
         OR "message" IS NOT NULL;
    `;
    
    await pool.query(createBackupTable);
    
    const backupCount = await pool.query(`SELECT COUNT(*) FROM "${backupTableName}"`);
    
    return backupTableName;
  } catch (error) {
    console.error('Error creando backup:', error);
    throw error;
  }
}

/**
 * Limpiar backups antiguos (mantener solo los últimos 7 días)
 */
async function cleanupOldBackups() {
  try {
    const result = await pool.query(`
      SELECT tablename FROM pg_tables 
      WHERE tablename LIKE 'SAP_Maestro_Purchase_Orders_Backup_%'
      AND tablename < 'SAP_Maestro_Purchase_Orders_Backup_' || to_char(current_date - interval '7 days', 'YYYYMMDD')
    `);
    
    for (const row of result.rows) {
      await pool.query(`DROP TABLE IF EXISTS "${row.tablename}"`);
    }
  } catch (error) {
    console.error('Error limpiando backups:', error);
  }
}

/**
 * Restaurar datos de tracking desde el backup más reciente
 */
async function restoreTrackingData() {
  try {
    console.log('Restaurando datos de tracking...');
    
    // Encontrar el backup más reciente
    const result = await pool.query(`
      SELECT tablename FROM pg_tables 
      WHERE tablename LIKE 'SAP_Maestro_Purchase_Orders_Backup_%'
      ORDER BY tablename DESC 
      LIMIT 1
    `);
    
    if (result.rows.length === 0) {
      console.log('No se encontraron backups para restaurar');
      return;
    }
    
    const backupTableName = result.rows[0].tablename;
    
    // Restaurar datos de tracking
    const restoreQuery = `
      UPDATE "SAP_Maestro_Purchase_Orders" AS main
      SET 
        "SearatesStatus" = backup."SearatesStatus",
        "tracking_location" = backup."tracking_location",
        "tracking_eta" = backup."tracking_eta",
        "JsonResponse" = backup."JsonResponse",
        "UpdateDateSearates" = backup."UpdateDateSearates",
        "container_size" = backup."container_size",
        "place_of_dispatch" = backup."place_of_dispatch",
        "destination" = backup."destination",
        "message" = backup."message"
      FROM "${backupTableName}" AS backup
      WHERE main."ordernumber" = backup."ordernumber"
        AND main."masterblnumber" = backup."masterblnumber"
        AND main."containernumber" = backup."containernumber"
        AND (
          backup."SearatesStatus" IS NOT NULL 
          OR backup."tracking_location" IS NOT NULL 
          OR backup."tracking_eta" IS NOT NULL
          OR backup."JsonResponse" IS NOT NULL
          OR backup."container_size" IS NOT NULL
          OR backup."place_of_dispatch" IS NOT NULL
          OR backup."destination" IS NOT NULL
          OR backup."message" IS NOT NULL
        );
    `;
    
    const updateResult = await pool.query(restoreQuery);
    
  } catch (error) {
    console.error('Error restaurando datos de tracking:', error);
    throw error;
  }
}

module.exports = { 
  pool, 
  saveSAPDataManual,
  saveSAPDataAutomatic,
  truncateTable,
  createStoredProcedures,
  backupTrackingData,
  cleanupOldBackups,
  restoreTrackingData
}; 