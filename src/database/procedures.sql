-- =====================================================
-- PROCEDIMIENTOS ALMACENADOS Y FUNCIONES
-- ProgramadorTareasJS - Refactorización de Queries
-- =====================================================

-- =====================================================
-- FUNCIONES PARA TRACKING (Searates)
-- =====================================================

-- Función para obtener órdenes que necesitan tracking
CREATE OR REPLACE FUNCTION get_orders_for_tracking()
RETURNS TABLE (
    ordernumber VARCHAR,
    masterblnumber VARCHAR,
    shippingcode VARCHAR,
    searates_status VARCHAR,
    tracking_location VARCHAR,
    tracking_eta TIMESTAMP
) AS $$
BEGIN
    RETURN QUERY
    SELECT DISTINCT ON (T1.ordernumber)
        T1.ordernumber::VARCHAR,
        T1.masterblnumber::VARCHAR,
        T1."shippingcode"::VARCHAR,
        T1."SearatesStatus"::VARCHAR,
        T1.tracking_location::VARCHAR,
        T1.tracking_eta::TIMESTAMP
    FROM "SAP_Maestro_Purchase_Orders" AS T1  
    WHERE T1.balance > 0 
        AND T1.shippingcode IS NOT NULL 
        AND (T1."SearatesStatus" <> 'DELIVERED' OR T1."SearatesStatus" IS NULL)
        AND T1.orderstatus <> 'Cancelado'
    ORDER BY T1.ordernumber DESC;
END;
$$ LANGUAGE plpgsql;

-- Función para obtener órdenes que necesitan tracking con límite (para pruebas)
CREATE OR REPLACE FUNCTION get_orders_for_tracking_limited(limit_count INTEGER)
RETURNS TABLE (
    ordernumber VARCHAR,
    masterblnumber VARCHAR,
    shippingcode VARCHAR,
    searates_status VARCHAR,
    tracking_location VARCHAR,
    tracking_eta TIMESTAMP
) AS $$
BEGIN
    RETURN QUERY
    SELECT DISTINCT ON (T1.ordernumber)
        T1.ordernumber::VARCHAR,
        T1.masterblnumber::VARCHAR,
        T1."shippingcode"::VARCHAR,
        T1."SearatesStatus"::VARCHAR,
        T1.tracking_location::VARCHAR,
        T1.tracking_eta::TIMESTAMP
    FROM "SAP_Maestro_Purchase_Orders" AS T1  
    WHERE T1.balance > 0 
        AND T1.shippingcode IS NOT NULL 
        AND (T1."SearatesStatus" <> 'DELIVERED' OR T1."SearatesStatus" IS NULL)
    ORDER BY T1.ordernumber DESC
    LIMIT limit_count;
END;
$$ LANGUAGE plpgsql;

-- Función para obtener información detallada de una orden para tracking
CREATE OR REPLACE FUNCTION get_purchase_order_for_tracking(p_ordernumber VARCHAR)
RETURNS TABLE (
    ordernumber VARCHAR,
    masterblnumber VARCHAR,
    shippingcode VARCHAR,
    json_response JSON,
    searates_status VARCHAR,
    tracking_location VARCHAR,
    tracking_eta TIMESTAMP,
    place_of_dispatch TEXT,
    destination TEXT,
    message TEXT
) AS $$
BEGIN
    RETURN QUERY
    SELECT 
        T.ordernumber::VARCHAR,
        T.masterblnumber::VARCHAR,
        T."shippingcode"::VARCHAR,
        T."JsonResponse",
        T."SearatesStatus"::VARCHAR,
        T.tracking_location::VARCHAR,
        T.tracking_eta::TIMESTAMP,
        T.place_of_dispatch::TEXT,
        T.destination::TEXT,
        T.message::TEXT
    FROM "SAP_Maestro_Purchase_Orders" AS T
    WHERE T.ordernumber = p_ordernumber
    LIMIT 1;
END;
$$ LANGUAGE plpgsql;

-- Función para actualizar información de tracking desde Searates
CREATE OR REPLACE FUNCTION update_tracking_info_from_searates(
    p_ordernumber VARCHAR,
    p_status VARCHAR,
    p_location TEXT,
    p_eta TIMESTAMP,
    p_json_response JSON,
    p_place_of_dispatch TEXT,
    p_destination TEXT,
    p_message TEXT
)
RETURNS INTEGER AS $$
DECLARE
    updated_count INTEGER;
