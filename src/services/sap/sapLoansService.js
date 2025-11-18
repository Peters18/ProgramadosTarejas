const axios = require('axios');
const { sap, pg } = require('../../config');
const { Pool } = require('pg');

const pool = new Pool(pg);

/**
 * Convertir fecha de SAP a formato PostgreSQL
 * @param {string} sapDate - Fecha en formato SAP (/Date(timestamp)/)
 * @returns {string} - Fecha en formato YYYY-MM-DD
 */
function convertSAPDate(sapDate) {
  if (!sapDate) return null;
  
  // Si viene en formato /Date(timestamp)/
  if (sapDate.startsWith('/Date(') && sapDate.endsWith(')/')) {
    const timestamp = parseInt(sapDate.replace('/Date(', '').replace(')/', ''));
    const date = new Date(timestamp);
    return date.toISOString().split('T')[0];
  }
  
  // Si viene en formato legible "DD.MM.YYYY HH:mm:ss UTC-X"
  if (sapDate.includes('.')) {
    const parts = sapDate.split(' ')[0].split('.');
    if (parts.length === 3) {
      const day = parts[0];
      const month = parts[1];
      const year = parts[2];
      return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
    }
  }
  
  // Intentar parsear otros formatos de fecha
  try {
    const date = new Date(sapDate);
    if (!isNaN(date.getTime())) {
      return date.toISOString().split('T')[0];
    }
  } catch (error) {
    // Silenciar error de parsing
  }
  
  return null;
}

/**
 * Generar filtro para obtener préstamos del día actual
 */
function generateFilter() {
  const now = new Date();
  const today = now.toLocaleDateString('en-CA', { timeZone: 'America/Tegucigalpa' });
  
  // Filtrar por fecha de última modificación del día actual Y por categoría específica
  const dateFilter = `(CLAST_CHANGE_DATE_TIME ge '${today}T00:00:00')`;
  const categoryFilter = `(Cs1ANsE53483ACF9DF999 eq '102')`;
  
  // Combinar ambos filtros con AND
  const filter = `${dateFilter} and ${categoryFilter}`;
  
  console.log(`Filtro generado para préstamos: ${filter}`);
  console.log(`Fecha de filtro: ${today}`);
  return filter;
}

/**
 * Obtener préstamos desde SAP ByDesign
 */
