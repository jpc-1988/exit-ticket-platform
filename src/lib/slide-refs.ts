/**
 * Slide numbers cited in student-facing text (« la carte de la diapositive 4 »,
 * "the graph on slide 4", « la diapositiva 4 »), so a student can reopen the
 * slide. Classes in Chinese or Arabic are not read here (the checker model
 * still judges their references). Pure, tested: a number outside the slides the AI was given is surely
 * wrong and fails the check in code, whatever the models say.
 */

// "diapositive(s)", "diapo(s)", "slide(s)", "diapositiva(s)" / "diapositivo(s)", "Folie(n)", then one or more numbers
// joined by commas, "et", "and", "y", "à", "to", "a", "-" or "–".
const REF = /\b(?:diapositive[s]?|diapos?|slides?|diapositiv[ao]s?|folien?)\s*(?:n[°o]\.?\s*)?(\d{1,3}(?:\s*(?:,|et|and|y|à|to|a|-|–)\s*\d{1,3})*)/giu;

/** Every slide number cited in the texts, in order of first appearance. A range « 3 à 5 » gives 3, 4, 5. */
export function citedSlides(...texts: (string | null | undefined)[]): number[] {
  const out: number[] = [];
  for (const text of texts) {
    if (!text) continue;
    for (const m of text.matchAll(REF)) {
      const parts = m[1].split(/\s*(,|et|and|y|à|to|a|-|–)\s*/u);
      // parts alternates number, separator, number…
      for (let i = 0; i < parts.length; i += 2) {
        const n = Number(parts[i]);
        const sep = parts[i - 1];
        const prev = Number(parts[i - 2]);
        if (sep && /^(à|to|a|-|–)$/u.test(sep) && n > prev && n - prev <= 30) {
          for (let k = prev + 1; k < n; k++) if (!out.includes(k)) out.push(k);
        }
        if (Number.isInteger(n) && !out.includes(n)) out.push(n);
      }
    }
  }
  return out;
}

/** Cited slides outside [from, to]: the AI was not given them, so the reference is wrong. */
export function slidesOutOfRange(cited: number[], from: number, to: number): number[] {
  return cited.filter((n) => n < from || n > to);
}

/** How a student-facing slide reference reads in the class's language: shown to the writers as the model. */
export function slideRefExample(language: string): string {
  if (language === "en") return `"the map of the forests (slide 2)", "the graph on slide 4"`;
  if (language === "es") return `« el mapa de los bosques (diapositiva 2) », « el gráfico de la diapositiva 4 »`;
  if (language === "fr") return `« la carte des forêts (diapositive 2) », « le graphique de la diapositive 4 »`;
  return `in the students' language, the equivalent of "the map of the forests (slide 2)", "the graph on slide 4"`;
}
