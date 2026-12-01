const express = require('express');
const router = express.Router();
const { getSales, getSaleById, addSale, updateSale, deleteSale, saveEditedInvoice } = require('../controller/salesController');
const { listInvoiceCustomers, invoiceLookups, invoiceSource } = require('../controller/salesInvoiceEditor');
const { requireAdmin } = require('../services/authendication');

router.get('/invoice-editor/customers', requireAdmin, listInvoiceCustomers);
router.get('/invoice-editor/options', requireAdmin, invoiceLookups);
router.get('/invoice-editor/source', requireAdmin, invoiceSource);
router.post('/invoice-editor', requireAdmin, saveEditedInvoice);
router.patch('/invoice-editor', requireAdmin, saveEditedInvoice);
router.get('/', getSales);
router.get('/get', getSales);
router.get('/:sales_id', getSaleById);
router.post('/', addSale);
router.post('/add', addSale);
router.patch('/', updateSale);
router.patch('/update', updateSale);
router.delete('/', deleteSale);
router.delete('/delete', deleteSale);

module.exports = router;
