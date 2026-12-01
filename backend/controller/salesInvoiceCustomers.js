const { customerTypes, ensureBillingCustomers } = require('../utils/invoiceCustomerSchema');

const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };

const invoiceCustomerType = value => {
    const type = String(value || 'CCTV').toUpperCase();
    if (!customerTypes.includes(type)) fail('Invalid invoice customer type');
    return type;
};

const customerDirectory = type => {
    if (type === 'CCTV' || type === 'SOLAR') {
        return {
            where: 'c.billing_service_type = ?',
            sql: 'SELECT c.customer_id, c.customer_name, c.address, c.phone FROM customers c',
            key: 'c.customer_id'
        };
    }
    const catv = type === 'CATV';
    const key = catv ? 'c.cable_customer_id' : 'c.internet_customer_id';
    return {
        where: "c.approval_status = 'APPROVED'",
        key,
        sql: "SELECT " + key + " AS customer_id, c.customer_code, c.full_name AS customer_name, c.mobile_no AS phone, " +
            "CONCAT_WS(', ', NULLIF(c.door_no, ''), street.street_name, area.area_name, c.city, c.pincode) AS address, " +
            "c.city, c.pincode, " + (catv ? "c.erp_customer_id, 'Tamil Nadu'" : 'NULL AS erp_customer_id, c.state') +
            " AS state FROM " + (catv ? 'cable_tv_customers' : 'internet_customers') + " c " +
            "LEFT JOIN cable_streets street ON street.street_id = c.street_id " +
            "LEFT JOIN cable_areas area ON area.area_id = c.area_id"
    };
};

const findCustomers = async (db, type, customerId = null) => {
    const directory = customerDirectory(type);
    const params = ['CCTV', 'SOLAR'].includes(type) ? [type] : [];
    if (customerId) params.push(customerId);
    const [rows] = await db.query(directory.sql + ' WHERE ' + directory.where +
        (customerId ? ' AND ' + directory.key + ' = ?' : ' ORDER BY customer_name, ' + directory.key), params);
    return rows;
};

const resolveBillingCustomer = async (db, type, customerId, { create = false, legacy = false } = {}) => {
    if (legacy) return customerId;
    if (type === 'CCTV' || type === 'SOLAR') {
        const [customer] = await findCustomers(db, type, customerId);
        if (!customer) fail('The selected customer does not belong to this customer type', 404);
        return customerId;
    }
    if (create) {
        // Serialize creation of the billing contact for the same service customer.
        const [source] = await db.query(type === 'CATV'
            ? 'SELECT cable_customer_id FROM cable_tv_customers WHERE cable_customer_id = ? FOR UPDATE'
            : 'SELECT internet_customer_id FROM internet_customers WHERE internet_customer_id = ? FOR UPDATE', [customerId]);
        if (!source.length) fail('Customer not found', 404);
    }
    const [source] = await findCustomers(db, type, customerId);
    if (!source) fail('The selected customer is unavailable for invoicing', 404);
    if (source.erp_customer_id) return Number(source.erp_customer_id);
    const [[billing]] = await db.query(
        'SELECT customer_id FROM customers WHERE billing_service_type = ? AND billing_source_id = ? ORDER BY customer_id LIMIT 1',
        [type, customerId]
    );
    if (billing) return Number(billing.customer_id);
    if (!create) return null;
    const [result] = await db.query(
        'INSERT INTO customers (customer_name, phone, address, city_district, state, pincode, billing_service_type, billing_source_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [String(source.customer_name).slice(0, 150), source.phone, source.address || source.city,
            source.city, source.state || 'Tamil Nadu', source.pincode, type, customerId]
    );
    return result.insertId;
};

const invoiceCustomers = async (db, value) => {
    const type = invoiceCustomerType(value);
    if (type === 'CCTV' || type === 'SOLAR') await ensureBillingCustomers(db);
    return findCustomers(db, type);
};

module.exports = { invoiceCustomerType, invoiceCustomers, resolveBillingCustomer };
