# Pruebas de importación de Mis Comprobantes (datos ficticios)

Estado: normalización, lector XLSX local, conciliación, validación pura de notas de crédito y vista previa integrada implementados en rama. No hay persistencia de importaciones.

## Alcance

- Probar el contrato de normalización para comprobantes emitidos.
- Alimentar el motor existente de Mi Monotributo; no crear un segundo cálculo.
- No llamar a ARCA, no emitir comprobantes y no usar datos fiscales reales.
- El CSV incluido es una representación de prueba de las columnas conocidas del XLSX, no una copia exacta del formato descargado de ARCA. El lector XLSX se contrastó con una muestra real; la muestra no incluye ND ni NC y no valida sus formatos específicos.

## Fixture

`fixtures/mis-comprobantes-sintetico.csv` contiene:
- Una Factura C (tipo 11) por $100.000.
- Una Nota de Débito C (tipo 12) por $20.000.
- Una Nota de Crédito C (tipo 13) por $15.000.
- Una repetición idéntica de la primera factura.
- Una repetición de la misma identidad con importe distinto.
- Un rango con Número Desde distinto de Número Hasta.
- Un comprobante en USD.

El CUIT de cabecera es ficticio y no identifica a un contribuyente.

## Resultado esperado por fila

| Caso | Resultado esperado |
|---|---|
| Factura C $100.000 | Válida; impacto +100.000 |
| Nota de Débito C $20.000 | Válida; impacto +20.000 |
| Nota de Crédito C $15.000 | Pendiente de asociación y control; impacto todavía no computable |
| Factura idéntica repetida | Duplicado; no sumar nuevamente |
| Misma clave con importe $110.000 | Conflicto; no sobrescribir ni sumar |
| Número Desde/Hasta diferentes | Pendiente de revisión; no sumar automáticamente |
| Moneda USD | Pendiente de revisión; excluida del cálculo inicial |

## Casos adicionales obligatorios

1. CUIT de cabecera distinto del emisor seleccionado: rechazar el archivo completo.
2. Campo obligatorio ausente o inválido: registrar error por fila; no inferir valores.
3. Fecha inválida o futura: rechazar la fila.
4. Importe vacío, no numérico o con precisión inesperada: revisión; no redondear silenciosamente.
5. Reimportación del mismo archivo: resultado idempotente, sin duplicar importes.
6. Factura previamente registrada como emitida por FacturApp: reconocer misma identidad y no duplicar.
7. Nota de crédito vinculada: validar referencia a factura original y que las NC acumuladas no superen el importe original.
8. Dos emisores distintos con mismo PV/tipo/número: mantener aislamiento por CUIT emisor.
9. Comprobante de un período anterior a la cobertura disponible: informar cobertura parcial.
10. Nota de crédito con importe ya negativo en origen: normalizar una sola vez; nunca invertir el signo dos veces.

## Reglas de identidad y normalización

Clave candidata: CUIT emisor + punto de venta + tipo de comprobante + número. Para rangos, no aceptar automáticamente hasta definir el tratamiento de comprobantes agrupados.

El importe original debe conservarse separado del importe computable normalizado. El signo computable se determina por tipo: factura y nota de débito suman; nota de crédito resta solo después de validar sus asociaciones y el importe acumulado. El importe original se conserva por separado.

Conservar origen, fecha de importación, huella del archivo y estado de revisión. No sobrescribir conflictos. La deduplicación debe operar por identidad, y la comparación de contenido debe detectar diferencias.

## Integración con Mi Monotributo

La capa de importación entrega movimientos normalizados al motor actual. No modifica directamente los acumulados ni crea un cálculo alternativo. El motor debe poder distinguir:
- importe computable;
- fecha de imputación inicial;
- origen (FacturApp/importación/declaración manual);
- estado (válido/revisión/conflicto).

La fecha de emisión será la imputación inicial para el acumulado informativo. Los servicios, anticipos y servicios continuos pueden requerir revisión del período real de prestación. No presentar un resultado incompleto como total fiscal definitivo.

## Criterios de aceptación

- Sin asociación validada, la NC queda excluida: el neto provisional computable de la fixture es $120.000 (100.000 + 20.000). Tras asociar y validar la NC, sería $105.000.
- La repetición idéntica no cambia el neto.
- El conflicto de importe no cambia el neto.
- Los casos de moneda extranjera y rango quedan fuera del neto automático.
- La segunda ejecución de importación no altera el resultado.
- El motor actual es la única fuente de cálculo.
- No hay llamadas de red, secretos, CUIT reales, cambios remotos ni activación de emisión ARCA.

## Auditoría de compatibilidad con el código existente

Revisión estática de la rama `feat/mi-monotributo-manual`:

- `MonotributoIngreso.origen` actualmente solo admite `"manual"`.
- La migración `20261229153000_monotributo_manual_income.sql` limita `importe_computable` a valores mayores que cero y `origen` a `manual`.
- `calcularResumenMonotributo` descarta importes menores o iguales a cero. Por lo tanto, hoy no puede computar notas de crédito.
- La consulta de `cargarMonotributo` obtiene solo los ingresos de la tabla manual; no consulta comprobantes importados ni historial FacturApp.
- No hay aún un contrato de persistencia para la identidad fiscal CUIT + PV + tipo + número.

Conclusión: no es correcto conectar directamente el CSV al motor actual. Antes hay que ampliar el modelo de movimientos y el origen permitido, preservando la compatibilidad de los registros manuales. La modificación de la migración ya existente no debe hacerse suponiendo que nunca fue aplicada; primero se deberá definir una migración nueva, aditiva y reversible para entornos donde la anterior ya exista.

### Cambios necesarios antes de integrar

1. Introducir un tipo de movimiento normalizado con importe firmado, tipo/origen y clave fiscal de identidad.
2. Mantener el registro manual actual compatible y positivo.
3. Cambiar el cálculo para sumar importes firmados válidos, sin filtrar notas de crédito por ser negativas.
4. Definir si el almacenamiento unificado será una tabla nueva de movimientos importados o una vista/consulta de movimientos; no reutilizar `monotributo_ingresos` sin revisar sus constraints y semántica.
5. Resolver la deduplicación entre importación y comprobantes FacturApp mediante identidad fiscal y vínculo con el registro interno.
6. Incorporar cobertura temporal y estado de revisión; los registros pendientes/conflictivos no entran al acumulado.

