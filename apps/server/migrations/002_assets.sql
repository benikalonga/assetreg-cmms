-- Fixed assets, depreciation, maintenance (CMMS) and physical audits. Custodians are opaque codes.

CREATE TABLE IF NOT EXISTS asset_classes (
  code VARCHAR(32) NOT NULL PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  method ENUM('SL', 'DDB') NOT NULL,
  useful_life_months SMALLINT UNSIGNED NOT NULL,
  residual_bps INT NOT NULL DEFAULT 0,
  pm_interval_days SMALLINT UNSIGNED NULL,
  gl_asset_account VARCHAR(10) NOT NULL,
  gl_depreciation_account VARCHAR(10) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sites (
  code VARCHAR(32) NOT NULL PRIMARY KEY,
  label VARCHAR(80) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS assets (
  id CHAR(36) NOT NULL PRIMARY KEY,
  tag VARCHAR(16) NOT NULL,
  description VARCHAR(160) NOT NULL,
  class_code VARCHAR(32) NOT NULL,
  cost BIGINT NOT NULL,
  residual BIGINT NOT NULL,
  currency CHAR(3) NOT NULL,
  in_service_date DATE NOT NULL,
  location_code VARCHAR(32) NOT NULL,
  custodian_code VARCHAR(32) NOT NULL,
  accumulated_depreciation BIGINT NOT NULL DEFAULT 0,
  last_depreciation_period CHAR(7) NULL,
  last_pm_date DATE NULL,
  asset_status ENUM('ACTIVE', 'MISSING', 'DISPOSED') NOT NULL DEFAULT 'ACTIVE',
  UNIQUE KEY uq_asset_tag (tag),
  KEY idx_asset_location (location_code),
  CONSTRAINT fk_asset_class FOREIGN KEY (class_code) REFERENCES asset_classes (code),
  CONSTRAINT fk_asset_site FOREIGN KEY (location_code) REFERENCES sites (code),
  CONSTRAINT chk_asset_nbv CHECK (accumulated_depreciation <= cost - residual)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS asset_movements (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  asset_id CHAR(36) NOT NULL,
  from_location VARCHAR(32) NOT NULL,
  to_location VARCHAR(32) NOT NULL,
  from_custodian VARCHAR(32) NOT NULL,
  to_custodian VARCHAR(32) NOT NULL,
  moved_by VARCHAR(64) NOT NULL,
  moved_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_movement_asset FOREIGN KEY (asset_id) REFERENCES assets (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS depreciation_runs (
  period CHAR(7) NOT NULL PRIMARY KEY,
  asset_count INT NOT NULL,
  total_charge BIGINT NOT NULL,
  posted_by VARCHAR(64) NOT NULL,
  posted_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS depreciation_entries (
  asset_id CHAR(36) NOT NULL,
  period CHAR(7) NOT NULL,
  charge BIGINT NOT NULL,
  accumulated_after BIGINT NOT NULL,
  PRIMARY KEY (asset_id, period),
  CONSTRAINT fk_depr_asset FOREIGN KEY (asset_id) REFERENCES assets (id),
  CONSTRAINT fk_depr_run FOREIGN KEY (period) REFERENCES depreciation_runs (period)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS work_orders (
  id CHAR(36) NOT NULL PRIMARY KEY,
  wo_no VARCHAR(20) NOT NULL,
  asset_id CHAR(36) NOT NULL,
  kind ENUM('PREVENTIVE', 'CORRECTIVE', 'INSPECTION') NOT NULL,
  priority ENUM('LOW', 'MEDIUM', 'HIGH', 'CRITICAL') NOT NULL,
  description VARCHAR(500) NOT NULL,
  wo_status ENUM('OPEN', 'DONE') NOT NULL DEFAULT 'OPEN',
  opened_by VARCHAR(64) NOT NULL,
  opened_at DATETIME(3) NOT NULL,
  completed_by VARCHAR(64) NULL,
  completed_at DATETIME(3) NULL,
  labour_minutes INT NULL,
  parts_cost BIGINT NULL,
  notes VARCHAR(500) NULL,
  UNIQUE KEY uq_wo_no (wo_no),
  KEY idx_wo_asset (asset_id, wo_status),
  CONSTRAINT fk_wo_asset FOREIGN KEY (asset_id) REFERENCES assets (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audits (
  id CHAR(36) NOT NULL PRIMARY KEY,
  location_code VARCHAR(32) NOT NULL,
  audit_status ENUM('IN_PROGRESS', 'CLOSED') NOT NULL DEFAULT 'IN_PROGRESS',
  started_by VARCHAR(64) NOT NULL,
  started_at DATETIME(3) NOT NULL,
  closed_at DATETIME(3) NULL,
  outcome JSON NULL,
  CONSTRAINT fk_audit_site FOREIGN KEY (location_code) REFERENCES sites (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audit_scans (
  audit_id CHAR(36) NOT NULL,
  tag VARCHAR(16) NOT NULL,
  scanned_by VARCHAR(64) NOT NULL,
  scanned_at DATETIME(3) NOT NULL,
  PRIMARY KEY (audit_id, tag),
  CONSTRAINT fk_scan_audit FOREIGN KEY (audit_id) REFERENCES audits (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS disposals (
  asset_id CHAR(36) NOT NULL PRIMARY KEY,
  disposal_date DATE NOT NULL,
  reason ENUM('SOLD', 'SCRAPPED', 'LOST', 'DONATED') NOT NULL,
  proceeds BIGINT NOT NULL,
  nbv BIGINT NOT NULL,
  gain BIGINT NOT NULL,
  loss BIGINT NOT NULL,
  disposed_by VARCHAR(64) NOT NULL,
  CONSTRAINT fk_disposal_asset FOREIGN KEY (asset_id) REFERENCES assets (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
