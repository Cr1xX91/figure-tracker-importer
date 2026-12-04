import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { connect, databaseUrl, ensureDevelopment } from './database';
import { prepareReleasePriceRepair, repairReleasePrices } from './repair-release-prices';
import { extractAmiamiOffer } from './amiami-prices';

async function run() {
  const [command, input, arg] = process.argv.slice(2);
  if (!input) throw new Error('Falta el archivo JSON.');
  const source: unknown = JSON.parse(await readFile(input, 'utf8'));
  if (command === 'enrich' && arg && Array.isArray(source)) {
    const records = [];
    for (const row of source) {
      const { ProductCode: sku, JAN: jan, Releases: releases } = row;
      const month = typeof releases === 'string' ? /^\d{4}-(?:0[1-9]|1[0-2])(?=\s|[·•]|$)/u.exec(releases)?.[0] : undefined;
      if (!month || typeof jan !== 'string' || typeof sku !== 'string' || !/^FIGURE-\d+$/u.test(sku)) {
        records.push(row);
        continue;
      }
      const html = await readFile(join(arg, `${sku.toLowerCase()}.html`), 'utf8').catch(() => '');
      const offer = extractAmiamiOffer(html, { sku, jan, month });
      if (!offer) console.error(`Oferta sin verificar: ${sku}`);
      records.push(offer ? { ...row, AmiAmiOffer: offer } : row);
    }
    console.log(JSON.stringify(records, null, 2));
    return;
  }
  if (command !== 'repair' || (arg && arg !== '--apply')) throw new Error('Comando o argumento inválido.');
  const plan = prepareReleasePriceRepair(source);
  if (arg !== '--apply') {
    console.log(JSON.stringify({ dryRun: true, candidates: plan }, null, 2));
    return;
  }
  const url = databaseUrl();
  await ensureDevelopment(url);
  const client = connect(url);
  try {
    await client.connect();
    const updated = await repairReleasePrices(client, source);
    console.log(JSON.stringify({ updated, skipped: plan.length - updated.length }));
  } finally {
    await client.end().catch(() => {});
  }
}

run().catch(() => {
  console.error('No se pudo preparar o aplicar el plan. Revisa el archivo, el comando y la configuración del destino.');
  process.exitCode = 1;
});