En la auditoría inicial no se modificaron el motor, la migración ni el backend. La adaptación posterior del motor se documenta en la sección siguiente.


## Primera adaptación del motor (rama de pruebas)

Se agregó en `monotributoCalculations.ts` el tipo `MonotributoMovimientoCalculo` para que el cálculo acepte importes firmados y estados de validación sin cambiar el contrato actual de `MonotributoIngreso`.

Comportamiento incorporado:
- Los movimientos válidos positivos suman.
- Los movimientos válidos negativos restan (caso de nota de crédito).
- Los movimientos `pendiente_revision` y `conflicto` quedan fuera del cálculo.
- Los ingresos manuales existentes, que no tienen campo `estado`, conservan el tratamiento válido y positivo.
- El porcentaje mostrado se limita al intervalo 0–100.

Se agregaron pruebas unitarias para neto de factura + nota de débito - nota de crédito, exclusión de pendientes/conflictos y compatibilidad con ingresos manuales.

**Limitación actual:** esto prepara el motor, pero todavía no conecta una fuente de datos importados ni cambia la persistencia. Las pruebas fueron agregadas al repositorio, pero no se ejecutaron en un entorno de build en esta sesión; deben correr `npm test` y `npm run build` antes de considerar validado el cambio.


## Auditoría de persistencia y diseño previo a migración

Revisión estática de la rama de pruebas:

- La tabla emisores se relaciona con auth.users mediante owner_user_id; el backend valida el emisor contra el usuario autenticado antes de consultar facturas_emitidas.
- La acción listar_facturas consulta facturas_emitidas por emisor_id y expone tipo de operación, tipo de comprobante, punto de venta, número, fecha e importe, entre otros campos.
- La migración de Mi Monotributo referencia emisores(id) y mantiene monotributo_ingresos separado de comprobantes fiscales.
- Las migraciones versionadas disponibles en el repositorio no contienen el DDL original de facturas_emitidas. Por lo tanto, todavía no están verificados sus constraints, índices únicos, tipos exactos, políticas ni la relación de tipo_comprobante con los códigos numéricos ARCA.

### Decisión de diseño

No crear todavía la migración de importación. Primero hay que obtener el DDL real de facturas_emitidas y comprobar si la tabla contiene solo comprobantes efectivamente autorizados o también borradores/estados fallidos. La acción de listado por sí sola no permite establecerlo.

El diseño objetivo queda separado en dos capas:

1. **Lote de importación:** emisor, usuario propietario, CUIT declarado en el archivo, huella SHA-256 del archivo, fecha de carga, cobertura temporal, cantidades procesadas y estado del lote.
2. **Comprobantes importados normalizados:** emisor, CUIT emisor, PV, código numérico ARCA, número, fecha, moneda, importe original, importe firmado, referencia al comprobante asociado cuando exista, lote de origen y estado de validación.

La identidad fiscal debe ser única por emisor/CUIT + PV + tipo numérico + número. La huella del archivo evita reprocesar el mismo lote, pero no sustituye la deduplicación por comprobante: dos archivos distintos pueden contener el mismo comprobante.

### Reglas de seguridad y conciliación

- Las filas importadas no deben poder insertarse libremente desde el cliente autenticado: el servidor debe validar CUIT, emisor, columnas, tipos, importes, identidad y asociación de NC antes de persistirlas.
- RLS debe aislar por owner_user_id y verificar que el emisor pertenezca a esa cuenta. El endpoint debe repetir la validación, como hace listar_facturas.
- No conceder permisos de escritura directa a authenticated sobre comprobantes importados si la validación se realiza mediante Edge Function.
- No sobrescribir comprobantes FacturApp ni importar duplicados. Si coinciden identidad y contenido, marcar coincidencia; si difiere algún dato fiscal relevante, abrir conflicto y excluir del cálculo hasta revisión.
- No asumir todavía una FK directa hacia facturas_emitidas: primero hay que conocer su DDL y su semántica de estados.
- La vista de movimientos para el motor deberá combinar ingresos manuales y comprobantes fiscales válidos sin duplicarlos. La persistencia manual actual permanece intacta.
- Las notas de crédito deben conservar el importe de origen y su signo normalizado por separado. Antes de computarlas, validar comprobante original y que el acumulado de NC no supere el importe computable de la factura asociada.

**Bloqueo técnico pendiente:** recuperar el DDL efectivo de emisores y facturas_emitidas desde una fuente autorizada o una migración histórica completa. Hasta entonces no se define una migración SQL ni se modifica backend. Esta decisión evita introducir claves únicas o relaciones incompatibles con el esquema real.


### Hallazgos adicionales del backend (revisión de código)

- La acción `listar_facturas` verifica que `emisores.id` pertenezca al `auth.user.id` y luego filtra `facturas_emitidas` por `emisor_id`. El listado incluye estado, fecha, PV, número, letra y tipo de operación.
- La función `emitir-factura` inserta una fila en `facturas_emitidas` después de recibir confirmación positiva de ARCA; en ese camino guarda `estado = emitida`, CAE, fecha, importes y datos del comprobante asociado. Si falla el insert posterior a la autorización, la respuesta todavía puede devolver el comprobante autorizado sin una fila guardada; esto exige que la conciliación no dependa exclusivamente de la existencia de una fila interna.
- El verificador diferido consulta filas `pendiente_verificacion` y las actualiza a `emitida` cuando ARCA confirma el comprobante. Por lo tanto, para la conciliación hay que considerar tanto filas emitidas como la recuperación de estados pendientes; no asumir que todo registro en tabla representa un comprobante confirmado.
- El backend traduce tipo de operación + letra a códigos ARCA: Factura C 11, Nota de Débito C 12 y Nota de Crédito C 13. Para A/B usa otros códigos. La identidad fiscal debe usar el código numérico ARCA normalizado, no solo la letra.

