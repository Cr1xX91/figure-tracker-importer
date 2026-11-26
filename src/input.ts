import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';

async function filesAt(path: string): Promise<string[]> {
  if (!(await stat(path)).isDirectory()) return [path];
  const entries = await readdir(path, { withFileTypes: true });
  const paths = await Promise.all(entries
    .filter(entry => entry.isDirectory() || (entry.isFile() && /\.json$/iu.test(entry.name)))
    .map(entry => filesAt(join(path, entry.name))));
  return paths.flat();
}

export async function readInputs(paths: string[]) {
  const pathsFound = [...new Set((await Promise.all(paths.map(path => filesAt(resolve(path))))).flat())].sort();
  if (!pathsFound.length) throw new Error('No se encontraron archivos JSON.');
  const names = new Set<string>();
  return Promise.all(pathsFound.map(async path => {
    const name = basename(path);
    if (names.has(name)) throw new Error(`Nombre de fuente repetido: ${name}`);
    names.add(name);
    try {
      const value: unknown = JSON.parse(await readFile(path, 'utf8'));
      return { name, records: Array.isArray(value) ? value : [value], root: Array.isArray(value) ? 'array' : typeof value };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      throw new Error(`${name}: ${code === 'EACCES' ? 'lectura denegada' : 'no se pudo leer o analizar el JSON'}`);
    }
  }));
}

export type InputFile = Awaited<ReturnType<typeof readInputs>>[number];
