-- Migración 023: realinear secuencias de usuarios y tipos de usuario
-- Fecha: 2026-11-30
-- @idempotente
-- Descripción:
--   La sincronización de usuarios entre sucursales inserta filas con id explícito
--   y no avanzaba la secuencia, así que el siguiente alta chocaba con
--   "duplicate key value violates unique constraint usuarios_pkey".
--
--   Solo se mueve la secuencia cuando está atrasada (nunca retrocede). Al ser
--   idempotente, reparar.sh la re-aplica y también corrige restauraciones.

SELECT setval('tiendadb.usuarios_id_usuario_seq', MAX(id_usuario))
FROM tiendadb.usuarios
HAVING MAX(id_usuario) >= (SELECT last_value FROM tiendadb.usuarios_id_usuario_seq);

SELECT setval('tiendadb.tipos_usuario_id_tipo_usuario_seq', MAX(id_tipo_usuario))
FROM tiendadb.tipos_usuario
HAVING MAX(id_tipo_usuario) >= (SELECT last_value FROM tiendadb.tipos_usuario_id_tipo_usuario_seq);

SELECT setval('tiendadb_abarrotera.usuarios_id_usuario_seq', MAX(id_usuario))
FROM tiendadb_abarrotera.usuarios
HAVING MAX(id_usuario) >= (SELECT last_value FROM tiendadb_abarrotera.usuarios_id_usuario_seq);

SELECT setval('tiendadb_abarrotera.tipos_usuario_id_tipo_usuario_seq', MAX(id_tipo_usuario))
FROM tiendadb_abarrotera.tipos_usuario
HAVING MAX(id_tipo_usuario) >= (SELECT last_value FROM tiendadb_abarrotera.tipos_usuario_id_tipo_usuario_seq);