async function fetchLoans() {
  try {
    console.log('Consultando préstamos desde SAP ByDesign...');
    
    const filter = generateFilter();
    const url = `https://my427722.businessbydesign.cloud.sap/sap/byd/odata/ana_businessanalytics_analytics.svc/RPZ297B9F3F0BF5291DC4EC53QueryResults`;
    const params = {
      $select: 'CSELLER,TSELLER,CBUYER,CINVOICE_UUID,CREF_CIV,Cs1ANsE53483ACF9DF999,Ts1ANsE53483ACF9DF999,CLAST_CHANGE_DATE_TIME,CCREATION_DATE,CINVOICE_DATE,Cs1ANsFB2AB090CED0608,Ts1ANsFB2AB090CED0608,CINVOICING_PERIOD_START_DATE,CINVOICING_PERIOD_END_DATE,KCGROSS_AMOUNT,KCNET_AMOUNT',
      $filter: filter,
      $top: 999999,
      $format: 'json'
    };
    
    console.log(`URL de consulta: ${url}`);
    console.log(`Parámetros: ${JSON.stringify(params)}`);
    
    const response = await axios.get(url, {
      params,
      auth: {
        username: sap.user,
        password: sap.password
      },
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/json'
      }
    });
    
    if (response.data && response.data.d && response.data.d.results) {
      const loans = response.data.d.results;
      console.log(`Se obtuvieron ${loans.length} préstamos`);
      
      // Log de los primeros préstamos para debugging
      if (loans.length > 0) {
        console.log('Primeros préstamos obtenidos:');
        loans.slice(0, 3).forEach((loan, index) => {
          console.log(`${index + 1}. ID: ${loan.CREF_CIV}, Proveedor: ${loan.TSELLER}, Monto: ${loan.KCNET_AMOUNT}, Fecha: ${loan.CCREATION_DATE}`);
        });
      }
      
      return loans;
    } else {
      console.log('No se encontraron préstamos para el día actual');
      return [];
    }
    
  } catch (error) {
    console.error('Error obteniendo préstamos:', error.message);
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
 * Guardar préstamos en la base de datos (UPDATE/INSERT - igual que automático)
 */
async function saveLoansManual(loans) {
  try {
    console.log(`Guardando ${loans.length} préstamos (modo manual - UPDATE/INSERT)...`);
    
    // Usar la misma lógica que el modo automático
    return await saveLoansAutomatic(loans);
    
  } catch (error) {
    console.error('Error guardando préstamos:', error.message);
    throw error;
  }
}

/**
 * Actualizar préstamos existentes (UPDATE)
 */
async function saveLoansAutomatic(loans) {
  try {
    console.log(`Actualizando ${loans.length} préstamos (modo automático - UPDATE)...`);
    
    let updatedCount = 0;
    let insertedCount = 0;
    
    for (const loan of loans) {
      try {
        // Verificar si el préstamo ya existe
        const checkQuery = 'SELECT "prestamo_id" FROM "SAP_Maestro_Prestamos" WHERE "prestamo_id" = $1';
        const checkResult = await pool.query(checkQuery, [loan.CREF_CIV]);
        
        if (checkResult.rows.length > 0) {
          // Actualizar préstamo existente
          const updateQuery = `
            UPDATE "SAP_Maestro_Prestamos" 
            SET 
              "company" = $2,
              "factura_id" = $3,
              "c_proveedor" = $4,
              "n_proveedor" = $5,
              "f_creacion" = $6,
              "f_invoice" = $7,
              "f_modificacion" = $8,
              "f_inicial" = $9,
              "f_final" = $10,
              "category_id" = $11,
              "category_text" = $12,
              "prestamo_type_id" = $13,
              "prestamo_type_text" = $14,
              "monto_neto" = $15,
              "monto_bruto" = $16
            WHERE "prestamo_id" = $1
          `;
          
          const fModificacion = convertSAPDate(loan.CLAST_CHANGE_DATE_TIME);
          
          const params = [
            loan.CREF_CIV || null,
            loan.CBUYER || null,
            loan.CINVOICE_UUID || null,
            loan.CSELLER || null,
            loan.TSELLER || null,
            convertSAPDate(loan.CCREATION_DATE),
            convertSAPDate(loan.CINVOICE_DATE),
            fModificacion,
            convertSAPDate(loan.CINVOICING_PERIOD_START_DATE),
            convertSAPDate(loan.CINVOICING_PERIOD_END_DATE),
            loan.Cs1ANsE53483ACF9DF999 ? parseInt(loan.Cs1ANsE53483ACF9DF999) : null,
            loan.Ts1ANsE53483ACF9DF999 || null,
            loan.Cs1ANsFB2AB090CED0608 ? parseInt(loan.Cs1ANsFB2AB090CED0608) : null,
            loan.Ts1ANsFB2AB090CED0608 || null,
            loan.KCNET_AMOUNT ? parseFloat(loan.KCNET_AMOUNT) : null,
            loan.KCGROSS_AMOUNT ? parseFloat(loan.KCGROSS_AMOUNT) : null
          ];
          
          await pool.query(updateQuery, params);
          updatedCount++;
          
        } else {
          // Insertar nuevo préstamo
          const insertQuery = `
            INSERT INTO "SAP_Maestro_Prestamos" (
              "company",
              "prestamo_id",
              "factura_id",
              "c_proveedor",
              "n_proveedor",
              "f_creacion",
              "f_invoice",
              "f_modificacion",
              "f_inicial",
              "f_final",
              "category_id",
              "category_text",
              "prestamo_type_id",
              "prestamo_type_text",
              "monto_neto",
              "monto_bruto"
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
          `;
          
          const fModificacion = convertSAPDate(loan.CLAST_CHANGE_DATE_TIME);
          
          const params = [
            loan.CBUYER || null,
            loan.CREF_CIV || null,
            loan.CINVOICE_UUID || null,
            loan.CSELLER || null,
            loan.TSELLER || null,
            convertSAPDate(loan.CCREATION_DATE),
            convertSAPDate(loan.CINVOICE_DATE),
            fModificacion,
            convertSAPDate(loan.CINVOICING_PERIOD_START_DATE),
            convertSAPDate(loan.CINVOICING_PERIOD_END_DATE),
            loan.Cs1ANsE53483ACF9DF999 ? parseInt(loan.Cs1ANsE53483ACF9DF999) : null,
            loan.Ts1ANsE53483ACF9DF999 || null,
            loan.Cs1ANsFB2AB090CED0608 ? parseInt(loan.Cs1ANsFB2AB090CED0608) : null,
            loan.Ts1ANsFB2AB090CED0608 || null,
            loan.KCNET_AMOUNT ? parseFloat(loan.KCNET_AMOUNT) : null,
            loan.KCGROSS_AMOUNT ? parseFloat(loan.KCGROSS_AMOUNT) : null
          ];
          
          await pool.query(insertQuery, params);
          insertedCount++;
        }
        
      } catch (error) {
        console.error(`Error procesando préstamo ${loan.CREF_CIV}:`, error.message);
      }
    }
    
    console.log(`Procesamiento completado: ${updatedCount} actualizados, ${insertedCount} insertados`);
    return { success: true, updated: updatedCount, inserted: insertedCount };
    
  } catch (error) {
    console.error('Error actualizando préstamos:', error.message);
    throw error;
  }
}

/**
 * Limpiar backups antiguos (mantener solo los últimos 5)
 */
async function cleanupOldBackups() {
  try {
    console.log('Limpiando backups antiguos de préstamos...');
    
    const result = await pool.query(`
      SELECT tablename FROM pg_tables 
      WHERE tablename LIKE 'SAP_Maestro_Prestamos_Backup_%'
      ORDER BY tablename DESC
    `);
    
    if (result.rows.length > 5) {
      const tablesToDelete = result.rows.slice(5).map(row => row.tablename);
      
      for (const tableName of tablesToDelete) {
        await pool.query(`DROP TABLE IF EXISTS "${tableName}"`);
        console.log(`Backup eliminado: ${tableName}`);
      }
    }
    
  } catch (error) {
    console.error('Error limpiando backups:', error);
  }
}

/**
 * Procesar préstamos (función principal)
 */
async function processLoans(isManual = false) {
  try {
    console.log(`Iniciando procesamiento de préstamos (${isManual ? 'manual' : 'automático'})...`);
    
    // Obtener préstamos desde SAP
    const loans = await fetchLoans();
    
    if (loans.length === 0) {
      console.log('No hay préstamos para procesar');
      return { success: true, processed: 0, message: 'No hay préstamos para procesar' };
    }
    
    // Guardar en base de datos
    let result;
    if (isManual) {
      result = await saveLoansManual(loans);
    } else {
      result = await saveLoansAutomatic(loans);
    }
    
    console.log('Procesamiento de préstamos completado exitosamente');
    return result;
    
  } catch (error) {
    console.error('Error procesando préstamos:', error.message);
    throw error;
  }
}

module.exports = {
  fetchLoans,
  saveLoansManual,
  saveLoansAutomatic,
  processLoans,
  generateFilter,
  convertSAPDate
};

