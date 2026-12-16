import { expect, it } from "vitest";
import { ko } from "@/lib/copy/ko";
import { violations } from "@/lib/copy/banned-phrases";

function scan(value: unknown, path = "ko"): string[] {
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([key, child]) => scan(child, path + "." + key));
  }
  // 템플릿 함수의 모든 분기에서 고정 문구를 검사한다.
  return violations(path, String(value));
}

it("AC-EXP-1 금지 표현이 있으면 문구 키를 출력한다", () => {
  expect(scan({ nested: { title: "청구 가능" } })).toEqual(["ko.nested.title · 청구 가능"]);
  expect(scan(ko)).toEqual([]);
});
