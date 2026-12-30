-- Run after backend deployment in the selected TCV database.
-- Review IDs and proposed statuses first. Replace ROLLBACK with COMMIT to apply.
START TRANSACTION;
CREATE TEMPORARY TABLE lo_status_review AS
SELECT c.cable_customer_id, c.customer_code, stb.status AS latest_approved_stb,
 CASE
   WHEN stb.status IN ('DISCONNECTED','VACATED','STB_LOST','OUTSTATION') THEN 'DISCONNECTED'
   WHEN stb.status IN ('FAULT','FAULTY','DAMAGED','BROKEN','BURNT') THEN 'FAULT'
   WHEN stb.status IN ('RETRIEVED','RETURNED') THEN 'RETRIEVED'
   WHEN stb.status = 'UPGRADE' THEN 'UPGRADE'
   ELSE 'ACTIVE'
 END AS proposed_status
FROM cable_tv_customers c
LEFT JOIN cable_customer_stbs stb ON stb.customer_stb_id = (
 SELECT MAX(s.customer_stb_id) FROM cable_customer_stbs s
 WHERE s.cable_customer_id = c.cable_customer_id AND s.approval_status = 'APPROVED'
)
WHERE c.network_type = 'LO' AND c.customer_type = 'LEASE_LINE' AND c.status = 'LEASE_LINE';
SELECT * FROM lo_status_review ORDER BY cable_customer_id;
UPDATE cable_tv_customers c
JOIN lo_status_review r ON r.cable_customer_id = c.cable_customer_id
SET c.status = r.proposed_status
WHERE c.network_type = 'LO' AND c.customer_type = 'LEASE_LINE' AND c.status = 'LEASE_LINE';
SELECT ROW_COUNT() AS changed_rows;
DROP TEMPORARY TABLE lo_status_review;
ROLLBACK;
