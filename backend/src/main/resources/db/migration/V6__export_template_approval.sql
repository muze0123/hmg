ALTER TABLE export_template ALTER COLUMN file_name DROP NOT NULL;
ALTER TABLE export_template ALTER COLUMN document DROP NOT NULL;
ALTER TABLE export_template ADD COLUMN status VARCHAR(16) NOT NULL DEFAULT 'COMPLETED';
ALTER TABLE export_template ADD COLUMN reviewer VARCHAR(255);
ALTER TABLE export_template ADD COLUMN opinion TEXT;
ALTER TABLE export_template ADD COLUMN created_by VARCHAR(255);
ALTER TABLE export_template ADD COLUMN updated_by VARCHAR(255);
ALTER TABLE export_template ADD COLUMN created_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE export_template ADD COLUMN updated_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE export_template ADD COLUMN name_key VARCHAR(120);
UPDATE export_template e SET name_key = LOWER(TRIM(e.name))
WHERE NOT EXISTS (
 SELECT 1 FROM export_template prior WHERE prior.tenant_id = e.tenant_id
 AND LOWER(TRIM(prior.name)) = LOWER(TRIM(e.name)) AND prior.id < e.id
);
CREATE UNIQUE INDEX uq_export_template_name ON export_template (tenant_id, name_key);
