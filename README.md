# FigTracker Importer

CLI de Node.js y TypeScript que convierte archivos JSON de figuras en un catálogo relacional de PostgreSQL en Supabase. Valida con Zod, normaliza los datos, resuelve los identificadores de catálogo y guarda las figuras y sus relaciones en una transacción con `pg`.

## Qué objeto entra

Cada archivo acepta **un objeto** o **un arreglo de objetos**. También puedes pasar varios archivos o directorios. Los directorios se recorren recursivamente para encontrar archivos `.json`.

Este es un archivo válido de una figura.

```json
{
  "uuid": "c1fddfeb-f26c-4634-b8cc-4f1d543276ce",
  "Category": "Prepainted",
  "Character": "Han Juri",
  "Classifications": "Bishoujo Statue, Street Fighter x Bishoujo as Product lines",
  "Company": "Kotobukiya as Manufacturer",
  "Materials": "ABS, PVC",
  "Origin": "Super Street Fighter IV",
  "Releases": "07/30/2018 as Standard (Japan) · 7,500 JPY",
  "Artistas": ["Takahashi Masahiro as Sculptor", "Yamashita Shunya as Illustrator"],
  "dimensiones": { "escala": "1/7" },
  "imagenes": [
    {
      "original": "https://static.myfigurecollection.net/upload/items/2/178847-3f5a3.jpg",
      "url": "https://cdn.botwey.com/figuras/178847_178847-3f5a3.jpg"
    }
  ],
  "stats": { "Owned by": 909 }
}
```

| Campo | Contrato |
| --- | --- |
| `uuid` | UUID obligatorio y estable. Reutilízalo para actualizar la misma figura. |
| `Category`, `Origin` | Cadenas obligatorias y no vacías. |
| `Classification`, `Classifications` | Se requiere al menos una cadena no vacía. Si llegan ambas, gana `Classification`. Se conserva la primera línea declarada, sin sufijo de número de producto. |
| `Character`, `Characters` | Opcionales. Aceptan una cadena, nombres separados por comas o un arreglo. Si llegan ambos, se combinan. |
| `Company`, `Companies`, `Materials`, `Artistas` | Opcionales. Aceptan cadenas o arreglos de cadenas. En el ejemplo `as Manufacturer` separa el rol del nombre. Para artistas, los roles reconocidos son Sculptor, Illustrator, Painter y Designer. |
| `Version`, `Releases` | Versión opcional. Los lanzamientos aceptan texto multilínea o un arreglo por edición con `date` ISO, `region`, `kind`, `jan` y `officialPrice` con `amount` y `currency`. |
| `JAN`, `source_url` | El JAN de 8 o 13 dígitos se asocia si existe un único lanzamiento. Si viene solo, se conserva como identificador sin fecha. Una URL HTTPS válida puede quedar como referencia de origen. |
| `dimensiones.escala` | Cadena opcional. Valores como `1:7` y `1/7` se normalizan a `1/7`. Una escala ausente o irreconocible se guarda como `null`. |
| `imagenes` | Arreglo opcional de URLs o de objetos con `url` y/o `original`. Se priorizan las URL de `cdn.botwey.com`; en su ausencia se aceptan los proveedores alternativos definidos en [normalize.ts](src/normalize.ts), entre ellos AmiAmi y su tienda en Yahoo Japón. |
| `stats["Owned by"]` | Entero opcional, mayor o igual a cero. |

El adaptador conserva el registro original en `source` para revisión. Campos sin columna de destino, como `nombre`, `dimensiones.altura_mm` y estadísticas distintas de `Owned by`, se consultan en el JSON original.

## Qué objeto sale

Estos son los campos operativos que entrega `parseFigures` para ese ejemplo, además del original en `source` y la procedencia en `sourceUrl`.

```json
{
  "id": "c1fddfeb-f26c-4634-b8cc-4f1d543276ce",
  "category": "Prepainted",
  "version": null,
  "characters": ["Han Juri"],
  "classification": "Bishoujo Statue",
  "companies": ["Kotobukiya"],
  "artists": [
    { "name": "Takahashi Masahiro", "role": "Sculptor" },
    { "name": "Yamashita Shunya", "role": "Illustrator" }
  ],
  "materials": ["ABS", "PVC"],
  "origin": "Super Street Fighter IV",
  "scale": "1/7",
  "releases": "07/30/2018 as Standard (Japan) · 7,500 JPY",
  "images": ["https://cdn.botwey.com/figuras/178847_178847-3f5a3.jpg"],
  "stats": { "ownedBy": 909 }
}
```

