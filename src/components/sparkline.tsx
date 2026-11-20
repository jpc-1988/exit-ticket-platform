/** Score curve (0–100 %) over a student's quizzes; gaps for absences. */
export function Sparkline({ values, width = 120, height = 28, label = "" }: { values: (number | null)[]; width?: number; height?: number; label?: string }) {
  const pts = values.map((v, i) => ({ v, x: values.length > 1 ? (i / (values.length - 1)) * (width - 6) + 3 : width / 2 }));
  const y = (v: number) => height - 3 - (v / 100) * (height - 6);
  const segments: string[] = [];
  let cur = "";
  for (const p of pts) {
    if (p.v === null) {
      if (cur) segments.push(cur);
      cur = "";
      continue;
    }
    cur += `${cur ? "L" : "M"}${p.x.toFixed(1)},${y(p.v).toFixed(1)}`;
  }
  if (cur) segments.push(cur);
  const last = [...pts].reverse().find((p) => p.v !== null);
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} className="overflow-visible">
      <line x1="0" x2={width} y1={y(80)} y2={y(80)} className="stroke-green-200" strokeDasharray="2 2" />
      <line x1="0" x2={width} y1={y(50)} y2={y(50)} className="stroke-amber-200" strokeDasharray="2 2" />
      {segments.map((d, i) => (
        <path key={i} d={d} fill="none" className="stroke-blue-700" strokeWidth="1.75" />
      ))}
      {pts.map((p, i) => (p.v === null ? null : <circle key={i} cx={p.x} cy={y(p.v)} r={p === last ? 2.5 : 1.5} className="fill-blue-800" />))}
    </svg>
  );
}
