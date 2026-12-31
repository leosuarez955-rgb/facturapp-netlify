# Diseño de persistencia de comprobantes importados de ARCA

Estado: propuesta técnica en revisión. No contiene una migración ejecutable ni habilita guardado.

## 1. Decisión de almacenamiento

No reutilizar `monotributo_ingresos` para comprobantes importados.

La tabla existente representa declaraciones manuales:
- `origen = 'manual'` es una restricción de base.
- `importe_computable > 0` no admite notas de crédito.
- No tiene identidad fiscal ni clave idempotente.
- La carga manual debe conservarse sin alterar su semántica ni su historial.

Los comprobantes importados se almacenarán en una entidad independiente y se combinarán con los movimientos manuales y los comprobantes emitidos por FacturApp en una única capa de lectura para el motor `calcularResumenMonotributo`. No se creará un segundo motor.

## 2. Fuentes que deben integrar el cálculo

La revisión de `cargarMonotributo` confirma que actualmente consulta solamente:
1. `monotributo_configuracion`;
2. `monotributo_ingresos` (manuales);
3. `monotributo_escalas`.

No consulta `facturas_emitidas` ni una tabla de comprobantes importados. Por eso existe una corrección funcional necesaria antes de persistir importaciones: una fila que coincide con una factura ya emitida en FacturApp no se debe insertar otra vez desde el XLSX, pero esa factura interna debe entrar al cálculo desde su propia fuente. Hoy no entra. La conciliación del XLSX no debe confundirse con la alimentación completa del motor.

La capa de movimientos deberá combinar:
- Ingresos manuales válidos.
- Facturas y notas de débito internas confirmadas (`estado = emitida`).
- Notas de crédito internas confirmadas, con signo negativo.
- Comprobantes ARCA importados y validados que no estén ya representados por un comprobante interno.
- Exclusión de estados pendientes, conflictos y duplicados.

Una coincidencia interna significa “no insertar una segunda copia”; no significa “ya está computada” hasta que la fuente interna esté efectivamente conectada al motor.

## 3. Modelo de datos propuesto

### 3.1 Lotes: `monotributo_importaciones`

Campos propuestos:
- `id uuid PK`.
- `emisor_id uuid NOT NULL`, FK a `emisores(id)`.
- `owner_user_id uuid NOT NULL`, propietario autenticado.
- `request_id uuid NOT NULL`, clave de idempotencia de la confirmación.
- `payload_sha256 text NOT NULL`, huella calculada por el servidor sobre el payload normalizado canónico, incluyendo el rango declarado (no confiar en un hash enviado por el navegador).
- `rango_desde date NOT NULL`, `rango_hasta date NOT NULL`.
- `filas_archivo integer NOT NULL`, `filas_validas integer NOT NULL`, `filas_pendientes integer NOT NULL`, `filas_duplicadas integer NOT NULL`, `filas_conflicto integer NOT NULL`.
- `estado text NOT NULL`: `completada` o `parcial`.
- `created_at timestamptz NOT NULL`.

Restricciones:
- `UNIQUE (emisor_id, request_id)`: un reintento HTTP no puede ejecutar dos veces la misma confirmación.
- `UNIQUE (emisor_id, payload_sha256)`: el mismo contenido normalizado y rango del mismo emisor no puede registrarse como un lote nuevo. Si se presenta el mismo conjunto de filas con otro rango declarado, será un payload distinto: las claves fiscales únicas evitarán duplicar comprobantes, pero la cobertura adicional seguirá dependiendo de la confirmación explícita del usuario sobre el rango seleccionado en ARCA.
- Rango válido y contadores no negativos; la suma de resultados no puede superar las filas del archivo.
- El hash se calcula en backend a partir de una serialización canónica que incluya rango declarado, emisor y filas normalizadas ordenadas por identidad. No se persiste el XLSX ni datos de receptores innecesarios.

### 3.2 Comprobantes: `monotributo_comprobantes_importados`

Campos propuestos:
- `id uuid PK`.
- `importacion_id uuid NOT NULL`, FK al lote.
- `emisor_id uuid NOT NULL`, FK a `emisores(id)`.
- `punto_venta integer NOT NULL`.
- `tipo_arca smallint NOT NULL CHECK (tipo_arca IN (11,12,13))`.
- `numero_comprobante integer NOT NULL`.
- `fecha_emision date NOT NULL`.
- `importe_original numeric(14,2) NOT NULL CHECK (importe_original > 0)`.
- `importe_computable numeric(14,2) NOT NULL CHECK (importe_computable <> 0)`.
- `created_at timestamptz NOT NULL`.

