import { describe, expect, it } from "vitest";
import { contentWords, overlap, recheckCopies } from "@/lib/exercises/overlap";

const quiz = [
  "Entre quels fleuves se trouve la Mésopotamie ?",
  "À quoi sert d'abord l'écriture en Mésopotamie ?",
  "Quand l'écriture apparaît-elle à Uruk ?",
];

describe("contentWords", () => {
  it("drops accents, case, punctuation, short and stop words", () => {
    expect([...contentWords("À quoi sert d'abord l'écriture en Mésopotamie ?")].sort()).toEqual(["abord", "ecriture", "mesopotamie", "sert"]);
  });
});

describe("overlap", () => {
  it("is 1 for the same question reworded slightly", () => {
    expect(overlap("Entre quels fleuves se trouve la Mésopotamie ?", "La Mésopotamie se trouve entre quels fleuves ?")).toBe(1);
  });
  it("is low for a new question on the same idea", () => {
    expect(overlap("Un scribe note 40 sacs d'orge sur une tablette. Pourquoi ?", quiz[1])).toBeLessThan(0.5);
  });
});

describe("recheckCopies", () => {
  it("finds a reworded quiz question and leaves new ones", () => {
    const rounds = [
      {
        recheck: [
          { prompt: "Pourquoi un scribe d'Uruk grave-t-il le nombre de moutons d'un troupeau ?" },
          { prompt: "En Mésopotamie, à quoi sert d'abord l'écriture ?" },
        ],
      },
      { recheck: [{ prompt: "Qui ?" }] },
    ];
    expect(recheckCopies(rounds, quiz)).toEqual([{ round: 1, question: 2, quizIndex: 1, overlap: 1 }]);
  });
  it("ignores rounds without a re-check", () => {
    expect(recheckCopies([{}], quiz)).toEqual([]);
  });
});
