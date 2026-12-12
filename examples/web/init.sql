\set web_password `cat /run/secrets/web_password`
CREATE ROLE reader LOGIN PASSWORD :'web_password';
CREATE DATABASE library OWNER reader;
