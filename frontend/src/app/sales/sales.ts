import { formatIndianDate } from '../shared/india-date';
import { CommonModule } from '@angular/common';
import { Component, TemplateRef, ViewChild } from '@angular/core';
import { MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ColDef } from 'ag-grid-community';
import { NgxUiLoaderService } from 'ngx-ui-loader';
import { ActivatedRoute, Router } from '@angular/router';
import { CustomerServices } from '../services/customer-services';
import { InvoiceCustomerType, SalesServices } from '../services/sales-services';
import { AgGridList } from '../shared/ag-grid-list/ag-grid-list';
import { CommonMethods } from '../shared/common-methods';
import { InputFormField } from '../shared/input-form-field/input-form-field';
import { ActionMenu } from '../shared/list-action-menu';
import { SelectFormField } from '../shared/select-form-field/select-form-field';
import { TextareaFormField } from '../shared/textarea-form-field/textarea-form-field';
import { downloadInvoicePdf } from '../shared/invoice-pdf';

@Component({
  selector: 'app-sales',
  imports: [CommonModule, FormsModule, ReactiveFormsModule, MatDialogModule, AgGridList, InputFormField, SelectFormField, TextareaFormField],
  templateUrl: './sales.html',
  styleUrl: './sales.scss',
})
export class Sales {
  @ViewChild('invoicePreviewDialog') invoicePreviewDialog!: TemplateRef<unknown>;
  form!: FormGroup;
  rows: any[] = [];
  customers: any[] = [];
  readonly invoiceCustomerTypes = [
    { label: 'CATV', value: 'CATV' },
    { label: 'CCTV', value: 'CCTV' },
    { label: 'Internet', value: 'INTERNET' },
    { label: 'Solar', value: 'SOLAR' }
  ];
  customersLoading = false;
  private customerRequest = 0;
  private billingCustomerId?: number;
  customerOptionList: { label: string; value: string | number }[] = [{ label: 'Select customer', value: '' }];
  selectedId: number | null = null;
  customerInvoiceId = 0;
  invoiceEditor = false;
  items: any[] = [];
  products: any[] = [];
  quotations: any[] = [];
  workOrders: any[] = [];
  linkedInvoices: any[] = [];
  source = '';
  sourceLoading = false;
  optionsLoading = false;
  saving = false;
  editorLoading = false;
  optionsError = false;
  sourceError = false;
  taxApplicable = false;
  taxPercent: number | null = null;
  private optionsRequest = 0;
  private sourceRequest = 0;
  private manageItems = false;
  previewInvoice: any;
  invoiceDialogRef?: MatDialogRef<unknown>;
  paymentModes = ['CASH', 'CARD', 'UPI', 'BANK', 'CHEQUE', 'CREDIT'];
  paymentStatuses = ['PENDING', 'PARTIAL', 'PAID', 'OVERDUE'];
  salesStatuses = ['DRAFT', 'COMPLETED', 'CANCELLED', 'RETURNED'];
  paymentModeOptions = this.optionList(this.paymentModes);
  paymentStatusOptions = this.optionList(this.paymentStatuses);
  salesStatusOptions = this.optionList(this.salesStatuses);

  colDefs: ColDef[] = [
    { headerName: 'S.No', maxWidth: 80, valueGetter: (params: any) => params.node.rowIndex + 1 },
    { field: 'invoice_no', headerName: 'Invoice No' },
    { field: 'invoice_date', headerName: 'Date', valueFormatter: (params) => this.displayDate(params.value) },
    { field: 'customer_name', headerName: 'Customer' },
    { field: 'net_amount', headerName: 'Net', valueFormatter: (params) => this.money(params.value) },
    { field: 'paid_amount', headerName: 'Paid', valueFormatter: (params) => this.money(params.value) },
    { field: 'balance_amount', headerName: 'Balance', valueFormatter: (params) => this.money(params.value) },
    { field: 'payment_status', headerName: 'Payment' },
    { field: 'sales_status', headerName: 'Status' },
    {
      headerName: 'Action',
      maxWidth: 110,
      cellRenderer: ActionMenu,
      cellRendererParams: { dropdownMenu: [
        { label: 'Preview / PDF', action: (row: any) => this.preview(row) },
        { label: 'Edit', action: (row: any) => this.edit(row) },
        { label: 'Delete', action: (row: any) => this.delete(row) }
      ] },
      filter: false,
      sortable: false
    }
  ];

