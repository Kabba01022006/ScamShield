/**
 * dbObjects.js
 *
 * Installs and manages MySQL Triggers, Stored Functions, and Stored Procedures
 * for ScamShield AI (`cyber_fraud_db`):
 * - Trigger 1A: trg_before_complaint_validate (BEFORE INSERT ON complaints)
 * - Trigger 1B: trg_after_complaint_index_threats (AFTER INSERT ON complaints)
 * - Function 2A: fn_get_risk_level(p_report_count, p_is_scam)
 * - Procedure 3A: sp_file_complaint(p_email, p_phone, p_details, OUT p_complaint_id)
 * - Procedure 3C: sp_get_soc_summary()
 */

export async function ensureDbProgrammableObjects(db) {
  // 2A. Stored Function: fn_get_risk_level
  await db.query('DROP FUNCTION IF EXISTS fn_get_risk_level');
  await db.query(`
    CREATE FUNCTION fn_get_risk_level(p_report_count INT, p_is_scam TINYINT)
    RETURNS VARCHAR(15)
    DETERMINISTIC
    NO SQL
    BEGIN
      IF p_is_scam = 0 THEN
        RETURN 'SAFE';
      ELSEIF p_report_count > 80 THEN
        RETURN 'CRITICAL';
      ELSEIF p_report_count >= 25 THEN
        RETURN 'HIGH';
      ELSE
        RETURN 'MEDIUM';
      END IF;
    END
  `);

  // 1A. Trigger: BEFORE INSERT ON complaints (normalize & validate)
  await db.query('DROP TRIGGER IF EXISTS trg_before_complaint_validate');
  await db.query(`
    CREATE TRIGGER trg_before_complaint_validate
    BEFORE INSERT ON complaints
    FOR EACH ROW
    BEGIN
      SET NEW.email = LOWER(TRIM(NEW.email));
      SET NEW.phone_number = TRIM(NEW.phone_number);

      IF NEW.email = '' OR NEW.email NOT LIKE '%@%.%' THEN
        SIGNAL SQLSTATE '45000'
          SET MESSAGE_TEXT = 'Invalid email address in complaint record';
      END IF;

      IF CHAR_LENGTH(NEW.phone_number) < 5 THEN
        SIGNAL SQLSTATE '45000'
          SET MESSAGE_TEXT = 'Phone number must be at least 5 characters';
      END IF;
    END
  `);

  // 1B. Trigger: AFTER INSERT ON complaints (auto-index phone & email threats)
  await db.query('DROP TRIGGER IF EXISTS trg_after_complaint_index_threats');
  await db.query(`
    CREATE TRIGGER trg_after_complaint_index_threats
    AFTER INSERT ON complaints
    FOR EACH ROW
    BEGIN
      DECLARE v_domain VARCHAR(100);
      DECLARE v_category VARCHAR(100);
      DECLARE v_notes VARCHAR(255);
      DECLARE v_country VARCHAR(10);
      DECLARE v_clean_phone VARCHAR(50);

      SET v_domain = SUBSTRING_INDEX(NEW.email, '@', -1);
      SET v_category = COALESCE(
        NULLIF(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(NEW.incident_details, '$.scam_category')), ''), 'null'),
        'COMMUNITY_REPORTED_FRAUD'
      );
      SET v_notes = COALESCE(
        NULLIF(NULLIF(LEFT(JSON_UNQUOTE(JSON_EXTRACT(NEW.incident_details, '$.incident_title')), 255), ''), 'null'),
        'Citizen Incident Complaint'
      );

      SET v_clean_phone = REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(NEW.phone_number, ' ', ''), '-', ''), '(', ''), ')', ''), '.', '');
      IF v_clean_phone REGEXP '^[0-9]{10}$' THEN
        SET v_clean_phone = CONCAT('+91', v_clean_phone);
      ELSEIF v_clean_phone NOT LIKE '+%' AND v_clean_phone REGEXP '^[0-9]{7,15}$' THEN
        SET v_clean_phone = CONCAT('+', v_clean_phone);
      END IF;

      SET v_country = CASE
        WHEN v_clean_phone LIKE '+91%' THEN 'IN'
        WHEN v_clean_phone LIKE '+1%' THEN 'US'
        ELSE 'GLOBAL'
      END;

      IF CHAR_LENGTH(v_clean_phone) >= 5 THEN
        INSERT INTO phone_threat_records (phone_number, carrier, country_code, report_count, threat_category, is_scam)
        VALUES (LEFT(v_clean_phone, 20), 'Community Complaint', v_country, 1, v_category, 1)
        ON DUPLICATE KEY UPDATE
          report_count = report_count + 1,
          threat_category = VALUES(threat_category),
          is_scam = 1,
          carrier = IF(carrier = 'Unknown', 'Community Complaint', carrier);
      END IF;

      INSERT INTO email_threat_records (email_address, domain, threat_category, report_count, is_scam, notes)
      VALUES (NEW.email, v_domain, v_category, 1, 1, v_notes)
      ON DUPLICATE KEY UPDATE
        report_count = report_count + 1,
        notes = VALUES(notes);
    END
  `);

  // 3A. Stored Procedure: Transactional complaint filing (triggers 1A & 1B execute atomically inside)
  await db.query('DROP PROCEDURE IF EXISTS sp_file_complaint');
  await db.query(`
    CREATE PROCEDURE sp_file_complaint(
      IN p_email VARCHAR(255),
      IN p_phone VARCHAR(50),
      IN p_details JSON,
      OUT p_complaint_id INT
    )
    BEGIN
      DECLARE EXIT HANDLER FOR SQLEXCEPTION
      BEGIN
        ROLLBACK;
        RESIGNAL;
      END;

      START TRANSACTION;
        INSERT INTO complaints (email, phone_number, incident_details)
        VALUES (p_email, p_phone, p_details);
        SET p_complaint_id = LAST_INSERT_ID();
      COMMIT;
    END
  `);

  // 3C. Stored Procedure: SOC Dashboard summary KPIs
  await db.query('DROP PROCEDURE IF EXISTS sp_get_soc_summary');
  await db.query(`
    CREATE PROCEDURE sp_get_soc_summary()
    BEGIN
      SELECT
        (SELECT COUNT(*) FROM users) AS total_users,
        (SELECT COUNT(*) FROM user_login_logs) AS total_login_events,
        (SELECT COUNT(*) FROM complaints) AS total_complaints,
        (SELECT COUNT(*) FROM phone_threat_records WHERE is_scam = 1) AS active_scam_phones,
        (SELECT COUNT(*) FROM email_threat_records WHERE is_scam = 1) AS active_scam_emails,
        (SELECT COALESCE(SUM(report_count), 0) FROM phone_threat_records WHERE is_scam = 1) AS total_phone_reports,
        (SELECT COALESCE(SUM(report_count), 0) FROM email_threat_records WHERE is_scam = 1) AS total_email_reports;
    END
  `);

  console.log('✅ DBMS objects verified: trg_before_complaint_validate, trg_after_complaint_index_threats, fn_get_risk_level, sp_file_complaint, sp_get_soc_summary');
}
