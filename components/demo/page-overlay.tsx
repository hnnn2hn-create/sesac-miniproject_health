"use client";
// [MVP 전용 — 0b B-0에서 삭제] 원본(가린 사진) 페이지 보기: 화면 위 전체 화면 창, 두 손가락 확대(S2-2 결정 ④).
// 이미지 주소는 /api/pages/<id>/url에서 받는다(can_view_page 확인 뒤 30초 서명 URL, F-03-R2·F-04-R8. 시연은 시연 이미지 경로).
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";

type Page = { id: string; page_no: number };

export function PageOverlay({ page, pageNo, onClose }: { page: Page | undefined; pageNo: number; onClose: () => void }) {
  const [zoom, setZoom] = useState(1);
  const [src, setSrc] = useState<string | null | "loading">(page ? "loading" : null);

  useEffect(() => {
    if (!page) return;
    let alive = true;
    fetch(`/api/pages/${encodeURIComponent(page.id)}/url`, { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ url?: unknown }>) : null))
      .then((body) => alive && setSrc(typeof body?.url === "string" ? body.url : null))
      .catch(() => alive && setSrc(null));
    return () => {
      alive = false;
    };
  }, [page]);

  const title = ko.demo.review.overlay.title(pageNo);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex flex-col bg-black/90 text-white"
      data-testid="original-overlay"
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <div className="flex items-center justify-between gap-2 p-3">
        <p className="font-semibold">{title}</p>
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" onClick={() => setZoom((z) => Math.max(1, z - 0.5))}>
            {ko.demo.review.overlay.zoomOut}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setZoom((z) => Math.min(4, z + 0.5))}>
            {ko.demo.review.overlay.zoomIn}
          </Button>
          <Button size="sm" autoFocus onClick={onClose}>
            {ko.demo.review.overlay.close}
          </Button>
        </div>
      </div>
      <p className="px-3 text-sm">{ko.demo.review.overlay.hint}</p>
      {/* touch-action: pinch-zoom으로 휴대폰에서 두 손가락 확대를 허용한다(라이브러리 없음). */}
      <div className="flex-1 overflow-auto p-3" style={{ touchAction: "pinch-zoom pan-x pan-y" }}>
        {src === "loading" ? null : src ? (
          // eslint-disable-next-line @next/next/no-img-element -- 30초 서명 URL이라 next/image 최적화를 거치지 않는다
          <img src={src} alt={title} style={{ width: `${zoom * 100}%`, maxWidth: "none" }} />
        ) : (
          <p>{ko.demo.review.overlay.none}</p>
        )}
      </div>
    </div>
  );
}

/** "원본 N쪽" 버튼 목록. 닫으면 누른 버튼으로 초점을 돌려준다. */
export function OriginalPageLinks({ pages }: { pages: Page[] }) {
  const [open, setOpen] = useState<Page | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  if (pages.length === 0) return <p className="text-muted-foreground">{ko.demo.record.noOriginal}</p>;
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {pages.map((p) => (
          <Button
            key={p.id}
            variant="outline"
            data-page-id={p.id}
            onClick={(e) => {
              opener.current = e.currentTarget;
              setOpen(p);
            }}
          >
            {ko.demo.review.sourcePage(p.page_no)}
          </Button>
        ))}
      </div>
      {open && (
        <PageOverlay
          page={open}
          pageNo={open.page_no}
          onClose={() => {
            setOpen(null);
            requestAnimationFrame(() => opener.current?.focus());
          }}
        />
      )}
    </>
  );
}
