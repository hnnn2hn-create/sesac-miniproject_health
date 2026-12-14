// `npm run samples`: S1-3 확인용 가상 서류 샘플을 .data/samples에 만든다(실제 개인정보 없음, 사용자 결정 2026-12-14).
// - rx-template.jpg: 표준 처방전 서식(가상 이름·가상 번호). 템플릿 영역이 이름·주민등록번호 칸과 맞는다(AC-F01-18).
// - rot-*.jpg: 픽셀을 돌려 저장하고 EXIF 방향값으로 바로 세우게 한 사진 5개(S-03 회전).
// - pdf-*.pdf: 서식 이미지 + 글꼴을 넣지 않은 한글 글자(Adobe-Korea1 CMap) PDF 5개(S-03 PDF, 한글 PDF).
// - pdf-11pages.pdf: 페이지 수 제한(10쪽) 확인용.
// HEIC는 이 PC에 인코더가 없어 만들지 못한다(sharp 기본 빌드는 HEVC 저장 미지원). 실제 아이폰 HEIC 파일로 따로 확인한다.
// 모든 샘플 서식의 왼쪽 위에는 빨간 표시(60px)가 있어 바로 섰는지 확인할 수 있다.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { KR_PRESCRIPTION_V1 } from "@/lib/upload/templates";

export const SAMPLES_DIR = join(process.cwd(), ".data", "samples");
const W = 1414;
const H = 2000;
const MARKER = 60;

type FormData = { patient: string; rrn: string; clinic: string; drugs: string[]; issued: string };

