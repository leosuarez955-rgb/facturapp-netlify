-- Facturapp public schema snapshot
-- Captured from Supabase project vjotksbiyfeuwgntxsww on 2026-12-17.
-- This is a baseline snapshot of observed public objects, NOT the original
-- migration history. Apply only to a disposable Supabase-compatible database
-- after reviewing prerequisites. Do not run against production.
--
-- Prerequisites: Supabase-managed auth schema/roles and Vault must exist.
-- Extensions observed in production:
-- pg_cron 1.6.4 @ pg_catalog; pg_net 0.20.4 @ public;
-- pg_stat_statements 1.11 @ extensions; pgcrypto 1.3 @ extensions;
-- plpgsql 1.0 @ pg_catalog; supabase_vault 0.3.1 @ vault;
-- uuid-ossp 1.1 @ extensions.

BEGIN;

CREATE TABLE public.emisores (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  cuit character varying(11) NOT NULL,
  razon_social text NOT NULL,
  punto_venta integer NOT NULL,
  condicion_iva text NOT NULL,
  certificado_ref text,
  activo boolean DEFAULT true,
  created_at timestamp with time zone DEFAULT now(),
  phone_number_id text,
  telefono_alertas text,
  owner_user_id uuid,
  CONSTRAINT emisores_cuit_key UNIQUE (cuit),
  CONSTRAINT emisores_owner_user_id_fkey FOREIGN KEY (owner_user_id) REFERENCES auth.users(id) ON DELETE RESTRICT,
  CONSTRAINT emisores_phone_number_id_key UNIQUE (phone_number_id),
  CONSTRAINT emisores_pkey PRIMARY KEY (id)
);

CREATE TABLE public.conversaciones (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  emisor_id uuid NOT NULL,
  telefono text NOT NULL,
  canal text DEFAULT 'whatsapp'::text,
  estado text DEFAULT 'abierta'::text,
  pending_factura jsonb,
  created_at timestamp with time zone DEFAULT now(),
  last_interaction_id text,
  rate_limited_hasta timestamp with time zone,
  CONSTRAINT conversaciones_emisor_id_fkey FOREIGN KEY (emisor_id) REFERENCES public.emisores(id),
  CONSTRAINT conversaciones_pkey PRIMARY KEY (id)
);

CREATE TABLE public.mensajes (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  conversacion_id uuid NOT NULL,
  role text NOT NULL,
  content text NOT NULL,
  created_at timestamp with time zone DEFAULT now(),
  meta_message_id text,
  CONSTRAINT mensajes_conversacion_id_fkey FOREIGN KEY (conversacion_id) REFERENCES public.conversaciones(id),
  CONSTRAINT mensajes_pkey PRIMARY KEY (id)
);

CREATE TABLE public.facturas_emitidas (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  emisor_id uuid NOT NULL,
  conversacion_id uuid,
  tipo_comprobante character(1) NOT NULL,
  punto_venta integer NOT NULL,
  numero_comprobante integer,
  cae character varying(14),
  cae_vencimiento date,
  receptor_cuit character varying(11),
  receptor_dni character varying(8),
  receptor_razon_social text NOT NULL,
  receptor_condicion_iva text,
  concepto text NOT NULL,
  importe_neto numeric(12,2) NOT NULL,
  alicuota_iva numeric(4,2) DEFAULT 21.00 NOT NULL,
  importe_iva numeric(12,2) NOT NULL,
  importe_total numeric(12,2) NOT NULL,
  estado text DEFAULT 'pendiente'::text NOT NULL,
  fecha_emision date,
  created_at timestamp with time zone DEFAULT now(),
  tipo_operacion text DEFAULT 'factura'::text NOT NULL,
  comprobante_asociado_punto_venta integer,
  comprobante_asociado_numero integer,
  comprobante_asociado_tipo character(1),
  intentos_verificacion integer DEFAULT 0 NOT NULL,
  ultima_verificacion timestamp with time zone,
  CONSTRAINT chk_tipo_operacion CHECK (tipo_operacion = ANY (ARRAY['factura'::text, 'nota_debito'::text, 'nota_credito'::text])),
  CONSTRAINT facturas_emitidas_emisor_id_fkey FOREIGN KEY (emisor_id) REFERENCES public.emisores(id),
  CONSTRAINT facturas_emitidas_pkey PRIMARY KEY (id)
);

CREATE TABLE public.numeracion_comprobantes (
  emisor_id uuid NOT NULL,
  punto_venta integer NOT NULL,
  cbte_tipo integer NOT NULL,
  ultimo_numero integer NOT NULL,
  CONSTRAINT numeracion_comprobantes_emisor_id_fkey FOREIGN KEY (emisor_id) REFERENCES public.emisores(id),
  CONSTRAINT numeracion_comprobantes_pkey PRIMARY KEY (emisor_id, punto_venta, cbte_tipo)
);

CREATE TABLE public.rate_limit_whatsapp (
  telefono text NOT NULL,
  ventana_inicio timestamp with time zone DEFAULT now() NOT NULL,
  contador integer DEFAULT 0 NOT NULL,
  CONSTRAINT rate_limit_whatsapp_pkey PRIMARY KEY (telefono)
);

