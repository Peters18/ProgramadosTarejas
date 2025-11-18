const { Pool } = require('pg');
const { pg } = require('../config');
const fs = require('fs');
const path = require('path');

const pool = new Pool(pg);

/**
 * Servicio centralizado para manejo de base de datos
 * Refactorización de queries quemados a procedimientos almacenados
 */
class DatabaseService {
  
  /**
   * Inicializar procedimientos almacenados
   */
  static async initializeProcedures() {
    try {
      console.log('Inicializando procedimientos almacenados...');
      
      // Leer archivo de procedimientos
      const proceduresPath = path.join(__dirname, '../database/procedures.sql');
      const proceduresSQL = fs.readFileSync(proceduresPath, 'utf8');
      
      // Ejecutar procedimientos
      await pool.query(proceduresSQL);
      console.log('Procedimientos almacenados inicializados exitosamente');
      
    } catch (error) {
      console.error('Error inicializando procedimientos:', error.message);
      throw error;
    }
  }

  // =====================================================
  // MÉTODOS PARA TRACKING
  // =====================================================

  /**
   * Obtener órdenes que necesitan tracking
   */
  static async getOrdersForTracking() {
    try {
      const result = await pool.query('SELECT * FROM get_orders_for_tracking()');
      return result.rows;
    } catch (error) {
      console.error('Error obteniendo órdenes para tracking:', error.message);
      throw error;
    }
  }

  /**
   * Obtener órdenes que necesitan tracking con límite
   */
  static async getOrdersForTrackingLimited(limit) {
    try {
      const result = await pool.query('SELECT * FROM get_orders_for_tracking_limited($1)', [limit]);
      return result.rows;
    } catch (error) {
      console.error('Error obteniendo órdenes limitadas para tracking:', error.message);
      throw error;
    }
  }

  /**
   * Obtener información detallada de una orden para tracking
   */
  static async getPurchaseOrderForTracking(ordernumber) {
    try {
      const result = await pool.query('SELECT * FROM get_purchase_order_for_tracking($1)', [ordernumber]);
      return result.rows;
    } catch (error) {
      console.error('Error obteniendo orden para tracking:', error.message);
      throw error;
    }
  }

  /**
   * Actualizar información de tracking desde Searates
   */
  static async updateTrackingInfoFromSearates(data) {
    try {
      const {
        ordernumber,
        status,
        location,
        eta,
        jsonResponse,
        placeOfDispatch,
        destination,
        message
      } = data;

      await pool.query(
        'SELECT update_tracking_info_from_searates($1, $2, $3, $4, $5, $6, $7, $8)',
        [
          ordernumber,
          status || null,
          location || null,
          eta || null,
          jsonResponse || null,
          placeOfDispatch || null,
          destination || null,
          message || null
        ]
      );
    } catch (error) {
      console.error('Error actualizando tracking desde Searates:', error.message);
      throw error;
    }
  }

  /**
   * Guardar únicamente la respuesta JSON de tracking
   */
  static async saveTrackingJsonResponse(data) {
    try {
      const { ordernumber, jsonResponse, message } = data;

      await pool.query(
        'SELECT save_tracking_json_response($1, $2, $3)',
        [
          ordernumber,
          jsonResponse || null,
          message || null
        ]
      );
    } catch (error) {
      console.error('Error guardando respuesta JSON de tracking:', error.message);
      throw error;
    }
  }

  /**
   * Actualizar tamaño de contenedor desde tracking
   */
  static async updateContainerSizeFromTracking(data) {
    try {
      const { ordernumber, containernumber, containerSize } = data;

      const result = await pool.query(
        'SELECT update_container_size_from_tracking($1, $2, $3)',
        [
          ordernumber,
          containernumber,
          containerSize || null
        ]
      );

      return result.rows[0]?.update_container_size_from_tracking || 0;
    } catch (error) {
      console.error('Error actualizando tamaño de contenedor:', error.message);
      throw error;
    }
  }

  // =====================================================
  // MÉTODOS PARA AMORTIZACIONES
  // =====================================================

  /**
   * Obtener cuotas pagadas de un préstamo
   */
  static async getPaidInstallments(loanNumber, company) {
    try {
      const result = await pool.query('SELECT * FROM get_paid_installments($1, $2)', [loanNumber, company]);
      return result.rows;
    } catch (error) {
      console.error('Error obteniendo cuotas pagadas:', error.message);
      throw error;
    }
  }

  /**
   * Obtener amortización válida de un préstamo
   */
  static async getValidAmortization(loanNumber, company) {
    try {
      const result = await pool.query('SELECT * FROM get_valid_amortization($1, $2)', [loanNumber, company]);
      return result.rows;
    } catch (error) {
      console.error('Error obteniendo amortización válida:', error.message);
      throw error;
    }
  }

