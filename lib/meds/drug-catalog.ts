import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseDrugCsv } from "@/lib/eval/drugs";

export async function readPrescriptionDrugCatalog() {
  const csv = await readFile(join(process.cwd(), "eval/drugs/hira-sample.csv"), "utf8").catch(() => "");
  return parseDrugCsv(csv).map(({ name, strength }) => ({ name, strength }));
}
