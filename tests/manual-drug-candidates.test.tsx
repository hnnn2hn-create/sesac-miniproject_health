// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ManualScreen } from "@/components/demo/screens/manual";

beforeEach(() => vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true));
afterEach(() => vi.unstubAllGlobals());

it("약 이름 후보는 직접 입력 칸만 채우고 가린 원문은 서명 URL로 연다", async () => {
  const node = document.body.appendChild(document.createElement("div"));
  const root = createRoot(node);
  const save = vi.fn(async () => ({ ok: false as const, code: "invalid" }));
  const fetchPage = vi.fn(async () => ({ ok: true, json: async () => ({ url: "https://example.com/masked.jpg" }) }));
  vi.stubGlobal("fetch", fetchPage);

  try {
    await act(async () => root.render(
      <ManualScreen documentId="doc" documentType="prescription" pages={[{ id: "masked-page", page_no: 1 }]}
        canEdit drugCatalog={[{ name: "디낙스정50밀리그램", strength: "50mg" }]} save={save} reviewHref="/review" />,
    ));
    const input = node.querySelector<HTMLInputElement>('input[name="items[0].drug_name"]')!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setValue.call(input, "디낙스");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const candidate = [...node.querySelectorAll("button")].find((button) => button.textContent?.includes("디낙스정50밀리그램"));
    expect(candidate?.type).toBe("button");
    act(() => candidate!.click());
    expect(input.value).toBe("디낙스정50밀리그램");
    expect(save).not.toHaveBeenCalled();

    await act(async () => {
      node.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(save).toHaveBeenCalledWith({
      document_id: "doc", values: { "items[0].drug_name": "디낙스정50밀리그램" }, items: 1, source_page: 1,
    });

    await act(async () => node.querySelector<HTMLButtonElement>('[data-page-id="masked-page"]')!.click());
    expect(fetchPage).toHaveBeenCalledWith("/api/pages/masked-page/url", { cache: "no-store" });
    expect(node.querySelector("img")?.getAttribute("src")).toBe("https://example.com/masked.jpg");
  } finally {
    act(() => root.unmount());
    node.remove();
  }
});
