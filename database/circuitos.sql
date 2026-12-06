CREATE DATABASE IF NOT EXISTS circuitos;
USE circuitos;

CREATE TABLE IF NOT EXISTS usuarios (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(254) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL
) ENGINE = InnoDB;

CREATE TABLE IF NOT EXISTS sesiones (
  token_hash BINARY(32) PRIMARY KEY,
  usuario_id BIGINT UNSIGNED NOT NULL,
  FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
) ENGINE = InnoDB;

CREATE TABLE IF NOT EXISTS trabajos (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  usuario_id BIGINT UNSIGNED NOT NULL,
  nombre VARCHAR(120) NOT NULL,
  contenido JSON NOT NULL,
  FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
) ENGINE = InnoDB;

CREATE TABLE IF NOT EXISTS cursos_favoritos (
  usuario_id BIGINT UNSIGNED NOT NULL,
  asignatura_slug VARCHAR(120) NOT NULL,
  curso_slug VARCHAR(120) NOT NULL,
  PRIMARY KEY (usuario_id, asignatura_slug, curso_slug),
  FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
) ENGINE = InnoDB;

CREATE USER IF NOT EXISTS 'circuitos_app'@'127.0.0.1'
  IDENTIFIED BY 'CAMBIA_ESTA_CLAVE';

GRANT SELECT, INSERT
  ON circuitos.usuarios TO 'circuitos_app'@'127.0.0.1';

GRANT SELECT, INSERT, DELETE
  ON circuitos.sesiones TO 'circuitos_app'@'127.0.0.1';

GRANT SELECT, INSERT, UPDATE, DELETE
  ON circuitos.trabajos TO 'circuitos_app'@'127.0.0.1';

GRANT SELECT, INSERT, DELETE
  ON circuitos.cursos_favoritos TO 'circuitos_app'@'127.0.0.1';

SHOW TABLES;