  /**
   * Obtener cuotas pendientes de un préstamo
   */
  static async getPendingInstallments(loanNumber, company) {
    try {
      const result = await pool.query('SELECT * FROM get_pending_installments($1, $2)', [loanNumber, company]);
      return result.rows;
    } catch (error) {
      console.error('Error obteniendo cuotas pendientes:', error.message);
      throw error;
    }
  }

  /**
   * Obtener pagos agrupados por cuota para un préstamo
   * @param {string} loanNumber - Número del préstamo (prestamo_id)
   * @returns {Promise<Map>} Map con quota_number como key y array de pagos como value
   */
  static async getPaymentsByQuota(loanNumber) {
    try {
      const result = await pool.query('SELECT * FROM get_payments_by_quota($1)', [loanNumber]);
      
      // Agrupar pagos por quota_number
      const paymentsMap = new Map();
      
      result.rows.forEach(row => {
        const quotaNumber = row.quota_number;
        
        if (!paymentsMap.has(quotaNumber)) {
          paymentsMap.set(quotaNumber, []);
        }
        
        paymentsMap.get(quotaNumber).push({
          id: row.id,
          payDate: row.pay_date,
          prestamoId: row.prestamo_id,
          quotaNumber: row.quota_number,
          capital: parseFloat(row.capital || 0),
          interest: parseFloat(row.interest || 0),
          valid: row.valid,
          invoiceResult: row.invoice_result
        });
      });
      
      return paymentsMap;
    } catch (error) {
      console.error('Error obteniendo pagos por cuota:', error.message);
      throw error;
    }
  }

  /**
   * Marcar cuotas como pagadas
   */
  static async markInstallmentsAsPaid(loanNumber, periods) {
    try {
      const result = await pool.query('SELECT mark_installments_as_paid($1, $2)', [loanNumber, periods]);
      return result.rows[0].mark_installments_as_paid;
    } catch (error) {
      console.error('Error marcando cuotas como pagadas:', error.message);
      throw error;
    }
  }

  /**
   * Invalidar amortizaciones anteriores
   */
  static async invalidatePreviousAmortizations(loanNumber, company) {
    try {
      const result = await pool.query('SELECT invalidate_previous_amortizations($1, $2)', [loanNumber, company]);
      return result.rows[0].invalidate_previous_amortizations;
    } catch (error) {
      console.error('Error invalidando amortizaciones anteriores:', error.message);
      throw error;
    }
  }

  // =====================================================
  // MÉTODOS PARA PRÉSTAMOS
  // =====================================================

  /**
   * Verificar si existe un préstamo
   */
  static async checkLoanExists(loanId) {
    try {
      const result = await pool.query('SELECT check_loan_exists($1)', [loanId]);
      return result.rows[0].check_loan_exists;
    } catch (error) {
      console.error('Error verificando existencia de préstamo:', error.message);
      throw error;
    }
  }

  /**
   * Insertar préstamo
   */
  static async insertLoan(loanData) {
    try {
      const {
        company, prestamo_id, factura_id, c_proveedor, n_proveedor,
        f_creacion, f_invoice, f_modificacion, f_inicial, f_final,
        category_id, category_text, prestamo_type_id, prestamo_type_text,
        monto_neto, monto_bruto
      } = loanData;

      const result = await pool.query('SELECT insert_loan($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)', [
        company, prestamo_id, factura_id, c_proveedor, n_proveedor,
        f_creacion, f_invoice, f_modificacion, f_inicial, f_final,
        category_id, category_text, prestamo_type_id, prestamo_type_text,
        monto_neto, monto_bruto
      ]);
      
      return result.rows[0].insert_loan;
    } catch (error) {
      console.error('Error insertando préstamo:', error.message);
      throw error;
    }
  }

  /**
   * Actualizar préstamo
   */
  static async updateLoan(loanData) {
    try {
      const {
        prestamo_id, company, factura_id, c_proveedor, n_proveedor,
        f_creacion, f_invoice, f_modificacion, f_inicial, f_final,
        category_id, category_text, prestamo_type_id, prestamo_type_text,
        monto_neto, monto_bruto
      } = loanData;

      const result = await pool.query('SELECT update_loan($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)', [
        prestamo_id, company, factura_id, c_proveedor, n_proveedor,
        f_creacion, f_invoice, f_modificacion, f_inicial, f_final,
        category_id, category_text, prestamo_type_id, prestamo_type_text,
        monto_neto, monto_bruto
      ]);
      
      return result.rows[0].update_loan;
    } catch (error) {
      console.error('Error actualizando préstamo:', error.message);
      throw error;
    }
  }

