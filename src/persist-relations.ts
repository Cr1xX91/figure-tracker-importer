import type { Client } from 'pg';
import type { CatalogResolver } from './catalog-resolver';
import type { Figure } from './figures';

export async function persistRelations(client: Client, resolve: CatalogResolver, figure: Figure) {
  const artistIds: string[] = [];
  for (const artist of figure.artists) artistIds.push(await resolve('artists', artist.name, artist.role));
  const links = [{ table: 'figure_artists', column: 'artist_id', ids: artistIds }];
  for (const [table, column, names] of [
    ['characters', 'character_id', figure.characters],
    ['companies', 'company_id', figure.companies],
    ['materials', 'material_id', figure.materials],
  ] as const) {
    const ids: string[] = [];
    for (const name of names) ids.push(await resolve(table, name));
    links.push({ table: 'figure_' + table, column, ids });
  }
  let changed = false;
  for (const { table, column, ids } of links) {
    const removed = await client.query(
      `delete from figtracker_importer.${table} where figure_id=$1 and not (${column}=any($2::bigint[]))`, [figure.id, ids],
    );
    const added = await client.query(
      `insert into figtracker_importer.${table} (figure_id,${column})
       select $1, id from unnest($2::bigint[]) as ids(id) on conflict do nothing`, [figure.id, ids],
    );
    if (removed.rowCount || added.rowCount) changed = true;
  }
  return changed;
}
