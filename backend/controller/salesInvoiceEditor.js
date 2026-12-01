const connection = require('../connection');
const { ensureSalesTable } = require('../utils/businessModuleSchema');
const { ensureBillingCustomers, ensureInvoiceCustomerType } = require('../utils/invoiceCustomerSchema');
const { invoiceCustomerType, invoiceCustomers, resolveBillingCustomer } = require('./salesInvoiceCustomers');

const money = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const id = value => {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    if (!Number.isSafeInteger(number) || number <= 0) fail('Invalid invoice reference');
    return number;
};

const listInvoiceCustomers = async (req, res) => {
    try {
        return res.json(await invoiceCustomers(connection.promise(), req.query.customer_type));
    } catch (error) {
        return res.status(error.status || 500).json({ message: error.status ? error.message : 'Could not load invoice customers' });
    }
};

const lookupBillingCustomer = async (db, query) => {
    const customerId = id(query.customer_id);
    if (!customerId) fail('Customer is required');
    if (!query.customer_type) return customerId;
    await ensureBillingCustomers(db);
    return resolveBillingCustomer(db, invoiceCustomerType(query.customer_type), customerId);
};

const invoiceLookups = async (req, res) => {
    try {
        const db = connection.promise();
        const customerId = await lookupBillingCustomer(db, req.query);
        const [quotations] = customerId ? await db.query(
            'SELECT quotation_id, quotation_no FROM quotation_master WHERE customer_id = ? ORDER BY quotation_id DESC', [customerId]
        ) : [[]];
        const [workOrders] = customerId ? await db.query(
            'SELECT work_order_id, work_order_no, work_status, approval_status FROM work_orders WHERE customer_id = ? ORDER BY work_order_id DESC', [customerId]
        ) : [[]];
        const [products] = await db.query(
            `SELECT p.product_id, p.product_name, p.selling_price, p.gst_percent, p.product_type,
                    COALESCE(stock.available_qty, 0) AS available_qty
             FROM products p LEFT JOIN stock_master stock ON stock.product_id = p.product_id
             WHERE p.status = 'ACTIVE' ORDER BY p.product_name, p.product_id`
        );
        return res.json({ quotations, workOrders, products });
    } catch (error) {
        return res.status(error.status || 500).json({ message: error.status ? error.message : 'Could not load invoice options' });
    }
};

const sourceDetails = async (db, customerId, quotationId, workOrderId, lock = false) => {
    if (!quotationId && !workOrderId) return { items: [], invoices: [], quotationId: null };
    const [sources] = workOrderId
        ? await db.query(`SELECT quotation_id, work_status, approval_status FROM work_orders
                          WHERE work_order_id = ? AND customer_id = ?${lock ? ' FOR UPDATE' : ''}`, [workOrderId, customerId])
        : await db.query(`SELECT quotation_id FROM quotation_master WHERE quotation_id = ? AND customer_id = ?${lock ? ' FOR UPDATE' : ''}`,
            [quotationId, customerId]);
    if (!sources.length) fail('The selected document does not belong to this customer', 404);
    const [items] = workOrderId
        ? await db.query('SELECT * FROM work_order_items WHERE work_order_id = ? ORDER BY line_no, work_order_item_id', [workOrderId])
        : await db.query('SELECT * FROM quotation_items WHERE quotation_id = ? ORDER BY line_no, quotation_item_id', [quotationId]);
    const [invoices] = await db.query(
        `SELECT sales_id, invoice_no, invoice_date, net_amount, balance_amount, sales_status FROM sales_master
         WHERE customer_id = ? AND ${workOrderId ? 'work_order_id' : 'quotation_id'} = ? ORDER BY sales_id DESC`,
        [customerId, workOrderId || quotationId]
    );
    return { items, invoices, ...sources[0], quotationId: sources[0].quotation_id };
};

const invoiceSource = async (req, res) => {
    try {
        const db = connection.promise();
        await ensureSalesTable(db);
        const customerId = await lookupBillingCustomer(db, req.query);
        if (!customerId) fail('The selected document does not belong to this customer', 404);
        return res.json(await sourceDetails(db, customerId, id(req.query.quotation_id), id(req.query.work_order_id)));
    } catch (error) {
        return res.status(error.status || 500).json({ message: error.status ? error.message : 'Could not load invoice source' });
    }
};