BEGIN
    UPDATE "SAP_Maestro_Purchase_Orders" SET
        "SearatesStatus" = COALESCE(p_status, "SearatesStatus"),
        tracking_location = COALESCE(p_location, tracking_location),
        tracking_eta = COALESCE(p_eta, tracking_eta),
        "JsonResponse" = COALESCE(p_json_response, "JsonResponse"),
        "UpdateDateSearates" = CURRENT_TIMESTAMP,
        place_of_dispatch = COALESCE(p_place_of_dispatch, place_of_dispatch),
        destination = COALESCE(p_destination, destination),
        message = COALESCE(p_message, message)
    WHERE ordernumber = p_ordernumber;
    
    GET DIAGNOSTICS updated_count = ROW_COUNT;
    RETURN updated_count;
END;
$$ LANGUAGE plpgsql;

-- Función para actualizar tamaño de contenedor
CREATE OR REPLACE FUNCTION update_container_size_from_tracking(
    p_ordernumber VARCHAR,
    p_containernumber VARCHAR,
    p_container_size TEXT
)
RETURNS INTEGER AS $$
DECLARE
    updated_count INTEGER;
BEGIN
    UPDATE "SAP_Maestro_Purchase_Orders"
    SET container_size = p_container_size
    WHERE ordernumber = p_ordernumber
      AND containernumber = p_containernumber
      AND (container_size IS DISTINCT FROM p_container_size);
    
    GET DIAGNOSTICS updated_count = ROW_COUNT;
    RETURN updated_count;
END;
$$ LANGUAGE plpgsql;

-- Función para guardar únicamente la respuesta JSON de tracking
CREATE OR REPLACE FUNCTION save_tracking_json_response(
    p_ordernumber VARCHAR,
    p_json_response JSON,
    p_message TEXT
)
RETURNS INTEGER AS $$
DECLARE
    updated_count INTEGER;
BEGIN
    UPDATE "SAP_Maestro_Purchase_Orders" SET
        "JsonResponse" = COALESCE(p_json_response, "JsonResponse"),
        message = COALESCE(p_message, message),
        "UpdateDateSearates" = CURRENT_TIMESTAMP
    WHERE ordernumber = p_ordernumber;
    
    GET DIAGNOSTICS updated_count = ROW_COUNT;
    RETURN updated_count;
END;
$$ LANGUAGE plpgsql;

-- =====================================================
-- FUNCIONES PARA AMORTIZACIONES
-- =====================================================

-- Función para obtener cuotas pagadas de un préstamo
CREATE OR REPLACE FUNCTION get_paid_installments(loan_number VARCHAR, p_company TEXT)
RETURNS TABLE (
    quota_number INTEGER,
    paid BOOLEAN,
    capital NUMERIC,
    interest NUMERIC,
    total_quota NUMERIC,
    capital_balance NUMERIC,
    rate NUMERIC,
    "TEA" NUMERIC,
    days INTEGER,
    fecha_vencimiento DATE,
    company TEXT
) AS $$
BEGIN
    RETURN QUERY
    SELECT 
        ma.quota_number,
        ma."Paid",
        ma.capital,
        ma.interest,
        ma.total_quota,
        ma.capital_balance,
        ma.rate,
        ma."TEA",
        ma.days,
        ma.fecha_vencimiento,
        ma.company
    FROM "Maestro_Amortizaciones" ma
    WHERE ma.prestamo_number = loan_number 
        AND ma.company = p_company
        AND ma."Paid" = true
    ORDER BY ma.quota_number;
END;
$$ LANGUAGE plpgsql;

