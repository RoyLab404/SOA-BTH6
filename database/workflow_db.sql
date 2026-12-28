-- =============================================================================
-- HỌ VÀ TÊN: HUỲNH NGỌC KHANG
-- MSSV: 4651050116 - LỚP K46D - NHÓM 5
-- DỊCH VỤ: Workflow Service (Bài 6 - Cổng 3004) - CSDL độc lập workflow_db
-- =============================================================================

CREATE DATABASE IF NOT EXISTS workflow_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE workflow_db;

CREATE TABLE IF NOT EXISTS workflow_executions (
  id                INT AUTO_INCREMENT PRIMARY KEY,
  order_id          INT            NULL,
  order_report_id   INT            NULL,
  customer_name     VARCHAR(255)   NOT NULL,
  customer_email    VARCHAR(255)   NOT NULL,
  total_amount      DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  payment_method    VARCHAR(100)   NULL,
  shipping_provider VARCHAR(100)   NULL,
  shipping_address  VARCHAR(255)   NULL,
  status            VARCHAR(50)    NOT NULL DEFAULT 'created',
  steps_log         JSON           NULL,
  created_at        TIMESTAMP      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_workflow_order_id (order_id),
  INDEX idx_workflow_status (status)
);
