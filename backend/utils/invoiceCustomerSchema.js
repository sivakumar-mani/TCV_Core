const customerTypes = ['CATV', 'CCTV', 'INTERNET', 'SOLAR'];

const ensureColumns = async (db, table, definitions) => {
    const [columns] = await db.query(
        'SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME IN (?)',
        [table, Object.keys(definitions)]
    );
    const existing = new Set(columns.map(column => column.COLUMN_NAME));
    for (const [name, definition] of Object.entries(definitions)) {
        if (existing.has(name)) continue;
        try {
            await db.query('ALTER TABLE ' + table + ' ADD COLUMN ' + name + ' ' + definition);
        } catch (error) {
            if (error.code !== 'ER_DUP_FIELDNAME') throw error;
        }
    }
};

const ensureBillingCustomers = db => ensureColumns(db, 'customers', {
    billing_service_type: "ENUM('CATV','CCTV','INTERNET','SOLAR') NOT NULL DEFAULT 'CCTV'",
    billing_source_id: 'BIGINT NULL'
});

const ensureInvoiceCustomerType = db => ensureColumns(db, 'sales_master', {
    invoice_customer_type: "ENUM('CATV','CCTV','INTERNET','SOLAR') NOT NULL DEFAULT 'CCTV'",
    invoice_service_customer_id: 'BIGINT NULL'
});

module.exports = { customerTypes, ensureBillingCustomers, ensureInvoiceCustomerType };