-- Función para obtener amortización válida de un préstamo
CREATE OR REPLACE FUNCTION get_valid_amortization(loan_number VARCHAR, p_company TEXT)
RETURNS TABLE (
    quota_number INTEGER,
    paid BOOLEAN,
    capital NUMERIC,
    interest NUMERIC,
    total_quota NUMERIC,
    capital_balance NUMERIC,
    rate NUMERIC,
    "TEA" NUMERIC,
    days INTEGER,
    valid BOOLEAN,
    fecha_vencimiento DATE,
    company TEXT
) AS $$
BEGIN
    RETURN QUERY
    SELECT 
        ma.quota_number,
        ma."Paid",
        ma.capital,
        ma.interest,
        ma.total_quota,
        ma.capital_balance,
        ma.rate,
        ma."TEA",
        ma.days,
        ma.valid,
        ma.fecha_vencimiento,
        ma.company
    FROM "Maestro_Amortizaciones" ma
    WHERE ma.prestamo_number = loan_number 
        AND ma.company = p_company
        AND ma.valid = true
    ORDER BY ma.quota_number;
END;
$$ LANGUAGE plpgsql;

-- Función para obtener cuotas pendientes de un préstamo
CREATE OR REPLACE FUNCTION get_pending_installments(loan_number VARCHAR, p_company TEXT)
RETURNS TABLE (
    quota_number INTEGER,
    paid BOOLEAN,
    capital NUMERIC,
    interest NUMERIC,
    total_quota NUMERIC,
    capital_balance NUMERIC,
    rate NUMERIC,
    "TEA" NUMERIC,
    days INTEGER,
    fecha_vencimiento DATE,
    company TEXT
) AS $$
BEGIN
    RETURN QUERY
    SELECT 
        ma.quota_number,
        ma."Paid",
        ma.capital,
        ma.interest,
        ma.total_quota,
        ma.capital_balance,
        ma.rate,
        ma."TEA",
        ma.days,
        ma.fecha_vencimiento,
        ma.company
    FROM "Maestro_Amortizaciones" ma
    WHERE ma.prestamo_number = loan_number 
        AND ma.company = p_company
        AND ma."Paid" = false 
        AND ma.valid = true
    ORDER BY ma.quota_number;
END;
$$ LANGUAGE plpgsql;

-- Función para obtener pagos válidos de un préstamo agrupados por cuota
CREATE OR REPLACE FUNCTION get_payments_by_quota(loan_number VARCHAR)
RETURNS TABLE (
    id INTEGER,
    pay_date DATE,
    prestamo_id VARCHAR(30),
    quota_number INTEGER,
    capital NUMERIC(18,4),
    interest NUMERIC(18,4),
    valid BOOLEAN,
    invoice_result VARCHAR(20)
) AS $$
BEGIN
    RETURN QUERY
    SELECT 
        p.id,
        p.pay_date,
        p.prestamo_id,
        p.quota_number,
        p.capital,
        p.interest,
        p.valid,
        p.invoice_result
    FROM public."SAP_Maestro_Pagos_Prestamos" p
    WHERE p.prestamo_id = loan_number 
        AND p.valid = true
    ORDER BY p.quota_number, p.pay_date;
END;
$$ LANGUAGE plpgsql;

-- Función para marcar cuotas como pagadas
CREATE OR REPLACE FUNCTION mark_installments_as_paid(
    loan_number VARCHAR,
    periods INTEGER[]
)
RETURNS INTEGER AS $$
DECLARE
    updated_count INTEGER;
BEGIN
    UPDATE "Maestro_Amortizaciones" 
    SET "Paid" = true
    WHERE prestamo_number = loan_number 
        AND quota_number = ANY(periods)
        AND valid = true;
    
    GET DIAGNOSTICS updated_count = ROW_COUNT;
    RETURN updated_count;
END;
$$ LANGUAGE plpgsql;

-- Función para invalidar amortizaciones anteriores
CREATE OR REPLACE FUNCTION invalidate_previous_amortizations(loan_number VARCHAR, p_company TEXT)
RETURNS INTEGER AS $$
DECLARE
    updated_count INTEGER;
BEGIN
    UPDATE "Maestro_Amortizaciones" 
    SET valid = false
    WHERE prestamo_number = loan_number
        AND company = p_company;
    
    GET DIAGNOSTICS updated_count = ROW_COUNT;
    RETURN updated_count;
END;
$$ LANGUAGE plpgsql;

-- =====================================================
-- FUNCIONES PARA PRÉSTAMOS
-- =====================================================