const normalizeItems = (values, invoiceTaxPercent) => {
    if (!Array.isArray(values) || values.length > 500) fail('Enter up to 500 invoice items');
    let taxableSubtotal = 0;
    let allocatedTax = 0;
    return values.map((row, index) => {
        const name = String(row.item_name || '').trim();
        const qty = money(row.qty);
        const rate = money(row.selling_price);
        const discount = money(row.discount_amount || 0);
        const taxPercent = invoiceTaxPercent ?? money(row.tax_percent || 0);
        const gross = money(qty * rate);
        if (!name || name.length > 200 || ![qty, rate, discount, taxPercent, gross].every(Number.isFinite) ||
            qty <= 0 || rate < 0 || discount < 0 || discount > gross || taxPercent < 0 || taxPercent > 100) {
            fail(`Check item, quantity, rate, discount and tax on line ${index + 1}`);
        }
        let tax = money((gross - discount) * taxPercent / 100);
        if (invoiceTaxPercent !== undefined) {
            taxableSubtotal = money(taxableSubtotal + gross - discount);
            const cumulativeTax = money(taxableSubtotal * taxPercent / 100);
            tax = money(cumulativeTax - allocatedTax);
            allocatedTax = cumulativeTax;
        }
        return { productId: id(row.product_id), name, description: row.description || null, qty, rate, discount,
            taxPercent, tax, amount: money(gross - discount + tax), gross };
    });
};

const syncInvoiceStock = async (db, invoice, items = [], postStock = false) => {
    const [posted] = await db.query(
        `SELECT product_id, SUM(qty_out - qty_in) AS qty FROM stock_ledger
         WHERE transaction_type = 'SALE' AND transaction_id = ? AND reference_no = ?
           AND remarks = 'Sales invoice stock' GROUP BY product_id`,
        [invoice.sales_id, invoice.invoice_no]
    );
    const previous = new Map(posted.map(row => [row.product_id, Number(row.qty)]));
    const desired = new Map();
    for (const item of postStock ? items : []) {
        if (item.productId) desired.set(item.productId, money((desired.get(item.productId) || 0) + item.qty));
    }
    const productIds = [...new Set([...previous.keys(), ...desired.keys()])].sort((a, b) => a - b);
    for (const productId of productIds) {
        if (desired.has(productId) && !previous.has(productId)) {
            const [[product]] = await db.query('SELECT product_type FROM products WHERE product_id = ?', [productId]);
            if (!product) fail('An invoice product no longer exists');
            if (product.product_type !== 'MATERIAL') continue;
        }
        const difference = money((desired.get(productId) || 0) - (previous.get(productId) || 0));
        if (!difference) continue;
        const [[stock]] = await db.query('SELECT available_qty FROM stock_master WHERE product_id = ? FOR UPDATE', [productId]);
        const balance = money(Number(stock?.available_qty || 0) - difference);
        if (!stock || balance < 0) fail(`Insufficient stock for product ${productId}`, 409);
        await db.query('UPDATE stock_master SET available_qty = ?, last_stock_check_date = CURDATE() WHERE product_id = ?', [balance, productId]);
        await db.query(
            `INSERT INTO stock_ledger (product_id, transaction_type, transaction_id, reference_no,
              qty_in, qty_out, balance_qty, remarks) VALUES (?, 'SALE', ?, ?, ?, ?, ?, 'Sales invoice stock')`,
            [productId, invoice.sales_id, invoice.invoice_no, Math.max(-difference, 0), Math.max(difference, 0), balance]
        );
    }
};

