CREATE TABLE export_template (
 id VARCHAR(36) PRIMARY KEY,
 tenant_id VARCHAR(100) NOT NULL,
 name VARCHAR(120) NOT NULL,
 filing_version_id VARCHAR(36) NOT NULL REFERENCES template_version(id),
 file_name VARCHAR(255) NOT NULL,
 document BYTEA NOT NULL
);
CREATE INDEX idx_export_template_scope ON export_template (tenant_id, filing_version_id);
