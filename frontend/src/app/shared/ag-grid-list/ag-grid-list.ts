import { CommonModule } from '@angular/common';
import { Component, EventEmitter, inject, Input, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AgGridModule } from 'ag-grid-angular';
import { AllCommunityModule, ColDef, GridApi, ModuleRegistry, themeQuartz } from 'ag-grid-community';
import { PermissionService } from '../../services/permission.service';
import { Router } from '@angular/router';

ModuleRegistry.registerModules([AllCommunityModule]);

const tcvGridTheme = themeQuartz.withParams({
  accentColor: '#4154f1',
  borderColor: '#e7e9f3',
  borderRadius: 8,
  wrapperBorderRadius: 10,
  headerBackgroundColor: '#eef1ff',
  headerTextColor: '#1c2569',
  headerFontWeight: 500,
  oddRowBackgroundColor: '#fafbff',
  rowHoverColor: '#f5f6fb',
  fontSize: 12,
  spacing: 6,
});

@Component({
  selector: 'app-ag-grid-list',
  imports: [CommonModule, FormsModule, AgGridModule],
  templateUrl: './ag-grid-list.html',
  styleUrl: './ag-grid-list.scss',
})
export class AgGridList {
  private permissions = inject(PermissionService);
  private router = inject(Router);
  @Input() title = '';
  @Input() addButtonLabel = 'Add';
  @Input() showAddButton = true;
  @Input() rowData: any[] | null = [];
  @Input() columnDefs: ColDef[] = [];
  @Input() defaultColDef: ColDef = {
    resizable: true,
    minWidth: 120,
    flex: 1,
    filter: true,
    floatingFilter: true,
    headerClass: 'ag-header-style',
  };
  @Input() pagination = true;
  @Input() paginationPageSize = 10;
  @Input() paginationPageSizeSelector: number[] = [10, 25, 50, 100];
  @Output() add = new EventEmitter<void>();

  public theme = tcvGridTheme;
  quickFilterText = '';
  exportError = '';
  exporting = false;

  resetFilters(api: GridApi): void {
    this.quickFilterText = '';
    api.setFilterModel(null);
  }

  canExport(): boolean {
    return this.permissions.isAdmin();
  }

  async exportGrid(api: GridApi, format: 'excel' | 'pdf') {
    if (!this.canExport()) return;

    const columns = api.getAllDisplayedColumns().filter(column => {
      const definition = column.getColDef();
      return definition.field || definition.valueGetter;
    });
    const headers = columns.map(column => api.getDisplayNameForColumn(column, 'header'));
    const rows: (string | number | boolean)[][] = [];
    api.forEachNodeAfterFilterAndSort(rowNode => {
      rows.push(columns.map(colKey => {
        const value: unknown = api.getCellValue({ rowNode, colKey, useFormatter: true });
        if (typeof value === 'number' || typeof value === 'boolean') return value;
        return String(value ?? '');
      }));
    });

    this.exportError = '';
    if (!headers.length || !rows.length) {
      this.exportError = 'There are no matching rows to export.';
      return;
    }

    const title = this.title.trim() || 'Grid export';
    const fileName = title.replace(/[^\p{L}\p{N}\s_-]/gu, '_');
    this.exporting = true;
    try {
      if (format === 'excel') {
        const { downloadExcel } = await import('./grid-export');
        await downloadExcel(fileName, headers, rows);
      } else {
        this.printPdf(title, [headers, ...rows]);
      }
    } catch {
      this.exportError = format === 'pdf'
        ? 'Could not open the PDF print window. Check your pop-up settings and try again.'
        : 'Could not export Excel. Try again.';
    } finally {
      this.exporting = false;
    }
  }

  private printPdf(title: string, rows: readonly (readonly (string | number | boolean)[])[]) {
    const printWindow = window.open('', '_blank');
    if (!printWindow) throw new Error('Print window blocked');
    printWindow.opener = null;
    const doc = printWindow.document;
    doc.title = title;
    const style = doc.createElement('style');
    style.textContent = `
      @page { size: landscape; margin: 12mm; }
      body { font: 11px system-ui, sans-serif; color: #20243a; }
      table { width: 100%; border-collapse: collapse; }
      th, td { border: 1px solid #b9bfd0; padding: 4px; text-align: start; overflow-wrap: anywhere; }
      th { background: #eef1ff; }
      tr { break-inside: avoid; }
    `;
    doc.head.append(style);
    const heading = doc.createElement('h1');
    heading.textContent = title;
    const table = doc.createElement('table');
    const header = table.createTHead().insertRow();
    for (const value of rows[0]) {
      const cell = doc.createElement('th');
      cell.scope = 'col';
      cell.textContent = String(value);
      header.append(cell);
    }
    const body = table.createTBody();
    for (const values of rows.slice(1)) {
      const row = body.insertRow();
      for (const value of values) row.insertCell().textContent = String(value);
    }
    doc.body.append(heading, table);
    printWindow.focus();
    printWindow.print();
  }

  canAdd() {
    const key = this.permissions.keyForRoute(this.router.url);
    return this.showAddButton && Boolean(key) && this.permissions.can(key, 'create');
  }
}