Al persistir, la CLI resuelve o crea categorías, clasificaciones, orígenes, escalas, versiones, compañías, personajes, artistas y materiales. Actualiza la figura por UUID y agrega vínculos de personajes, compañías, artistas y materiales. Una reimportación conserva los vínculos existentes y los lanzamientos de otras ediciones o mercados. Conserva también la procedencia, la versión, la escala y la portada si el lote omite sus valores. Para una figura nueva, la portada se asigna a la primera imagen.

[figures.sql](queries/figures.sql) y [figure-by-id.sql](queries/figure-by-id.sql) devuelven el objeto relacional con este formato. Los IDs de catálogo de este ejemplo son ilustrativos y los asigna PostgreSQL.

```json
{
  "id": "c1fddfeb-f26c-4634-b8cc-4f1d543276ce",
  "categoryId": 1,
  "classificationId": 8,
  "originId": 12,
  "scaleId": 4,
  "versionId": null,
  "characterIds": [23],
  "companyIds": [7],
  "artistIds": [11, 19],
  "materialIds": [1, 2],
  "releases": "07/30/2018 as Standard (Japan) · 7,500 JPY",
  "coverImage": "https://cdn.botwey.com/figuras/178847_178847-3f5a3.jpg",
  "images": ["https://cdn.botwey.com/figuras/178847_178847-3f5a3.jpg"],
  "stats": { "ownedBy": 909 }
}
```

Los campos de relaciones múltiples siempre son arreglos, incluidos `[]` cuando no hay datos y `[23]` cuando hay un único ID. [catalogs.sql](queries/catalogs.sql) permite consultar las etiquetas asociadas.

## Ejecutar el importador

Desde la raíz de este repositorio.

```sh
npm ci
npm run analyze -- /ruta/a/figuras.json
npm run validate -- /ruta/a/figuras.json
npm run import:dry -- /ruta/a/figuras.json
npm run import -- /ruta/a/figuras.json
```

`analyze` perfila los datos. `validate` e `import:dry` validan los archivos sin conectarse a PostgreSQL. `import` aplica el lote completo en una transacción y aborta si falla algún registro. Los archivos de entrada se leen sin modificarlos.

La validación distingue errores de formato de campos incompletos. Informa el archivo, el registro, el UUID y los campos a revisar antes de escribir. Si falta información publicada y el lote ya se revisó, ejecuta `npm run import -- --accept-incomplete /ruta/a/figuras.json`. Los errores de formato siguen bloqueando el lote. Cada precio oficial requiere importe positivo y moneda. Las ofertas etiquetadas de AmiAmi se conservan como información comercial independiente.

La CLI de importación imprime un **reporte del lote** en la salida estándar. Una primera importación con todos los datos requeridos para la revisión genera un reporte como este.

```json
{"files":1,"validated":1,"warnings":[],"changed":1,"changedRelations":1,"unchanged":0}
```

`changed` cuenta figuras con cambios propios o en sus relaciones. `changedRelations` cuenta figuras con al menos una relación modificada. Si vuelves a importar el mismo lote sobre el mismo estado, ambos contadores son cero. Si la validación falla, la CLI devuelve las incidencias por archivo y registro y termina con código distinto de cero.

Para operaciones de base de datos, configura `DATABASE_URL` en el entorno o en un `.env` local. Las escrituras remotas requieren además `FIGTRACKER_DEV_PROJECT_REF`, que debe coincidir con el proyecto de desarrollo enlazado y el destino de la conexión.

```sh
npm run db:check
npm run db:migrate:dry
npm run db:migrate
npm run typecheck
npm run build
npm test
```

Para cambios localizados, ejecuta los archivos de prueba afectados según [AGENTS.md](AGENTS.md). Reserva `npm test` sin filtros para la validación completa.

Configura `RUN_PG_INTEGRATION=1` para ejecutar la prueba de integración PostgreSQL contra la base de desarrollo migrada.

## Listas personalizadas

La migración `20261202180000_add_custom_lists.sql` añade `user_lists`, `user_list_items` y RPC autenticadas. La colección, deseos y favoritas de iOS conservan sus contratos. Las tablas se protegen con RLS y las RPC verifican propiedad y cuenta activa. La pertenencia tiene clave compuesta y borrar una lista elimina solo sus vínculos.

`npm test -- test/custom-lists.integration.test.ts` ejecuta la migración y las pruebas de dos cuentas en PostgreSQL aislado (PGlite). Cubre RLS con permisos temporales, RPC contra cuentas ajenas, duplicados y conservación de la colección. Aplicar la migración en cualquier entorno con datos reales requiere la autorización de publicación correspondiente.

## Adquisiciones de la colección

