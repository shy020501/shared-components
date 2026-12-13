\set web_password `cat /run/secrets/web_password`
\set migration_password `cat /run/secrets/migration_password`
CREATE ROLE reader LOGIN PASSWORD :'web_password';
CREATE ROLE migrator LOGIN PASSWORD :'migration_password';
CREATE DATABASE library OWNER migrator;
REVOKE ALL ON DATABASE library FROM PUBLIC;
GRANT CONNECT ON DATABASE library TO reader;
\connect library
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO reader;
