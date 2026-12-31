# Períodos de Monotributo

| Consulta | Período | Función |
| --- | --- | --- |
| Margen | 12 meses que terminan hoy, incluido hoy (Ley 24.977, anexo, art. 20) | `periodoMargen` |
| Recategorización | Enero-diciembre o julio-junio; el cerrado se mantiene hasta el 5/2 o 5/8 | `periodoRecategorizacion` |

- El cálculo contra el tope de la categoría K todavía no está implementado; el margen mostrado usa el tope de la categoría seleccionada y no determina por sí solo una exclusión.
- El vencimiento del día 5 puede ser prorrogado por ARCA.
- `periodoRecategorizacion` todavía no se muestra en pantalla.
- El gráfico mensual puede no sumar igual que el margen: el margen puede incluir días de un decimotercer mes.
- La importación sigue sin persistencia.