-- Función para verificar si existe un préstamo
CREATE OR REPLACE FUNCTION check_loan_exists(loan_id VARCHAR)
RETURNS BOOLEAN AS $$
DECLARE
    exists_count INTEGER;
BEGIN
    SELECT COUNT(*) INTO exists_count
    FROM "SAP_Maestro_Prestamos" 
    WHERE "prestamo_id" = loan_id;
    
    RETURN exists_count > 0;
END;
$$ LANGUAGE plpgsql;

-- Función para insertar préstamo
CREATE OR REPLACE FUNCTION insert_loan(
    p_company VARCHAR,
    p_prestamo_id VARCHAR,
    p_factura_id VARCHAR,
    p_c_proveedor VARCHAR,
    p_n_proveedor VARCHAR,
    p_f_creacion DATE,
    p_f_invoice DATE,
    p_f_modificacion DATE,
    p_f_inicial DATE,
    p_f_final DATE,
    p_category_id INTEGER,
    p_category_text VARCHAR,
    p_prestamo_type_id INTEGER,
    p_prestamo_type_text VARCHAR,
    p_monto_neto NUMERIC,
    p_monto_bruto NUMERIC
)
RETURNS INTEGER AS $$
DECLARE
    new_id INTEGER;
BEGIN
    INSERT INTO "SAP_Maestro_Prestamos" (
        company, prestamo_id, factura_id, c_proveedor, n_proveedor,
        f_creacion, f_invoice, f_modificacion, f_inicial, f_final,
        category_id, category_text, prestamo_type_id, prestamo_type_text,
        monto_neto, monto_bruto
    ) VALUES (
        p_company, p_prestamo_id, p_factura_id, p_c_proveedor, p_n_proveedor,
        p_f_creacion, p_f_invoice, p_f_modificacion, p_f_inicial, p_f_final,
        p_category_id, p_category_text, p_prestamo_type_id, p_prestamo_type_text,
        p_monto_neto, p_monto_bruto
    ) RETURNING id INTO new_id;
    
    RETURN new_id;
END;
$$ LANGUAGE plpgsql;

-- Función para actualizar préstamo
CREATE OR REPLACE FUNCTION update_loan(
    p_prestamo_id VARCHAR,
    p_company VARCHAR,
    p_factura_id VARCHAR,
    p_c_proveedor VARCHAR,
    p_n_proveedor VARCHAR,
    p_f_creacion DATE,
    p_f_invoice DATE,
    p_f_modificacion DATE,
    p_f_inicial DATE,
    p_f_final DATE,
    p_category_id INTEGER,
    p_category_text VARCHAR,
    p_prestamo_type_id INTEGER,
    p_prestamo_type_text VARCHAR,
    p_monto_neto NUMERIC,
    p_monto_bruto NUMERIC
)
RETURNS INTEGER AS $$
DECLARE
    updated_count INTEGER;
BEGIN
    UPDATE "SAP_Maestro_Prestamos" SET
        company = p_company,
        factura_id = p_factura_id,
        c_proveedor = p_c_proveedor,
        n_proveedor = p_n_proveedor,
        f_creacion = p_f_creacion,
        f_invoice = p_f_invoice,
        f_modificacion = p_f_modificacion,
        f_inicial = p_f_inicial,
        f_final = p_f_final,
        category_id = p_category_id,
        category_text = p_category_text,
        prestamo_type_id = p_prestamo_type_id,
        prestamo_type_text = p_prestamo_type_text,
        monto_neto = p_monto_neto,
        monto_bruto = p_monto_bruto
    WHERE prestamo_id = p_prestamo_id;
    
    GET DIAGNOSTICS updated_count = ROW_COUNT;
    RETURN updated_count;
END;
$$ LANGUAGE plpgsql;

-- =====================================================
-- FUNCIONES PARA ÓRDENES DE COMPRA
-- =====================================================

