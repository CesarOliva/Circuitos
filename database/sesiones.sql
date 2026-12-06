USE circuitos_simulador;

CREATE TABLE IF NOT EXISTS sesiones (
  token_hash BINARY(32) PRIMARY KEY,
  usuario_id BIGINT UNSIGNED NOT NULL,
  FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
) ENGINE = InnoDB;
