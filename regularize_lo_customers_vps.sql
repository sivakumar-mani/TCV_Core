-- Run in the TCV database after deploying the updated backend.
-- First run through the preview SELECTs, then run the rest in the SAME session to apply.
CREATE TEMPORARY TABLE lo_regular_review AS
SELECT c.cable_customer_id, c.customer_code, c.status AS old_status,
       stb.customer_stb_id, stb.status AS approved_stb_status,
       CASE
         WHEN c.status = 'DISCONNECTED' OR stb.status IN ('DISCONNECTED','VACATED','STB_LOST','OUTSTATION') THEN 'DISCONNECTED'
         WHEN c.status NOT IN ('ACTIVE','LEASE_LINE') THEN c.status
         WHEN stb.status IN ('FAULT','FAULTY','DAMAGED','BROKEN','BURNT') THEN 'FAULT'
         WHEN stb.status IN ('RETRIEVED','RETURNED') THEN 'RETRIEVED'
         WHEN stb.status = 'UPGRADE' THEN 'UPGRADE'
         ELSE 'ACTIVE'
       END AS new_status
FROM cable_tv_customers c
LEFT JOIN cable_customer_stbs stb ON stb.customer_stb_id = (
 SELECT MAX(s.customer_stb_id) FROM cable_customer_stbs s
 WHERE s.cable_customer_id = c.cable_customer_id AND s.approval_status = 'APPROVED'
)
WHERE c.network_type = 'LO' AND c.customer_type = 'LEASE_LINE';
SELECT * FROM lo_regular_review ORDER BY cable_customer_id;
SELECT cable_customer_id, network_type, customer_type, status FROM cable_tv_customers WHERE cable_customer_id = 4929;

-- APPLY all reviewed LO Lease Line rows. This section commits.
START TRANSACTION;
UPDATE cable_tv_customers c
JOIN lo_regular_review r ON r.cable_customer_id = c.cable_customer_id
LEFT JOIN cable_customer_stbs stb ON stb.customer_stb_id = (
 SELECT MAX(s.customer_stb_id) FROM cable_customer_stbs s
 WHERE s.cable_customer_id = c.cable_customer_id AND s.approval_status = 'APPROVED'
)
SET c.customer_type = 'REGULAR', c.status = r.new_status
WHERE c.network_type = 'LO' AND c.customer_type = 'LEASE_LINE' AND c.status = r.old_status
 AND (r.customer_stb_id <=> stb.customer_stb_id) AND (r.approved_stb_status <=> stb.status);
SELECT ROW_COUNT() AS converted_customers;
COMMIT;
DROP TEMPORARY TABLE lo_regular_review;
SELECT cable_customer_id, network_type, customer_type, status FROM cable_tv_customers WHERE cable_customer_id = 4929;
