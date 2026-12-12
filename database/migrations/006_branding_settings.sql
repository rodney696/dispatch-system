INSERT INTO system_settings(key,value) VALUES
 ('brand','{"name":"Диспетчерская","tagline":"Система обслуживания","accentColor":"#3869c8","logoDataUrl":null,"domain":null}'::jsonb)
ON CONFLICT(key) DO NOTHING;
INSERT INTO schema_migrations(version) VALUES ('006_branding_settings') ON CONFLICT DO NOTHING;
