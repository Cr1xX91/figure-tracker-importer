import type { Client } from 'pg';
import { keyFor } from './normalize';

type Catalog = 'scales' | 'categories' | 'companies' | 'classifications'
  | 'materials' | 'origins' | 'characters' | 'artists' | 'versions';

export function catalogResolver(client: Client) {
  const ids = new Map<string, string>();
  return async function resolve(table: Catalog, name: string, role: string | null = null) {
    const artist = table === 'artists';
    const key = JSON.stringify([table, keyFor(name), role]);
    const cached = ids.get(key);
    if (cached) return cached;
    const existing = await client.query<{ id: string }>(
      `select id from figtracker_importer.${table} where lower(name) = lower($1)
       ${artist ? 'and role is not distinct from $2' : ''}`,
      artist ? [name, role] : [name],
    );
    const id = existing.rows[0]?.id ?? (await client.query<{ id: string }>(
      `insert into figtracker_importer.${table} (${artist ? 'name, role' : 'name'})
       values (${artist ? '$1, $2' : '$1'}) returning id`,
      artist ? [name, role] : [name],
    )).rows[0]!.id;
    ids.set(key, id);
    return id;
  };
}

export type CatalogResolver = ReturnType<typeof catalogResolver>;