  constructor(
    private fb: FormBuilder,
    private salesService: SalesServices,
    private customerService: CustomerServices,
    private ngxLoader: NgxUiLoaderService,
    private commonMethods: CommonMethods,
    private dialog: MatDialog,
    private route: ActivatedRoute,
    private router: Router
  ) {}

  ngOnInit() {
    this.customerInvoiceId = Number(this.route.snapshot.paramMap.get('customerId') || 0);
    this.invoiceEditor = this.route.snapshot.data['invoiceEditor'] === true;
    if (!this.invoiceEditor && !this.customerInvoiceId) {
      this.loadRows();
      return;
    }
    this.selectedId = Number(this.route.snapshot.paramMap.get('salesId')) || null;
    this.form = this.fb.group({
      invoice_no: [this.invoiceEditor ? 'Auto-generated on save' : ''],
      invoice_date: [this.toInputDate(new Date()), Validators.required],
      customer_id: ['', Validators.required],
      ...(this.invoiceEditor ? { invoice_customer_type: ['CCTV', Validators.required] } : {}),
      total_amount: [0, [Validators.required, Validators.min(0)]],
      discount_amount: [0, [Validators.min(0)]],
      tax_amount: [0, [Validators.min(0)]],
      net_amount: [0, [Validators.min(0)]],
      paid_amount: [0, [Validators.min(0)]],
      payment_mode: ['CREDIT'],
      paid_date: [this.toInputDate(new Date()), this.invoiceEditor ? [] : Validators.required],
      payment_reference: ['', this.invoiceEditor ? [] : Validators.required],
      payment_status: ['PENDING'],
      sales_status: ['DRAFT'],
      due_date: [''],
      remarks: ['']
    });
    if (this.customerInvoiceId) this.loadCustomers();
    if (this.selectedId) this.loadInvoiceForEdit(this.selectedId);
    if (this.invoiceEditor && !this.selectedId) {
      this.loadInvoiceCustomers(this.invoiceCustomerType);
      this.form.get('invoice_customer_type')?.valueChanges.subscribe(type => {
        this.form.get('customer_id')?.setValue('');
        this.loadInvoiceCustomers(type);
      });
      this.form.get('customer_id')?.valueChanges.subscribe(customerId => this.changeCustomer(Number(customerId)));
    }
  }

  private get invoiceCustomerType(): InvoiceCustomerType {
    return this.form.get('invoice_customer_type')?.value || 'CCTV';
  }

  private loadInvoiceCustomers(type: InvoiceCustomerType) {
    const request = ++this.customerRequest;
    this.customers = [];
    this.customerOptionList = [{ label: 'Select customer', value: '' }];
    this.customersLoading = true;
    this.salesService.getInvoiceCustomers(type).subscribe({
      next: customers => {
        if (request !== this.customerRequest) return;
        this.customersLoading = false;
        this.customers = customers;
        this.customerOptionList = [
          { label: 'Select customer', value: '' },
          ...customers.map(customer => ({
            label: [customer.customer_code, customer.customer_name].filter(Boolean).join(' - '),
            value: Number(customer.customer_id)
          }))
        ];
      },
      error: error => {
        if (request !== this.customerRequest) return;
        this.customersLoading = false;
        this.commonMethods.handleError(error);
      }
    });
  }

  createInvoice() {
    this.router.navigate(['/sales', 'add']);
  }

  backToSales() {
    this.router.navigate(['/sales']);
  }

