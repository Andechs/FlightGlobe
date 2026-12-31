// Liest die Tabellen "Airlines and destinations" aus dem Wikitext von Flughafenartikeln.

const CARGO = /cargo|freight|fedex|\bups\b|\bdhl\b/i;
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

/** Ende der Vorlage, die bei start mit "{{" beginnt. */
function templateEnd(text, start) {
  let depth = 0;
  for (let i = start; i < text.length - 1; i++) {
    if (text.startsWith('{{', i)) { depth++; i++; }
    else if (text.startsWith('}}', i)) { depth--; i++; if (depth === 0) return i + 1; }
  }
  return -1;
}

/** Trennt an "|", aber nicht innerhalb von [[...]] oder {{...}}. */
function splitCells(text) {
  const cells = [];
  let depth = 0;
  let cell = '';
  for (let i = 0; i < text.length; i++) {
    const two = text.slice(i, i + 2);
    if (two === '[[' || two === '{{') { depth++; cell += two; i++; }
    else if (two === ']]' || two === '}}') { depth--; cell += two; i++; }
    else if (text[i] === '|' && depth <= 0) { cells.push(cell); cell = ''; }
    else cell += text[i];
  }
  cells.push(cell);
  return cells;
}

/** "[[A|B]]" -> "B", übrige Auszeichnung entfällt. */
function plain(text) {
  let result = text.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1');
  // Vorlagen von innen nach außen auflösen; nur diese enthalten sichtbaren Text.
  for (let before; before !== result; ) {
    before = result;
    result = result.replace(/\{\{([^{}]*)\}\}/g, (_, body) => {
      const [name, value = ''] = body.split('|');
      return /^\s*(nowrap|nobr|ill|interlanguage link|small)\s*$/i.test(name) ? value : '';
    });
  }
  return result.replace(/<[^>]*>/g, ' ').replace(/'{2,}/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
}

function parseDate(text) {
  const match = /(?:(\d{1,2})\s+)?([a-z]+)(?:\s+(\d{1,2}),?)?\s+(\d{4})/i.exec(text);
  const month = match ? MONTHS.indexOf(match[2].toLowerCase()) : -1;
  return month < 0 ? undefined : new Date(Date.UTC(Number(match[4]), month, Number(match[1] ?? match[3] ?? 1)));
}

/** false für Strecken, die erst beginnen, schon beendet oder ausgesetzt sind. */
function isCurrent(note, today) {
  if (/suspended/i.test(note)) return false;
  const start = /(?:begins?|resumes?|starts?|commences?)\s([^)]*)/i.exec(note);
  if (start) {
    const date = parseDate(start[1]);
    if (!date || date > today) return false;
  }
  const end = /(?:ends?|ended)\s([^)]*)/i.exec(note);
  const date = end && parseDate(end[1]);
  return !(date && date < today);
}

/**
 * Ergebnis: Liste aus { airline, target, seasonal }; target ist der verlinkte Artikeltitel.
 * undefined, wenn der Artikel keine Passagiertabelle hat.
 */
export function parseDestinations(wikitext, today = new Date()) {
  const text = wikitext
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<ref[^>]*\/>/gi, '')
    .replace(/<ref[\s\S]*?<\/ref>/gi, '');
  const template = /\{\{\s*airport[- _]dest(?:ination)?[- _]list\b/gi;
  const result = [];
  let found = false;
  for (let match; (match = template.exec(text)); ) {
    const heading = [...text.slice(0, match.index).matchAll(/^(?:=+\s*(.*?)\s*=+|;\s*(.*)|'''(.{1,40})''')\s*$/gm)].at(-1);
    if (heading && CARGO.test(heading[0])) continue;
    const end = templateEnd(text, match.index);
    if (end < 0) continue;
    const cells = splitCells(text.slice(match.index + match[0].length, end - 2)).slice(1);
    const named = cells.filter((c) => /^\s*[\w -]*[a-z][\w -]*=/i.test(c));
    const columns = 2 + ['3rdcoltitle', '4thcoltitle'].filter((n) => named.some((c) => c.trim().startsWith(n))).length;
    const values = [];
    for (const cell of cells) {
      // Zellen können nummeriert sein: "|2=[[...]]".
      const numbered = /^\s*(\d+)\s*=/.exec(cell);
      if (numbered) values[numbered[1] - 1] = cell.slice(numbered[0].length);
      else if (!named.includes(cell)) values.push(cell);
    }
    found = true;
    for (let i = 0; i + 1 < values.length; i += columns) {
      const airline = plain(values[i] ?? '');
      if (!airline || CARGO.test(airline)) continue;
      // Abschnitte wie '''Seasonal:''' gelten bis zum nächsten fett gesetzten Titel.
      let seasonal = false;
      const token = /'''(.*?)'''|\[\[([^\]|#]*)[^\]]*\]\]([^[']*)/g;
      for (let t; (t = token.exec(values[i + 1] ?? '')); ) {
        if (t[1] !== undefined) seasonal = /seasonal|charter/i.test(t[1]);
        else if (isCurrent(t[3], today)) result.push({ airline, target: t[2].trim(), seasonal });
      }
    }
  }
  return found ? result : undefined;
}
