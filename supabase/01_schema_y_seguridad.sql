-- ============================================================================
-- ALMACÉN & CENTRO DE MANDO EMAÚS - PARROQUIA NUESTRA SEÑORA DE LA RECONCILIACIÓN
-- Script 01: Esquema relacional modular, RLS estricto y RPCs seguras (Supabase)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Configuración general del retiro activo
CREATE TABLE IF NOT EXISTS public.retiro_config (
    id              INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    nombre_retiro   TEXT NOT NULL DEFAULT 'Retiro Emaús NSR',
    caminantes_base INTEGER NOT NULL DEFAULT 60,
    servidores_base INTEGER NOT NULL DEFAULT 40,
    fecha_inicio    DATE,
    fecha_fin       DATE,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Cajas físicas (CAJ-01 .. CAJ-16)
CREATE TABLE IF NOT EXISTS public.cajas (
    id_caja         TEXT PRIMARY KEY,
    orden           INTEGER NOT NULL,
    nombre_caja     TEXT NOT NULL,
    nombre_anterior TEXT DEFAULT '',
    area_retiro     TEXT DEFAULT '',
    responsable     TEXT DEFAULT '',
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Padrón Maestro único de SKUs (EMA-CAT-###)
CREATE TABLE IF NOT EXISTS public.padron_maestro (
    id_sku               TEXT PRIMARY KEY,
    categoria            TEXT NOT NULL,
    naturaleza           TEXT NOT NULL,
    descripcion_canonica TEXT NOT NULL,
    atributo_variante    TEXT DEFAULT '',
    um_estandar          TEXT NOT NULL DEFAULT 'UND',
    req_fijo_retiro      NUMERIC,
    req_por_persona      NUMERIC,
    aplica_a             TEXT NOT NULL DEFAULT 'POR_DEFINIR',
    modo_reposicion      TEXT DEFAULT '',
    archivo_fuente       TEXT DEFAULT '',
    notas                TEXT DEFAULT '',
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Stock por Caja / Ubicación
CREATE TABLE IF NOT EXISTS public.stock_por_caja (
    id_linea            TEXT PRIMARY KEY,
    id_sku              TEXT NOT NULL REFERENCES public.padron_maestro(id_sku) ON DELETE CASCADE,
    id_caja             TEXT NOT NULL REFERENCES public.cajas(id_caja) ON DELETE CASCADE,
    stock_disponible    NUMERIC NOT NULL DEFAULT 0,
    stock_no_encontrado NUMERIC NOT NULL DEFAULT 0,
    stock_en_espera     NUMERIC NOT NULL DEFAULT 0,
    por_verificar       TEXT DEFAULT '',
    estado_hallazgo     TEXT NOT NULL DEFAULT 'OK',
    sub_ubicacion       TEXT DEFAULT '',
    desglose_original   TEXT DEFAULT '',
    obs_conteo          TEXT DEFAULT '',
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_by          TEXT DEFAULT ''
);

-- 5. Control de Donaciones y Compromisos (el celular queda privado del lado servidor)
CREATE TABLE IF NOT EXISTS public.donaciones_compromisos (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    id_sku                  TEXT REFERENCES public.padron_maestro(id_sku) ON DELETE SET NULL,
    item_nombre             TEXT NOT NULL,
    cantidad_comprometida   NUMERIC NOT NULL CHECK (cantidad_comprometida > 0),
    um                      TEXT NOT NULL DEFAULT 'UND',
    donante_nombre          TEXT NOT NULL,
    donante_celular_privado TEXT NOT NULL,
    estado                  TEXT NOT NULL DEFAULT 'COMPROMETIDO' CHECK (estado IN ('COMPROMETIDO','RECIBIDO','CANCELADO')),
    notas                   TEXT DEFAULT '',
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. Acceso y Roles (PIN cifrado con bcrypt mediante pgcrypto)
CREATE TABLE IF NOT EXISTS public.perfiles_acceso (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nombre_completo TEXT NOT NULL,
    celular         TEXT NOT NULL UNIQUE,
    pin_hash        TEXT NOT NULL,
    rol             TEXT NOT NULL CHECK (rol IN ('COORDINADOR','LOGISTICA','SERVIDOR')),
    activo          BOOLEAN NOT NULL DEFAULT true,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.sesiones_app (
    token           TEXT PRIMARY KEY,
    perfil_id       UUID NOT NULL REFERENCES public.perfiles_acceso(id) ON DELETE CASCADE,
    nombre_completo TEXT NOT NULL,
    rol             TEXT NOT NULL,
    expira_en       TIMESTAMPTZ NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 7. Bitácora de Auditoría (accesos y modificaciones)
CREATE TABLE IF NOT EXISTS public.auditoria_eventos (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    actor_nombre TEXT NOT NULL,
    actor_rol    TEXT NOT NULL,
    modulo       TEXT NOT NULL,
    accion       TEXT NOT NULL,
    entidad_id   TEXT DEFAULT '',
    detalle      JSONB NOT NULL DEFAULT '{}'::jsonb
);

-- 8. Tablas base preparadas para Módulos 2 y 3 (Comunidad y Calendario)
CREATE TABLE IF NOT EXISTS public.comunidad_personas (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nombre_completo  TEXT NOT NULL,
    celular          TEXT DEFAULT '',
    fecha_nacimiento DATE,
    tipo             TEXT NOT NULL DEFAULT 'CAMINANTE' CHECK (tipo IN ('CAMINANTE','SERVIDOR','SACERDOTE')),
    retiro_origen    TEXT DEFAULT '',
    notas            TEXT DEFAULT '',
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.calendario_actividades (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    titulo           TEXT NOT NULL,
    tipo             TEXT NOT NULL DEFAULT 'FORMACION' CHECK (tipo IN ('RETIRO','FORMACION','REUNION','OTRO')),
    fecha_inicio     TIMESTAMPTZ NOT NULL,
    fecha_fin        TIMESTAMPTZ,
    ubicacion_o_link TEXT DEFAULT '',
    publico          BOOLEAN NOT NULL DEFAULT true,
    descripcion      TEXT DEFAULT '',
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- SEGURIDAD: Activar RLS y revocar acceso directo a tablas desde API anónima
-- Toda lectura/escritura pasa por RPCs controladas (SECURITY DEFINER).
-- ============================================================================
ALTER TABLE public.retiro_config          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cajas                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.padron_maestro         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_por_caja         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.donaciones_compromisos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.perfiles_acceso        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sesiones_app           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auditoria_eventos      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comunidad_personas     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calendario_actividades ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;

-- ============================================================================
-- FUNCIONES AUXILIARES Y RPCs DE ACCESO Y OPERACIÓN
-- ============================================================================

CREATE OR REPLACE FUNCTION public._normalizar_celular(p_cel TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT regexp_replace(coalesce(p_cel, ''), '[^0-9]', '', 'g');
$$;

CREATE OR REPLACE FUNCTION public._validar_sesion(p_token TEXT)
RETURNS TABLE(perfil_id UUID, nombre_completo TEXT, rol TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
    IF coalesce(p_token, '') = '' THEN
        RAISE EXCEPTION 'SESION_REQUERIDA';
    END IF;

    RETURN QUERY
    SELECT s.perfil_id, s.nombre_completo, s.rol
    FROM public.sesiones_app s
    JOIN public.perfiles_acceso p ON p.id = s.perfil_id
    WHERE s.token = p_token
      AND s.expira_en > now()
      AND p.activo = true
    LIMIT 1;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'SESION_INVALIDA_O_EXPIRADA';
    END IF;
END;
$$;

-- Login: Celular + PIN (nunca expone lista de usuarios ni teléfonos)
CREATE OR REPLACE FUNCTION public.fn_login_servidor(p_celular TEXT, p_pin TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_cel TEXT := public._normalizar_celular(p_celular);
    v_perf public.perfiles_acceso%ROWTYPE;
    v_tok TEXT;
BEGIN
    IF length(v_cel) < 6 OR coalesce(p_pin, '') = '' THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Ingresa celular y PIN válidos.');
    END IF;

    SELECT * INTO v_perf
    FROM public.perfiles_acceso
    WHERE public._normalizar_celular(celular) = v_cel
      AND activo = true
    LIMIT 1;

    IF v_perf.id IS NULL OR v_perf.pin_hash <> extensions.crypt(p_pin, v_perf.pin_hash) THEN
        INSERT INTO public.auditoria_eventos(actor_nombre, actor_rol, modulo, accion, entidad_id, detalle)
        VALUES (
            coalesce(v_perf.nombre_completo, 'DESCONOCIDO'),
            coalesce(v_perf.rol, 'INVITADO'),
            'SEGURIDAD',
            'LOGIN_FALLIDO',
            right(v_cel, 4),
            jsonb_build_object('terminacion_celular', right(v_cel, 4))
        );
        RETURN jsonb_build_object('ok', false, 'error', 'Celular o PIN incorrecto, o usuario no autorizado.');
    END IF;

    DELETE FROM public.sesiones_app WHERE expira_en <= now();
    v_tok := encode(extensions.gen_random_bytes(24), 'hex');

    INSERT INTO public.sesiones_app(token, perfil_id, nombre_completo, rol, expira_en)
    VALUES (v_tok, v_perf.id, v_perf.nombre_completo, v_perf.rol, now() + interval '30 days');

    INSERT INTO public.auditoria_eventos(actor_nombre, actor_rol, modulo, accion, entidad_id, detalle)
    VALUES (v_perf.nombre_completo, v_perf.rol, 'SEGURIDAD', 'LOGIN_OK', v_perf.id::text, '{}'::jsonb);

    RETURN jsonb_build_object(
        'ok', true,
        'token', v_tok,
        'nombre', v_perf.nombre_completo,
        'rol', v_perf.rol
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_logout_servidor(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_ses RECORD;
BEGIN
    SELECT nombre_completo, rol INTO v_ses FROM public.sesiones_app WHERE token = p_token;
    DELETE FROM public.sesiones_app WHERE token = p_token;
    IF v_ses.nombre_completo IS NOT NULL THEN
        INSERT INTO public.auditoria_eventos(actor_nombre, actor_rol, modulo, accion)
        VALUES (v_ses.nombre_completo, v_ses.rol, 'SEGURIDAD', 'LOGOUT');
    END IF;
    RETURN jsonb_build_object('ok', true);
END;
$$;

-- Datos completos de logística para usuarios autenticados
CREATE OR REPLACE FUNCTION public.fn_obtener_datos_logistica(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_ses RECORD;
BEGIN
    SELECT * INTO v_ses FROM public._validar_sesion(p_token);

    RETURN jsonb_build_object(
        'ok', true,
        'usuario', jsonb_build_object('nombre', v_ses.nombre_completo, 'rol', v_ses.rol),
        'config', (SELECT to_jsonb(rc) FROM public.retiro_config rc WHERE rc.id = 1),
        'cajas', coalesce((SELECT jsonb_agg(to_jsonb(c) ORDER BY c.orden) FROM public.cajas c), '[]'::jsonb),
        'padron', coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.id_sku) FROM public.padron_maestro p), '[]'::jsonb),
        'stock', coalesce((SELECT jsonb_agg(to_jsonb(s) ORDER BY s.id_linea) FROM public.stock_por_caja s), '[]'::jsonb),
        'donaciones', coalesce((
            SELECT jsonb_agg(
                jsonb_build_object(
                    'id', d.id,
                    'id_sku', d.id_sku,
                    'item_nombre', d.item_nombre,
                    'cantidad_comprometida', d.cantidad_comprometida,
                    'um', d.um,
                    'donante_nombre', d.donante_nombre,
                    'donante_celular', CASE WHEN v_ses.rol IN ('COORDINADOR','LOGISTICA') THEN d.donante_celular_privado ELSE ('***' || right(d.donante_celular_privado, 4)) END,
                    'estado', d.estado,
                    'notas', d.notas,
                    'created_at', d.created_at
                ) ORDER BY d.created_at DESC
            )
            FROM public.donaciones_compromisos d
        ), '[]'::jsonb)
    );
END;
$$;

-- Portal público de donaciones: SOLO muestra necesidades de retiro sin exponer teléfonos ni padrón de personas
CREATE OR REPLACE FUNCTION public.fn_obtener_necesidades_publicas()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_cfg public.retiro_config%ROWTYPE;
BEGIN
    SELECT * INTO v_cfg FROM public.retiro_config WHERE id = 1;

    RETURN jsonb_build_object(
        'ok', true,
        'config', to_jsonb(v_cfg),
        'necesidades', coalesce((
            SELECT jsonb_agg(q ORDER BY q.faltante DESC, q.descripcion_canonica)
            FROM (
                SELECT
                    p.id_sku,
                    p.categoria,
                    p.descripcion_canonica,
                    p.atributo_variante,
                    p.um_estandar,
                    p.modo_reposicion,
                    coalesce(sum(s.stock_disponible), 0) AS stock_disponible,
                    coalesce(p.req_fijo_retiro, 0) + coalesce(p.req_por_persona, 0) * (
                        CASE p.aplica_a
                            WHEN 'CAMINANTES' THEN coalesce(v_cfg.caminantes_base, 60)
                            WHEN 'SERVIDORES' THEN coalesce(v_cfg.servidores_base, 40)
                            WHEN 'AMBOS' THEN coalesce(v_cfg.caminantes_base, 60) + coalesce(v_cfg.servidores_base, 40)
                            ELSE 0
                        END
                    ) AS req_total,
                    (
                        coalesce(p.req_fijo_retiro, 0) + coalesce(p.req_por_persona, 0) * (
                            CASE p.aplica_a
                                WHEN 'CAMINANTES' THEN coalesce(v_cfg.caminantes_base, 60)
                                WHEN 'SERVIDORES' THEN coalesce(v_cfg.servidores_base, 40)
                                WHEN 'AMBOS' THEN coalesce(v_cfg.caminantes_base, 60) + coalesce(v_cfg.servidores_base, 40)
                                ELSE 0
                            END
                        ) - coalesce(sum(s.stock_disponible), 0)
                    ) AS faltante
                FROM public.padron_maestro p
                LEFT JOIN public.stock_por_caja s ON s.id_sku = p.id_sku
                WHERE p.req_fijo_retiro IS NOT NULL OR p.req_por_persona IS NOT NULL
                GROUP BY p.id_sku
                HAVING (
                    coalesce(p.req_fijo_retiro, 0) + coalesce(p.req_por_persona, 0) * (
                        CASE p.aplica_a
                            WHEN 'CAMINANTES' THEN coalesce(v_cfg.caminantes_base, 60)
                            WHEN 'SERVIDORES' THEN coalesce(v_cfg.servidores_base, 40)
                            WHEN 'AMBOS' THEN coalesce(v_cfg.caminantes_base, 60) + coalesce(v_cfg.servidores_base, 40)
                            ELSE 0
                        END
                    ) - coalesce(sum(s.stock_disponible), 0)
                ) > 0
            ) q
        ), '[]'::jsonb),
        'donaciones_resumen', coalesce((
            SELECT jsonb_agg(
                jsonb_build_object(
                    'id_sku', d.id_sku,
                    'item_nombre', d.item_nombre,
                    'cantidad_comprometida', d.cantidad_comprometida,
                    'um', d.um,
                    'donante_alias', split_part(trim(d.donante_nombre), ' ', 1),
                    'estado', d.estado,
                    'created_at', d.created_at
                ) ORDER BY d.created_at DESC
            )
            FROM public.donaciones_compromisos d
            WHERE d.estado <> 'CANCELADO'
        ), '[]'::jsonb)
    );
END;
$$;

-- Cualquier hermano puede comprometer una donación; su celular queda privado
CREATE OR REPLACE FUNCTION public.fn_registrar_donacion_publica(
    p_id_sku TEXT,
    p_item_nombre TEXT,
    p_cantidad NUMERIC,
    p_um TEXT,
    p_donante_nombre TEXT,
    p_donante_celular TEXT,
    p_notas TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_id UUID;
    v_cel TEXT := public._normalizar_celular(p_donante_celular);
BEGIN
    IF coalesce(trim(p_item_nombre), '') = '' OR coalesce(p_cantidad, 0) <= 0
       OR coalesce(trim(p_donante_nombre), '') = '' OR length(v_cel) < 6 THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Completa ítem, cantidad válida, nombre y celular.');
    END IF;

    INSERT INTO public.donaciones_compromisos(id_sku, item_nombre, cantidad_comprometida, um, donante_nombre, donante_celular_privado, notas)
    VALUES (nullif(trim(p_id_sku), ''), trim(p_item_nombre), p_cantidad, coalesce(nullif(trim(p_um), ''), 'UND'), trim(p_donante_nombre), v_cel, coalesce(trim(p_notas), ''))
    RETURNING id INTO v_id;

    INSERT INTO public.auditoria_eventos(actor_nombre, actor_rol, modulo, accion, entidad_id, detalle)
    VALUES (trim(p_donante_nombre), 'DONANTE', 'DONACIONES', 'COMPROMISO_DONACION', v_id::text, jsonb_build_object('item', trim(p_item_nombre), 'cantidad', p_cantidad));

    RETURN jsonb_build_object('ok', true, 'id', v_id);
END;
$$;

-- Actualizar stock de una línea en caja (audita antes y después)
CREATE OR REPLACE FUNCTION public.fn_actualizar_stock(
    p_token TEXT,
    p_id_linea TEXT,
    p_stock_disponible NUMERIC,
    p_stock_no_encontrado NUMERIC,
    p_stock_en_espera NUMERIC,
    p_por_verificar TEXT,
    p_estado_hallazgo TEXT,
    p_obs_conteo TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_ses RECORD;
    v_old public.stock_por_caja%ROWTYPE;
BEGIN
    SELECT * INTO v_ses FROM public._validar_sesion(p_token);
    SELECT * INTO v_old FROM public.stock_por_caja WHERE id_linea = p_id_linea;
    IF v_old.id_linea IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Línea no encontrada.');
    END IF;

    UPDATE public.stock_por_caja
    SET stock_disponible = greatest(0, coalesce(p_stock_disponible, stock_disponible)),
        stock_no_encontrado = greatest(0, coalesce(p_stock_no_encontrado, stock_no_encontrado)),
        stock_en_espera = greatest(0, coalesce(p_stock_en_espera, stock_en_espera)),
        por_verificar = coalesce(p_por_verificar, por_verificar),
        estado_hallazgo = coalesce(nullif(trim(p_estado_hallazgo), ''), estado_hallazgo),
        obs_conteo = coalesce(p_obs_conteo, obs_conteo),
        updated_at = now(),
        updated_by = v_ses.nombre_completo
    WHERE id_linea = p_id_linea;

    INSERT INTO public.auditoria_eventos(actor_nombre, actor_rol, modulo, accion, entidad_id, detalle)
    VALUES (
        v_ses.nombre_completo,
        v_ses.rol,
        'LOGISTICA',
        'ACTUALIZAR_STOCK',
        p_id_linea,
        jsonb_build_object(
            'id_sku', v_old.id_sku,
            'id_caja', v_old.id_caja,
            'antes_disp', v_old.stock_disponible,
            'despues_disp', p_stock_disponible,
            'antes_estado', v_old.estado_hallazgo,
            'despues_estado', p_estado_hallazgo
        )
    );

    RETURN jsonb_build_object('ok', true);
END;
$$;

-- Actualizar requerimiento promedio por SKU
CREATE OR REPLACE FUNCTION public.fn_actualizar_requerimiento(
    p_token TEXT,
    p_id_sku TEXT,
    p_req_fijo NUMERIC,
    p_req_pp NUMERIC,
    p_aplica_a TEXT,
    p_modo_rep TEXT,
    p_notas TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_ses RECORD;
    v_old public.padron_maestro%ROWTYPE;
BEGIN
    SELECT * INTO v_ses FROM public._validar_sesion(p_token);
    IF v_ses.rol NOT IN ('COORDINADOR','LOGISTICA') THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Solo COORDINADOR o LOGISTICA pueden editar requerimientos.');
    END IF;

    SELECT * INTO v_old FROM public.padron_maestro WHERE id_sku = p_id_sku;
    IF v_old.id_sku IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'error', 'SKU no encontrado.');
    END IF;

    UPDATE public.padron_maestro
    SET req_fijo_retiro = p_req_fijo,
        req_por_persona = p_req_pp,
        aplica_a = coalesce(nullif(trim(p_aplica_a), ''), 'POR_DEFINIR'),
        modo_reposicion = coalesce(trim(p_modo_rep), ''),
        notas = coalesce(p_notas, notas),
        updated_at = now()
    WHERE id_sku = p_id_sku;

    INSERT INTO public.auditoria_eventos(actor_nombre, actor_rol, modulo, accion, entidad_id, detalle)
    VALUES (
        v_ses.nombre_completo,
        v_ses.rol,
        'REQUERIMIENTOS',
        'ACTUALIZAR_REQ',
        p_id_sku,
        jsonb_build_object('req_fijo', p_req_fijo, 'req_pp', p_req_pp, 'aplica_a', p_aplica_a, 'modo', p_modo_rep)
    );

    RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_actualizar_parametros_retiro(
    p_token TEXT,
    p_nombre_retiro TEXT,
    p_caminantes INT,
    p_servidores INT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_ses RECORD;
BEGIN
    SELECT * INTO v_ses FROM public._validar_sesion(p_token);
    IF v_ses.rol NOT IN ('COORDINADOR','LOGISTICA') THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Solo COORDINADOR o LOGISTICA pueden cambiar parámetros.');
    END IF;

    UPDATE public.retiro_config
    SET nombre_retiro = coalesce(nullif(trim(p_nombre_retiro), ''), nombre_retiro),
        caminantes_base = greatest(0, coalesce(p_caminantes, caminantes_base)),
        servidores_base = greatest(0, coalesce(p_servidores, servidores_base)),
        updated_at = now()
    WHERE id = 1;

    INSERT INTO public.auditoria_eventos(actor_nombre, actor_rol, modulo, accion, entidad_id, detalle)
    VALUES (v_ses.nombre_completo, v_ses.rol, 'RETIRO', 'ACTUALIZAR_PARAMETROS', '1', jsonb_build_object('caminantes', p_caminantes, 'servidores', p_servidores));

    RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_actualizar_estado_donacion(
    p_token TEXT,
    p_id UUID,
    p_nuevo_estado TEXT,
    p_sumar_al_stock BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_ses RECORD;
    v_don public.donaciones_compromisos%ROWTYPE;
    v_linea_id TEXT;
BEGIN
    SELECT * INTO v_ses FROM public._validar_sesion(p_token);
    IF v_ses.rol NOT IN ('COORDINADOR','LOGISTICA') THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Solo COORDINADOR o LOGISTICA pueden gestionar donaciones.');
    END IF;

    SELECT * INTO v_don FROM public.donaciones_compromisos WHERE id = p_id;
    IF v_don.id IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Donación no encontrada.');
    END IF;

    UPDATE public.donaciones_compromisos
    SET estado = p_nuevo_estado, updated_at = now()
    WHERE id = p_id;

    IF p_nuevo_estado = 'RECIBIDO' AND v_don.estado <> 'RECIBIDO' AND p_sumar_al_stock AND v_don.id_sku IS NOT NULL THEN
        SELECT id_linea INTO v_linea_id FROM public.stock_por_caja WHERE id_sku = v_don.id_sku ORDER BY id_linea LIMIT 1;
        IF v_linea_id IS NOT NULL THEN
            UPDATE public.stock_por_caja
            SET stock_disponible = stock_disponible + v_don.cantidad_comprometida,
                updated_at = now(),
                updated_by = v_ses.nombre_completo
            WHERE id_linea = v_linea_id;
        END IF;
    END IF;

    INSERT INTO public.auditoria_eventos(actor_nombre, actor_rol, modulo, accion, entidad_id, detalle)
    VALUES (v_ses.nombre_completo, v_ses.rol, 'DONACIONES', 'CAMBIO_ESTADO', p_id::text, jsonb_build_object('estado', p_nuevo_estado, 'sumado_stock', p_sumar_al_stock));

    RETURN jsonb_build_object('ok', true);
END;
$$;

-- Bitácora de auditoría transparente para usuarios autenticados
CREATE OR REPLACE FUNCTION public.fn_listar_auditoria(p_token TEXT, p_limit INT DEFAULT 100)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_ses RECORD;
BEGIN
    SELECT * INTO v_ses FROM public._validar_sesion(p_token);
    RETURN jsonb_build_object(
        'ok', true,
        'eventos', coalesce((
            SELECT jsonb_agg(to_jsonb(a) ORDER BY a.id DESC)
            FROM (SELECT * FROM public.auditoria_eventos ORDER BY id DESC LIMIT least(greatest(p_limit, 1), 300)) a
        ), '[]'::jsonb)
    );
END;
$$;

-- Gestión de servidores autorizados (solo COORDINADOR)
CREATE OR REPLACE FUNCTION public.fn_listar_usuarios(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_ses RECORD;
BEGIN
    SELECT * INTO v_ses FROM public._validar_sesion(p_token);
    IF v_ses.rol <> 'COORDINADOR' THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Solo COORDINADOR puede ver la lista de usuarios.');
    END IF;

    RETURN jsonb_build_object(
        'ok', true,
        'usuarios', coalesce((
            SELECT jsonb_agg(
                jsonb_build_object('id', u.id, 'nombre_completo', u.nombre_completo, 'celular', u.celular, 'rol', u.rol, 'activo', u.activo, 'created_at', u.created_at)
                ORDER BY u.nombre_completo
            )
            FROM public.perfiles_acceso u
        ), '[]'::jsonb)
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_gestionar_usuario(
    p_token TEXT,
    p_nombre TEXT,
    p_celular TEXT,
    p_pin TEXT,
    p_rol TEXT,
    p_activo BOOLEAN DEFAULT true
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_ses RECORD;
    v_cel TEXT := public._normalizar_celular(p_celular);
    v_exists UUID;
BEGIN
    SELECT * INTO v_ses FROM public._validar_sesion(p_token);
    IF v_ses.rol <> 'COORDINADOR' THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Solo COORDINADOR puede crear o editar usuarios.');
    END IF;
    IF length(v_cel) < 6 OR coalesce(trim(p_nombre), '') = '' THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Nombre y celular válido son obligatorios.');
    END IF;

    SELECT id INTO v_exists FROM public.perfiles_acceso WHERE public._normalizar_celular(celular) = v_cel LIMIT 1;

    IF v_exists IS NULL THEN
        IF length(coalesce(p_pin, '')) < 4 THEN
            RETURN jsonb_build_object('ok', false, 'error', 'El PIN inicial debe tener al menos 4 dígitos.');
        END IF;
        INSERT INTO public.perfiles_acceso(nombre_completo, celular, pin_hash, rol, activo)
        VALUES (trim(p_nombre), v_cel, extensions.crypt(p_pin, extensions.gen_salt('bf')), p_rol, coalesce(p_activo, true));
    ELSE
        UPDATE public.perfiles_acceso
        SET nombre_completo = trim(p_nombre),
            rol = p_rol,
            activo = coalesce(p_activo, true),
            pin_hash = CASE WHEN length(coalesce(p_pin, '')) >= 4 THEN extensions.crypt(p_pin, extensions.gen_salt('bf')) ELSE pin_hash END
        WHERE id = v_exists;
    END IF;

    INSERT INTO public.auditoria_eventos(actor_nombre, actor_rol, modulo, accion, entidad_id, detalle)
    VALUES (v_ses.nombre_completo, v_ses.rol, 'SEGURIDAD', 'GESTION_USUARIO', right(v_cel, 4), jsonb_build_object('nombre', trim(p_nombre), 'rol', p_rol, 'activo', p_activo));

    RETURN jsonb_build_object('ok', true);
END;
$$;

-- Sincronización masiva desde Excel maestro hacia Supabase (COORDINADOR o LOGISTICA)
CREATE OR REPLACE FUNCTION public.fn_importar_lote_excel(
    p_token TEXT,
    p_padron JSONB,
    p_stock JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_ses RECORD;
    v_item JSONB;
    v_cnt_p INT := 0;
    v_cnt_s INT := 0;
BEGIN
    SELECT * INTO v_ses FROM public._validar_sesion(p_token);
    IF v_ses.rol NOT IN ('COORDINADOR','LOGISTICA') THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Solo COORDINADOR o LOGISTICA pueden importar desde Excel.');
    END IF;

    IF jsonb_typeof(p_padron) = 'array' THEN
        FOR v_item IN SELECT * FROM jsonb_array_elements(p_padron)
        LOOP
            UPDATE public.padron_maestro
            SET req_fijo_retiro = nullif(v_item->>'req_fijo_retiro', '')::numeric,
                req_por_persona = nullif(v_item->>'req_por_persona', '')::numeric,
                aplica_a = coalesce(nullif(v_item->>'aplica_a', ''), aplica_a),
                modo_reposicion = coalesce(v_item->>'modo_reposicion', modo_reposicion),
                notas = coalesce(v_item->>'notas', notas),
                updated_at = now()
            WHERE id_sku = v_item->>'id_sku';
            IF FOUND THEN v_cnt_p := v_cnt_p + 1; END IF;
        END LOOP;
    END IF;

    IF jsonb_typeof(p_stock) = 'array' THEN
        FOR v_item IN SELECT * FROM jsonb_array_elements(p_stock)
        LOOP
            UPDATE public.stock_por_caja
            SET stock_disponible = coalesce(nullif(v_item->>'stock_disponible', '')::numeric, stock_disponible),
                stock_no_encontrado = coalesce(nullif(v_item->>'stock_no_encontrado', '')::numeric, stock_no_encontrado),
                stock_en_espera = coalesce(nullif(v_item->>'stock_en_espera', '')::numeric, stock_en_espera),
                estado_hallazgo = coalesce(nullif(v_item->>'estado_hallazgo', ''), estado_hallazgo),
                obs_conteo = coalesce(v_item->>'obs_conteo', obs_conteo),
                updated_at = now(),
                updated_by = v_ses.nombre_completo
            WHERE id_linea = v_item->>'id_linea';
            IF FOUND THEN v_cnt_s := v_cnt_s + 1; END IF;
        END LOOP;
    END IF;

    INSERT INTO public.auditoria_eventos(actor_nombre, actor_rol, modulo, accion, detalle)
    VALUES (v_ses.nombre_completo, v_ses.rol, 'SINCRONIZACION', 'IMPORTAR_EXCEL', jsonb_build_object('skus_actualizados', v_cnt_p, 'lineas_actualizadas', v_cnt_s));

    RETURN jsonb_build_object('ok', true, 'skus', v_cnt_p, 'lineas', v_cnt_s);
END;
$$;

-- Permisos de ejecución para la PWA (anon key)
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_login_servidor(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_logout_servidor(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_obtener_datos_logistica(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_obtener_necesidades_publicas() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_registrar_donacion_publica(TEXT, TEXT, NUMERIC, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_actualizar_stock(TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_actualizar_requerimiento(TEXT, TEXT, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_actualizar_parametros_retiro(TEXT, TEXT, INT, INT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_actualizar_estado_donacion(TEXT, UUID, TEXT, BOOLEAN) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_listar_auditoria(TEXT, INT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_listar_usuarios(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_gestionar_usuario(TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_importar_lote_excel(TEXT, JSONB, JSONB) TO anon, authenticated;