  private loadInvoiceForEdit(salesId: number) {
    this.editorLoading = true;
    this.salesService.getSaleById(salesId).subscribe({
      next: (response: any) => {
        const invoice = response.data;
        this.billingCustomerId = Number(invoice.customer_id);
        const selectedCustomerId = Number(invoice.invoice_service_customer_id || invoice.customer_id);
        this.customerOptionList = [{ label: invoice.customer_name, value: selectedCustomerId }];
        this.form.patchValue({
          ...invoice,
          customer_id: selectedCustomerId,
          invoice_customer_type: invoice.invoice_customer_type || 'CCTV',
          invoice_date: this.toInputDate(invoice.invoice_date),
          paid_date: invoice.paid_date ? this.toInputDate(invoice.paid_date) : '',
          due_date: invoice.due_date ? this.toInputDate(invoice.due_date) : ''
        });
        this.form.get('customer_id')?.disable();
        this.form.get('invoice_customer_type')?.disable();
        this.items = invoice.items ?? [];
        this.manageItems = this.items.length > 0 && !invoice.work_order_id;
        this.source = invoice.work_order_id ? `work_order_id:${invoice.work_order_id}`
          : invoice.quotation_id ? `quotation_id:${invoice.quotation_id}` : '';
        this.loadInvoiceOptions(selectedCustomerId);
        this.loadSource(false);
        this.editorLoading = false;
      },
      error: error => {
        this.editorLoading = false;
        this.commonMethods.handleError(error);
        this.backToSales();
      }
    });
  }

  private changeCustomer(customerId: number) {
    this.source = '';
    this.sourceRequest++;
    this.sourceLoading = false;
    this.sourceError = false;
    this.items = [];
    this.linkedInvoices = [];
    this.updateAmounts();
    this.loadInvoiceOptions(customerId);
  }

  private loadInvoiceOptions(customerId: number) {
    const request = ++this.optionsRequest;
    this.quotations = [];
    this.workOrders = [];
    this.products = [];
    this.optionsLoading = Boolean(customerId);
    this.optionsError = false;
    if (!customerId) return;
    this.salesService.getInvoiceOptions(this.billingCustomerId || customerId, this.billingCustomerId ? undefined : this.invoiceCustomerType).subscribe({
      next: response => {
        if (request !== this.optionsRequest) return;
        this.optionsLoading = false;
        this.quotations = response.quotations;
        this.workOrders = response.workOrders;
        this.products = response.products;
      },
      error: error => {
        if (request !== this.optionsRequest) return;
        this.optionsLoading = false;
        this.optionsError = true;
        this.commonMethods.handleError(error);
      }
    });
  }

  get workOrderSelected() {
    return this.source.startsWith('work_order_id:');
  }

  get itemTotalsLocked() {
    return this.invoiceEditor && (!this.selectedId || this.manageItems || this.workOrderSelected);
  }

  get newInvoice() {
    return this.invoiceEditor && !this.selectedId;
  }

  get invalidInvoiceTax() {
    return this.newInvoice && this.taxApplicable
      && (this.taxPercent === null || !Number.isFinite(this.taxPercent) || this.taxPercent <= 0 || this.taxPercent > 100);
  }

  private get invoiceTaxRate() {
    return this.taxApplicable ? this.round(Number(this.taxPercent) || 0) : 0;
  }

  selectSource(value: string) {
    this.source = value;
    this.items = [];
    this.updateAmounts();
    this.loadSource(true);
  }

  private loadSource(copyItems: boolean) {
    const request = ++this.sourceRequest;
    this.linkedInvoices = [];
    this.sourceError = false;
    this.sourceLoading = Boolean(this.source);
    if (!this.source) return;
    const [kind, sourceId] = this.source.split(':');
    const customerId = Number(this.form.get('customer_id')?.value);
    this.salesService.getInvoiceSource(this.billingCustomerId || customerId, kind as 'quotation_id' | 'work_order_id',
      Number(sourceId), this.billingCustomerId ? undefined : this.invoiceCustomerType).subscribe({
      next: response => {
        if (request !== this.sourceRequest) return;
        this.sourceLoading = false;
        this.linkedInvoices = response.invoices;
        if (copyItems) {
          this.items = response.items;
          this.updateAmounts();
        }
      },
      error: error => {
        if (request !== this.sourceRequest) return;
        this.sourceLoading = false;
        this.sourceError = true;
        this.commonMethods.handleError(error);
      }
    });
  }

  addItem() {
    this.manageItems = true;
    this.items.push({ product_id: null, item_name: '', description: '', qty: 1, selling_price: 0,
      discount_amount: 0, tax_percent: 0 });
    this.updateAmounts();
  }

  removeItem(index: number) {
    this.items.splice(index, 1);
    this.updateAmounts();
  }

