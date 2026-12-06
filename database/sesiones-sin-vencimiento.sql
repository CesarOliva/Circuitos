USE circuitos_simulador;

ALTER TABLE sesiones MODIFY COLUMN expiracion DATETIME NULL DEFAULT NULL;
