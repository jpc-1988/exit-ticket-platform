import { describe, expect, it } from "vitest";
import { citedSlides, slidesOutOfRange } from "../slide-refs";

describe("citedSlides", () => {
  it("reads French, English and Spanish references", () => {
    expect(citedSlides("Sur la carte des forêts (diapositive 2), que vois-tu ?")).toEqual([2]);
    expect(citedSlides("Look at the population graph on slide 4.")).toEqual([4]);
    expect(citedSlides("En el mapa de la diapositiva 7…")).toEqual([7]);
    expect(citedSlides("Revois la diapo 3.")).toEqual([3]);
  });

  it("reads lists and ranges", () => {
    expect(citedSlides("les diapositives 2 et 4")).toEqual([2, 4]);
    expect(citedSlides("slides 2, 4 and 6")).toEqual([2, 4, 6]);
    expect(citedSlides("diapositives 3 à 5")).toEqual([3, 4, 5]);
    expect(citedSlides("slides 10–12")).toEqual([10, 11, 12]);
  });

  it("collects across texts without duplicates", () => {
    expect(citedSlides("diapositive 2", null, "slide 2 and slide 9", undefined)).toEqual([2, 9]);
  });

  it("ignores numbers that are not slide references", () => {
    expect(citedSlides("La population passe de 42 à 73 millions entre 1000 et 1300.")).toEqual([]);
    expect(citedSlides("Diapositive suivante : 4 étapes")).toEqual([]);
  });
});

describe("slidesOutOfRange", () => {
  it("keeps only numbers outside the range", () => {
    expect(slidesOutOfRange([2, 4, 9], 2, 6)).toEqual([9]);
    expect(slidesOutOfRange([1], 2, 6)).toEqual([1]);
    expect(slidesOutOfRange([], 2, 6)).toEqual([]);
  });
});

describe("other class languages", () => {
  it("reads German and Portuguese references", () => {
    expect(citedSlides("Die Karte auf Folie 5")).toEqual([5]);
    expect(citedSlides("o mapa do diapositivo 3")).toEqual([3]);
  });
});
