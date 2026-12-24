const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

async function report(net, query, admin = true, employee = 7) {
  const file = net ? 'internetCustomerController' : 'cableTvController';
  const name = net ? 'getInternetSubscriptionReport' : 'getCableSubscriptionReport';
  const source = fs.readFileSync(path.join(__dirname, '../controller', file + '.js'), 'utf8');
  const body = source.split('const ' + name + ' =')[1].split('\n};')[0] + '\n}';
  let sql, args;
  const db = { query(text, values) { sql = text; args = values; return [[]]; } };
  const handler = vm.runInNewContext('(' + body + ')', {
    connection: { promise: () => db }, ensureInternetSchema() {}, ensureCableTvExtendedTables() {},
    isAdmin: () => admin, resolveEmployeeId: () => employee, resolveLoggedInEmployeeId: () => employee,
    internetCustomerNumberSql: () => 'c.customer_code', dateOnly: () => '2026-12-20',
    textOrNull: v => v || null, intOrNull: v => Number(v) || null
  });
  const res = { code: 200, status(code) { this.code = code; return this; }, json(data) { this.data = data; } };
  await handler({query}, res);
  return {sql, args, res};
}

for (const net of [false, true]) {
  const service = net ? 'Net' : 'CATV';
  test(service + ' prepaid uses paid periods and future expiry, independent of collection month', async () => {
    const {sql, args, res} = await report(net, { report: 'long_term_prepaid' });
    assert.equal(res.code, 200, res.data.error);
    assert.equal(args.length, 0);
    assert.ok(sql.includes((net ? 's.end_date' : 'sub.expiry_date') + ' > LAST_DAY(CURDATE())'));
    assert.match(sql, /payment_status\s*=\s*'PAID'/);
    assert.match(sql, /balance_amount(?:, 0\))?\s*=\s*0/);
    assert.match(sql, /billing_basis = 'YEAR'.*billing_basis = 'MONTH'.*>= 2/);
    assert.doesNotMatch(sql, /BETWEEN/);
  });
  test(service + ' preserves employee restrictions and ordinary subscription date filters', async () => {
    const query = { report: 'long_term_prepaid', collected_by_employee_id: 99 };
    const scoped = await report(net, query, false);
    assert.deepEqual(Array.from(scoped.args), net ? [7] : [7,7]);
    const denied = await report(net, query, false, null);
    assert.equal(denied.sql, undefined);
    assert.equal(denied.res.code, net ? 400 : 403);
    const ordinary = await report(net, {start_date:'2026-12-01',end_date:'2026-12-20'});
    assert.doesNotMatch(ordinary.sql, /LAST_DAY/);
    assert.equal(ordinary.args.length, 2);
  });
}
