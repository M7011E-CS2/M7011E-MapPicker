-- Local development only: friend-service's own database and user (AGENTS.md rule 1).
-- Postgres runs the files in /docker-entrypoint-initdb.d ONLY when the volume is empty.
-- Existing volume? Run this file by hand:
--   docker compose -f local/docker-compose.yml exec -T postgres psql -U user_service -d postgres < local/postgres-init/03-friend-service.sql
-- or start fresh (deletes local data): docker compose -f local/docker-compose.yml down -v
CREATE USER friend_service WITH PASSWORD 'friend_service';
CREATE DATABASE friend_service OWNER friend_service;
