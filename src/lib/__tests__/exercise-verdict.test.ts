import { describe, expect, it } from "vitest";
import { flagsTeacher } from "../exercises/verdict";

describe("flagsTeacher", () => {
  it("never flags a passed set", () => expect(flagsTeacher({ ok: true })).toBe(false));
  it("flags a wrong key or fact", () => expect(flagsTeacher({ ok: false, serious: true, problem: "clé" })).toBe(true));
  it("keeps form-only leftovers off À suivre", () => expect(flagsTeacher({ ok: false, serious: false, problem: "plus longue" })).toBe(false));
  it("keeps word-overlap-only failures off À suivre", () => expect(flagsTeacher({ ok: false, modelOk: true, copies: 1 })).toBe(false));
  it("counts an unknown severity as serious", () => expect(flagsTeacher({ ok: false, problem: "?" })).toBe(true));
});
