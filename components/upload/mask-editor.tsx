"use client";
// SCR-04 가림 화면의 한 쪽 편집기(PRD F-01-R2a, E1, AC-F01-19). 상태는 부모가 갖고, 여기서는 그리기와 입력만 한다.
// 주민등록번호 칸은 지우기 버튼이 없다(위치·크기만). 가린 곳이 0개면 "번호 없음" 확인을 보여 준다.
// 확인 필수 동안(MASK_CONFIRM_REQUIRED, 사용자 결정 2026-12-16)은 쪽마다 "가린 곳 확인" 칸을 보여 준다.
import { useRef, type PointerEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";
import { isLocked, type MaskRegion, type PageMaskState } from "@/lib/upload/regions";

export type MaskEditorProps = {
  pageNo: number;
  pageCount: number;
  width: number;
  height: number;
  mask: PageMaskState;
  templateFound: boolean;
  selectedId: string | null;
  /** 이 기기 안에서만 그리는 미리보기(canvas). 테스트에서는 빈 자리. */
  preview: ReactNode;
  onSelect: (id: string) => void;
  onMove: (id: string, dx: number, dy: number) => void;
  onResize: (id: string, dw: number, dh: number) => void;
  onRemove: (id: string) => void;
  onAdd: () => void;
  onConfirmNoNumber: (confirmed: boolean) => void;
  /** 가린 곳 확인 칸을 보일지(MASK_CONFIRM_REQUIRED). */
  confirmRequired: boolean;
  onConfirmMask: (confirmed: boolean) => void;
};

export function regionLabel(region: MaskRegion, regions: readonly MaskRegion[]): string {
  if (region.kind !== "manual") return ko.demo.mask.regionLabels[region.kind];
  const n = regions.filter((r) => r.kind === "manual").indexOf(region) + 1;
  return `${ko.demo.mask.regionLabels.manual} ${n}`;
}

const pct = (value: number, total: number) => `${(value / total) * 100}%`;

export function MaskEditor(props: MaskEditorProps) {
  const { width, height, mask, selectedId } = props;
  const frame = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; x: number; y: number } | null>(null);
  const selected = mask.regions.find((r) => r.id === selectedId) ?? null;
  const step = Math.max(2, Math.round(width * 0.01));

  /** 화면 픽셀 이동을 이미지 픽셀로 바꾼다. */
  const toImage = (dxScreen: number, dyScreen: number) => {
    const rect = frame.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return { dx: 0, dy: 0 };
    return { dx: (dxScreen * width) / rect.width, dy: (dyScreen * height) / rect.height };
  };

  const onPointerDown = (id: string) => (e: PointerEvent<HTMLButtonElement>) => {
    props.onSelect(id);
    drag.current = { id, x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d) return;
    const { dx, dy } = toImage(e.clientX - d.x, e.clientY - d.y);
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    props.onMove(d.id, Math.round(dx), Math.round(dy));
    drag.current = { id: d.id, x: e.clientX, y: e.clientY };
  };
  const endDrag = () => {
    drag.current = null;
  };

  return (
    <section aria-labelledby="mask-page" className="flex flex-col gap-3">
      <h2 id="mask-page" className="text-lg font-semibold">
        {ko.demo.mask.pageOf(props.pageNo, props.pageCount)}
      </h2>
      <p className="rounded-lg bg-accent p-3 text-accent-foreground">
        {props.templateFound ? ko.demo.mask.templateFound : ko.demo.mask.noTemplate}
      </p>

      <div
        ref={frame}
        className="relative w-full touch-none overflow-hidden rounded-lg border bg-white"
        style={{ aspectRatio: `${width} / ${height}` }}
      >
        <div className="absolute inset-0" aria-label={ko.demo.mask.previewLabel(props.pageNo)} role="img">
          {props.preview}
        </div>
        {mask.regions.map((r) => (
          <button
            key={r.id}
            type="button"
            data-region={r.kind}
            aria-label={regionLabel(r, mask.regions)}
            aria-pressed={r.id === selectedId}
            onPointerDown={onPointerDown(r.id)}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            className={`absolute cursor-move bg-black ${r.id === selectedId ? "outline outline-4 outline-ring" : ""}`}
            style={{ left: pct(r.x, width), top: pct(r.y, height), width: pct(r.w, width), height: pct(r.h, height) }}
          />
        ))}
      </div>

      <p className="text-muted-foreground">{ko.demo.mask.fixedArea}</p>
      <p className="text-muted-foreground">{ko.demo.mask.selectHint}</p>

      {selected && (
        <div className="flex flex-col gap-2 rounded-lg border p-3" data-testid="region-controls">
          <p className="font-semibold">{ko.demo.mask.selected(regionLabel(selected, mask.regions))}</p>
          <div className="grid grid-cols-4 gap-2">
            <Button type="button" variant="outline" onClick={() => props.onMove(selected.id, -step, 0)}>
              {ko.demo.mask.move.left}
            </Button>
            <Button type="button" variant="outline" onClick={() => props.onMove(selected.id, 0, -step)}>
              {ko.demo.mask.move.up}
            </Button>
            <Button type="button" variant="outline" onClick={() => props.onMove(selected.id, 0, step)}>
              {ko.demo.mask.move.down}
            </Button>
            <Button type="button" variant="outline" onClick={() => props.onMove(selected.id, step, 0)}>
              {ko.demo.mask.move.right}
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="outline" onClick={() => props.onResize(selected.id, step * 2, step)}>
              {ko.demo.mask.bigger}
            </Button>
            <Button type="button" variant="outline" onClick={() => props.onResize(selected.id, -step * 2, -step)}>
              {ko.demo.mask.smaller}
            </Button>
          </div>
          {!isLocked(selected) && (
            <Button type="button" variant="outline" onClick={() => props.onRemove(selected.id)}>
              {ko.demo.mask.remove}
            </Button>
          )}
        </div>
      )}

      <Button type="button" variant="secondary" onClick={props.onAdd}>
        {ko.demo.mask.addArea}
      </Button>

      {mask.regions.length === 0 && (
        <label className="flex min-h-12 items-center gap-3 rounded-lg border p-3">
          <input
            type="checkbox"
            name="no_identifier"
            className="size-6"
            checked={mask.noIdentifierConfirmed}
            onChange={(e) => props.onConfirmNoNumber(e.target.checked)}
          />
          <span>
            <span className="block font-semibold">{ko.demo.mask.noNumber}</span>
            <span className="text-muted-foreground">{ko.demo.mask.noNumberHint}</span>
          </span>
        </label>
      )}

      {props.confirmRequired && (
        <label className="flex min-h-12 items-center gap-3 rounded-lg border-2 border-primary p-3" data-testid="mask-confirm">
          <input
            type="checkbox"
            name="mask_confirmed"
            className="size-6"
            checked={mask.maskConfirmed}
            onChange={(e) => props.onConfirmMask(e.target.checked)}
          />
          <span>
            <span className="block font-semibold">{ko.demo.mask.confirmCovered}</span>
            <span className="text-muted-foreground">{ko.demo.mask.confirmCoveredHint}</span>
          </span>
        </label>
      )}
    </section>
  );
}
