import { randomInt } from "node:crypto";

// No 0/O, 1/I/L: codes are read off a projector or a paper card.
const CLASS_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** 6-character class code, e.g. "K7M2QX". */
export function generateClassCode() {
  return Array.from({ length: 6 }, () => CLASS_ALPHABET[randomInt(CLASS_ALPHABET.length)]).join("");
}

// Short, concrete, accent-free words a 6th grader can type without help.
const WORDS = [
  "abeille", "arbre", "ballon", "bateau", "biscuit", "bougie", "cactus", "camion",
  "canard", "carotte", "castor", "cerise", "chameau", "chapeau", "chateau", "citron",
  "colibri", "comete", "corail", "crayon", "dauphin", "domino", "dragon", "etoile",
  "falaise", "flamant", "fusee", "girafe", "glacier", "gorille", "guitare", "hibou",
  "iceberg", "igloo", "jaguar", "kayak", "koala", "lama", "lanterne", "lezard",
  "loutre", "lune", "marmotte", "meduse", "melon", "moulin", "nuage", "olive",
  "orage", "panda", "papillon", "phare", "pingouin", "piano", "planete", "pomme",
  "radis", "renard", "requin", "robot", "sapin", "soleil", "tigre", "tomate",
  "tortue", "trompette", "tulipe", "volcan", "voilier", "yeti", "zebre",
] as const;

/** Personal login code: word + 2 digits, e.g. "renard47". ~7,000 combinations. */
export function generateLoginCode() {
  const word = WORDS[randomInt(WORDS.length)];
  const digits = String(randomInt(10, 100));
  return `${word}${digits}`;
}

/**
 * Parse a pasted roster, one student per line: "Prénom Nom" or "Prénom N".
 * First token → first name, first letter of the last token → initial.
 * Lines starting with "#" and blank lines are ignored.
 */
export function parseRoster(text: string) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/\s+/g, " "))
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => {
      const parts = line.split(" ");
      const raw = parts[0].slice(0, 50);
      const firstName = raw.charAt(0).toLocaleUpperCase("fr") + raw.slice(1);
      const last = parts.length > 1 ? parts[parts.length - 1] : "";
      const lastInitial = last ? last.charAt(0).toLocaleUpperCase("fr") : "";
      return { firstName, lastInitial };
    });
}

/** 8-character invite code for a new staff account, e.g. "K7M2QXP4". */
export function generateInviteCode() {
  return Array.from({ length: 8 }, () => CLASS_ALPHABET[randomInt(CLASS_ALPHABET.length)]).join("");
}
