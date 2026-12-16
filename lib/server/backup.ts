import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { readdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";

// HN01 | nonce (12) | 인증 태그 (16) | 암호문
const header = Buffer.from("HN01");

export function seal(sql: Buffer, key: Buffer) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  const data = Buffer.concat([cipher.update(sql), cipher.final()]);
  return Buffer.concat([header, nonce, cipher.getAuthTag(), data]);
}

export function unseal(file: Buffer, key: Buffer) {
  if (!file.subarray(0, 4).equals(header)) throw Error("백업 형식 오류");
  const cipher = createDecipheriv("aes-256-gcm", key, file.subarray(4, 16));
  cipher.setAuthTag(file.subarray(16, 32));
  return Buffer.concat([cipher.update(file.subarray(32)), cipher.final()]);
}

export function prune(dir: string, now: number) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const match = /^health-(\d{13})\.sql\.enc$/.exec(entry.name);
    if (entry.isFile() && match && now - Number(match[1]) >= 7 * 86400000) {
      unlinkSync(join(dir, entry.name));
    }
  }
}
