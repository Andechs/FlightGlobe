// Anfragen nach weiteren Sprachen: je Sprache nur die Anzahl und der Zeitpunkt der letzten, keine Angaben über Nutzer.
// Verschickt werden sie nicht hier, sondern von einem eigenen Skript auf dem Server.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { readJson, writeJson } from './jsonFile.mjs';
import { REQUESTABLE_LANGUAGES } from './languages.mjs';

/** Datei: { "it": { "count": 3, "last": "2027-01-31T12:00:00.000Z" } } */
export async function createTranslationStore(dir, now = () => new Date()) {
  await mkdir(dir, { recursive: true });
  const file = join(dir, 'requests.json');
  const requests = (await readJson(file)) ?? {};
  let queue = Promise.resolve();

  return {
    has: (language) => REQUESTABLE_LANGUAGES.includes(language),
    /** Zählt eine Anfrage. Scheitert das Speichern, erfährt es der Nutzer. */
    add(language) {
      requests[language] = { count: (requests[language]?.count ?? 0) + 1, last: now().toISOString() };
      const job = queue.then(() => writeJson(file, requests));
      queue = job.catch(() => {});
      return job;
    },
  };
}