-- Función para insertar orden de compra
CREATE OR REPLACE FUNCTION insert_purchase_order(
    p_ordernumber VARCHAR,
    p_company VARCHAR,
    p_balance NUMERIC,
    p_masterblnumber VARCHAR,
    p_shippingcode VARCHAR,
    p_searates_status VARCHAR,
    p_tracking_location VARCHAR,
    p_tracking_eta TIMESTAMP,
    p_json_response JSON,
    p_update_date_searates TIMESTAMP,
    p_creation_date TIMESTAMP,
    p_last_change_datetime TIMESTAMP,
    p_supplier VARCHAR,
    p_supplier_name VARCHAR,
    p_purchase_order_category VARCHAR,
    p_purchase_order_category_text VARCHAR,
    p_purchase_order_type VARCHAR,
    p_purchase_order_type_text VARCHAR,
    p_gross_amount NUMERIC,
    p_net_amount NUMERIC
)
RETURNS INTEGER AS $$
DECLARE
    new_id INTEGER;
BEGIN
    INSERT INTO "SAP_Maestro_Purchase_Orders" (
        ordernumber, company, balance, masterblnumber, shippingcode,
        "SearatesStatus", tracking_location, tracking_eta, "JsonResponse",
        "UpdateDateSearates", "CreationDate", "LastChangeDateTime",
        supplier, supplier_name, purchase_order_category, purchase_order_category_text,
        purchase_order_type, purchase_order_type_text, gross_amount, net_amount
    ) VALUES (
        p_ordernumber, p_company, p_balance, p_masterblnumber, p_shippingcode,
        p_searates_status, p_tracking_location, p_tracking_eta, p_json_response,
        p_update_date_searates, p_creation_date, p_last_change_datetime,
        p_supplier, p_supplier_name, p_purchase_order_category, p_purchase_order_category_text,
        p_purchase_order_type, p_purchase_order_type_text, p_gross_amount, p_net_amount
    ) RETURNING id INTO new_id;
    
    RETURN new_id;
END;
$$ LANGUAGE plpgsql;

-- Función para actualizar orden de compra
CREATE OR REPLACE FUNCTION update_purchase_order(
    p_ordernumber VARCHAR,
    p_company VARCHAR,
    p_balance NUMERIC,
    p_masterblnumber VARCHAR,
    p_shippingcode VARCHAR,
    p_searates_status VARCHAR,
    p_tracking_location VARCHAR,
    p_tracking_eta TIMESTAMP,
    p_json_response JSON,
    p_update_date_searates TIMESTAMP,
    p_creation_date TIMESTAMP,
    p_last_change_datetime TIMESTAMP,
    p_supplier VARCHAR,
    p_supplier_name VARCHAR,
    p_purchase_order_category VARCHAR,
    p_purchase_order_category_text VARCHAR,
    p_purchase_order_type VARCHAR,
    p_purchase_order_type_text VARCHAR,
    p_gross_amount NUMERIC,
    p_net_amount NUMERIC
)
RETURNS INTEGER AS $$
DECLARE
    updated_count INTEGER;
BEGIN
    UPDATE "SAP_Maestro_Purchase_Orders" SET
        company = p_company,
        balance = p_balance,
        masterblnumber = p_masterblnumber,
        shippingcode = p_shippingcode,
        "SearatesStatus" = p_searates_status,
        tracking_location = p_tracking_location,
        tracking_eta = p_tracking_eta,
        "JsonResponse" = p_json_response,
        "UpdateDateSearates" = p_update_date_searates,
        "CreationDate" = p_creation_date,
        "LastChangeDateTime" = p_last_change_datetime,
        supplier = p_supplier,
        supplier_name = p_supplier_name,
        purchase_order_category = p_purchase_order_category,
        purchase_order_category_text = p_purchase_order_category_text,
        purchase_order_type = p_purchase_order_type,
        purchase_order_type_text = p_purchase_order_type_text,
        gross_amount = p_gross_amount,
        net_amount = p_net_amount
    WHERE ordernumber = p_ordernumber;
    
    GET DIAGNOSTICS updated_count = ROW_COUNT;
    RETURN updated_count;
END;
$$ LANGUAGE plpgsql;

-- =====================================================
-- FUNCIONES PARA BACKUP Y RESTAURACIÓN
-- =====================================================

-- Función para crear backup de tracking
CREATE OR REPLACE FUNCTION create_tracking_backup(backup_table_name VARCHAR)
RETURNS INTEGER AS $$
DECLARE
    backup_count INTEGER;
