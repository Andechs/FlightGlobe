// Recherchiert aktuelle Flugziele und meldet jedes Ergebnis, sobald es vorliegt.

/** Etwas unter den 20 Sekunden, nach denen die Web-App aufgibt, damit das Ende noch ankommt. */
const TIME_LIMIT_MS = 19_000;
/** So lange wird ein Ergebnis wiederholt statt neu recherchiert. */
const REPEAT_MS = 10 * 60_000;
const MAX_RUNNING = 3;

/**
 * source(iata, signal): asynchroner Generator, der Strecken { to, airlines: [{ name, seasonal }] }
 * liefert. Er muss bei signal.abort aufhören. Dasselbe Ziel darf mehrmals kommen, etwa mit weiteren Airlines.
 */
export function createResearch(source, { timeLimit = TIME_LIMIT_MS } = {}) {
  const jobs = new Map();
  let running = 0;

  function start(iata) {
    const job = { found: [], end: undefined, listeners: new Set(), controller: new AbortController() };
    const { signal } = job.controller;
    jobs.set(iata, job);
    running++;
    const finish = (reason) => {
      if (job.end) return;
      job.end = { end: reason };
      running--;
      clearTimeout(timer);
      job.controller.abort();
      for (const listener of job.listeners) listener(job.end);
      // Abgebrochenes und Leeres nicht aufheben, damit ein neuer Versuch möglich ist.
      if (reason === 'cancelled' || !job.found.length) jobs.delete(iata);
      else setTimeout(() => jobs.delete(iata), REPEAT_MS).unref();
    };
    job.cancel = () => finish('cancelled');
    const timer = setTimeout(() => finish('timeout'), timeLimit);
    (async () => {
      for await (const { to, airlines } of source(iata, signal)) {
        if (job.end) return;
        const route = { to, airlines };
        job.found.push(route);
        for (const listener of job.listeners) listener({ route });
      }
      finish('done');
    })().catch((error) => {
      if (job.end) return;
      console.error(`Recherche ${iata}: ${error.message}`);
      finish('error');
    });
    return job;
  }

  return {
    /** Meldet { route } je Fund und zuletzt { end: 'done' | 'timeout' | 'error' | 'busy' }. Rückgabe: Abmelden. */
    run(iata, listener) {
      let job = jobs.get(iata);
      if (!job && running >= MAX_RUNNING) {
        listener({ end: 'busy' });
        return () => {};
      }
      job ??= start(iata);
      for (const route of job.found) listener({ route });
      if (job.end) {
        listener(job.end);
        return () => {};
      }
      job.listeners.add(listener);
      return () => {
        job.listeners.delete(listener);
        // Schaut niemand mehr zu, kostet die Suche nichts weiter.
        if (!job.listeners.size && !job.end) job.cancel();
      };
    },
  };
}
