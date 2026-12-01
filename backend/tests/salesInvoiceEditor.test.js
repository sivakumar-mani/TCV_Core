const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

function fixture() {
    let state = { stock: 10, ledger: [], items: [], invoice: null, billing: [] };
    let snapshot;
    let source = { quotation_id: 3, work_status: 'COMPLETED', approval_status: 'APPROVED' };
    const db = {
        beginTransaction: async () => { snapshot = structuredClone(state); },
        commit: async () => { snapshot = null; },
        rollback: async () => { if (snapshot) state = snapshot; snapshot = null; },
        async query(sql, params) {
            if (sql.startsWith('SELECT * FROM sales_master')) return [[state.invoice].filter(Boolean)];
            if (sql.includes('FROM customers c')) {
                const rows = params[0] === 'SOLAR' && params[1] === 8 ? [{ customer_id: 8 }] : [];
                return [rows];
            }
            if (sql.includes('FROM internet_customers') || sql.includes('FROM cable_tv_customers')) {
                if (params[0] !== 1) return [[]];
                return [[{ customer_id: 1, customer_name: 'Service Customer',
                    erp_customer_id: sql.includes('FROM cable_tv_customers') ? 1 : null }]];
            }
            if (sql.includes('FROM customers WHERE billing_service_type')) {
                return [state.billing.filter(row => row.type === params[0] && row.source === params[1])];
            }
            if (sql.startsWith('INSERT INTO customers')) {
                state.billing.push({ customer_id: 91, type: params[6], source: params[7] });
                return [{ insertId: 91 }];
            }
            if (sql.includes('FROM quotation_master')) return params[1] === 1 ? [[{ quotation_id: 3 }]] : [[]];
            if (sql.includes('FROM work_orders')) return params[1] === 1 ? [[source]] : [[]];
            if (sql.includes('FROM work_order_items') || sql.includes('FROM quotation_items')) return [[material]];
            if (sql.includes('SELECT sales_id, invoice_no')) return [[state.invoice].filter(Boolean)];
            if (sql.startsWith('INSERT INTO sales_master')) {
                state.invoice = { ...params[0], sales_id: 7 };
                return [{ insertId: 7 }];
            }
            if (sql.startsWith('UPDATE sales_master')) { Object.assign(state.invoice, params[0]); return []; }
            if (sql.startsWith('DELETE FROM sales_items')) { state.items = []; return []; }
            if (sql.startsWith('INSERT INTO sales_items')) { state.items = params[0]; return []; }
            if (sql.includes('FROM stock_ledger')) {
                const qty = state.ledger.reduce((sum, entry) => sum + entry[4] - entry[3], 0);
                return [state.ledger.length ? [{ product_id: 4, qty }] : []];
            }
            if (sql.includes('FROM products')) return [[{ product_type: params[0] === 4 ? 'MATERIAL' : 'SERVICE' }]];
            if (sql.includes('FROM stock_master')) return [[{ available_qty: state.stock }]];
            if (sql.startsWith('UPDATE stock_master')) { state.stock = params[0]; return []; }
            if (sql.startsWith('INSERT INTO stock_ledger')) { state.ledger.push(params); return []; }
            throw new Error(sql);
        }
    };
    const file = fs.readFileSync(path.join(__dirname, '../controller/salesInvoiceEditor.js'), 'utf8');
    const mod = { exports: {} };
    new Function('require', 'module', file)(name => {
        if (name === '../connection') return { promise: () => db };
        if (name === './salesInvoiceCustomers') return require('../controller/salesInvoiceCustomers');
        return { ensureSalesTable: async () => {}, ensureBillingCustomers: async () => {}, ensureInvoiceCustomerType: async () => {} };
    }, mod);
    const save = async (body, method = 'POST') => {
        const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(data) { return data; } };
        const result = await mod.exports.saveInvoice({ body: { customer_id: 1, invoice_date: '2026-12-01', ...body }, method }, res, async () => 'INV00001');
        return [res.statusCode, result];
    };
    return { save, stock: () => state.stock, ledger: () => state.ledger, state: () => state,
        approve: status => { source = { ...source, approval_status: status }; },
        reverse: () => mod.exports.syncInvoiceStock(db, state.invoice) };
}

const material = { product_id: 4, item_name: 'Cable', qty: 2, selling_price: 100, discount_amount: 10, tax_percent: 10 };
const service = { product_id: 5, item_name: 'Installation', qty: 1, selling_price: 50 };

test('stock posts on completion, updates by difference, and reverses once', async () => {
    const f = fixture();
    assert.equal((await f.save({ items: [material, service] }))[0], 201);
    assert.equal(f.stock(), 10);
    const update = { sales_id: 7, sales_status: 'COMPLETED', items: [material, service] };
    assert.equal((await f.save(update, 'PATCH'))[0], 200);
    assert.equal(f.stock(), 8);
    assert.equal(f.state().invoice.net_amount, 259);
    assert.equal((await f.save(update, 'PATCH'))[0], 200);
    assert.equal(f.ledger().length, 1);
    assert.equal((await f.save({ ...update, items: [{ ...material, qty: 3 }] }, 'PATCH'))[0], 200);
    assert.equal(f.stock(), 7);
    await f.reverse();
    await f.reverse();
    assert.equal(f.stock(), 10);
});

