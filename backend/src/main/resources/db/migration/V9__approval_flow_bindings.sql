-- A binding belongs to an authenticated tenant, form and business object. Each
-- submission retains its own immutable workflow definition/instance snapshot.
CREATE TABLE approval_flow_binding (
 id VARCHAR(64) PRIMARY KEY,
 tenant_id VARCHAR(100) NOT NULL,
 form_code VARCHAR(64) NOT NULL,
 object_id VARCHAR(200) NOT NULL,
 owner_id VARCHAR(255) NOT NULL,
 UNIQUE (tenant_id, form_code, object_id)
);
CREATE TABLE approval_flow_submission (
 binding_id VARCHAR(64) NOT NULL REFERENCES approval_flow_binding(id),
 request_key VARCHAR(128) NOT NULL,
 request_hash VARCHAR(64) NOT NULL,
 receipt TEXT NOT NULL,
 created_at TIMESTAMP WITH TIME ZONE NOT NULL,
 PRIMARY KEY (binding_id, request_key)
);
