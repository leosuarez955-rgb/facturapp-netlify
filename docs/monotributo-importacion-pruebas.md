# Pruebas de importación de Mis Comprobantes (datos ficticios)

Estado: especificación y fixture inicial; todavía no implementa el importador ni modifica la base de datos.

## Alcance

- Probar el contrato de normalización para comprobantes emitidos.
- Alimentar el motor existente de Mi Monotributo; no crear un segundo cálculo.
- No llamar a ARCA, no emitir comprobantes y no usar datos fiscales reales.
- El CSV incluido es una representación de prueba de las columnas conocidas del XLSX, no una copia exacta del formato descargado de ARCA. El lector XLSX real deberá verificarse con un archivo de muestra autorizado antes de implementar.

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
| Nota de Crédito C $15.000 | Válida; impacto -15.000, sujeto a validar formato de signo |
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

El importe original debe conservarse separado del importe computable normalizado. El signo se determina por tipo: factura y nota de débito suman; nota de crédito resta. Antes de fijar esta regla para el XLSX real, verificar si ARCA exporta importes con signo o magnitud positiva.

Conservar origen, fecha de importación, huella del archivo y estado de revisión. No sobrescribir conflictos. La deduplicación debe operar por identidad, y la comparación de contenido debe detectar diferencias.

## Integración con Mi Monotributo

La capa de importación entrega movimientos normalizados al motor actual. No modifica directamente los acumulados ni crea un cálculo alternativo. El motor debe poder distinguir:
- importe computable;
- fecha de imputación inicial;
- origen (FacturApp/importación/declaración manual);
- estado (válido/revisión/conflicto).

La fecha de emisión será la imputación inicial para el acumulado informativo. Los servicios, anticipos y servicios continuos pueden requerir revisión del período real de prestación. No presentar un resultado incompleto como total fiscal definitivo.

## Criterios de aceptación

- Las filas válidas de la fixture producen un neto provisional de $105.000 (100.000 + 20.000 - 15.000).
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
