-- Migración 022: Configuración del control de dinero (Finanzas)
-- Fecha: 2026-11-30
-- @idempotente
-- Descripción:
--   Datos que el reparto semanal necesita y que no existen en otras tablas:
--   pago mensual del traspaso, otros gastos semanales, surtido mínimo que debe
--   quedarse en la tienda y el préstamo del dueño al negocio (saldo inicial,
--   fecha desde la que se cuentan préstamos/abonos y cuota semanal).
--
--   Una sola fila por sucursal (esquema): id_config = 1. ON CONFLICT DO NOTHING
--   para no pisar lo que el usuario haya editado cuando reparar.sh la re-aplique.

CREATE TABLE IF NOT EXISTS tiendadb.config_finanzas (
    id_config         INT PRIMARY KEY,
    traspaso_mensual  NUMERIC(10,2) NOT NULL DEFAULT 0,
    otros_semanales   NUMERIC(10,2) NOT NULL DEFAULT 0,
    meta_surtido      NUMERIC(10,2) NOT NULL DEFAULT 0,
    prestamo_inicial  NUMERIC(12,2) NOT NULL DEFAULT 0,
    prestamo_desde    DATE,
    cuota_prestamo    NUMERIC(10,2) NOT NULL DEFAULT 0,
    actualizado_en    TIMESTAMP NOT NULL DEFAULT NOW()
);

INSERT INTO tiendadb.config_finanzas (id_config)
VALUES (1)
ON CONFLICT (id_config) DO NOTHING;

CREATE TABLE IF NOT EXISTS tiendadb_abarrotera.config_finanzas (
    id_config         INT PRIMARY KEY,
    traspaso_mensual  NUMERIC(10,2) NOT NULL DEFAULT 0,
    otros_semanales   NUMERIC(10,2) NOT NULL DEFAULT 0,
    meta_surtido      NUMERIC(10,2) NOT NULL DEFAULT 0,
    prestamo_inicial  NUMERIC(12,2) NOT NULL DEFAULT 0,
    prestamo_desde    DATE,
    cuota_prestamo    NUMERIC(10,2) NOT NULL DEFAULT 0,
    actualizado_en    TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Los montos (traspaso, préstamo, cuota) son datos del negocio: se capturan en la app
-- (Finanzas -> Flujo y Ahorro -> Reparto -> Ajustes), nunca en el repositorio.
INSERT INTO tiendadb_abarrotera.config_finanzas (id_config)
VALUES (1)
ON CONFLICT (id_config) DO NOTHING;