  selectProduct(item: any, productId: number | null) {
    item.product_id = productId;
    const product = this.products.find(row => Number(row.product_id) === Number(productId));
    if (product) {
      item.item_name = product.product_name;
      item.selling_price = Number(product.selling_price);
      item.tax_percent = Number(product.gst_percent);
    }
    this.updateAmounts();
  }

  private round(value: number) {
    return Math.round((value + Number.EPSILON) * 100) / 100;
  }

  itemAmount(item: any) {
    const net = this.round(Number(item.qty) * Number(item.selling_price)) - Number(item.discount_amount || 0);
    if (this.newInvoice) return this.round(net);
    return this.round(net + this.round(net * Number(item.tax_percent || 0) / 100));
  }

  private invoiceAmounts() {
    const totals = this.items.reduce((result, item) => {
      const total = this.round(this.round(Number(item.qty)) * this.round(Number(item.selling_price)));
      const discount = this.round(Number(item.discount_amount || 0));
      result.total += total;
      result.discount += discount;
      result.tax += this.round((total - discount) * Number(item.tax_percent || 0) / 100);
      return result;
    }, { total: 0, discount: 0, tax: 0 });
    const subtotal = this.round(totals.total - totals.discount);
    const tax = this.newInvoice ? this.round(subtotal * this.invoiceTaxRate / 100) : this.round(totals.tax);
    return { total_amount: this.round(totals.total), tax_amount: tax,
      net_amount: this.round(subtotal + tax), lineDiscount: this.round(totals.discount) };
  }

  updateAmounts() {
    const { total_amount, tax_amount, net_amount } = this.invoiceAmounts();
    this.form.patchValue({ total_amount, tax_amount, net_amount });
  }

  get amountAfterDiscount() {
    const { net_amount, discount_amount } = this.form.getRawValue();
    return this.round(Number(net_amount) - this.round(Number(discount_amount) || 0));
  }

  previewDraft() {
    if (!this.newInvoice || this.form.invalid || this.invalidInvoiceTax || this.sourceLoading || !this.items.length) return;
    const form = this.form.getRawValue();
    const amounts = this.invoiceAmounts();
    const customer = this.customers.find(row => Number(row.customer_id) === Number(form.customer_id));
    const workOrder = this.workOrders.find(row => this.source === `work_order_id:${row.work_order_id}`);
    const paid = this.round(Number(form.paid_amount) || 0);
    const discount = this.round(Number(form.discount_amount) || 0);
    const net = this.round(amounts.net_amount - discount);
    const balance = this.round(net - paid);
    let subtotal = 0;
    let allocatedTax = 0;
    const items = this.items.map(item => {
      const line = this.round(this.round(Number(item.qty)) * this.round(Number(item.selling_price)) -
        this.round(Number(item.discount_amount) || 0));
      subtotal = this.round(subtotal + line);
      const cumulativeTax = this.round(subtotal * this.invoiceTaxRate / 100);
      const amount = this.round(line + cumulativeTax - allocatedTax);
      allocatedTax = cumulativeTax;
      return { ...item, amount };
    });
    this.showInvoicePreview({
      ...form,
      ...amounts,
      invoice_no: 'Draft — number assigned on save',
      customer_name: customer?.display_customer_name || customer?.customer_name,
      address: customer?.address,
      phone: customer?.phone,
      work_order_no: workOrder?.work_order_no,
      payment_status: balance <= 0 ? 'PAID' : paid > 0 ? 'PARTIAL' : 'PENDING',
      paid_date: paid > 0 ? form.paid_date : null,
      discount_amount: this.round(discount + amounts.lineDiscount),
      net_amount: net,
      balance_amount: balance,
      items
    });
  }

  loadCustomers() {
    this.customerService.getCustomers().subscribe({
      next: (response: any) => {
        this.customers = Array.isArray(response) ? response : response.data ?? [];
        this.customerOptionList = [
          { label: 'Select customer', value: '' },
          ...this.customers.map((customer) => ({
            label: customer.display_customer_name || customer.customer_name,
            value: customer.customer_id
          }))
        ];
        if (this.customerInvoiceId) {
          this.form.patchValue({ customer_id: this.customerInvoiceId });
          this.form.get('customer_id')?.disable();
        }
      },
      error: (error: any) => this.commonMethods.handleError(error)
    });
  }