  // =====================================================
  // MÉTODOS PARA ÓRDENES DE COMPRA
  // =====================================================

  /**
   * Insertar orden de compra
   */
  static async insertPurchaseOrder(orderData) {
    try {
      const {
        ordernumber, company, balance, masterblnumber, shippingcode,
        searates_status, tracking_location, tracking_eta, json_response,
        update_date_searates, creation_date, last_change_datetime,
        supplier, supplier_name, purchase_order_category, purchase_order_category_text,
        purchase_order_type, purchase_order_type_text, gross_amount, net_amount
      } = orderData;

      const result = await pool.query('SELECT insert_purchase_order($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)', [
        ordernumber, company, balance, masterblnumber, shippingcode,
        searates_status, tracking_location, tracking_eta, json_response,
        update_date_searates, creation_date, last_change_datetime,
        supplier, supplier_name, purchase_order_category, purchase_order_category_text,
        purchase_order_type, purchase_order_type_text, gross_amount, net_amount
      ]);
      
      return result.rows[0].insert_purchase_order;
    } catch (error) {
      console.error('Error insertando orden de compra:', error.message);
      throw error;
    }
  }

  /**
   * Actualizar orden de compra
   */
  static async updatePurchaseOrder(orderData) {
    try {
      const {
        ordernumber, company, balance, masterblnumber, shippingcode,
        searates_status, tracking_location, tracking_eta, json_response,
        update_date_searates, creation_date, last_change_datetime,
        supplier, supplier_name, purchase_order_category, purchase_order_category_text,
        purchase_order_type, purchase_order_type_text, gross_amount, net_amount
      } = orderData;

      const result = await pool.query('SELECT update_purchase_order($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)', [
        ordernumber, company, balance, masterblnumber, shippingcode,
        searates_status, tracking_location, tracking_eta, json_response,
        update_date_searates, creation_date, last_change_datetime,
        supplier, supplier_name, purchase_order_category, purchase_order_category_text,
        purchase_order_type, purchase_order_type_text, gross_amount, net_amount
      ]);
      
      return result.rows[0].update_purchase_order;
    } catch (error) {
      console.error('Error actualizando orden de compra:', error.message);
      throw error;
    }
  }

  // =====================================================
  // MÉTODOS PARA BACKUP Y RESTAURACIÓN
  // =====================================================

  /**
   * Crear backup de tracking
   */
  static async createTrackingBackup(backupTableName) {
    try {
      const result = await pool.query('SELECT create_tracking_backup($1)', [backupTableName]);
      return result.rows[0].create_tracking_backup;
    } catch (error) {
      console.error('Error creando backup de tracking:', error.message);
      throw error;
    }
  }

  /**
   * Restaurar tracking desde backup
   */
  static async restoreTrackingFromBackup(backupTableName) {
    try {
      const result = await pool.query('SELECT restore_tracking_from_backup($1)', [backupTableName]);
      return result.rows[0].restore_tracking_from_backup;
    } catch (error) {
      console.error('Error restaurando tracking desde backup:', error.message);
      throw error;
    }
  }

  /**
   * Limpiar backups antiguos
   */
  static async cleanupOldBackups() {
    try {
      const result = await pool.query('SELECT cleanup_old_backups()');
      return result.rows[0].cleanup_old_backups;
    } catch (error) {
      console.error('Error limpiando backups antiguos:', error.message);
      throw error;
    }
  }

  // =====================================================
  // MÉTODOS DE UTILIDAD
  // =====================================================

  /**
   * Verificar si una tabla existe
   */
  static async tableExists(tableName) {
    try {
      const result = await pool.query('SELECT table_exists($1)', [tableName]);
      return result.rows[0].table_exists;
    } catch (error) {
      console.error('Error verificando existencia de tabla:', error.message);
      throw error;
    }
  }

  /**
   * Obtener estadísticas de una tabla
   */
  static async getTableStats(tableName) {
    try {
      const result = await pool.query('SELECT * FROM get_table_stats($1)', [tableName]);
      return result.rows[0];
    } catch (error) {
      console.error('Error obteniendo estadísticas de tabla:', error.message);
      throw error;
    }
  }

  /**
   * Ejecutar query personalizado (solo para casos especiales)
   */
  static async executeQuery(query, params = []) {
    try {
      const result = await pool.query(query, params);
      return result;
    } catch (error) {
      console.error('Error ejecutando query personalizado:', error.message);
      throw error;
    }
  }

  /**
   * Cerrar conexión
   */
  static async close() {
    try {
      await pool.end();
      console.log('Conexión a base de datos cerrada');
    } catch (error) {
      console.error('Error cerrando conexión:', error.message);
      throw error;
    }
  }
}

module.exports = DatabaseService;