La identidad única será `(emisor_id, punto_venta, tipo_arca, numero_comprobante)`. El CUIT se deriva del emisor seleccionado, cuya relación con el usuario se verifica en backend; no se necesita duplicarlo en cada fila. El servidor debe comparar el CUIT de cabecera del XLSX con `emisores.cuit` antes de guardar.

El signo se deriva del tipo:
- ARCA 11 (Factura): positivo.
- ARCA 12 (Nota de Débito): positivo.
- ARCA 13 (Nota de Crédito): negativo, solo tras validar todas sus asociaciones.

La base no debe aceptar filas pendientes como movimientos computables. Las filas rechazadas o sin asociación no se guardan en esta tabla; quedan visibles en la vista previa y sus cantidades se reflejan en el lote.

### 3.3 Asociaciones: `monotributo_importacion_nc_asociaciones`

Una NC puede distribuirse entre varios comprobantes originales. La asociación se representa en filas separadas:
- `nota_credito_id uuid NOT NULL`, FK al comprobante importado de tipo 13.
- `comprobante_original_id uuid NOT NULL`, FK a un comprobante importado de tipo 11 o 12.
- `importe_aplicado numeric(14,2) NOT NULL CHECK (importe_aplicado > 0)`.
- PK/UNIQUE `(nota_credito_id, comprobante_original_id)`.

La operación de confirmación valida dentro de la misma transacción:
- Original y NC del mismo emisor.
- Fecha del original no posterior a la NC.
- Suma asignada a cada NC exactamente igual al importe original de esa NC.
- Total de NC asociadas a cada original no superior a su importe.
- Ninguna asociación duplicada.
- No computar una NC si el lote no tiene cobertura declarada completa para el período requerido.

Por ahora, si el original no está en los comprobantes importados disponibles, la NC queda pendiente. La posibilidad de asociar contra comprobantes internos o documentos de períodos anteriores requiere un contrato adicional y no debe resolverse con una referencia libre del navegador.

## 4. Idempotencia y concurrencia

La confirmación debe ejecutarse en una única transacción del lado servidor:
1. Validar token y obtener `auth.user.id`.
2. Verificar que `emisor_id` pertenece a ese usuario y que el CUIT de cabecera coincide.
3. Validar límites de filas/tamaño, fechas, tipos, importes, moneda e identidades; repetir en servidor las validaciones del navegador.
4. Canonicalizar payload y calcular SHA-256 en servidor.
5. Reclamar `request_id`; si ya existe con el mismo hash, devolver el resultado anterior. Si existe con otro hash, responder conflicto.
6. Bloquear la operación por emisor durante la conciliación/confirmación para evitar dos importaciones concurrentes que compitan por la misma identidad o acumulado de NC.
7. Consultar comprobantes internos confirmados y filas importadas existentes.
8. Insertar solo identidades nuevas. Si la identidad existe con mismo contenido, clasificar duplicado; si fecha o importe difieren, clasificar conflicto. Nunca hacer `ON CONFLICT DO UPDATE` sobre importes fiscales.
9. Validar las asociaciones NC y límites acumulados bajo el mismo bloqueo.
10. Insertar lote, movimientos y asociaciones en la misma transacción. Un error de integridad debe revertir todo el lote.

No se debe confiar en el resultado de la vista previa: entre la vista previa y la confirmación puede haberse emitido un comprobante en otra pestaña. El servidor debe volver a conciliar al confirmar.

## 5. Seguridad y permisos

- El navegador no tendrá permisos `INSERT/UPDATE/DELETE` sobre lotes, comprobantes importados ni asociaciones.
- La Edge Function valida sesión y propiedad del emisor, como la acción existente `listar_facturas`.
- La escritura se realiza con service role únicamente dentro del backend.
- RLS permite lectura solo al propietario del emisor (`emisores.owner_user_id = auth.uid()`).
- No se expondrán datos de receptores en las tablas nuevas; no son necesarios para el cálculo.
- No se agrega FK a `facturas_emitidas`: la tabla interna tiene una identidad/representación distinta y un índice único parcial que incluye `tipo_operacion`, letra y estados confirmados. La conciliación se hace mediante el adaptador que mapea a código ARCA 11/12/13.

## 6. Riesgo pendiente: duplicación con cargas manuales

Las cargas manuales no tienen clave fiscal ni vínculo con comprobantes. Si una persona ya registró manualmente $100.000 y después importa una factura que representa esos mismos ingresos, sumar ambas fuentes duplicaría el importe.

