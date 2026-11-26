# FigTracker Importer

CLI de Node.js para perfilar, validar e importar JSON de figuras a PostgreSQL.

```sh
npm ci
npm run analyze -- /ruta/a/insumos
npm run validate -- /ruta/a/figures.json
npm run db:check
npm run db:migrate:dry
npm run db:migrate
npm run import:dry -- /ruta/a/figures.json
npm run import -- /ruta/a/figures.json
npm run typecheck
npm run build
npm test
```

Ejecutar desde esta carpeta. Los comandos de entrada aceptan varios archivos o directorios recorridos de forma recursiva. Cada archivo admite un objeto o un arreglo no vacío. El nombre del archivo es la clave de procedencia; dos archivos del mismo lote deben tener nombres distintos. El informe de validación incluye archivo, número de registro, campo y código del error. Una validación fallida impide toda escritura.

`analyze`, `validate` e `import:dry` no abren una conexión. `import -- --dry-run` sigue disponible. Para las operaciones de PostgreSQL, configurar `DATABASE_URL` mediante el entorno o un `.env` local. Para mutaciones hospedadas, definir también `FIGTRACKER_DEV_PROJECT_REF` con la referencia confirmada del proyecto de desarrollo. La CLI la contrasta con el destino de conexión y el enlace local de Supabase. `IMPORT_BATCH_SIZE` admite un entero positivo y vale 100 por defecto.

La importación valida todos los registros, escribe por lotes en una única transacción y serializa importaciones concurrentes. Resuelve los catálogos por clave textual normalizada. Cada versión de una figura conserva el objeto original como JSONB y los vínculos de origen. Una repetición idéntica no genera nuevas figuras, relaciones o revisiones.

Para ejecutar también la prueba de integración contra un entorno de desarrollo migrado, usar `RUN_PG_INTEGRATION=1 npm test`. La prueba revierte su transacción.

El catálogo mantiene líneas de producto como Figma y Nendoroid. Los números de producto son atributos textuales de la relación, y las figuras pueden pertenecer a varias líneas. La tabla `figures` mantiene únicamente sus atributos y claves. El JSON original reside en `figure_revisions`.