CREATE TABLE public.wsaa_tokens (
  emisor_id uuid NOT NULL,
  service_id text NOT NULL,
  token text NOT NULL,
  sign text NOT NULL,
  expiration_time timestamp with time zone NOT NULL,
  updated_at timestamp with time zone DEFAULT now(),
  CONSTRAINT wsaa_tokens_emisor_id_fkey FOREIGN KEY (emisor_id) REFERENCES public.emisores(id),
  CONSTRAINT wsaa_tokens_pkey PRIMARY KEY (emisor_id, service_id)
);

CREATE UNIQUE INDEX idx_conversaciones_emisor_telefono
  ON public.conversaciones USING btree (emisor_id, telefono)
  WHERE (estado <> 'cerrada'::text);
CREATE UNIQUE INDEX emisores_owner_user_id_uidx
  ON public.emisores USING btree (owner_user_id)
  WHERE (owner_user_id IS NOT NULL);
CREATE UNIQUE INDEX uq_comprobante_emitida
  ON public.facturas_emitidas USING btree (emisor_id, punto_venta, tipo_operacion, tipo_comprobante, numero_comprobante)
  WHERE (estado = ANY (ARRAY['emitida'::text, 'pendiente_verificacion'::text]));
CREATE INDEX idx_mensajes_conversacion_created
  ON public.mensajes USING btree (conversacion_id, created_at DESC);
CREATE UNIQUE INDEX mensajes_meta_message_id_key
  ON public.mensajes USING btree (meta_message_id)
  WHERE (meta_message_id IS NOT NULL);

ALTER TABLE public.conversaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emisores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturas_emitidas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mensajes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.numeracion_comprobantes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_limit_whatsapp ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wsaa_tokens ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Owners can read their conversations"
  ON public.conversaciones AS PERMISSIVE FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.emisores e
    WHERE e.id = conversaciones.emisor_id AND e.owner_user_id = (SELECT auth.uid())
  ));

CREATE POLICY "Owners can read their emisor"
  ON public.emisores AS PERMISSIVE FOR SELECT TO authenticated
  USING (owner_user_id = (SELECT auth.uid()));

CREATE POLICY "Owners can read their invoices"
  ON public.facturas_emitidas AS PERMISSIVE FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.emisores e
    WHERE e.id = facturas_emitidas.emisor_id AND e.owner_user_id = (SELECT auth.uid())
  ));

CREATE POLICY "Owners can read messages in their conversations"
  ON public.mensajes AS PERMISSIVE FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1
    FROM public.conversaciones c
    JOIN public.emisores e ON e.id = c.emisor_id
    WHERE c.id = mensajes.conversacion_id AND e.owner_user_id = (SELECT auth.uid())
  ));

CREATE OR REPLACE FUNCTION public.adquirir_lock_wsaa(p_emisor_id uuid, p_service_id text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_emisor_id::text || ':' || p_service_id));
END;
$function$;

