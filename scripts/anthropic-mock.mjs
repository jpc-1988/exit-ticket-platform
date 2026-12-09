// Local stand-in for the Anthropic Messages API, for end-to-end tests at no cost (see docs/staging.md).
// Answers every request with a JSON object built from output_config.format.schema; field names the
// app relies on (objective_key, error_key, position…) get values that match supabase/seed.sql.
import http from "node:http";
let n = 0;
const log = [];
function gen(s, path = "") {
  if (!s) return "x";
  if (s.anyOf) return gen(s.anyOf.find((x) => x.type !== "null") ?? s.anyOf[0], path);
  const key = path.split(".").pop().replace(/\[\d+\]$/, "");
  const idx = Number((path.match(/\[(\d+)\][^[]*$/) || [])[1] ?? 0);
  if (key === "objective_key") return "o1";
  if (key === "error_key") return "e_nil";
  if (key === "position") return 2;
  if (key === "option") return idx + 1;
  if (key === "source_slides") return [1];
  if (key === "action") return "update";
  // Short-answer grades: numbered like the answers sent (two per call, so larger classes exercise the retry).
  if (key === "id" && path.includes("grades")) return String(idx + 1);
  if (s.enum) return s.enum[0];
  if (s.const !== undefined) return s.const;
  const t = Array.isArray(s.type) ? s.type.find((x) => x !== "null") : s.type;
  if (t === "object" || s.properties) {
    const o = {};
    for (const [k, v] of Object.entries(s.properties ?? {})) o[k] = gen(v, path + "." + k);
    return o;
  }
  if (t === "array") {
    if (key === "source_slides") return [1];
    if (key === "misconceptions" && s.items?.properties) return [0,1,2].map((i) => gen(s.items, path + `[${i}]`));
    if (key === "changes") return [gen(s.items, path + "[0]")];
    const len = /options|option_feedback|recheck/.test(path) ? (path.endsWith("recheck") ? 5 : 4) : 2;
    return Array.from({ length: len }, (_, i) => gen(s.items, path + `[${i}]`));
  }
  if (t === "integer" || t === "number") return 0;
  if (t === "boolean") return true;
  return `Texte de test ${++n} (${path.split(".").pop()})`;
}
http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const b = body ? JSON.parse(body) : {};
    const schema = b.output_config?.format?.schema;
    const out = gen(schema);
    log.push({ at: new Date().toISOString(), url: req.url, model: b.model, system: String(b.system ?? "").slice(0, 120) });
    console.log(JSON.stringify(log.at(-1)));
    // MOCK_DELAY_MS: answer slowly, like the real API, to exercise claims and concurrent runs.
    setTimeout(() => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ id: "msg_mock", type: "message", role: "assistant", model: b.model, stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(out) }], usage: { input_tokens: 1000, output_tokens: 500 } }));
    }, Number(process.env.MOCK_DELAY_MS ?? 0));
  });
}).listen(4010, () => console.log("mock on 4010"));
