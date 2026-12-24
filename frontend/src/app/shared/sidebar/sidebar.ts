import {Component, EventEmitter, Input, Output, signal} from '@angular/core';
import { NgClass, NgFor, NgIf } from '@angular/common';
import {MatExpansionModule} from '@angular/material/expansion';
import { MatListModule } from '@angular/material/list';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { PermissionService } from '../../services/permission.service';
@Component({
  selector: 'app-sidebar',
  imports: [NgIf, NgFor, NgClass, MatExpansionModule, MatListModule, RouterLink, RouterLinkActive],
  templateUrl: './sidebar.html',
  styleUrl: './sidebar.scss',
})
export class Sidebar {
  @Input() collapsed = false;
  @Output() expandRequested = new EventEmitter<void>();
  expandedGroup = '';
  readonly panelOpenState = signal(false);
  readonly groups = [
    { label: 'Business Partners', icon: 'bi-people', items: [['CCTV Customer', '/customers', 'CUSTOMERS'], ['Cable TV Customers', '/cable-tv/customers', 'CABLE_TV_CUSTOMERS'], ['Internet Customers', '/internet/customers', 'INTERNET_CUSTOMERS'], ['Suppliers', '/suppliers', 'SUPPLIERS']] },
    { label: 'Inventory', icon: 'bi-box-seam', items: [['Brands', '/brands', 'BRANDS'], ['Categories', '/categoriesLists', 'CATEGORIES'], ['Products', '/productList', 'PRODUCTS'], ['Stock', '/stock', 'STOCK'], ['Stock Quick View', '/stock-quick-view', 'STOCK'], ['Purchases', '/purchases', 'PURCHASES']] },
    { label: 'Sales', icon: 'bi-receipt', items: [['Quotations', '/quotations', 'QUOTATIONS'], ['Sales Invoices', '/sales', 'SALES'], ['Material Sales', '/material-sales', 'MATERIAL_SALES'], ['Work Orders', '/work-orders', 'WORK_ORDERS'], ['Customer Payments', '/customer-payments', 'CUSTOMER_PAYMENTS'], ['Supplier Payments', '/supplier-payments', 'SUPPLIER_PAYMENTS']] },
    { label: 'Service', icon: 'bi-headset', items: [['Complaints', '/cable-tv/complaints', 'CABLE_TV_COMPLAINTS'], ['Service Tickets', '/service-tickets', 'SERVICE_TICKETS'], ['Warranty Master', '/warranty-master', 'WARRANTIES']] },
    { label: 'HR Process', icon: 'bi-person-badge', items: [['Employees', '/employees', 'EMPLOYEES'], ['Employee Attendance', '/employee-attendance', 'EMPLOYEE_ATTENDANCE'], ['Employee Salary', '/employee-salary', 'EMPLOYEE_SALARY']] },
    { label: 'Accounts', icon: 'bi-bank', items: [['Transactions', '/transactions', 'TRANSACTIONS'], ['Pending Accounts', '/cable-tv-account-pending', 'CABLE_TV_ACCOUNTS'], ['LO Accounts', '/lo-accounts', 'LO_ACCOUNTS'], ['CATV Subscription', '/cable-tv-subscription-pending', 'CABLE_TV_SUBSCRIPTION_DUES'], ['Net Subscription', '/net-subscription-pending', 'NET_SUBSCRIPTION'], ['Assign Net Collector', '/assign-net-collector', 'NET_SUBSCRIPTION'], ['Append CATV Subscriptions', '/cable-tv-subscription-append', 'CABLE_TV_SUBSCRIPTION_GENERATE'], ['Append Net Subscriptions', '/net-subscription-append', 'NET_SUBSCRIPTION_APPEND'], ['CATV-DC Subscription List', '/catv-dc-subscription-list', 'CABLE_TV_SUBSCRIPTION_DUES']] },
    { label: 'Reports', icon: 'bi-bar-chart', items: [['CATV Customer Package Report', '/catv-customer-package-report', 'CATV_CUSTOMER_LIST_REPORT'], ['CATV Customer List Report', '/catv-customer-list-report', 'CATV_CUSTOMER_LIST_REPORT'], ['CATV Subscription Report', '/cable-tv-subscription-report', 'CABLE_TV_SUBSCRIPTION_REPORT'], ['CATV Long-Term Prepaid Customers', '/catv-long-term-prepaid', 'CABLE_TV_SUBSCRIPTION_REPORT'], ['STB Payment Report', '/stb-payment-report', 'STB_PAYMENT_REPORT'], ['Net Subscription Report', '/net-subscription-report', 'NET_SUBSCRIPTION_REPORT'], ['Net Long-Term Prepaid Customers', '/net-long-term-prepaid', 'NET_SUBSCRIPTION_REPORT'], ['Complaint Report', '/complaint-report', 'CABLE_TV_COMPLAINT_REPORT'], ['Material Sales Report', '/material-sales-report', 'MATERIAL_SALES']] },
    { label: 'Administration', icon: 'bi-shield-lock', items: [['Workflow Approvals', '/workflow-approval', 'WORKFLOW_APPROVAL'], ['Net Cash/Admin Correction', '/net-cash-admin-correction', 'INTERNET_CUSTOMERS', 'ADMIN'], ['Location Info', '/cable-tv-masters', 'CABLE_TV_MASTERS'], ['Package List', '/cable-tv-packages', 'CABLE_TV_PACKAGES'], ['Internet Package List', '/internet-packages', 'CABLE_TV_PACKAGES', 'ADMIN'], ['STB Master', '/cable-tv-stbs', 'CABLE_TV_STBS'], ['Quotation Templates', '/quotation-templates', 'QUOTATIONS', 'ADMIN'], ['Users', '/users', 'USERS'], ['Role Permissions', '/role-permissions', 'ROLE_PERMISSIONS'], ['Audit Logs', '/audit-logs', 'AUDIT_LOGS']] },
    { label: 'Employee Tracking', icon: 'bi-geo-alt', items: [['My Mobile Tracker', '/tracker', 'EMPLOYEE_TRACKER', 'ADMIN'], ['Live Employee Tracking', '/tracker-admin', 'EMPLOYEE_TRACKER_ADMIN', 'ADMIN']] },
    { label: 'Fiber Plans', icon: 'bi-diagram-3', items: [['Fiber Route', '/fiber-plans/routes', 'FIBER_ROUTES']] }
  ];
  constructor(public permissions: PermissionService) {}
  visible(group: any) { return group.items.some((item: string[]) => this.itemVisible(item)); }
  itemVisible(item: string[]) { return item[3] !== 'ADMIN' || this.permissions.isAdmin() ? this.permissions.can(item[2]) : false; }
  itemIcon(route: string) {
    const icons: Record<string, string> = {
      '/fiber-plans/routes': 'bi-signpost-split',
      '/customers': 'bi-camera-video', '/cable-tv/customers': 'bi-tv', '/internet/customers': 'bi-router', '/suppliers': 'bi-truck',
      '/brands': 'bi-tags', '/categoriesLists': 'bi-grid', '/productList': 'bi-box', '/stock': 'bi-boxes', '/stock-quick-view': 'bi-clipboard-data', '/purchases': 'bi-cart',
      '/quotations': 'bi-file-earmark-text', '/sales': 'bi-receipt', '/material-sales': 'bi-bag', '/work-orders': 'bi-clipboard-check',
      '/customer-payments': 'bi-wallet2', '/supplier-payments': 'bi-cash-stack', '/cable-tv/complaints': 'bi-megaphone',
      '/service-tickets': 'bi-ticket-perforated', '/warranty-master': 'bi-shield-check', '/employees': 'bi-people',
      '/employee-attendance': 'bi-calendar-check', '/employee-salary': 'bi-currency-rupee', '/transactions': 'bi-arrow-left-right',
      '/cable-tv-account-pending': 'bi-hourglass-split', '/lo-accounts': 'bi-broadcast-pin', '/cable-tv-subscription-pending': 'bi-tv-fill',
      '/catv-dc-subscription-list': 'bi-tv-fill',
      '/net-subscription-pending': 'bi-wifi', '/cable-tv-subscription-append': 'bi-calendar-plus', '/net-subscription-append': 'bi-calendar-plus',
      '/catv-long-term-prepaid': 'bi-calendar-check',
      '/cable-tv-subscription-report': 'bi-bar-chart-line', '/workflow-approval': 'bi-check2-square',
      '/catv-customer-package-report': 'bi-card-list',
      '/catv-customer-list-report': 'bi-people-fill',
      '/stb-payment-report': 'bi-cash-coin',
      '/material-sales-report': 'bi-box-seam',
      '/net-long-term-prepaid': 'bi-calendar-check',
      '/net-subscription-report': 'bi-wifi',
      '/complaint-report': 'bi-clipboard-data',
      '/net-cash-admin-correction': 'bi-cash-coin',
      '/internet-packages': 'bi-wifi', '/cable-tv-masters': 'bi-geo-alt', '/cable-tv-packages': 'bi-box-seam', '/cable-tv-stbs': 'bi-router-fill',
      '/users': 'bi-person-gear', '/role-permissions': 'bi-shield-lock', '/audit-logs': 'bi-journal-text'
    };
    return icons[route] || 'bi-circle-fill';
  }

  expandGroup(groupLabel: string) {
    this.expandedGroup = groupLabel;
    this.expandRequested.emit();
  }
}
