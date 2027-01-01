import { readFile, rename, writeFile } from 'node:fs/promises';

/** undefined, wenn die Datei fehlt oder beschädigt ist. */
export async function readJson(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return undefined;
    throw error;
  }
}

/** Erst vollständig schreiben, dann umbenennen: Ein Abbruch hinterlässt keine halbe Datei. */
export async function writeJson(path, value) {
  await writeFile(`${path}.tmp`, JSON.stringify(value));
  await rename(`${path}.tmp`, path);
}