### Resultado de la búsqueda de DDL

Se enumeraron todas las migraciones SQL versionadas presentes en la rama. Ninguna crea `emisores` ni `facturas_emitidas`; el repositorio contiene migraciones de idempotencia, agenda y Mi Monotributo, pero no el esquema inicial de facturación. La búsqueda de código tampoco recuperó una definición SQL de esas tablas. Por eso los nombres de columnas usados por las funciones son evidencia del contrato de aplicación, pero no sustituyen el DDL: siguen sin verificarse tipos, defaults, constraints, índices únicos, triggers, grants y policies reales.

**Decisión mantenida:** no generar todavía una migración de persistencia importada ni una FK hacia `facturas_emitidas`. El diseño y los hallazgos quedan documentados; el siguiente insumo necesario es el esquema SQL original o un volcado autorizado de estructura (sin datos), no credenciales ni acceso a producción.

### Recuperación del esquema y migraciones históricas (30/12/2026)

Se encontró evidencia adicional en el repositorio privado `leosuarez955-rgb/facturapp-api`, en ramas de recuperación. Esto corrige el diagnóstico anterior: sí existe un snapshot SQL y también se recuperaron los cuerpos de las migraciones históricas.

Fuentes revisadas:

- Snapshot `supabase/snapshots/20261217_public_schema.sql`, rama `recovery/supabase-baseline-rebuild`: fotografía del esquema público observada el 17/12/2026, sin filas de negocio ni credenciales.
- Migración inicial `20260810225450_schema_facturacion_arca.sql`, carpeta `supabase/recovered_history`, rama `recovery/migrations-from-schema-history`.
- Registro y manifest de integridad de 28 migraciones: `supabase/recovered_history/README.md` y `manifest.md`. El README indica que los 26 cuerpos históricos fueron recuperados desde `supabase_migrations.schema_migrations.statements[1]`; las 2 migraciones posteriores están versionadas en `supabase/migrations`. El manifest documenta longitud y MD5 de cada cuerpo. Estos archivos son evidencia histórica recuperada, no una secuencia para ejecutar automáticamente.

#### DDL recuperado relevante

La migración inicial define:

- `emisores`: `id uuid PK`, `cuit varchar(11) NOT NULL UNIQUE`, `razon_social text NOT NULL`, `punto_venta integer NOT NULL`, `condicion_iva text NOT NULL`, `certificado_ref text`, `activo boolean DEFAULT true`, `created_at timestamptz DEFAULT now()`.
- `facturas_emitidas`: `id uuid PK`, `emisor_id uuid NOT NULL REFERENCES emisores(id)`, `conversacion_id uuid`, `tipo_comprobante char(1) NOT NULL`, `punto_venta integer NOT NULL`, `numero_comprobante integer`, CAE/vencimiento, datos del receptor, concepto, importes `numeric(12,2)`, `estado text DEFAULT 'pendiente'`, `fecha_emision date`, `created_at timestamptz DEFAULT now()`.

El snapshot del 17/12 agrega o refleja evolución posterior:

- `emisores.owner_user_id uuid` nullable, FK a `auth.users(id)` con `ON DELETE RESTRICT`; `phone_number_id text` con unicidad; `telefono_alertas text`.
- `facturas_emitidas.tipo_operacion text NOT NULL DEFAULT 'factura'`, con CHECK limitado a `factura`, `nota_debito`, `nota_credito`; columnas de comprobante asociado e intentos/fecha de verificación.
- Índice único parcial `emisores_owner_user_id_uidx` sobre `owner_user_id` cuando no es NULL. En ese snapshot, por tanto, la base impedía más de un emisor por usuario.
- Índice único parcial `uq_comprobante_emitida` por `emisor_id, punto_venta, tipo_operacion, tipo_comprobante, numero_comprobante` para estados `emitida` y `pendiente_verificacion`.
- RLS habilitado en tablas principales y políticas de lectura por propietario para emisores, facturas, conversaciones y mensajes.

#### Cambio posterior que afecta al modelo multiemisor

En la rama `feat/account-scoped-client-agenda` del backend se encontró la migración `20261223150000_allow_multiple_issuers_per_account.sql`. Esta elimina `emisores_owner_user_id_uidx` y lo reemplaza por un índice no único. Esto resuelve la contradicción entre el snapshot del 17/12 (un emisor por cuenta) y el requisito posterior de varios emisores por cuenta.

Importante: encontrar la migración en una rama no demuestra que haya sido aplicada en el proyecto Supabase compartido. No se consultó ni modificó la base remota. Antes de asumir que el modelo multiemisor está vigente, hay que confirmar el estado de esa migración en el ledger autorizado o mediante un esquema exportado.

#### Impacto para la importación de Mis Comprobantes

1. La relación correcta de propiedad es comprobante → `emisor_id` → `emisores.owner_user_id`; no debe guardarse la importación solo por usuario.
2. La identidad fiscal debe incluir CUIT emisor, PV, código numérico ARCA y número. La unicidad interna de FacturApp incluye además `tipo_operacion`, por lo que la conciliación debe mapear cuidadosamente el código ARCA con la operación.
3. `facturas_emitidas` admite estados `pendiente` y `pendiente_verificacion`, además de `emitida`. Solo los comprobantes efectivamente confirmados deben entrar al cálculo; el snapshot no prueba que toda fila sea un comprobante autorizado.
4. El índice parcial de comprobantes emitidos permite identificar la unicidad interna por emisor y operación, pero no reemplaza una identidad fiscal completa con CUIT y código numérico ARCA.
5. No se debe agregar una FK desde la tabla importada hacia `facturas_emitidas` sin resolver primero la diferencia entre identidad fiscal externa y filas internas, incluyendo el caso de autorización ARCA sin inserción exitosa en FacturApp.

#### Estado del bloqueo

