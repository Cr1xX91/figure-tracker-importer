import type { Client } from 'pg';
import { keyFor } from './normalize';

type Catalog = 'scales' | 'categories' | 'companies' | 'company_roles' | 'product_lines'
  | 'materials' | 'origins' | 'characters' | 'artists' | 'artist_roles' | 'release_types'
  | 'currencies' | 'countries' | 'sources';

export function catalogResolver(client: Client) {
  const ids = new Map<string, string>();
  return async function resolve(table: Catalog, label: string | null) {
    if (!label) return null;
    const key = table === 'sources' ? label : keyFor(label);
    if (!key) return null;
    const cacheKey = table + ':' + key;
    const cached = ids.get(cacheKey);
    if (cached) return cached;
    const existing = await client.query<{ id: string }>(
      `select id from figtracker_importer.${table} where key = $1`, [key],
    );
    const id = existing.rows[0]?.id ?? (await client.query<{ id: string }>(
      `insert into figtracker_importer.${table} (key, label) values ($1, $2)
       on conflict (key) do update set key = excluded.key returning id`, [key, label],
    )).rows[0]!.id;
    ids.set(cacheKey, id);
    return id;
  };
}

export type CatalogResolver = ReturnType<typeof catalogResolver>;
export type { Catalog };
