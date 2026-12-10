import { describe, expect, it } from "vitest";
import { flagsTeacher, mergeRefs, recheckToRewrite, withCopies } from "../exercises/verdict";

describe("flagsTeacher", () => {
  it("never flags a passed set", () => expect(flagsTeacher({ ok: true })).toBe(false));
  it("flags a wrong key or fact", () => expect(flagsTeacher({ ok: false, serious: true, problem: "clé" })).toBe(true));
  it("keeps form-only leftovers off À suivre", () => expect(flagsTeacher({ ok: false, serious: false, problem: "plus longue" })).toBe(false));
  it("keeps word-overlap-only failures off À suivre", () => expect(flagsTeacher({ ok: false, modelOk: true, copies: 1 })).toBe(false));
  it("counts an unknown severity as serious", () => expect(flagsTeacher({ ok: false, problem: "?" })).toBe(true));
});

describe("withCopies", () => {
  it("leaves a verdict without copies as it is", () => expect(withCopies({ ok: true, serious: false }, [])).toEqual({ ok: true, serious: false, copies: 0 }));
  it("fails a set the model passed, without flagging the teacher", () => {
    const v = withCopies({ ok: true, serious: false }, ["copy"]);
    expect(v).toMatchObject({ ok: false, modelOk: true, serious: false, copies: 1, problem: "copy" });
    expect(flagsTeacher(v)).toBe(false);
  });
  it("keeps the model's severity when it also found form problems", () => {
    const v = withCopies({ ok: false, serious: false, problem: "too close" }, ["copy"]);
    expect(v.problem).toBe("too close\ncopy");
    expect(flagsTeacher(v)).toBe(false);
  });
  it("still flags a serious problem found next to a copy", () => expect(flagsTeacher(withCopies({ ok: false, serious: true, problem: "key" }, ["copy"]))).toBe(true));
  it("adds a slide-number note without counting it as a copy or making it serious", () => {
    const v = withCopies({ ok: true, serious: false }, [], ["slide"]);
    expect(v).toMatchObject({ ok: false, modelOk: true, serious: false, copies: 0, problem: "slide" });
    expect(flagsTeacher(v)).toBe(false);
  });
});

describe("recheckToRewrite", () => {
  const refs = [{ round: 2, question: 1 }, { round: 1, question: 1 }, { round: 1, question: 1 }];
  it("rewrites re-check questions that repeat the quiz when nothing serious is left", () =>
    expect(recheckToRewrite({ ok: false, serious: false, reworded: refs })).toEqual([{ round: 1, question: 1 }, { round: 2, question: 1 }]));
  it("leaves a serious problem to the teacher's flag", () => expect(recheckToRewrite({ ok: false, serious: true, reworded: refs })).toEqual([]));
  it("counts an unknown severity as serious", () => expect(recheckToRewrite({ ok: false, reworded: refs })).toEqual([]));
  it("does nothing for a passed set or without repeated questions", () => {
    expect(recheckToRewrite({ ok: true, serious: false, reworded: refs })).toEqual([]);
    expect(recheckToRewrite({ ok: false, serious: false })).toEqual([]);
  });
});

describe("mergeRefs", () => {
  it("joins the reviewer's list and the code's, without doubles or impossible numbers", () =>
    expect(mergeRefs([{ round: 1, question: 5 }, { round: 0, question: 1 }], undefined, [{ round: 1, question: 5 }, { round: 1, question: 2 }])).toEqual([
      { round: 1, question: 2 },
      { round: 1, question: 5 },
    ]));
});