El DDL de base de `emisores` y `facturas_emitidas` ya no es desconocido: hay migración inicial y snapshot verificable. Lo que sigue sin estar demostrado es el estado exacto del esquema compartido después del 17/12, en particular si se aplicó la migración que permite varios emisores por cuenta y cualquier cambio posterior de índices, constraints, triggers, grants o policies.

La decisión sigue siendo no crear ni aplicar migraciones de importación todavía. El próximo paso técnico es comparar la rama backend que contiene las migraciones posteriores con el historial confirmado del entorno de staging, sin consultar ni alterar producción y sin ejecutar SQL histórico.



### Comparación ampliada de ramas y registro de migraciones (30/12/2026)

Se revisó el árbol completo de la rama backend `feat/account-scoped-client-agenda` (commit `d0ad1e933ef880a388313f462b6da7a1e8d5847d`) y se contrastó con `fix/multiple-issuers-per-account` y `audit/production-schema-compatibility`.

#### Secuencia de agenda y propiedad

1. `20261218211726_agenda_clientes.sql` crea `public.clientes` con `emisor_id NOT NULL`, FK a `emisores`, unicidad parcial por `(emisor_id, cuit)`, políticas RLS que verifican propiedad a través de `emisores.owner_user_id`, y permisos CRUD para `authenticated`.
2. `20261223150000_allow_multiple_issuers_per_account.sql` elimina el índice único parcial por `emisores.owner_user_id` y lo reemplaza por un índice no único. El CUIT del emisor sigue siendo globalmente único en el snapshot del 17/12.
3. `20261223184359_account_scoped_client_agenda.sql` agrega `clientes.owner_user_id`, hace backfill desde `emisores.owner_user_id`, aborta ante clientes huérfanos o CUIT duplicados por cuenta, comprueba referencias textuales en rutinas públicas, elimina `clientes.emisor_id`, crea unicidad parcial por `(owner_user_id, cuit)` y sustituye las policies por RLS directamente por usuario. También revoca los privilegios de tabla y vuelve a conceder CRUD a `authenticated`.

La tercera migración es un cambio de modelo, no una simple ampliación: cualquier código o consulta que todavía filtre clientes por `emisor_id` queda incompatible después de aplicarla. La agenda pasa a ser común a los emisores de una cuenta y aislada entre cuentas, tal como requiere el producto.

#### Cambios posteriores visibles en la rama backend

- `20261227201136_harden_security_definer_search_paths.sql` ajusta ocho funciones `SECURITY DEFINER` para usar `search_path = pg_catalog, pg_temp`. Es una migración posterior presente en la rama del 28/12.
- El snapshot público disponible sigue siendo el del 17/12. No se encontró en estas ramas un snapshot posterior que permita afirmar que el esquema vivo ya contiene los cambios del 23/12 o del 27/12.
- La rama `audit/production-schema-compatibility` contiene auditoría y propuestas de hardening, pero no un snapshot posterior que resuelva esta incertidumbre.

#### Qué prueba y qué no prueba el registro remoto recuperado

El documento `docs/migrations-registry-2026-12-21.md` indica que, en la consulta de solo lectura del 21/12, el ledger remoto tenía 28 versiones hasta `20261218211726`. También identifica como no registradas en esa fecha varias propuestas del 21 al 23/12.

Ese registro es anterior a las migraciones `20261223150000`, `20261223184359` y `20261227201136`. Por tanto:
- prueba el estado del ledger consultado el 21/12, no el estado actual al 30/12;
- no permite concluir si las migraciones del 23/12 o 27/12 se aplicaron posteriormente;
- la presencia de esos archivos en una rama Git tampoco demuestra su aplicación en Supabase;
- no se obtuvo una consulta nueva al ledger ni al catálogo remoto en esta revisión.

#### Consecuencias para la futura importación

- La futura persistencia debe usar `emisor_id` como partición fiscal y derivar el propietario desde `emisores.owner_user_id`; no debe asumir que agenda y comprobantes tienen el mismo nivel de agrupación.
- No debe depender de `clientes.emisor_id`: en el modelo objetivo, la agenda es de cuenta.
- Antes de escribir SQL para importaciones, habrá que confirmar si staging tiene las migraciones 23/12 y 27/12, en particular la eliminación de `clientes.emisor_id` y el índice no único de emisores.
- La migración de importación debe ser aditiva y compatible con el esquema confirmado; no debe reescribir migraciones históricas ni tocar las tablas de emisión.
- No se encontró todavía ninguna tabla o migración de persistencia de comprobantes importados en las ramas revisadas.

**Conclusión operativa:** se cerró la comparación estática de las ramas disponibles, pero no el estado vivo de staging. No crear migración de importación ni asumir que la agenda ya está migrada. Para cerrar ese punto hace falta una lectura autorizada y de solo lectura del ledger/catálogo de staging, o un export de esquema reciente sin datos. No se accedió a Supabase remoto ni se ejecutó SQL.


### Ajuste del período informativo de Mi Monotributo (30/12/2026)

En la revisión del panel se detectó que el acumulado móvil empezaba en el mismo día del año anterior, mientras que el detalle mostraba únicamente 12 meses calendario. En los días finales del mes, esto podía dejar movimientos de un mes parcial dentro del acumulado pero fuera del desglose mensual.

Se alineó el criterio informativo a **12 meses calendario: mes actual hasta hoy y los 11 meses anteriores completos**. El período del acumulado y las 12 filas del detalle ahora comparten exactamente las mismas fechas límite por mes. Se agregó una prueba para verificar que un ingreso del último día del año anterior quede fuera del período cuando el panel ya muestra enero-diciembre del año actual.

Este criterio del panel no reemplaza el cálculo legal de recategorización: el corte semestral de ARCA debe mantenerse como una regla diferenciada y evaluarse en su fecha correspondiente.

Archivos modificados:
- `src/features/monotributo/monotributoCalculations.ts`
- `src/features/monotributo/monotributoCalculations.test.ts`

La prueba nueva fue agregada, pero todavía no se ejecutaron `npm test` ni `npm run build`. No se tocó persistencia, backend, SQL ni Supabase remoto.