BEGIN
    -- Crear tabla de backup si no existe
    EXECUTE format('
        CREATE TABLE IF NOT EXISTS %I AS 
        SELECT * FROM "SAP_Maestro_Purchase_Orders" 
        WHERE "SearatesStatus" IS NOT NULL 
            OR tracking_location IS NOT NULL 
            OR tracking_eta IS NOT NULL
        WITH NO DATA
    ', backup_table_name);
    
    -- Copiar datos
    EXECUTE format('
        INSERT INTO %I 
        SELECT * FROM "SAP_Maestro_Purchase_Orders" 
        WHERE "SearatesStatus" IS NOT NULL 
            OR tracking_location IS NOT NULL 
            OR tracking_eta IS NOT NULL
    ', backup_table_name);
    
    -- Contar registros
    EXECUTE format('SELECT COUNT(*) FROM %I', backup_table_name) INTO backup_count;
    
    RETURN backup_count;
END;
$$ LANGUAGE plpgsql;

-- Función para restaurar tracking desde backup
CREATE OR REPLACE FUNCTION restore_tracking_from_backup(backup_table_name VARCHAR)
RETURNS INTEGER AS $$
DECLARE
    restored_count INTEGER;
BEGIN
    -- Actualizar datos de tracking desde backup
    EXECUTE format('
        UPDATE "SAP_Maestro_Purchase_Orders" 
        SET 
            "SearatesStatus" = backup."SearatesStatus",
            tracking_location = backup.tracking_location,
            tracking_eta = backup.tracking_eta,
            "JsonResponse" = backup."JsonResponse",
            "UpdateDateSearates" = backup."UpdateDateSearates"
        FROM %I AS backup
        WHERE "SAP_Maestro_Purchase_Orders".ordernumber = backup.ordernumber
    ', backup_table_name);
    
    GET DIAGNOSTICS restored_count = ROW_COUNT;
    RETURN restored_count;
END;
$$ LANGUAGE plpgsql;

-- Función para limpiar backups antiguos
CREATE OR REPLACE FUNCTION cleanup_old_backups()
RETURNS INTEGER AS $$
DECLARE
    cleaned_count INTEGER := 0;
    table_name VARCHAR;
    backup_date DATE;
BEGIN
    -- Obtener todas las tablas de backup
    FOR table_name IN 
        SELECT tablename 
        FROM pg_tables 
        WHERE tablename LIKE 'backup_tracking_%'
    LOOP
        -- Extraer fecha del nombre de la tabla
        backup_date := (regexp_match(table_name, 'backup_tracking_(\d{4}_\d{2}_\d{2})'))[1]::DATE;
        
        -- Si el backup es más antiguo que 7 días, eliminarlo
        IF backup_date < CURRENT_DATE - INTERVAL '7 days' THEN
            EXECUTE format('DROP TABLE IF EXISTS %I', table_name);
            cleaned_count := cleaned_count + 1;
        END IF;
    END LOOP;
    
    RETURN cleaned_count;
END;
$$ LANGUAGE plpgsql;

-- =====================================================
-- FUNCIONES DE UTILIDAD
-- =====================================================

-- Función para verificar si una tabla existe
CREATE OR REPLACE FUNCTION table_exists(table_name VARCHAR)
RETURNS BOOLEAN AS $$
DECLARE
    exists_count INTEGER;
BEGIN
    SELECT COUNT(*) INTO exists_count
    FROM information_schema.tables 
    WHERE information_schema.tables.table_name = $1 
        AND table_schema = 'public';
    
    RETURN exists_count > 0;
END;
$$ LANGUAGE plpgsql;

-- Función para obtener estadísticas de una tabla
CREATE OR REPLACE FUNCTION get_table_stats(table_name VARCHAR)
RETURNS TABLE (
    total_rows BIGINT,
    table_size TEXT,
    index_size TEXT
) AS $$
BEGIN
    RETURN QUERY
    SELECT 
        (xpath('/row/cnt/text()', query_to_xml(format('select count(*) as cnt from %I', table_name), false, true, '')))[1]::text::bigint as total_rows,
        pg_size_pretty(pg_total_relation_size(format('"%s"', table_name)::regclass)) as table_size,
        pg_size_pretty(pg_indexes_size(format('"%s"', table_name)::regclass)) as index_size;
END;
$$ LANGUAGE plpgsql;