test('insufficient stock rolls back the invoice and invoice items', async () => {
    const f = fixture();
    const [status] = await f.save({ items: [{ ...material, qty: 11 }], sales_status: 'COMPLETED' });
    assert.equal(status, 409);
    assert.equal(f.stock(), 10);
    assert.equal(f.state().invoice, null);
    assert.deepEqual(f.state().items, []);
});

test('work-order invoice enforces approval and avoids a second stock issue', async () => {
    const f = fixture();
    f.approve('PENDING');
    assert.equal((await f.save({ work_order_id: 2 }))[0], 400);
    f.approve('APPROVED');
    assert.equal((await f.save({ work_order_id: 2, sales_status: 'COMPLETED' }))[0], 201);
    assert.equal(f.state().invoice.quotation_id, 3);
    assert.equal(f.state().items.length, 1);
    assert.equal(f.stock(), 10);
    assert.equal((await f.save({ work_order_id: 2 }))[0], 409);
});

test('quotation is scoped to the invoice customer and custom service needs no inventory', async () => {
    const f = fixture();
    assert.equal((await f.save({ customer_id: 2, quotation_id: 3, items: [material] }))[0], 404);
    assert.equal((await f.save({ items: [{ ...service, product_id: null }], sales_status: 'COMPLETED' }))[0], 201);
    assert.equal(f.stock(), 10);
    assert.equal(f.state().invoice.invoice_no, 'INV00001');
});

test('invoice tax uses the combined line subtotal and applies the invoice discount after tax', async () => {
    const f = fixture();
    const items = [{ ...material, tax_percent: 99 }, service];
    assert.equal((await f.save({ items, invoice_tax_percent: 18, discount_amount: 40 }))[0], 201);
    assert.equal(f.state().invoice.total_amount, 250);
    assert.equal(f.state().invoice.tax_amount, 43.2);
    assert.equal(f.state().invoice.net_amount, 283.2);
    assert.equal(f.state().invoice.balance_amount, 243.2);
    assert.deepEqual(f.state().items.map(item => item[8]), [34.2, 9]);
});

test('tax off overrides source rates and invoice rounding reconciles line taxes', async () => {
    const untaxed = fixture();
    assert.equal((await untaxed.save({ work_order_id: 2, invoice_tax_percent: 0 }))[0], 201);
    assert.equal(untaxed.state().invoice.tax_amount, 0);
    const rounded = fixture();
    const item = { ...service, selling_price: 0.03 };
    assert.equal((await rounded.save({ items: [item, item], invoice_tax_percent: 10 }))[0], 201);
    assert.equal(rounded.state().invoice.tax_amount, 0.01);
    assert.deepEqual(rounded.state().items.map(row => row[8]), [0, 0.01]);
    const invalid = fixture();
    assert.equal((await invalid.save({ items: [service], invoice_tax_percent: 120 }))[0], 400);
    assert.equal(invalid.state().invoice, null);
});

test('CATV reuses its linked ERP customer and keeps the source on edits', async () => {
    const f = fixture();
    assert.equal((await f.save({ invoice_customer_type: 'CATV', quotation_id: 3, items: [service] }))[0], 201);
    assert.equal(f.state().invoice.customer_id, 1);
    assert.equal(f.state().invoice.invoice_service_customer_id, 1);
    assert.equal(f.state().invoice.invoice_customer_type, 'CATV');
    assert.deepEqual(f.state().billing, []);
    const edit = { sales_id: 7, quotation_id: 3, items: [service] };
    assert.equal((await f.save({ ...edit, invoice_customer_type: 'INTERNET' }, 'PATCH'))[0], 400);
    assert.equal((await f.save({ ...edit, invoice_customer_type: 'CATV' }, 'PATCH'))[0], 200);
});

test('Internet billing contact rolls back on failure and Solar validates its directory', async () => {
    const f = fixture();
    assert.equal((await f.save({ invoice_customer_type: 'INTERNET', items: [], sales_status: 'COMPLETED' }))[0], 400);
    assert.deepEqual(f.state().billing, []);
    assert.equal((await f.save({ invoice_customer_type: 'INTERNET', items: [service] }))[0], 201);
    assert.equal(f.state().invoice.customer_id, 91);
    assert.equal(f.state().invoice.invoice_service_customer_id, 1);
    assert.equal(f.state().billing.length, 1);
    assert.equal((await f.save({ invoice_customer_type: 'INTERNET', items: [service] }))[0], 201);
    assert.equal(f.state().billing.length, 1);
    const solar = fixture();
    assert.equal((await solar.save({ invoice_customer_type: 'SOLAR', items: [service] }))[0], 404);
    assert.equal((await solar.save({ invoice_customer_type: 'SOLAR', customer_id: 8, items: [service] }))[0], 201);
    assert.equal(solar.state().invoice.customer_id, 8);
});