### Normalización pura de filas (30/12/2026)

Se agregó una primera capa independiente del lector XLSX en `misComprobantesNormalization.ts`. Recibe una fila ya extraída y normaliza:

- Identidad: CUIT emisor + punto de venta + código numérico ARCA + número.
- Fecha `dd/mm/aaaa`, validando calendario y rechazando fechas futuras.
- Tipos admitidos inicialmente: 11 (Factura C), 12 (Nota de Débito C), 13 (Nota de Crédito C).
- Solo pesos (`$`) y comprobante de un único número.
- Facturas y ND con importe de origen positivo. Las NC conservan el importe original y quedan pendientes hasta asociarlas y validar el límite acumulado.
- Las filas incompletas o dudosas quedan `pendiente_revision`, sin importe computable. Las NC también quedan pendientes hasta validar su asociación.

Se conserva el importe original. El importe firmado de una NC se genera únicamente después de validar sus asociaciones y límites; la identidad se construye solo cuando sus componentes están completos y son válidos.

Se agregaron pruebas para Factura/ND/NC, NC con ambos signos de origen, rangos, moneda extranjera, importe negativo en factura, fechas imposibles/futuras e identidad fiscal.

**Límites actuales:** el lector XLSX y la conciliación en memoria ya están implementados. La validación de NC existe como función pura, pero todavía no se conecta a una pantalla de vista previa ni a persistencia. La muestra real disponible solo contiene Facturas C; ND y NC necesitan muestras reales para confirmar su formato. Las pruebas requieren ejecución local.


También se añadió una validación de precisión: importes con más de dos decimales quedan pendientes de revisión, sin redondeo silencioso. Se cubrió con una prueba unitaria adicional.


### Deduplicación y conciliación en memoria (30/12/2026)

Se agregó una capa pura, sin red ni persistencia, en `misComprobantesReconciliation.ts`:

- `nuevo`: identidad fiscal válida sin coincidencia interna ni repetición previa.
- `duplicado_en_archivo`: misma identidad y mismos datos relevantes ya vistos en el archivo; no sumar otra vez.
- `coincide_facturapp`: misma identidad, fecha, tipo e importe que un registro interno `emitida`; no duplicar el ingreso.
- `pendiente_facturapp`: coincide con un registro interno `pendiente_verificacion`; no se presume autorización fiscal confirmada.
- `conflicto`: identidad repetida con datos distintos, múltiples registros internos con la misma identidad o diferencia con FacturApp. Las filas inválidas sin conflicto de identidad se clasifican como `pendiente_revision`.

La comparación de contenido usa fecha, código numérico ARCA e importe computable firmado. No se compara el receptor porque puede venir vacío en el XLSX y no forma parte de la identidad fiscal definida. El CUIT/PV/tipo/número se compara mediante la clave fiscal normalizada.

La función no modifica los movimientos ni determina por sí sola el acumulado: entrega una clasificación para que una futura capa de integración decida qué movimientos válidos alimentar al motor. Un registro interno pendiente no se trata como comprobante confirmado. La asociación de NC tiene ahora un validador puro separado, pero aún no hay consulta conectada a FacturApp ni persistencia.

Se agregaron pruebas para repetición idéntica, conflicto dentro del archivo, coincidencia interna emitida, registro pendiente, diferencias de importe y filas inválidas. **Las pruebas siguen sin ejecutarse** para evitar consumo de Actions; el cambio tiene revisión estática únicamente.


### Inspección de una muestra XLSX real (30/12/2026)

Se inspeccionó el archivo XLSX aportado por el usuario, sin modificarlo ni subirlo al repositorio.

Estructura observada:
- Una hoja: `Sheet1`.
- Fila 1: título `Mis Comprobantes Emitidos - CUIT [11 dígitos]`; permite extraer el CUIT declarado del archivo.
- Fila 2: 28 encabezados.
- Filas de comprobantes desde la fila 3.
- Encabezados relevantes exactos: `Fecha`, `Tipo`, `Punto de Venta`, `Número Desde`, `Número Hasta`, `Moneda`, `Imp. Total`.
- También existen columnas de autorización, receptor, tipo de cambio, netos por alícuota, otros tributos y total IVA.

Contenido de esta muestra:
- 3 filas de datos.
- Las 3 son `11 - Factura C`.
- Moneda `$` en las 3.
- Importes positivos, sin más de dos decimales.
- Número Desde = Número Hasta en las 3.
- Fechas entre 17/11/2026 y 23/11/2026.
- No contiene notas de débito ni notas de crédito.

Conclusiones:
1. Se confirma la estructura de 28 columnas y la ubicación de encabezados asumida para este archivo.
2. Se confirma que el importe a normalizar está en `Imp. Total`, no en `Neto Gravado Total` ni en `Total IVA`.
3. El CUIT de cabecera puede extraerse del título, pero el importador deberá compararlo con el CUIT del emisor seleccionado y rechazar el archivo completo ante discrepancia.
4. Esta muestra no permite validar cómo ARCA exporta ND y NC ni el signo de las NC. Esas reglas permanecen pendientes de otra muestra.
5. El proyecto no tiene actualmente una dependencia de lectura XLSX en `package.json`. La implementación del lector requiere decidir e incorporar una librería compatible; no se añadió una dependencia sin evaluar su impacto.

La muestra contiene solo tres comprobantes y no representa cobertura anual. No debe usarse para concluir que el historial importado está completo.


### Muestra XLSX real inspeccionada (30/12/2026)

Se inspeccionó una muestra XLSX real aportada para esta tarea. El archivo no se copió al repositorio ni se incluyeron datos identificatorios del emisor.

**Estructura confirmada:**
- Hoja: `Sheet1`.
- Fila 1: título `Mis Comprobantes Emitidos - CUIT [11 dígitos]`.
- Fila 2: 28 encabezados.
- Datos desde la fila 3.
- Encabezados relevantes: `Fecha`, `Tipo`, `Punto de Venta`, `Número Desde`, `Número Hasta`, `Moneda`, `Imp. Total`.
- El resto de las columnas incluye autorización, datos del receptor, tipo de cambio, importes netos por alícuota, tributos y total IVA.

