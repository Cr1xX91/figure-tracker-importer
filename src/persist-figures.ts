import type { Client } from 'pg';
import type { Figure } from './figures';
import type { NormalizedFigure } from './normalize';

const upsert = `
  insert into figtracker_importer.figures as current
    (id, name, height_mm, height_in, full_size_height_m, scale_id, category_id)
  select id, name, height_mm, height_in, full_size_height_m, scale_id, category_id
  from jsonb_populate_recordset(null::figtracker_importer.figures, $1::jsonb)
  order by id
  on conflict (id) do update set name=excluded.name, height_mm=excluded.height_mm,
    height_in=excluded.height_in, full_size_height_m=excluded.full_size_height_m,
    scale_id=excluded.scale_id, category_id=excluded.category_id
  where (current.name, current.height_mm, current.height_in, current.full_size_height_m,
         current.scale_id, current.category_id) is distinct from
        (excluded.name, excluded.height_mm, excluded.height_in, excluded.full_size_height_m,
         excluded.scale_id, excluded.category_id)
`;

type FigureRow = NormalizedFigure['measurements'] & {
  id: string; name: string | null; scale_id: string | null; category_id: string | null;
};

export async function persistFigures(client: Client, figures: FigureRow[]) {
  const result = await client.query<{ id: string }>(upsert + ' returning id', [JSON.stringify(figures)]);
  return result.rows.map(row => row.id);
}

export async function persistRevision(client: Client, figure: Figure, revision: string, sourceId: string | null) {
  const written = await client.query(
    'insert into figtracker_importer.figure_revisions (figure_id, revision, payload) values ($1,$2,$3::jsonb) on conflict do nothing',
    [figure.id, revision, JSON.stringify(figure.source)],
  );
  await client.query(
    'insert into figtracker_importer.figure_source_records values ($1,$2,$3) on conflict do nothing',
    [figure.id, revision, sourceId],
  );
  const current = await client.query(
    `update figtracker_importer.figures set current_revision=$2
     where id=$1 and current_revision is distinct from $2`, [figure.id, revision],
  );
  return { newRevision: Boolean(written.rowCount), switched: Boolean(current.rowCount) };
}