No es seguro resolverlo comparando solo fecha e importe: puede haber varias operaciones legítimas por el mismo valor. Se propone una tabla puente `monotributo_ingresos_comprobantes_vinculos` con `ingreso_manual_id`, `cuit_emisor`, `punto_venta`, `tipo_arca`, `numero_comprobante`, `importe_reemplazado`, `created_by` y `created_at`. La clave fiscal permite vincular tanto comprobantes internos de FacturApp como comprobantes externos importados, sin duplicar referencias a una tabla de origen específica. Cada vínculo requiere confirmación explícita del usuario. Se permitirá asociar una carga manual con varios comprobantes y un comprobante con varias cargas manuales, siempre que la suma asignada a cada carga manual no supere su importe y la suma asignada a cada clave fiscal no supere el importe positivo del comprobante.

Regla de cálculo: el comprobante importado se computa por su importe completo; a cada carga manual se le resta únicamente la suma de importes que el usuario confirmó como ya representados por comprobantes. Ejemplo: carga manual $100.000, factura importada $80.000 y vínculo por $80.000 => movimiento manual residual $20.000 + factura $80.000 = $100.000, sin duplicación. Si la factura fuera $120.000 y el vínculo $100.000 => manual residual $0 + factura $120.000 = $120.000.

Solo se podrán vincular facturas/ND positivas; no se compensan NC contra cargas manuales. Las asignaciones serán append-only y se validarán en una transacción con bloqueo por emisor para impedir que dos confirmaciones concurrentes excedan los límites. No se habilitará el cálculo consolidado hasta implementar esta revisión y mostrar claramente el importe manual residual.

## 7. Requisitos previos a la migración y habilitación

1. Conectar comprobantes internos confirmados al motor y probar Factura/ND/NC, con estado pendiente excluido.
2. Definir y probar conciliación de manuales con comprobantes importados para evitar doble cómputo.
3. Implementar el contrato backend transaccional e idempotente; no aceptar escrituras directas desde el navegador.
4. Añadir pruebas SQL de RLS, unicidad, replay de request_id, conflictos de contenido, concurrencia y rollback.
5. Ejecutar `npm test`, `npm run build` y pruebas SQL en entorno local/disposable.
6. Obtener ejemplos reales de ND y NC exportadas por ARCA para confirmar tipo, signo, importes y relaciones. La muestra XLSX existente contiene solo Facturas C.
7. Preparar migración aditiva y reversible en rama; no alterar la migración manual histórica ni aplicar SQL remoto sin autorización.

## 8. Límites vigentes

No se creó ni aplicó una migración de importación. No se modificó Supabase remoto, no se desplegó backend ni frontend, no se habilitó persistencia y no se activó emisión ARCA. Este documento define un diseño para revisar; no autoriza ejecución en producción.

## 9. Lectura del historial interno durante la vista previa

La acción `listar_facturas` usa ahora paginación por cursor (`numero_comprobante`, `id`) en bloques de 500, hasta 5.000 filas, en lugar de paginación por offset. Esto evita que la inserción de un comprobante más reciente desplace los índices de páginas ya leídas. Las filas sin número se omiten porque no tienen identidad fiscal conciliable; el motor no debe tratarlas como comprobantes emitidos confirmados.

El cursor mejora la estabilidad, pero la lectura sigue siendo una serie de consultas HTTP y no una única instantánea MVCC de PostgreSQL. Por eso la vista previa sigue siendo orientativa. La confirmación de importación deberá volver a consultar y validar las identidades dentro de la misma transacción que registra el lote.

## 10. Primera implementación pura de conciliación manual

Se agregó `monotributoManualReconciliation.ts` como validador sin I/O. Recibe cargas manuales, comprobantes positivos confirmados y vínculos explícitos de importes. Calcula el residual por carga manual en centavos y rechaza:
- Identidades manuales o fiscales duplicadas.
- Importes inválidos, negativos, cero o con más de dos decimales.
- Comprobantes pendientes/no confirmados.
- Vínculos a registros inexistentes o pares repetidos.
- Asignaciones que superan el total de la carga manual o del comprobante fiscal.

El resultado no modifica las fuentes ni persiste vínculos. El cálculo consolidado solo podrá consumir estos residuales cuando los vínculos se lean desde el backend y se validen nuevamente dentro de una transacción. La prueba unitaria cubre residual parcial, distribución entre comprobantes, exceso en ambos lados, pendientes, duplicados y precisión decimal.