**Contenido observado en la muestra:**
- 3 comprobantes, todos tipo `11 - Factura C`.
- Moneda `$` en los tres.
- Número Desde igual a Número Hasta en los tres.
- Importes positivos y con hasta dos decimales.
- Fechas entre 17/11/2026 y 23/11/2026.
- No hay notas de débito ni notas de crédito.

**Decisiones que sí quedan respaldadas:**
1. El parser debe localizar los encabezados por su texto, no depender únicamente de posiciones fijas.
2. Para estas Facturas C, el importe a normalizar es `Imp. Total`; no usar `Neto Gravado Total` ni `Total IVA`.
3. El CUIT se puede extraer del título y debe compararse con el CUIT del emisor seleccionado. Si no coincide, rechazar el archivo completo.
4. Los datos de receptor no son necesarios para la identidad fiscal de la fila y pueden estar vacíos.
5. La muestra no valida los formatos ni signos de ND/NC; no ampliar la regla a esos tipos hasta contar con ejemplos reales.

**Cobertura:** tres comprobantes de noviembre de 2026 no demuestran cobertura de los últimos 12 meses. El importador deberá informar fechas mínima y máxima y advertir cuando el archivo no cubra el período requerido.

**Dependencias:** la inspección de `package.json` en esta rama no encontró una biblioteca XLSX declarada. Tampoco se encontró `package-lock.json`, `pnpm-lock.yaml` ni `yarn.lock` en la raíz. No se agregó ninguna dependencia ni se ejecutaron instalaciones. Antes de implementar el lector hay que revisar el gestor de paquetes y el tamaño/licencia/mantenimiento de la opción elegida.


### Lector XLSX local incorporado en rama de pruebas (30/12/2026)

Se añadió `misComprobantesXlsx.ts`, separado de la normalización y conciliación. Lee el XLSX en el navegador, sin enviar el archivo a un servicio externo ni persistir datos.

Implementación:
- Dependencia `fflate@0.8.4`, fijada a versión exacta para abrir el contenedor ZIP del XLSX. Es una biblioteca de compresión/decompresión JavaScript, MIT y sin dependencias de ejecución declaradas.
- Localiza la primera hoja mediante `workbook.xml` y sus relaciones, en vez de asumir siempre `sheet1.xml`.
- Lee cadenas inline y la tabla opcional de cadenas compartidas.
- Encuentra las siete columnas obligatorias por nombre.
- Extrae el CUIT del título y lo compara con el emisor seleccionado antes de devolver movimientos.
- Convierte los códigos de tipo desde etiquetas como `11 - Factura C` y delega la validación fiscal de cada fila al normalizador existente.
- Devuelve cantidad de filas y fechas mínima/máxima para que la interfaz pueda advertir cobertura parcial.
- Rechaza archivos mayores a 15 MB, libros inválidos, encabezados ausentes y CUIT distinto.

Pruebas añadidas en `misComprobantesXlsx.test.ts`:
- Libro XLSX sintético con 28 encabezados, dos Facturas C y celdas inline/números.
- Lectura de fechas e importes y cálculo de cobertura.
- Rechazo por CUIT distinto.
- Rechazo de contenido que no sea XLSX.

**Limitaciones no resueltas:**
- La prueba usa un XLSX sintético construido con el mismo esquema, no incorpora el archivo fiscal real al repositorio.
- La muestra real inspeccionada sigue cubriendo solo Facturas C; ND/NC, moneda extranjera y rangos requieren otras muestras.
- No se implementó todavía pantalla de carga, persistencia, importación idempotente entre sesiones ni conciliación conectada a datos internos.
- No se ejecutaron `npm test` ni `npm run build`; el cambio permanece sin validación de ejecución. No se abrió PR ni se disparó CI.

No se modificó Supabase, no se creó SQL, no se desplegó nada y la emisión ARCA continúa fuera de alcance.


### Revisión estática adicional del lector y corrección de validación (30/12/2026)

Se contrastó el lector con la estructura XML interna del XLSX real aportado, sin subirlo al repositorio. La comprobación local confirmó:
- La primera hoja se resuelve mediante `rId1` a `worksheets/sheet1.xml`.
- El libro contiene las filas 1 a 5; título en fila 1, 28 encabezados en fila 2 y tres comprobantes en filas 3 a 5.
- Los textos están almacenados como cadenas inline, formato que el lector contempla.
- Las fechas están guardadas como texto `dd/mm/aaaa`, y los importes como valores numéricos.
- Las referencias de columnas llegan hasta `AB`; el cálculo de columnas admite más de una letra.

Durante esta revisión se encontró y corrigió un defecto en las expresiones regulares del normalizador: los patrones de fecha y CUIT tenían barras invertidas duplicadas y no reconocían valores válidos. Se corrigieron los patrones para que acepten fechas `dd/mm/aaaa` y CUIT de 11 dígitos. Las pruebas existentes de normalización cubren estos caminos, pero **no se ejecutaron**; la corrección queda pendiente de ejecución de `npm test` y `npm run build`.

Esto refuerza que el estado sigue siendo revisión estática, no validación funcional completa.

## Revisión estática adicional

En una revisión posterior se detectó y corrigió un caso de conciliación: una fila válida podía quedar como importable si otra fila con la misma identidad fiscal estaba pendiente de revisión. Ahora se agrupan todas las filas que conservan identidad fiscal, incluidas las que tienen problemas de moneda o importe; si el grupo contiene una fila no computable o contenido diferente, todas quedan en conflicto.

También se limita el procesamiento del contenedor XLSX a 256 entradas y 40 MB descomprimidos en total, además del límite individual por entrada, para reducir el riesgo de archivos ZIP expansivos.

Se ajustaron las pruebas de conciliación para que el caso de identidad repetida con datos diferentes espere conflicto en todas las filas, y se agregó cobertura para una fila válida acompañada por otra fila de la misma identidad marcada para revisión.

