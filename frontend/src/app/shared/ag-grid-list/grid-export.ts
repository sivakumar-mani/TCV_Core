import { Workbook } from 'exceljs';

export async function downloadExcel(
  fileName: string,
  headers: string[],
  rows: (string | number | boolean)[][],
) {
  const workbook = new Workbook();
  const sheet = workbook.addWorksheet('Export', { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.addRow(headers).font = { bold: true };
  sheet.addRows(rows);
  for (const [index, column] of sheet.columns.entries()) {
    const width = rows.reduce(
      (longest, row) => Math.max(longest, String(row[index]).length + 2),
      headers[index].length + 2,
    );
    column.width = Math.min(Math.max(width, 12), 60);
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${fileName}.xlsx`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