La migración `20261202200000_add_collection_acquisitions.sql` añade datos de compra opcionales a `personal_figures` para las pertenencias de colección. Las RPC autenticadas `figtracker_my_acquisition` y `figtracker_save_my_acquisition` resuelven al propietario a partir de la sesión. El alta atómica conserva una adquisición previa al repetirse. Los importes son `numeric` y la API de lectura los devuelve como cadenas decimales. La moneda, el precio y los demás campos admiten valores nulos.

`npm test -- test/acquisitions.integration.test.ts` comprueba aislamiento, compatibilidad con la pertenencia existente, retiro, validación de importes y reintentos.

### Lanzamientos y pedidos Web

La migración `20261204010000_web_public_releases.sql` expone una proyección pública de figuras visibles con información de lanzamiento, portada y facetas. Conserva el texto original y la precisión de fecha.

La migración `20261204011000_web_orders.sql` crea tiendas por cuenta, pedidos, elementos de catálogo, pagos, historial de estados y referencias de incorporación a Colección. Las RPC privadas comprueban la cuenta con `require_app_user()`. Un UUID de operación permite reintentar altas y pagos. La incorporación conserva la adquisición existente y transfiere envío e importación cuando el pedido contiene un solo elemento; los costos comunes de pedidos con varios elementos se conservan en el pedido.

Pruebas locales en `test/web-releases.integration.test.ts` y `test/web-orders.integration.test.ts`.

Las migraciones `20261204012000_web_order_edit.sql` y `20261204013000_web_order_wrapped_events.sql` agregan edición logística, el contrato narrativo sin importes y eventos consultables con ID estable. El historial captura cambios en las fechas publicadas sin reaccionar a cambios de precio o formato. Los eventos no activan entregas externas.

### Ofertas públicas de AmiAmi

En la preparación de un lote con `ProductCode`, `JAN` y un mes de lanzamiento en `Releases`, conserva las capturas HTML del escaparate de AmiAmi en Yahoo Shopping con nombres como `figure-211435.html`. Enriquece el JSON antes del flujo de importación:

```sh
npm run --silent amiami:enrich -- lote.json capturas-amiami > lote-enriquecido.json
npm run --silent amiami:repair -- plan-recuperacion.json
```

El enriquecimiento identifica la oferta por SKU, JAN y mes, y conserva importe y moneda. Solo rotula un descuento si la captura permite compararlo con el precio regular del mismo escaparate. Una captura sin oferta verificable conserva la fila original y se señala en stderr. El importador guarda el precio de tienda como anotación de una única línea mensual de `releases`; los importes existentes en esa línea y los datos privados de preventas y adquisiciones conservan su origen.

El segundo comando prepara la diferencia localmente y no conecta a Supabase. La recuperación idempotente requiere `--apply` y el guard de destino de desarrollo, además de la autorización correspondiente para datos remotos. Actualiza por UUID y exige que el texto completo coincida con la observación auditada. Los registros faltantes o modificados se omiten.

La migración `20261204014000_web_order_read_only.sql` conserva las consultas de pedidos, eventos y Wrapped en transacciones de solo lectura. Las consultas verifican una cuenta activa sin aprovisionarla. El aprovisionamiento permanece en los flujos de escritura y autenticación. La prueba de Pedidos verifica lectura con pedidos registrados, aislamiento entre cuentas, rechazo de una cuenta no aprovisionada y permisos de invitado.

## Portadas privadas de listas

La migración 20261204015000_web_list_covers.sql agrega una referencia opcional a una figura de la misma lista y cuenta. Las políticas RLS existentes cubren la columna. La RPC privada figtracker_set_my_list_cover valida propiedad, pertenencia y visibilidad. Al quitar la figura, la clave foránea restaura la portada automática. La respuesta de figtracker_my_custom_lists añade coverFigureId. El contrato anterior de escritura y las listas de colección se conservan.

### Proyección de adquisiciones para FigTracker Web

`supabase/migrations/20261204016000_web_acquisition_facets.sql` añade una RPC privada de solo lectura, agrupada por cuenta. Usa las filas de Colección existentes y la identidad verificada por `require_app_user()`. Devuelve campos de filtro y presencia de datos; los importes y el texto de notas se consultan mediante el contrato anterior de cada figura. Aplica la migración al destino autorizado antes de publicar la versión de Web que consume la RPC. Reproduce el aislamiento con `npm test -- test/acquisitions.integration.test.ts`.

### Historial de Pedidos Web

La migración `20261205030000_web_order_status_history.sql` amplía la respuesta de `figtracker_my_orders()` con la fecha de registro y la secuencia de estados registrados. Reutiliza las tablas, el control de lector activo, los permisos y el filtro de propietario. Aplicar después de la migración del lector de pedidos. El cliente admite respuestas anteriores a esta ampliación.