Estas modificaciones siguen sin estar verificadas mediante ejecución: no se ejecutaron `npm test` ni `npm run build`.


### Control de notas de crédito antes de computarlas

La exportación XLSX que se inspeccionó no contiene una columna de comprobantes asociados. ARCA establece que las notas de crédito deben relacionarse con una o más facturas o documentos equivalentes emitidos previamente; el servicio WSFEv1 modela esas relaciones mediante `CbtesAsoc`.

Por seguridad, el normalizador ya no resta automáticamente una NC. La deja en `pendiente_revision` y sin importe computable. Se agregó una capa pura que solo permite computarla cuando:

- Se confirmó cobertura completa del período importado.
- Todas las NC del archivo tienen asociaciones explícitas.
- Cada asociación apunta a una factura o nota de débito válida, del mismo emisor y con fecha no posterior a la NC.
- Los importes asignados suman exactamente el total de cada NC.
- La suma de NC asignadas a cada comprobante original no supera su importe.

La asociación admite distribuir una NC entre más de un comprobante original mediante importes enteros en centavos. Si falta cobertura, asociación o hay una inconsistencia, la NC permanece pendiente y no modifica el acumulado.

**Límite actual:** esta validación pura todavía no está conectada a una pantalla de vista previa ni a persistencia. La cobertura completa debe ser confirmada por la futura interfaz; no se deduce de la primera y última fecha con comprobantes. Tampoco se puede validar una NC cuyo comprobante original no esté presente en el archivo importado.

Se agregaron pruebas unitarias para asociación válida, falta de cobertura, asociación incompleta, asignación que no coincide con el total, acumulado de NC superior a la factura y referencias a otro emisor o a una factura posterior. Estas pruebas todavía requieren ejecución local.


### Verificación de cobertura temporal

El lector conserva `fechaDesde`, `fechaHasta` y `rangoObservado` como fechas mínima y máxima **observadas en comprobantes**. No las presenta como el período seleccionado en ARCA.

Se agregó `evaluarCoberturaMisComprobantes`, que compara el rango declarado por el usuario con el período requerido por el cálculo. La cobertura solo se considera completa cuando el rango declarado cubre todo el requerido, no termina en el futuro, no hay filas sin fecha válida y ningún comprobante queda fuera del rango declarado.

Un archivo sin comprobantes puede tener cobertura completa si el usuario declara un rango completo; esto permite distinguir un mes sin ventas de un archivo que no incluyó ese mes. Si no se declara el período descargado, la cobertura queda incompleta aunque las fechas observadas parezcan coincidir.

El resultado de esta función deberá alimentar el parámetro `coberturaCompleta` del validador de notas de crédito. La interfaz para informar el rango todavía no está conectada.


### Vista previa local integrada en Mi Monotributo

Se incorporó el componente `MisComprobantesPreview` dentro del panel del emisor seleccionado. Permite elegir un XLSX, procesarlo en el navegador y revisar filas, estados, importes y observaciones. El CUIT del título se compara con el CUIT del emisor activo.

La interfaz solicita confirmar expresamente el rango seleccionado en ARCA. Las fechas observadas de los comprobantes se muestran por separado y nunca completan automáticamente esa confirmación. La cobertura se compara con la ventana móvil requerida por el panel.

Las notas de crédito aparecen con selección manual de una o más facturas o notas de débito originales y un importe aplicado a cada una. La suma de las asignaciones debe coincidir con el total de la NC. La validación controla fechas, emisor, importe total de la NC y límite acumulado de créditos sobre cada factura.

El resumen se denomina **candidatos computables** y **total candidato, antes de conciliar** porque todavía no consulta los comprobantes internos de Facturapp. Por tanto, no detecta duplicados ya guardados ni debe utilizarse como saldo definitivo.

**No hay persistencia:** el archivo y las asociaciones viven únicamente en el estado de la pantalla. No se inserta nada en Supabase ni se altera el historial de ingresos. Todavía falta conectar una lectura segura de comprobantes internos para la conciliación real y, más adelante, diseñar un guardado explícito con confirmación del usuario.

## Conciliación de solo lectura con el historial del emisor

La vista previa consulta `listar_facturas(emisorId)` únicamente después de seleccionar y leer un XLSX. La consulta queda limitada al emisor seleccionado; no envía las filas importadas al backend ni escribe ingresos.

El adaptador interno traduce la combinación `tipo_comprobante = C` y `tipo_operacion` a los códigos ARCA 11/12/13; también acepta códigos o etiquetas explícitas. Exige fecha ISO `AAAA-MM-DD`, punto de venta, número e importe numéricos positivos. Solo el estado exacto `emitida` se considera emisión confirmada; `pendiente_verificacion` sigue pendiente y cualquier otro estado queda como no confirmado.

La conciliación solo habilita la clasificación `nuevo` cuando pudo interpretar íntegramente el historial devuelto. Si falla la consulta o aparece un registro interno con campos/tipo no reconocidos, las filas sin coincidencia pasan a revisión: no se presentan como nuevas ni se suman al total. Esto evita duplicar ingresos por una adaptación parcial.

Las notas de crédito siguen limitadas a asociarse con facturas/ND presentes en el mismo XLSX. La asociación con comprobantes internos todavía no está implementada. No hay persistencia ni modificación del historial.


### Contrato real de historial interno y límite de consulta (30/12/2026)

Se inspeccionó estáticamente `listar_facturas` en la rama backend `feat/version-chat-api-staging`. La respuesta expone `tipo_operacion`, `tipo_comprobante`, `punto_venta`, `numero_comprobante`, `fecha_emision`, `importe_total` y `estado`.

La representación de FacturApp no usa directamente el código numérico ARCA en `tipo_comprobante`: almacena la letra (`C`) y separa la operación. El adaptador ahora traduce:
- `C + factura` → código ARCA 11.
- `C + nota_debito` → código ARCA 12.
- `C + nota_credito` → código ARCA 13.

