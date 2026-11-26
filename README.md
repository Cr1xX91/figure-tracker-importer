# FigTracker Importer

CLI de Node.js 24 para importar un JSON de figuras coleccionables a PostgreSQL.

```sh
npm ci
npm run check
npm test
npm run build
npm run import -- --dry-run /ruta/figures.json
npm run import -- /ruta/figures.json
```

Ejecutar desde esta carpeta. Para escribir, configurar `DATABASE_URL` mediante el entorno o un `.env` local y aplicar primero la migración en `supabase/migrations/`. La cuenta de PostgreSQL requiere acceso SQL al esquema y a la tabla, incluido acceso por las reglas de RLS. `IMPORT_BATCH_SIZE` es opcional y vale 100 por defecto. La validación en seco no abre una conexión.

La raíz del JSON debe ser un arreglo de objetos con UUID válidos y únicos. Se unifican las variantes de personajes, compañías y clasificaciones, y se conserva el objeto original como JSONB. Los textos compuestos de compañía y clasificación se retienen completos. Para la fecha se usa `release_date` o, en su ausencia, la fecha inicial de `Releases` cuando se puede identificar.

Cada archivo se escribe en una sola transacción, en lotes. El UUID es la clave. Una segunda importación idéntica reporta cero cambios. Una importación modificada actualiza las figuras incluidas en el archivo. La CLI devuelve por separado el número de registros validados, modificados y sin cambios.
