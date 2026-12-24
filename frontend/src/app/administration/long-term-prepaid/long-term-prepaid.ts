import { CommonModule } from '@angular/common';
import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { CableTvServices } from '../../services/cable-tv-services';
import { InternetCustomerServices } from '../../services/internet-customer-services';
import { formatIndianDate } from '../../shared/india-date';
import { buildExcelWorkbook } from '../../shared/excel-workbook';

interface Plan {
  customer: string;
  name: string;
  network: string;
  start: string;
  expiry: string;
  days: number;
  paid: number;
  collected: string;
}

@Component({
  imports: [CommonModule, FormsModule],
  templateUrl: './long-term-prepaid.html',
  styleUrls: ['../cable-tv-subscription-report/cable-tv-subscription-report.scss', './long-term-prepaid.scss']
})
export class LongTermPrepaid {
  readonly service = inject(ActivatedRoute).snapshot.data['service'];
  private api = this.service === 'CATV' ? inject(CableTvServices) : inject(InternetCustomerServices);
  readonly date = formatIndianDate;
  readonly headers = ['S.No', 'Cust No', 'Customer Name', 'Network', 'Collected Date', 'Start Date', 'Expiry Date', 'Days', 'Paid Amount'];
  plans: Plan[] = [];
  filtered: Plan[] = [];
  networks: string[] = [];
  network = '';
  search = '';
  page = 1;
  readonly size = 50;
  loading = false;
  error = '';

  ngOnInit() { this.load(); }

  load() {
    this.loading = true;
    this.error = '';
    const params = { report: 'long_term_prepaid' };
    const request = this.api instanceof CableTvServices
      ? this.api.getCableSubscriptionReport(params)
      : this.api.getSubscriptionReport(params);
    request.subscribe({
      next: (response: any) => {
        this.plans = response.rows.map((r: any) => ({
          customer: String(r.display_customer_no ?? r.customer_code),
          name: r.full_name,
          network: r.network_name || r.network_code || r.network_type || '-',
          start: r.start_date,
          expiry: r.expiry_date || r.end_date,
          collected: r.collect_date,
          days: Number(r.number_of_days),
          paid: Number(r.paid_amount)
        }));
        this.plans.sort((a,b) => Date.parse(a.expiry) - Date.parse(b.expiry) ||
          a.customer.localeCompare(b.customer, 'en', { numeric: true }));
        this.networks = [...new Set(this.plans.map(p => p.network))].sort();
        if (!this.networks.includes(this.network)) this.network = '';
        this.filter();
        this.loading = false;
      },
      error: e => {
        this.loading = false;
        this.error = e.error?.message || 'Could not load prepaid customers. Please retry.';
      }
    });
  }

  filter() {
    const term = this.search.trim().toLowerCase();
    this.filtered = this.plans.filter(p => (!this.network || p.network === this.network) &&
      (p.customer.toLowerCase().includes(term) || p.name.toLowerCase().includes(term)));
    this.page = 1;
  }

  exportExcel() {
    const rows = this.filtered.map((p,i) => [i + 1, p.customer, p.name, p.network,
      this.date(p.collected), this.date(p.start), this.date(p.expiry), p.days, p.paid]);
    const bytes = buildExcelWorkbook([this.headers, ...rows], this.service + ' Prepaid');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    link.download = this.service + '_Long_Term_Prepaid_Customers.xlsx';
    link.click();
    URL.revokeObjectURL(link.href);
  }
}