Se conserva compatibilidad con códigos 11/12/13 y etiquetas explícitas cuando aparezcan en otros registros. La fecha debe ser ISO `AAAA-MM-DD`, y el importe debe ser numérico positivo. Solo `estado = emitida` confirma una emisión; `pendiente_verificacion` permanece pendiente y cualquier otro estado se trata como no confirmado.

**Paginación y límite de seguridad:** en la rama backend de staging, `listar_facturas` ahora consulta en bloques de 500 dentro de una sola invocación, mediante paginación por cursor (número de comprobante + ID) y no por offset, para evitar desplazamientos de páginas cuando se inserta un comprobante nuevo durante la lectura. Omite filas sin número, que no tienen identidad fiscal conciliable. El máximo es 5.000 registros por emisor. Si se alcanza ese máximo, el adaptador considera el historial incompleto y no permite clasificar como nuevos los comprobantes sin coincidencia. No se agregan invocaciones por página desde el navegador. La consulta devuelve únicamente los campos necesarios para conciliar (tipo, operación, PV, número, fecha, importe y estado), además del ID técnico. La autorización existente por `owner_user_id` y `emisor_id` se conserva.

Se agregaron pruebas sintéticas para la conciliación de una Factura C ya confirmada, la traducción de ND/NC y los límites de 4.999/5.000 filas.

La modificación del backend está únicamente en `feat/version-chat-api-staging`; no fue desplegada. La inspección y edición fueron estáticas: no hubo llamadas al endpoint, pruebas con datos reales ni consultas a Supabase remoto. Las pruebas automáticas y el build siguen pendientes.

### Validación adicional de importes firmados y notas de crédito (30/12/2026)

La revisión de la conciliación encontró un defecto: el adaptador del historial interno trataba las notas de crédito como importes positivos. Eso impedía que una NC ya emitida coincidiera con la misma NC importada, cuyo impacto validado es negativo. Se corrigió el adaptador para normalizar las NC internas con signo negativo y mantener Facturas/ND positivas.

Se agregaron pruebas sintéticas para:
- Conciliar una NC C interna ya emitida con la NC importada validada, sin volver a computarla.
- Distribuir una NC entre dos comprobantes originales cuando la suma de asignaciones coincide con el total.
- Rechazar dos asignaciones repetidas de la misma NC al mismo original.
- Rechazar importes cuyo valor en centavos no puede representarse con precisión segura, tanto en filas importadas como en el historial interno.

La regla de seguridad ahora exige importes con hasta dos decimales y centavos representables como enteros seguros. No se redondean importes ambiguos ni se acepta precisión fuera del rango seguro de JavaScript.

**Estado de validación:** las pruebas nuevas están incorporadas como código, pero no se ejecutaron localmente. No hay un resultado de npm test ni de npm run build para esta revisión. No se disparó CI del frontend. El workflow de backend de la modificación anterior sí había terminado correctamente según el registro consultado, pero no se desplegó esa rama.

**Límite funcional que permanece:** la vista permite distribuir una NC entre varios comprobantes originales, pero solo cuando todos están incluidos en el mismo XLSX. La asociación con comprobantes internos que no estén incluidos en el archivo todavía no está implementada.

No se agregó persistencia ni se preparó una migración de importación. Antes de guardar comprobantes importados hay que cerrar la ejecución de pruebas/build, validar con ejemplos reales de ND/NC de ARCA y definir el tratamiento de asociaciones cuyo original no esté dentro del archivo. Producción, Supabase remoto y emisión ARCA permanecen sin cambios.
### Prueba sintética integrada del flujo completo (30/12/2026)

Se agregó `misComprobantesImportPipeline.test.ts` para verificar en conjunto las funciones puras de cobertura, asociación de NC y conciliación interna. Los escenarios comprueban:
- Factura C + ND C - NC C asociada: neto candidato de $105.000.
- Cobertura parcial: la NC permanece pendiente y el candidato no la resta ($120.000).
- NC superior al importe del original: NC pendiente, sin impacto negativo.
- Factura ya emitida en FacturApp + ND y NC nuevas: la factura coincidente no se vuelve a sumar y el neto incremental es $5.000.

Estos son fixtures sintéticos con CUIT ficticio; no son resultados de ejecución. El test está agregado al repositorio, pero aún requiere correr la suite localmente.
### Condición para una futura confirmación y guardado

La conciliación de la vista previa es una fotografía de solo lectura y puede quedar desactualizada si se emite otro comprobante en otra pestaña mientras el usuario revisa el archivo. Por eso, una futura acción de guardar no debe confiar en los resultados calculados por el navegador: el servidor tendrá que volver a consultar el historial del emisor, normalizar y validar el lote, y resolver duplicados/conflictos dentro de una operación protegida por restricciones de unicidad. La vista previa nunca será autorización suficiente para persistir movimientos.
### Corrección de alcance: coincidencias internas y acumulado del motor (30/12/2026)

Una revisión de `MonotributoPanel.tsx` y `cargarMonotributo` detectó que el motor actualmente recibe solo `monotributo_ingresos` (cargas manuales). Todavía no incorpora `facturas_emitidas`. Por lo tanto, una fila XLSX que coincide con una factura interna debe omitirse del lote importado para no crear una segunda copia, pero esa factura no está todavía representada en el acumulado actual. La conciliación de la vista previa no equivale a integración de todas las fuentes.

Se corrigió el texto de la vista: el total se identifica como neto de comprobantes nuevos del archivo y se advierte que no incluye las facturas internas en el acumulado del motor ni resuelve superposiciones con ingresos manuales. No debe presentarse como total fiscal ni como acumulado completo.

El test integrado cuyo resultado incremental es $5.000 verifica únicamente el neto de filas nuevas del XLSX después de excluir la factura coincidente. No demuestra que el motor consolidado ya sume los $100.000 de la factura interna. Antes de habilitar importación persistente hay que conectar los comprobantes internos confirmados al motor y definir la conciliación explícita con ingresos manuales para evitar tanto omisiones como doble cómputo.

El diseño propuesto se documentó en `docs/monotributo-persistencia-importados.md`. No se creó una migración ni se modificó la persistencia.