const XLSX = require('xlsx');
const { Pool } = require('pg');
const { pg } = require('../../config');

const pool = new Pool(pg);

/**
 * Servicio para procesar archivos Excel de amortización
 */
class ExcelAmortizationService {
  
  /**
   * Procesar archivo (Excel o CSV) de amortización
   * @param {Buffer} fileBuffer - Buffer del archivo
   * @param {string} loanNumber - Número del préstamo
   * @param {string} fileName - Nombre del archivo
   * @returns {Object} Resultado del procesamiento
   */
  static async processExcelAmortization(fileBuffer, loanNumber, fileName = '', company) {
    try {
      console.log(`[INFO] Procesando archivo de amortización: ${fileName || 'archivo'} para préstamo: ${loanNumber}, company: ${company}`);
      
      let jsonData;
      
      // Detectar tipo de archivo y procesar según corresponda
      if (fileName.toLowerCase().endsWith('.csv')) {
        jsonData = await this.processCSVFile(fileBuffer);
      } else {
        jsonData = await this.processExcelFile(fileBuffer);
      }
      
      console.log(`[DEBUG] Archivo leído: ${jsonData.length} filas`);
      
      // Validar estructura del archivo
      const validationResult = this.validateExcelStructure(jsonData);
      if (!validationResult.isValid) {
        return {
          success: false,
          error: validationResult.error,
          data: null
        };
      }
      
      // Procesar datos del archivo
      const amortizationData = this.parseExcelData(jsonData, loanNumber);
      
      // Guardar en base de datos
      const saveResult = await this.saveAmortizationFromExcel(amortizationData, loanNumber, company);
      
      return {
        success: true,
        message: `Amortización cargada exitosamente: ${amortizationData.length} cuotas`,
        data: {
          loanNumber,
          totalInstallments: amortizationData.length,
          totalAmount: amortizationData.reduce((sum, installment) => sum + installment.totalQuota, 0),
          firstInstallment: amortizationData[0]?.periodEndDate,
          lastInstallment: amortizationData[amortizationData.length - 1]?.periodEndDate,
          fileType: fileName.toLowerCase().endsWith('.csv') ? 'CSV' : 'Excel'
        }
      };
      
    } catch (error) {
      console.error('[ERROR] Error procesando archivo:', error);
      return {
        success: false,
        error: `Error procesando archivo: ${error.message}`,
        data: null
      };
    }
  }
  
  /**
   * Procesar archivo Excel
   * @param {Buffer} fileBuffer - Buffer del archivo Excel
   * @returns {Array} Datos en formato JSON
   */
  static async processExcelFile(fileBuffer) {
    const workbook = XLSX.read(fileBuffer, { type: 'buffer' });
    const sheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[sheetName];
    
    return XLSX.utils.sheet_to_json(worksheet, { 
      header: 1, // Usar primera fila como headers
      defval: null 
    });
  }
  
  /**
   * Procesar archivo CSV
   * @param {Buffer} fileBuffer - Buffer del archivo CSV
   * @returns {Array} Datos en formato JSON
   */
  static async processCSVFile(fileBuffer) {
    const csvContent = fileBuffer.toString('utf8');
    const lines = csvContent.split('\n').filter(line => line.trim() !== '');
    
    if (lines.length === 0) {
      return [];
    }
    
    // Parsear CSV manualmente
    const result = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (line) {
        // Dividir por comas, manejando comillas
        const row = this.parseCSVLine(line);
        result.push(row);
      }
    }
    
