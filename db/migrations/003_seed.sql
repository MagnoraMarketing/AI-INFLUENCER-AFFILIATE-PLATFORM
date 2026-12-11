INSERT INTO users (email, display_name, role) VALUES (NULL, 'Admin', 'admin') ON CONFLICT DO NOTHING;