const FORMS: FormData[] = [
  { patient: "홍길동", rrn: "991231-1000001", clinic: "가상내과의원", drugs: ["암로디핀베실산염정 5mg  1  1  30", "메트포르민염산염정 500mg  1  2  30"], issued: "2026-11-02" },
  { patient: "김가상", rrn: "880101-2000002", clinic: "가상정형외과", drugs: ["세레콕시브캡슐 200mg  1  2  7", "에페리손염산염정 50mg  1  3  7"], issued: "2026-11-20" },
  { patient: "이시험", rrn: "770707-1000003", clinic: "가상이비인후과", drugs: ["세티리진염산염정 10mg  1  1  5"], issued: "2026-12-01" },
  { patient: "박예시", rrn: "650505-2000004", clinic: "가상가정의학과", drugs: ["아토르바스타틴칼슘정 10mg  1  1  90"], issued: "2026-12-03" },
  { patient: "최표본", rrn: "550303-1000005", clinic: "가상피부과", drugs: ["로라타딘정 10mg  1  1  7", "베타메타손크림  1  2  7"], issued: "2026-12-10" },
];

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/** 템플릿 영역 비율(가림 칸)에 맞춰 이름·주민등록번호 값을 그린 표준 처방전 서식 SVG. */
function formSvg(f: FormData): string {
  const area = (kind: "rrn" | "name") => KR_PRESCRIPTION_V1.areas.find((a) => a.kind === kind)!;
  const box = (a: { x: number; y: number; w: number; h: number }) => ({
    x: a.x * W,
    y: a.y * H,
    w: a.w * W,
    h: a.h * H,
  });
  const name = box(area("name"));
  const rrn = box(area("rrn"));
  const text = (x: number, y: number, s: string, size = 34, weight = "normal") =>
    `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" font-family="Malgun Gothic, sans-serif" fill="#111">${esc(s)}</text>`;
  const rows = f.drugs.map((d, i) => text(90, 0.43 * H + i * 70, d, 32)).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <rect width="100%" height="100%" fill="#fff"/>
  <rect x="0" y="0" width="${MARKER}" height="${MARKER}" fill="#e00000"/>
  <text x="${W / 2}" y="${0.07 * H}" text-anchor="middle" font-size="64" font-weight="bold" font-family="Malgun Gothic, sans-serif" fill="#111">처 방 전</text>
  <rect x="${0.05 * W}" y="${0.12 * H}" width="${0.9 * W}" height="${0.2 * H}" fill="none" stroke="#111" stroke-width="3"/>
  ${text(0.07 * W, name.y + name.h * 0.65, "환자 성명")}
  <rect x="${name.x}" y="${name.y}" width="${name.w}" height="${name.h}" fill="none" stroke="#999" stroke-width="2"/>
  ${text(name.x + 20, name.y + name.h * 0.68, f.patient, 40)}
  ${text(0.505 * W, rrn.y + rrn.h * 0.65, "주민등록번호")}
  <rect x="${rrn.x}" y="${rrn.y}" width="${rrn.w}" height="${rrn.h}" fill="none" stroke="#999" stroke-width="2"/>
  ${text(rrn.x + 20, rrn.y + rrn.h * 0.68, f.rrn, 40)}
  ${text(0.07 * W, 0.255 * H, `의료기관 명칭  ${f.clinic}`)}
  ${text(0.07 * W, 0.295 * H, `교부 연월일  ${f.issued}`)}
  ${text(0.07 * W, 0.38 * H, "처방 의약품의 명칭   1회 투약량   1일 투여횟수   총 투약일수", 30, "bold")}
  ${rows}
  ${text(0.07 * W, 0.93 * H, "가상 샘플 · 실제 개인정보 아님", 28)}
</svg>`;
}

async function formJpeg(f: FormData): Promise<Buffer> {
  return sharp(Buffer.from(formSvg(f))).flatten({ background: "#fff" }).jpeg({ quality: 92 }).toBuffer();
}

/** 저장 픽셀 회전 각도와 EXIF 방향값(보여 줄 때 바로 서도록). */
const ROTATIONS: { orientation: 3 | 6 | 8; storeAngle: number }[] = [
  { orientation: 6, storeAngle: 270 },
  { orientation: 3, storeAngle: 180 },
  { orientation: 8, storeAngle: 90 },
  { orientation: 6, storeAngle: 270 },
  { orientation: 8, storeAngle: 90 },
];

const utf16Hex = (s: string) =>
  [...s].map((c) => c.charCodeAt(0).toString(16).padStart(4, "0")).join("").toUpperCase();

/**
 * A4 페이지마다 서식 JPEG를 꽉 채워 그리고, 아래쪽에 글꼴을 넣지 않은 한글 한 줄(HYGoThic-Medium, UniKS-UCS2-H)을 쓴 PDF.
 * pdf.js는 이 글자를 그리려면 cMapUrl의 CMap이 필요하다(PRD 9장 PDF 래스터화 행).
 */
function makePdf(pages: { jpeg: Buffer; width: number; height: number }[], caption: string): Buffer {
  const chunks: Buffer[] = [];
  const offsets: number[] = [];
  let size = 0;
  const push = (b: Buffer | string) => {
    const buf = typeof b === "string" ? Buffer.from(b, "latin1") : b;
    chunks.push(buf);
    size += buf.length;
  };
  const obj = (n: number, body: (Buffer | string)[]) => {
    offsets[n] = size;
    push(`${n} 0 obj\n`);
    for (const b of body) push(b);
    push("\nendobj\n");
  };
  const PW = 595.28;
  const PH = 841.89;
  const pageObj = (i: number) => 6 + i * 3;
  push("%PDF-1.7\n%\xE2\xE3\xCF\xD3\n");
  obj(1, ["<< /Type /Catalog /Pages 2 0 R >>"]);
  obj(2, [`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${pageObj(i)} 0 R`).join(" ")}] >>`]);
  obj(3, ["<< /Type /Font /Subtype /Type0 /BaseFont /HYGoThic-Medium /Encoding /UniKS-UCS2-H /DescendantFonts [4 0 R] >>"]);
  obj(4, [
    "<< /Type /Font /Subtype /CIDFontType0 /BaseFont /HYGoThic-Medium /CIDSystemInfo << /Registry (Adobe) /Ordering (Korea1) /Supplement 1 >> /FontDescriptor 5 0 R /DW 1000 >>",
  ]);
  obj(5, [
    "<< /Type /FontDescriptor /FontName /HYGoThic-Medium /Flags 4 /FontBBox [0 -148 1001 880] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 880 /StemV 93 >>",
  ]);
  pages.forEach((p, i) => {
    const n = pageObj(i);
    const content = `q ${PW} 0 0 ${PH} 0 0 cm /Im1 Do Q\nBT /F1 14 Tf 40 30 Td <${utf16Hex(`${caption} ${i + 1}쪽`)}> Tj ET\n`;
    obj(n, [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /Font << /F1 3 0 R >> /XObject << /Im1 ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`,
    ]);
    obj(n + 1, [`<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n`, content, "endstream"]);
    obj(n + 2, [
      `<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`,
      p.jpeg,
      "\nendstream",
    ]);
  });
  const count = offsets.length;
  const xref = size;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let n = 1; n < count; n += 1) push(`${String(offsets[n]).padStart(10, "0")} 00000 n \n`);
  push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return Buffer.concat(chunks);
}

export type SampleEntry = {
  file: string;
  kind: "template" | "rotated" | "pdf" | "pdf_limit";
  /** 정규화 뒤 기대 페이지 수(제한 확인용은 0 = 거부). */
  pages: number;
  /** 바로 선 서식 크기(가로 < 세로). */
  upright: { width: number; height: number };
  orientation?: number;
};

async function main() {
  rmSync(SAMPLES_DIR, { recursive: true, force: true });
  mkdirSync(SAMPLES_DIR, { recursive: true });
  const jpegs = await Promise.all(FORMS.map(formJpeg));
  const manifest: SampleEntry[] = [];
  const upright = { width: W, height: H };

  writeFileSync(join(SAMPLES_DIR, "rx-template.jpg"), jpegs[0]);
  manifest.push({ file: "rx-template.jpg", kind: "template", pages: 1, upright });

  for (const [i, r] of ROTATIONS.entries()) {
    const file = `rot-${i + 1}-o${r.orientation}.jpg`;
    const stored = await sharp(jpegs[i]).rotate(r.storeAngle).withMetadata({ orientation: r.orientation }).jpeg({ quality: 92 }).toBuffer();
    writeFileSync(join(SAMPLES_DIR, file), stored);
    manifest.push({ file, kind: "rotated", pages: 1, upright, orientation: r.orientation });
  }

  const pageCounts = [1, 1, 2, 3, 1];
  for (const [i, count] of pageCounts.entries()) {
    const file = `pdf-${i + 1}.pdf`;
    const pages = Array.from({ length: count }, (_, k) => ({ jpeg: jpegs[(i + k) % jpegs.length], width: W, height: H }));
    writeFileSync(join(SAMPLES_DIR, file), makePdf(pages, "가상 처방전 샘플"));
    manifest.push({ file, kind: "pdf", pages: count, upright });
  }
  const eleven = Array.from({ length: 11 }, (_, k) => ({ jpeg: jpegs[k % jpegs.length], width: W, height: H }));
  writeFileSync(join(SAMPLES_DIR, "pdf-11pages.pdf"), makePdf(eleven, "페이지 제한 확인"));
  manifest.push({ file: "pdf-11pages.pdf", kind: "pdf_limit", pages: 0, upright });

  writeFileSync(join(SAMPLES_DIR, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`샘플 ${manifest.length}개를 ${SAMPLES_DIR}에 만들었습니다(가상 데이터).`);
}

await main();