    return result;
  }
  
  /**
   * Parsear línea CSV manejando comillas
   * @param {string} line - Línea CSV
   * @returns {Array} Array de valores
   */
  static parseCSVLine(line) {
    const result = [];
    let current = '';
    let inQuotes = false;
    
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      
      if (char === '"') {
        inQuotes = !inQuotes;
      } else if (char === ',' && !inQuotes) {
        result.push(current.trim());
        current = '';
      } else {
        current += char;
      }
    }
    
    result.push(current.trim());
    return result;
  }
  
  /**
   * Validar estructura del archivo Excel
   * @param {Array} jsonData - Datos del Excel convertidos a JSON
   * @returns {Object} Resultado de validación
   */
  static validateExcelStructure(jsonData) {
    if (!jsonData || jsonData.length < 2) {
      return {
        isValid: false,
        error: 'El archivo Excel debe tener al menos 2 filas (header + datos)'
      };
    }
    
    const headers = jsonData[0];
    const requiredColumns = [
      'Cuota', 
      'Fecha Vencimiento', 
      'Dias', 
      'Capital', 
      'Interes', 
      'Total Cuota', 
      // Aceptar cualquiera de estas variantes para saldo
      ['Saldo Insoluto', 'Saldo', 'Balance'], 
      'Tasa', 
      'TEA'
    ];
    
    // Verificar que existan las columnas requeridas
    const normalizedHeaders = headers.map(h => (h ? h.toString().toLowerCase().trim() : ''));
    const missingColumns = requiredColumns.reduce((missing, col) => {
      if (Array.isArray(col)) {
        // Para arrays, buscar si alguna variante coincide exactamente o está contenida en algún header
        const found = col.some(variant => {
          const variantLower = variant.toLowerCase();
          return normalizedHeaders.some(h => h === variantLower || h.includes(variantLower) || variantLower.includes(h));
        });
        if (!found) missing.push(col[0]);
      } else {
        const colLower = col.toLowerCase();
        const found = normalizedHeaders.some(h => h === colLower || h.includes(colLower) || colLower.includes(h));
        if (!found) missing.push(col);
      }
      return missing;
    }, []);
    
    if (missingColumns.length > 0) {
      return {
        isValid: false,
        error: `Faltan las siguientes columnas requeridas: ${missingColumns.join(', ')}`
      };
    }
    
    // Verificar que haya datos (no solo headers)
    if (jsonData.length < 2) {
      return {
        isValid: false,
        error: 'El archivo Excel no contiene datos de amortización'
      };
    }
    
    return { isValid: true };
  }
  
  /**
   * Parsear datos del Excel a formato de amortización
   * @param {Array} jsonData - Datos del Excel
   * @param {string} loanNumber - Número del préstamo
   * @returns {Array} Datos de amortización procesados
   */
  static parseExcelData(jsonData, loanNumber) {
    const headers = jsonData[0];
    const dataRows = jsonData.slice(1);
    
    // Mapear índices de columnas
    const columnMap = this.mapColumnIndices(headers);
    
    const amortizationData = dataRows.map((row, index) => {
      const quotaNumber = parseInt(row[columnMap.cuota]) || (index + 1);
      const fechaVencimiento = this.parseDate(row[columnMap.fechaVencimiento]);
      const days = parseInt(row[columnMap.dias]) || 30;
      const capitalPayment = parseFloat(row[columnMap.capital]) || 0;
      const interestPayment = parseFloat(row[columnMap.interes]) || 0;
      const totalQuota = parseFloat(row[columnMap.totalCuota]) || 0;
      const capitalBalance = parseFloat(
        row[(columnMap.saldoInsoluto ?? columnMap.saldo ?? columnMap.balance)]
      ) || 0;
      const rate = parseFloat(row[columnMap.tasa]) || 0;
      const TEA = parseFloat(row[columnMap.tea]) || 0;
      const paidRaw = columnMap.paid !== undefined ? row[columnMap.paid] : null;
      const paid = typeof paidRaw === 'string'
        ? ['true','1','si','sí','yes','y','x'].includes(paidRaw.toLowerCase().trim())
        : Boolean(paidRaw);
      
      return {
        loanNumber,
        quotaNumber,
        periodEndDate: fechaVencimiento,
        days: days,
        capitalPayment,
        interestPayment,
        totalQuota,
        capitalBalance,
        rate: rate,
        TEA: TEA,
        Paid: paid || false
      };
    });
    
    console.log(`[DEBUG] Datos parseados: ${amortizationData.length} cuotas`);
    return amortizationData;
  }
  
  /**
   * Mapear índices de columnas del Excel
   * @param {Array} headers - Headers del Excel
   * @returns {Object} Mapa de índices
   */
  static mapColumnIndices(headers) {
    const map = {};
    
    headers.forEach((header, index) => {
      if (!header) return;
      
      const headerStr = header.toString().toLowerCase().trim();
      
      // Mapeo más específico y ordenado
      if (headerStr === 'cuota') {
        map.cuota = index;
      } else if (headerStr === 'fecha vencimiento') {
        map.fechaVencimiento = index;
      } else if (headerStr === 'días' || headerStr === 'dias') {
        map.dias = index;
      } else if (headerStr === 'capital') {
        map.capital = index;
      } else if (headerStr === 'interés' || headerStr === 'interes') {
        map.interes = index;
      } else if (headerStr === 'total cuota') {
        map.totalCuota = index;
      } else if (headerStr === 'saldo insoluto' || headerStr === 'saldo' || headerStr === 'balance') {
        // Aceptar diferentes variantes para saldo
        if (headerStr === 'saldo insoluto') map.saldoInsoluto = index;
        if (headerStr === 'saldo') map.saldo = index;
        if (headerStr === 'balance') map.balance = index;
      } else if (headerStr === 'tasa') {
        map.tasa = index;
      } else if (headerStr === 'tea') {
        map.tea = index;
      } else if (headerStr === 'paid' || headerStr === 'pagado') {
        map.paid = index;
      }
    });
    
    return map;
  }
  
  /**
   * Parsear fecha desde Excel
   * @param {*} dateValue - Valor de fecha del Excel
   * @returns {string} Fecha en formato YYYY-MM-DD
   */
  static parseDate(dateValue) {
    if (!dateValue) return null;
    
    // Si es un número (días desde 1900), convertir a fecha
    if (typeof dateValue === 'number') {
      const date = new Date((dateValue - 25569) * 86400 * 1000);
      return date.toISOString().split('T')[0];
    }
    
    // Si es string, intentar parsear
    if (typeof dateValue === 'string') {
      const date = new Date(dateValue);
      if (!isNaN(date.getTime())) {
        return date.toISOString().split('T')[0];
      }
    }
    
    // Si es objeto Date
    if (dateValue instanceof Date) {
      return dateValue.toISOString().split('T')[0];
    }
    
    return null;
  }
  
  /**
   * Guardar amortización desde Excel en base de datos
   * @param {Array} amortizationData - Datos de amortización
   * @param {string} loanNumber - Número del préstamo
   * @returns {Object} Resultado del guardado
   */
  static async saveAmortizationFromExcel(amortizationData, loanNumber, company) {
    try {
      console.log(`[INFO] Guardando amortización desde Excel para préstamo: ${loanNumber}, company: ${company}`);
      
      // Para Excel, invalidar TODAS las amortizaciones anteriores (incluyendo pagadas)
      await this.invalidateAllAmortizations(loanNumber, company);
      
      // Guardar directamente en la base de datos sin preservar cuotas pagadas
      await this.insertAmortizationDirectly(amortizationData, loanNumber, company);
      
      console.log(`[INFO] Amortización desde Excel guardada exitosamente: ${amortizationData.length} cuotas`);
      
      return {
        success: true,
        message: `Amortización guardada: ${amortizationData.length} cuotas`
      };
      
    } catch (error) {
      console.error('[ERROR] Error guardando amortización desde Excel:', error);
      throw error;
    }
  }
  
  /**
   * Invalidar TODAS las amortizaciones del préstamo (incluyendo pagadas)
   * @param {string} loanNumber - Número del préstamo
   */
  static async invalidateAllAmortizations(loanNumber, company) {
    try {
      await pool.query(`
        UPDATE "Maestro_Amortizaciones" 
        SET valid = false
        WHERE prestamo_number = $1
          AND company = $2
      `, [loanNumber, company]);
      
      console.log(`[INFO] Todas las amortizaciones invalidadas para préstamo: ${loanNumber}, company: ${company}`);
    } catch (error) {
      console.error('[ERROR] Error invalidando amortizaciones:', error);
      throw error;
    }
  }
  
  /**
   * Insertar amortización directamente en la base de datos
   * @param {Array} amortizationData - Datos de amortización
   * @param {string} loanNumber - Número del préstamo
   * @param {string} company - Company del préstamo
   */
  static async insertAmortizationDirectly(amortizationData, loanNumber, company) {
    try {
      await pool.query('BEGIN');
      
      for (const [index, installment] of amortizationData.entries()) {
        const period = index + 1;
        
        const insertQuery = `
          INSERT INTO "Maestro_Amortizaciones" (
            prestamo_number, quota_number, fecha_vencimiento, days, capital, interest, 
            total_quota, capital_balance, rate, "TEA", valid, "Paid", company
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
        `;
        
        const values = [
          loanNumber,
          period,
          installment.periodEndDate,
          installment.days,
          installment.capitalPayment,
          installment.interestPayment,
          installment.totalQuota,
          installment.capitalBalance,
          installment.rate,
          installment.TEA,
          true,  // valid = true
          Boolean(installment.Paid) === true,  // Paid según archivo (default false)
          company
        ];
        
        await pool.query(insertQuery, values);
      }
      
      await pool.query('COMMIT');
      console.log(`[INFO] ${amortizationData.length} cuotas insertadas directamente`);
      
    } catch (error) {
      await pool.query('ROLLBACK');
      console.error('[ERROR] Error insertando amortización:', error);
      throw error;
    }
  }
  
}

module.exports = ExcelAmortizationService;
