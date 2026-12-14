// Development aid: print a PDF's reconstructed lines (cells joined by " | ").
//   npx tsx apps/api/src/importers/debugLines.ts <file.pdf|file.zip> [entry-filter]
import { readFile } from "node:fs/promises";
import JSZip from "jszip";
import { pdfLines } from "./pdfText";

async function main(): Promise<void> {
  const [file, filter, password] = process.argv.slice(2);
  let data = new Uint8Array(await readFile(file));
  if (file.toLowerCase().endsWith(".zip")) {
    const zip = await JSZip.loadAsync(data);
    const entry = Object.values(zip.files).find((e) => !e.dir && (!filter || e.name.includes(filter)));
    if (!entry) throw new Error("No matching entry");
    data = await entry.async("uint8array");
  }
  for (const line of await pdfLines(data, password)) {
    console.log(`${line.page}:${Math.round(line.y)}  ${line.cells.map((c) => `${Math.round(c.x)}:${c.text}`).join(" | ")}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