const saveInvoice = async (req, res, createInvoiceNo) => {
    const db = connection.promise();
    try {
        const payload = req.body;
        const salesId = id(payload.sales_id);
        if ((req.method === 'PATCH') !== Boolean(salesId)) fail('Invalid invoice operation');
        const selectedCustomerId = id(payload.customer_id);
        if (!selectedCustomerId) fail('Customer is required');
        const type = invoiceCustomerType(payload.invoice_customer_type);
        const typed = Boolean(payload.invoice_customer_type);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(payload.invoice_date || '')) fail('Invoice date is required');
        await ensureSalesTable(db);
        if (typed) {
            await ensureBillingCustomers(db);
            await ensureInvoiceCustomerType(db);
        }
        await db.beginTransaction();

        const existing = salesId
            ? (await db.query('SELECT * FROM sales_master WHERE sales_id = ? FOR UPDATE', [salesId]))[0][0]
            : null;
        if (salesId && !existing) fail('Invoice not found', 404);
        if (existing && typed && ((existing.invoice_customer_type || 'CCTV') !== type ||
            Number(existing.invoice_service_customer_id || existing.customer_id) !== selectedCustomerId)) {
            fail('The customer and type of a saved invoice cannot be changed');
        }
        const customerId = existing && typed ? Number(existing.customer_id)
            : await resolveBillingCustomer(db, type, selectedCustomerId, { create: true, legacy: !typed });
        const workOrderId = id(payload.work_order_id);
        const selectedQuotationId = id(payload.quotation_id);
        if (existing && (Number(existing.customer_id) !== customerId ||
            (existing.work_order_id || null) !== workOrderId || (!workOrderId && (existing.quotation_id || null) !== selectedQuotationId))) {
            fail('The customer and source of a saved invoice cannot be changed');
        }
        const source = await sourceDetails(db, customerId, selectedQuotationId, workOrderId, true);
        if (workOrderId && !existing) {
            if (source.work_status !== 'COMPLETED' || source.approval_status !== 'APPROVED') {
                fail('Complete and approve the work order before invoicing');
            }
            if (source.invoices.length) fail('An invoice already exists for this work order', 409);
        }
        const replaceItems = !existing || (!workOrderId && payload.items !== undefined);
        const invoiceTaxPercent = !existing && payload.invoice_tax_percent !== undefined
            ? money(payload.invoice_tax_percent) : undefined;
        if (invoiceTaxPercent !== undefined && (!Number.isFinite(invoiceTaxPercent) || invoiceTaxPercent < 0 || invoiceTaxPercent > 100)) {
            fail('Tax percentage must be between 0 and 100');
        }
        const items = replaceItems ? normalizeItems(workOrderId ? source.items : payload.items, invoiceTaxPercent) : [];
        if (!existing && !items.length) fail('Add at least one invoice item');
        const total = replaceItems
            ? money(items.reduce((sum, item) => sum + item.gross, 0)) : money(existing && workOrderId ? existing.total_amount : payload.total_amount);
        const itemDiscount = items.reduce((sum, item) => sum + item.discount, 0);
        const discount = money(payload.discount_amount || 0);
        const tax = replaceItems ? money(items.reduce((sum, item) => sum + item.tax, 0))
            : money(existing && workOrderId ? existing.tax_amount : payload.tax_amount || 0);
        const net = replaceItems ? money(total - itemDiscount + tax)
            : money(existing && workOrderId ? existing.net_amount : payload.net_amount);
        const paid = money(payload.paid_amount || 0);
        const balance = money(existing && workOrderId
            ? Number(existing.balance_amount) + Number(existing.paid_amount) + Number(existing.discount_amount) - discount - paid
            : net - discount - paid);
        if (![total, net, discount, tax, paid, balance].every(Number.isFinite) ||
            Math.min(total, net, discount, tax, paid, balance) < 0) fail('Check the invoice amounts');
        const paidDate = paid > 0 ? payload.paid_date : null;
        const reference = paid > 0 ? String(payload.payment_reference || '').trim() : null;
        if (paid > 0 && (!paidDate || !reference)) fail('Paid date and payment reference are required for a payment');
        const invoiceNo = existing?.invoice_no || await createInvoiceNo(db);
        const status = payload.sales_status || 'DRAFT';
        if (!['DRAFT', 'COMPLETED', 'CANCELLED', 'RETURNED'].includes(status)) fail('Invalid sales status');
        const fields = {
            invoice_date: payload.invoice_date, customer_id: customerId,
            quotation_id: source.quotationId || null, work_order_id: workOrderId,
            total_amount: total, discount_amount: discount, tax_amount: tax, net_amount: net,
            paid_amount: paid, balance_amount: balance, payment_mode: payload.payment_mode || 'CREDIT',
            paid_date: paidDate, payment_reference: reference,
            payment_status: balance === 0 ? 'PAID' : paid > 0 ? 'PARTIAL' : 'PENDING',
            sales_status: status, due_date: payload.due_date || null, remarks: payload.remarks || null
        };
        let invoiceId = salesId;
        if (existing) {
            await db.query('UPDATE sales_master SET ? WHERE sales_id = ?', [fields, invoiceId]);
        } else {
            const party = typed ? {
                invoice_customer_type: type,
                invoice_service_customer_id: selectedCustomerId
            } : {};
            const [result] = await db.query('INSERT INTO sales_master SET ?', [{ ...fields, ...party, invoice_no: invoiceNo }]);
            invoiceId = result.insertId;
        }
        if (replaceItems) {
            if (existing) await db.query('DELETE FROM sales_items WHERE sales_id = ?', [invoiceId]);
            if (items.length) await db.query(
                `INSERT INTO sales_items (sales_id, product_id, item_name, description, qty, selling_price,
                   discount_amount, tax_percent, tax_amount, amount, line_no) VALUES ?`,
                [items.map((item, index) => [invoiceId, item.productId, item.name, item.description, item.qty,
                    item.rate, item.discount, item.taxPercent, item.tax, item.amount, index + 1])]
            );
        }
        if (replaceItems && !workOrderId) {
            await syncInvoiceStock(db, { sales_id: invoiceId, invoice_no: invoiceNo }, items, status === 'COMPLETED');
        }
        await db.commit();
        return res.status(existing ? 200 : 201).json({ success: true, message: 'Invoice saved', sales_id: invoiceId, invoice_no: invoiceNo });
    } catch (error) {
        await db.rollback();
        if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'Invoice number was taken. Please save again.' });
        return res.status(error.status || 500).json({ message: error.status ? error.message : 'Could not save invoice', error: error.status ? undefined : error.message });
    }
};

module.exports = { listInvoiceCustomers, invoiceLookups, invoiceSource, saveInvoice, syncInvoiceStock };
