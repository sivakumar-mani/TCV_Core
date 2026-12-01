import { HttpClient, HttpHeaders } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { appConfig } from '../app-config';

export type InvoiceCustomerType = 'CATV' | 'CCTV' | 'INTERNET' | 'SOLAR';

@Injectable({ providedIn: 'root' })
export class SalesServices {
  private http = inject(HttpClient);
  private endpoint = `${appConfig.apiUrl}/sales`;

  getSales() {
    return this.http.get(this.endpoint);
  }

  getSaleById(salesId: number) {
    return this.http.get(`${this.endpoint}/${salesId}`);
  }

  getInvoiceCustomers(customerType: InvoiceCustomerType) {
    return this.http.get<any[]>(`${this.endpoint}/invoice-editor/customers`, { params: { customer_type: customerType } });
  }

  getInvoiceOptions(customerId: number, customerType?: InvoiceCustomerType) {
    const params = { customer_id: customerId, ...(customerType ? { customer_type: customerType } : {}) };
    return this.http.get<any>(`${this.endpoint}/invoice-editor/options`, { params });
  }

  getInvoiceSource(customerId: number, source: 'quotation_id' | 'work_order_id', sourceId: number, customerType?: InvoiceCustomerType) {
    return this.http.get<any>(`${this.endpoint}/invoice-editor/source`, {
      params: { customer_id: customerId, [source]: sourceId, ...(customerType ? { customer_type: customerType } : {}) }
    });
  }

  saveInvoice(data: any) {
    const url = `${this.endpoint}/invoice-editor`;
    return data.sales_id ? this.http.patch(url, data) : this.http.post(url, data);
  }

  addSale(data: any) {
    return this.http.post(this.endpoint, data, {
      headers: new HttpHeaders().set('content-type', 'application/json')
    });
  }

  addCustomerInvoice(customerId: number, data: any) {
    return this.http.post(`${appConfig.apiUrl}/customer/${customerId}/invoice`, data, {
      headers: new HttpHeaders().set('content-type', 'application/json')
    });
  }

  updateSale(data: any) {
    return this.http.patch(this.endpoint, data, {
      headers: new HttpHeaders().set('content-type', 'application/json')
    });
  }

  deleteSale(data: any) {
    return this.http.delete(this.endpoint, {
      body: data,
      headers: new HttpHeaders().set('content-type', 'application/json')
    });
  }
}