  loadRows() {
    this.ngxLoader.start();
    this.salesService.getSales().subscribe({
      next: (response: any) => {
        this.ngxLoader.stop();
        this.rows = response?.data ?? [];
      },
      error: (error: any) => {
        this.ngxLoader.stop();
        this.commonMethods.handleError(error);
      }
    });
  }

  submit() {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    if (this.invoiceEditor) {
      if (this.saving || this.editorLoading || this.sourceLoading || this.sourceError || this.invalidInvoiceTax) return;
      const [kind, sourceId] = this.source.split(':');
      const payload = { ...this.form.getRawValue(), sales_id: this.selectedId,
        quotation_id: kind === 'quotation_id' ? Number(sourceId) : null,
        work_order_id: kind === 'work_order_id' ? Number(sourceId) : null };
      if (this.newInvoice) payload.invoice_tax_percent = this.invoiceTaxRate;
      if (!this.selectedId || this.manageItems) payload.items = this.items;
      this.saving = true;
      this.salesService.saveInvoice(payload).subscribe({
        next: response => {
          this.saving = false;
          this.commonMethods.handleTokenAndMessage(response);
          this.backToSales();
        },
        error: error => {
          this.saving = false;
          this.commonMethods.handleError(error);
        }
      });
      return;
    }
    const payload = { ...this.form.getRawValue(), sales_id: this.selectedId };
    const request = this.customerInvoiceId
      ? this.salesService.addCustomerInvoice(this.customerInvoiceId, payload)
      : this.selectedId ? this.salesService.updateSale(payload) : this.salesService.addSale(payload);
    request.subscribe({
      next: (response: any) => {
        this.commonMethods.handleTokenAndMessage(response);
        if (this.customerInvoiceId) {
          this.router.navigateByUrl('/customers');
          return;
        }
        this.reset();
        this.loadRows();
      },
      error: (error: any) => this.commonMethods.handleError(error)
    });
  }

  edit(row: any) {
    this.router.navigate(['/sales', 'edit', row.sales_id]);
  }

  preview(row: any) {
    this.ngxLoader.start();
    this.salesService.getSaleById(row.sales_id).subscribe({
      next: (response: any) => {
        this.ngxLoader.stop();
        this.showInvoicePreview(response?.data ?? response);
      },
      error: (error: any) => {
        this.ngxLoader.stop();
        this.commonMethods.handleError(error);
      }
    });
  }

  private showInvoicePreview(invoice: any) {
    this.previewInvoice = invoice;
    this.invoiceDialogRef = this.dialog.open(this.invoicePreviewDialog, {
      width: '90vw',
      maxWidth: '90vw',
      maxHeight: '90vh',
      panelClass: 'invoice-preview-dialog-panel'
    });
  }

  closePreview() {
    this.invoiceDialogRef?.close();
    this.invoiceDialogRef = undefined;
  }

  downloadInvoicePdf() {
    const invoice = this.previewInvoice;
    if (!invoice) return;
    downloadInvoicePdf(invoice, (value) => this.displayDate(value));
  }

  delete(row: any) {
    if (!confirm(`Delete invoice ${row.invoice_no}?`)) return;
    this.salesService.deleteSale({ sales_id: row.sales_id }).subscribe({
      next: (response: any) => {
        this.commonMethods.handleTokenAndMessage(response);
        this.loadRows();
      },
      error: (error: any) => this.commonMethods.handleError(error)
    });
  }

  reset() {
    this.selectedId = null;
    this.form.reset({ invoice_date: this.toInputDate(new Date()), total_amount: 0, discount_amount: 0, tax_amount: 0, net_amount: 0, paid_amount: 0, payment_mode: 'CREDIT', paid_date: this.toInputDate(new Date()), payment_reference: '', payment_status: 'PENDING', sales_status: 'DRAFT' });
  }

  toInputDate(value: string | Date) {
    const date = value instanceof Date ? value : new Date(value);
    return `${date.getFullYear()}-${`${date.getMonth() + 1}`.padStart(2, '0')}-${`${date.getDate()}`.padStart(2, '0')}`;
  }

  displayDate(value: string | Date) {
    return formatIndianDate(value, '');
  }

  money(value: any) {
    return `Rs. ${(Number(value) || 0).toFixed(2)}`;
  }

  optionList(values: string[]) {
    return values.map((value) => ({ label: value, value }));
  }
}
