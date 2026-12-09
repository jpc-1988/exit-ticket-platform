/**
 * « À suivre » shows one row per student and reason, not one per quiz: after
 * 4 lessons of the 8A stress test one student had 4 « deux vérifications
 * échouées » rows and another 3 « pas fait » rows. Pure, tested.
 */
export function groupByStudent<T extends { studentId: string | null }>(rows: T[]): { studentId: string | null; rows: T[] }[] {
  const out: { studentId: string | null; rows: T[] }[] = [];
  for (const r of rows) {
    const g = out.find((x) => x.studentId === r.studentId);
    if (g) g.rows.push(r);
    else out.push({ studentId: r.studentId, rows: [r] });
  }
  return out;
}
