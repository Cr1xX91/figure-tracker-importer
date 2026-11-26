import type { InputFile } from './input';

export function profile(files: InputFile[]) {
  const fields = new Map<string, { present: number; types: Set<string>; values: Set<string> }>();
  const ids = new Map<string, number>();
  const imageUrls = new Set<string>();
  let images = 0;
  let invalidRecords = 0;
  let duplicateRecords = 0;
  const records = new Set<string>();
  for (const file of files) {
    for (const record of file.records) {
      if (!record || typeof record !== 'object' || Array.isArray(record)) {
        invalidRecords++;
        continue;
      }
      const encoded = JSON.stringify(record);
      if (records.has(encoded)) duplicateRecords++;
      records.add(encoded);
      for (const [key, value] of Object.entries(record)) {
        const field = fields.get(key) ?? { present: 0, types: new Set<string>(), values: new Set<string>() };
        field.types.add(value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value);
        field.present++;
        field.values.add(JSON.stringify(value));
        fields.set(key, field);
      }
      if (typeof record.uuid === 'string') {
        const id = record.uuid.trim().toLowerCase();
        ids.set(id, (ids.get(id) ?? 0) + 1);
      }
      if (Array.isArray(record.imagenes)) {
        for (const image of record.imagenes) {
          if (typeof image?.url === 'string') {
            images++;
            imageUrls.add(image.url);
          }
        }
      }
    }
  }
  const total = files.reduce((sum, file) => sum + file.records.length, 0);
  return {
    files: files.map(({ name, records, root }) => ({ name, root, records: records.length })),
    total, invalidRecords, duplicateRecords,
    uniqueUuids: ids.size,
    duplicateUuids: [...ids].filter(([, count]) => count > 1).map(([id]) => id),
    images, uniqueImageUrls: imageUrls.size,
    fields: Object.fromEntries([...fields].sort(([a], [b]) => a.localeCompare(b))
      .map(([key, field]) => [key, { present: field.present, missing: total - field.present,
        types: [...field.types], distinct: field.values.size }])),
  };
}
