// Uploads the demo class's slide-deck files after 2-create-demo-account.sql has run
// (docs/demo-account.md). Signs in as the demo teacher with the public key: the storage
// policy lets a teacher write only under their own folder.
//
//   node scripts/demo-upload-deck.mjs <supabase url> <publishable key> <demo email> <demo password> <dir with the chunk PDFs>
import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";
import path from "node:path";

const [url, key, email, password, dir] = process.argv.slice(2);
if (!dir) {
  console.error("usage: node scripts/demo-upload-deck.mjs <url> <publishable key> <email> <password> <dir>");
  process.exit(2);
}
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const { error: authError } = await db.auth.signInWithPassword({ email, password });
if (authError) throw new Error(authError.message);
const { data: materials, error } = await db.from("materials").select("title, metadata");
if (error) throw new Error(error.message);
const paths = materials.flatMap((m) => (m.metadata?.chunks ?? []).map((c) => c.path));
for (const p of paths) {
  const file = path.join(dir, path.basename(p));
  const { error: upError } = await db.storage.from("materials").upload(p, fs.readFileSync(file), { contentType: "application/pdf", upsert: false });
  console.log(upError ? `  ${p}: ${upError.message}` : `  uploaded ${p}`);
}
