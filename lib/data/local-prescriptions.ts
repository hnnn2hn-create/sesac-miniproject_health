import "server-only";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FieldRow } from "@/lib/extraction/validate";
import type { ConfirmationPlan } from "@/lib/records/confirm";

const directory = () => join(process.cwd(), ".data", "local-prescriptions");
export const isLocalPrescriptionId = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id);

export type LocalPrescription = {
  id: string;
  createdAt: string;
  draft?: { id: string; rows: FieldRow[]; source?: "ollama" };
  confirmed?: { at: string; plan: ConfirmationPlan };
};

export function isLocalRecordsRequest(host: string | null) {
  return process.env.HEALTH_NAVI_LOCAL === "1" && host === "127.0.0.1:3210";
}

export function readLocalPrescription(id: string): LocalPrescription | null {
  if (!isLocalPrescriptionId(id)) return null;
  try {
    return JSON.parse(readFileSync(join(directory(), id, "record.json"), "utf8")) as LocalPrescription;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return null;
  }
}

export function listLocalPrescriptions() {
  mkdirSync(directory(), { recursive: true });
  return readdirSync(directory()).flatMap((id) => {
    const record = readLocalPrescription(id);
    return record ? [record] : [];
  }).sort((a, b) => {
    const pendingFirst = Number(Boolean(a.confirmed)) - Number(Boolean(b.confirmed));
    if (pendingFirst) return pendingFirst;
    const dateA = a.confirmed?.plan.records.find((row) => row.record_type === "prescription")?.occurred_on ?? "";
    const dateB = b.confirmed?.plan.records.find((row) => row.record_type === "prescription")?.occurred_on ?? "";
    return dateB.localeCompare(dateA) || b.createdAt.localeCompare(a.createdAt);
  });
}

export function readLocalPrescriptionImage(id: string) {
  if (!isLocalPrescriptionId(id)) return null;
  return readLocalPrescription(id) ? readFileSync(join(directory(), id, "masked.jpg")) : null;
}

export function writeLocalPrescription(record: LocalPrescription) {
  if (!isLocalPrescriptionId(record.id)) throw new Error("invalid_local_record_id");
  const path = join(directory(), record.id);
  const temp = join(path, randomUUID() + ".tmp");
  writeFileSync(temp, JSON.stringify(record), { encoding: "utf8", flag: "wx" });
  renameSync(temp, join(path, "record.json"));
}

export function createLocalPrescription(id: string, jpeg: Uint8Array) {
  if (!isLocalPrescriptionId(id)) throw new Error("invalid_local_record_id");
  const record: LocalPrescription = { id, createdAt: new Date().toISOString() };
  const path = join(directory(), record.id);
  mkdirSync(directory(), { recursive: true });
  mkdirSync(path);
  writeFileSync(join(path, "masked.jpg"), jpeg, { flag: "wx" });
  writeLocalPrescription(record);
  return record.id;
}
