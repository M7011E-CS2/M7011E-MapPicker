-- local/postgres-init/01-user-service.sql
CREATE USER user_service WITH PASSWORD 'user_service';
CREATE DATABASE user_service OWNER user_service;