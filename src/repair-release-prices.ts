import type { Client } from 'pg';
import { z } from 'zod';
import { addAmiamiOffer, amiamiOffer } from './amiami-prices';

const repairPlan = z.array(z.object({ id: z.uuid(), expected: z.string(), offer: amiamiOffer }))
  .refine(rows => new Set(rows.map(row => row.id)).size === rows.length, 'Repeated figure');

export function prepareReleasePriceRepair(source: unknown) {
  return repairPlan.parse(source).flatMap(row => {
    const next = addAmiamiOffer(row.expected, row.offer);
    return next !== row.expected ? [{ id: row.id, expected: row.expected, next }] : [];
  });
}

/** Compare the full observed text before writing. No inserts and no updates to changed rows. */
export async function repairReleasePrices(client: Pick<Client, 'query'>, plan: unknown) {
  const updates = prepareReleasePriceRepair(plan);
  if (!updates.length) return [];
  const result = await client.query<{ id: string }>(`
    update figtracker_importer.figures as f set releases = planned.next
    from jsonb_to_recordset($1::jsonb) as planned(id uuid, expected text, next text)
    where f.id = planned.id and f.releases = planned.expected
    returning f.id`, [JSON.stringify(updates)]);
  return result.rows.map(row => row.id);
}
