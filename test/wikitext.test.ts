import { expect, it } from 'vitest';
import { parseDestinations } from '../server/wikitext.mjs';

const TODAY = new Date('2026-12-31');

it('liest Airlines, Ziele und Saisonstrecken, aber keine Fracht', () => {
  const rows = parseDestinations(`== Airlines and destinations ==
=== Passenger ===
{{Airport destination list | 3rdcoltitle = Refs
<!-- -->
| {{nowrap|[[Condor (airline)|Condor]]}} | [[Berlin Airport|Berlin]],<ref>{{cite web|url=x|title=y}}</ref> [[Oslo Airport]] <br>'''Seasonal:''' [[Palma Airport|Palma]]<ref name="a" /> | <ref>z</ref>
| {{nowrap|{{ill|Other Air|fr}}}}{{efn|x}} | '''Seasonal charter:''' [[Faro Airport#Terminal|Faro]] | 
}}
=== Cargo ===
{{Airport-dest-list | [[FedEx]] | [[Memphis Airport|Memphis]] }}`, TODAY);
  expect(rows).toEqual([
    { airline: 'Condor', target: 'Berlin Airport', seasonal: false },
    { airline: 'Condor', target: 'Oslo Airport', seasonal: false },
    { airline: 'Condor', target: 'Palma Airport', seasonal: true },
    { airline: 'Other Air', target: 'Faro Airport', seasonal: true },
  ]);
});

it('lässt künftige, beendete und ausgesetzte Strecken weg', () => {
  const rows = parseDestinations(`{{Airport-dest-list | A | [[P]] (begins 1 March 2027), [[Q]] (ends 5 January 2027),
    [[R]] (ended June 2026), [[S]] (suspended), [[T]] (resumes 2 May 2026), [[U]] (begins March 29, 2027) }}`, TODAY);
  expect(rows?.map((r) => r.target)).toEqual(['Q', 'T']);
});

it('meldet Artikel ohne Tabelle', () => {
  expect(parseDestinations('Kein Linienverkehr.', TODAY)).toBeUndefined();
});

it('versteht nummerierte Zellen', () => {
  expect(parseDestinations('{{Airport destination list\n| [[A]] |2=[[P]]\n| [[B]] | [[Q]] }}', TODAY)?.map((r) => r.airline + r.target)).toEqual(['AP', 'BQ']);
});