CREATE OR REPLACE FUNCTION public.guardar_turno_chat(
  p_conversacion_id uuid, p_emisor_id uuid, p_user_content text,
  p_assistant_content text, p_pending jsonb, p_keep_pending boolean,
  p_interaction_id text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_conversacion public.conversaciones%ROWTYPE;
BEGIN
  IF p_user_content IS NULL OR length(p_user_content) > 4000
     OR p_assistant_content IS NULL OR length(p_assistant_content) > 2000 THEN
    RAISE EXCEPTION 'invalid message length';
  END IF;

  SELECT * INTO v_conversacion
  FROM public.conversaciones
  WHERE id = p_conversacion_id
    AND emisor_id = p_emisor_id
    AND canal = 'web'
    AND estado = 'abierta'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'conversation not found or not open';
  END IF;

  INSERT INTO public.mensajes (conversacion_id, role, content)
  VALUES (p_conversacion_id, 'user', p_user_content);
  INSERT INTO public.mensajes (conversacion_id, role, content)
  VALUES (p_conversacion_id, 'assistant', p_assistant_content);

  UPDATE public.conversaciones
  SET pending_factura = CASE
        WHEN COALESCE(p_keep_pending, false) THEN pending_factura
        ELSE p_pending
      END,
      last_interaction_id = COALESCE(NULLIF(p_interaction_id, ''), last_interaction_id)
  WHERE id = p_conversacion_id AND emisor_id = p_emisor_id;

  RETURN jsonb_build_object('ok', true);
END;
$function$;

CREATE OR REPLACE FUNCTION public.liberar_numero_comprobante(
  p_emisor_id uuid, p_punto_venta integer, p_cbte_tipo integer,
  p_nuevo_nro integer, p_desde_arca integer
) RETURNS void LANGUAGE plpgsql SET search_path TO 'public'
AS $function$
BEGIN
  UPDATE public.numeracion_comprobantes
  SET ultimo_numero = p_desde_arca
  WHERE emisor_id = p_emisor_id
    AND punto_venta = p_punto_venta
    AND cbte_tipo = p_cbte_tipo
    AND ultimo_numero = p_nuevo_nro;
END;
$function$;

CREATE OR REPLACE FUNCTION public.liberar_numero_comprobante_simple(
  p_emisor_id uuid, p_punto_venta integer, p_cbte_tipo integer, p_nuevo_nro integer
) RETURNS void LANGUAGE plpgsql SET search_path TO ''
AS $function$
BEGIN
  UPDATE public.numeracion_comprobantes
  SET ultimo_numero = p_nuevo_nro - 1
  WHERE emisor_id = p_emisor_id
    AND punto_venta = p_punto_venta
    AND cbte_tipo = p_cbte_tipo
    AND ultimo_numero = p_nuevo_nro;
END;
$function$;

CREATE OR REPLACE FUNCTION public.read_secret(secret_ref text)
RETURNS text LANGUAGE sql SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT decrypted_secret
  FROM vault.decrypted_secrets
  WHERE id::text = secret_ref OR name = secret_ref
  LIMIT 1;
$function$;

CREATE OR REPLACE FUNCTION public.registrar_mensaje_rate_limit(
  p_telefono text, p_ventana_segundos integer
) RETURNS integer LANGUAGE plpgsql SET search_path TO 'public'
AS $function$
DECLARE
  v_ahora timestamptz := now();
  v_contador integer;
BEGIN
  INSERT INTO public.rate_limit_whatsapp (telefono, ventana_inicio, contador)
  VALUES (p_telefono, v_ahora, 1)
  ON CONFLICT (telefono) DO UPDATE
  SET contador = CASE
        WHEN rate_limit_whatsapp.ventana_inicio <= v_ahora - make_interval(secs => p_ventana_segundos) THEN 1
        ELSE rate_limit_whatsapp.contador + 1
      END,
      ventana_inicio = CASE
        WHEN rate_limit_whatsapp.ventana_inicio <= v_ahora - make_interval(secs => p_ventana_segundos) THEN v_ahora
        ELSE rate_limit_whatsapp.ventana_inicio
      END
  RETURNING contador INTO v_contador;
  RETURN v_contador;
END;
$function$;

CREATE OR REPLACE FUNCTION public.siguiente_numero_comprobante(
  p_emisor_id uuid, p_punto_venta integer, p_cbte_tipo integer, p_desde_arca integer
) RETURNS integer LANGUAGE plpgsql SET search_path TO 'public'
AS $function$
DECLARE
  v_actual integer;
  v_nuevo integer;
BEGIN
  INSERT INTO public.numeracion_comprobantes (emisor_id, punto_venta, cbte_tipo, ultimo_numero)
  VALUES (p_emisor_id, p_punto_venta, p_cbte_tipo, p_desde_arca)
  ON CONFLICT (emisor_id, punto_venta, cbte_tipo) DO NOTHING;

  SELECT ultimo_numero INTO v_actual
  FROM public.numeracion_comprobantes
  WHERE emisor_id = p_emisor_id AND punto_venta = p_punto_venta AND cbte_tipo = p_cbte_tipo
  FOR UPDATE;

  v_nuevo := GREATEST(v_actual, p_desde_arca) + 1;

  UPDATE public.numeracion_comprobantes
  SET ultimo_numero = v_nuevo
  WHERE emisor_id = p_emisor_id AND punto_venta = p_punto_venta AND cbte_tipo = p_cbte_tipo;

  RETURN v_nuevo;
END;
$function$;

CREATE OR REPLACE FUNCTION public.store_certificado_vault(
  p_emisor_id uuid, p_cert_pem text, p_key_pem text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_secret_id uuid;
  v_secret_name text := 'certificado_emisor_' || p_emisor_id::text;
BEGIN
  v_secret_id := vault.create_secret(
    jsonb_build_object('cert_pem', p_cert_pem, 'key_pem', p_key_pem)::text,
    v_secret_name,
    'Certificado y clave privada ARCA del emisor ' || p_emisor_id::text
  );

  UPDATE public.emisores
  SET certificado_ref = v_secret_id::text
  WHERE id = p_emisor_id;

  RETURN v_secret_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.adquirir_lock_wsaa(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guardar_turno_chat(uuid, uuid, text, text, jsonb, boolean, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.liberar_numero_comprobante(uuid, integer, integer, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.liberar_numero_comprobante_simple(uuid, integer, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.read_secret(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.registrar_mensaje_rate_limit(text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.siguiente_numero_comprobante(uuid, integer, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.store_certificado_vault(uuid, text, text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.adquirir_lock_wsaa(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.guardar_turno_chat(uuid, uuid, text, text, jsonb, boolean, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.liberar_numero_comprobante(uuid, integer, integer, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.liberar_numero_comprobante_simple(uuid, integer, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.read_secret(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.registrar_mensaje_rate_limit(text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.siguiente_numero_comprobante(uuid, integer, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.store_certificado_vault(uuid, text, text) TO service_role;

GRANT ALL ON TABLE public.emisores, public.conversaciones, public.mensajes,
  public.facturas_emitidas, public.numeracion_comprobantes,
  public.rate_limit_whatsapp, public.wsaa_tokens TO service_role;

COMMIT;
