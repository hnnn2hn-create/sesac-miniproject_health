// @ts-check
// pdf.js가 브라우저에서 쓰는 파일을 public/pdfjs로 복사한다(PRD 9장 "PDF 래스터화" 행).
// 작업자(worker) 파일과, 글꼴이 들어 있지 않은 한글 PDF를 위한 cmaps·standard_fonts, 이미지 디코더 wasm.
// npm run dev·build 전에 자동으로 실행된다(predev·prebuild). 복사본은 저장소에 넣지 않는다(.gitignore).
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const src = join(root, "node_modules", "pdfjs-dist");
const dest = join(root, "public", "pdfjs");

rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
cpSync(join(src, "build", "pdf.worker.min.mjs"), join(dest, "pdf.worker.min.mjs"));
for (const dir of ["cmaps", "standard_fonts", "wasm"]) {
  cpSync(join(src, dir), join(dest, dir), { recursive: true });
}
console.log("pdf.js 파일 복사: public/pdfjs");
