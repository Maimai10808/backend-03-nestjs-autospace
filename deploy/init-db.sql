-- The official PostgreSQL entrypoint runs this once, on an empty volume.
\set ON_ERROR_STOP on
\getenv migrator_password MIGRATOR_PASSWORD
\getenv app_password APP_PASSWORD

CREATE ROLE autospace_migrator LOGIN PASSWORD :'migrator_password';
CREATE ROLE autospace_app LOGIN PASSWORD :'app_password';
REVOKE ALL ON DATABASE autospace FROM PUBLIC;
GRANT CONNECT ON DATABASE autospace TO autospace_migrator, autospace_app;
ALTER DATABASE autospace OWNER TO autospace_migrator;
ALTER SCHEMA public OWNER TO autospace_migrator;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO autospace_app;
CREATE EXTENSION IF NOT EXISTS btree_gist;
