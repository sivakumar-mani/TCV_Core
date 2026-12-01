"""Exercise the detail query's CASE calculations using an in-memory SQL fixture."""
import calendar
from pathlib import Path
import re
import sqlite3
import unittest

SOURCE = (Path(__file__).resolve().parents[1] / 'controller/cableTvController.js').read_text()
DETAIL = SOURCE[SOURCE.index('const getCableCustomerById ='):]
QUERY = re.search(r'const \[subscriptions\] = await db.query\(\s*`([^`]+)`', DETAIL).group(1)
PENDING_LIST = SOURCE[SOURCE.index('const getPendingSubscriptions ='):SOURCE.index('const subscriptionGenerationPeriod =')]
PENDING_FILTERS = re.search(r'const filters = \[(.*?)\];', PENDING_LIST, re.S).group(1)
PENDING_WHERE = ' AND '.join(match[2] for match in re.finditer(r'(["`\'])(.*?)\1', PENDING_FILTERS, re.S))
DISCONNECTED_WHERE, REGULAR_WHERE = re.search(
    r"""filters\.push\(req\.query\.disconnected === 'true'\s*\? "([^"]+)"\s*: "([^"]+)"\)""",
    PENDING_LIST,
).groups()


class PendingSubscriptionDisplay(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:')
        self.db.row_factory = sqlite3.Row
        self.db.create_function('GREATEST', -1, max)
        self.db.create_function('CONCAT_WS', -1, lambda sep, *args: sep.join(str(v) for v in args if v is not None))
        # MySQL '/' uses decimal division, unlike SQLite's integer division.
        self.db.create_function('DAY', 1, lambda value: float(value[-2:]))
        self.db.create_function('LAST_DAY', 1, lambda value: value[:8] + str(calendar.monthrange(int(value[:4]), int(value[5:7]))[1]))
        self.db.executescript('''
          CREATE TABLE cable_subscriptions (subscription_id INTEGER, cable_customer_id INTEGER,
            customer_package_id INTEGER, subscription_year INTEGER, subscription_month INTEGER,
            payment_status TEXT, approval_status TEXT, amount REAL, balance_amount REAL,
            paid_amount REAL, billing_basis TEXT, number_of_days_or_months INTEGER,
            received_count INTEGER, start_date TEXT, collected_by_employee_id INTEGER,
            payment_mapped_employee_id INTEGER);
          CREATE TABLE cable_customer_packages (customer_package_id INTEGER, cable_customer_id INTEGER,
            package_id INTEGER, package_price REAL, is_active INTEGER, approval_status TEXT);
          CREATE TABLE cable_package_master (package_id INTEGER, package_name TEXT, package_type TEXT, price REAL);
          CREATE TABLE employees (employee_id INTEGER, first_name TEXT, last_name TEXT, employee_code TEXT);
          CREATE TABLE cable_tv_customers (cable_customer_id INTEGER, status TEXT);
          CREATE TABLE cable_customer_stbs (cable_customer_id INTEGER, approval_status TEXT,
            update_reason TEXT, updated_date TEXT);
          CREATE TABLE cable_customer_accounts (approval_group_id INTEGER, cable_customer_id INTEGER);
          CREATE TABLE cable_approval_groups (approval_group_id INTEGER, group_type TEXT);
          ALTER TABLE cable_subscriptions ADD COLUMN approval_group_id INTEGER;
          INSERT INTO cable_tv_customers VALUES (9516,'ACTIVE');
          INSERT INTO cable_customer_packages VALUES (1,9516,1,300,1,'PENDING');
          INSERT INTO cable_package_master VALUES (1,'Basic','ADDON',300);
          INSERT INTO cable_subscriptions VALUES
            (1,9516,1,2026,11,'PENDING','PENDING',200,200,0,'DAY',20,1,'2026-11-14',NULL,NULL,NULL);
        ''')

    def tearDown(self):
        self.db.close()

    def row(self):
        # SELECT sub.* repeats amount aliases; use the final calculated column.
        cursor = self.db.execute(QUERY, [9516])
        values = cursor.fetchone()
        return dict(zip([column[0] for column in cursor.description], values))

    def test_pending_package_displays_saved_twenty_day_amount(self):
        row = self.row()
        self.assertEqual(row['amount'], 200)
        self.assertEqual(row['balance_amount'], 200)
        self.assertEqual(row['approval_status'], 'PENDING')

    def test_approved_subscription_keeps_active_approved_package_total(self):
        self.db.execute("UPDATE cable_customer_packages SET approval_status='APPROVED'")
        self.db.execute("INSERT INTO cable_customer_packages VALUES (2,9516,1,150,1,'APPROVED')")
        self.db.execute("INSERT INTO cable_customer_packages VALUES (3,9516,1,900,1,'PENDING')")
        self.db.execute("UPDATE cable_subscriptions SET approval_status='APPROVED'")
        self.assertEqual(self.row()['amount'], 300)
        self.assertEqual(self.row()['balance_amount'], 300)

    def test_paid_history_is_unchanged(self):
        self.db.execute("UPDATE cable_subscriptions SET payment_status='PAID', paid_amount=200")
        self.assertEqual(self.row()['amount'], 200)
        self.assertEqual(self.row()['balance_amount'], 0)

    def test_disconnect_and_approved_reactivation_preserve_historical_balance(self):
        self.db.execute("UPDATE cable_customer_packages SET approval_status='APPROVED', package_price=450")
        self.db.execute("UPDATE cable_subscriptions SET approval_status='APPROVED'")
        self.db.execute("UPDATE cable_tv_customers SET status='DISCONNECTED'")
        self.assertEqual(self.row()['balance_amount'], 200)
        self.db.execute("UPDATE cable_tv_customers SET status='ACTIVE'")
        self.db.execute("INSERT INTO cable_customer_stbs VALUES (9516,'APPROVED','REACTIVATE','2026-11-28')")
        self.assertEqual(self.row()['balance_amount'], 200)
        self.db.execute("UPDATE cable_subscriptions SET start_date='2026-12-01'")
        self.assertEqual(self.row()['balance_amount'], 290)

    def test_missing_active_package_preserves_saved_balance(self):
        self.db.execute("UPDATE cable_subscriptions SET approval_status='APPROVED'")
        self.db.execute("UPDATE cable_customer_packages SET is_active=0")
        self.assertEqual(self.row()['balance_amount'], 200)

    def test_disconnected_pending_list_keeps_dues_and_avoids_double_collection(self):
        pending_query = f"""
          SELECT sub.subscription_id FROM cable_subscriptions sub
          JOIN cable_tv_customers c ON c.cable_customer_id = sub.cable_customer_id
          LEFT JOIN cable_approval_groups approval_group ON approval_group.approval_group_id = sub.approval_group_id
          WHERE {PENDING_WHERE} AND
        """
        def visible_ids(where):
            return [row[0] for row in self.db.execute(pending_query + where)]

        self.assertEqual(visible_ids(REGULAR_WHERE), [1])
        self.assertEqual(visible_ids(DISCONNECTED_WHERE), [])
        for status in ('DISCONNECTED', 'RETRIEVED'):
            self.db.execute("UPDATE cable_tv_customers SET status=?", [status])
            self.assertEqual(visible_ids(REGULAR_WHERE), [])
            self.assertEqual(visible_ids(DISCONNECTED_WHERE), [1])
        self.db.execute("UPDATE cable_subscriptions SET payment_status='PARTIAL', paid_amount=50, balance_amount=150")
        self.assertEqual(visible_ids(DISCONNECTED_WHERE), [1])
        self.db.execute("UPDATE cable_subscriptions SET approval_group_id=7")
        self.db.execute("INSERT INTO cable_approval_groups VALUES (7,'NEW_CUSTOMER_ONBOARDING')")
        self.assertEqual(visible_ids(DISCONNECTED_WHERE), [1])
        self.db.execute("INSERT INTO cable_customer_accounts VALUES (7,9516)")
        self.assertEqual(visible_ids(DISCONNECTED_WHERE), [])
        self.db.execute("DELETE FROM cable_customer_accounts")
        self.db.execute("UPDATE cable_tv_customers SET status='ACTIVE'")
        self.assertEqual(visible_ids(REGULAR_WHERE), [1])
        self.assertEqual(visible_ids(DISCONNECTED_WHERE), [])
        self.db.execute("UPDATE cable_subscriptions SET payment_status='PAID'")
        self.assertEqual(visible_ids(REGULAR_WHERE), [])
        self.db.execute("UPDATE cable_tv_customers SET status='RETRIEVED'")
        self.assertEqual(visible_ids(DISCONNECTED_WHERE), [])

    def test_partial_history_is_unchanged(self):
        self.db.execute("UPDATE cable_subscriptions SET payment_status='PARTIAL', paid_amount=50, balance_amount=150")
        self.assertEqual(self.row()['amount'], 200)
        self.assertEqual(self.row()['balance_amount'], 150)


if __name__ == '__main__':
    unittest.main()
