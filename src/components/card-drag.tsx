import { useEffect, useRef } from "react";

type DragApi = {
  canDrag: (el: HTMLElement) => boolean;
  stackFrom: (el: HTMLElement) => HTMLElement[];
  onDrop: (el: HTMLElement, x: number, y: number, under: Element | null) => void;
  onTap: (el: HTMLElement, dbl: boolean) => void;
};

export function useCardDrag(apiRef: { current: DragApi }) {
  const dragRef = useRef<{
    card: HTMLElement;
    x: number;
    y: number;
    pid: number;
    moved: boolean;
    dx: number;
    dy: number;
    ghost?: HTMLDivElement;
    nodes: HTMLElement[];
  } | null>(null);
  const clickTimer = useRef<number | null>(null);

  useEffect(() => {
    const opts: AddEventListenerOptions = { capture: true };

    function clearGhost() {
      document.querySelectorAll(".drag-ghost").forEach((n) => n.remove());
      document.querySelectorAll(".drag-card.is-lift").forEach((n) => n.classList.remove("is-lift"));
    }

    function end(e: PointerEvent | null, commit: boolean) {
      const drag = dragRef.current;
      if (!drag) return;
      if (e && e.pointerId !== drag.pid) return;
      dragRef.current = null;
      clearGhost();
      if (!commit) return;
      if (drag.moved && e) {
        drag.nodes.forEach((n) => {
          n.style.pointerEvents = "none";
        });
        const under = document.elementFromPoint(e.clientX, e.clientY);
        drag.nodes.forEach((n) => {
          n.style.pointerEvents = "";
        });
        apiRef.current.onDrop(drag.card, e.clientX, e.clientY, under);
        return;
      }
      const card = drag.card;
      if (!card.isConnected) return;
      if (clickTimer.current) {
        window.clearTimeout(clickTimer.current);
        clickTimer.current = null;
        apiRef.current.onTap(card, true);
        return;
      }
      clickTimer.current = window.setTimeout(() => {
        clickTimer.current = null;
        if (card.isConnected) apiRef.current.onTap(card, false);
      }, 240);
    }

    function down(e: PointerEvent) {
      if (e.button !== 0) return;
      const card = (e.target as Element | null)?.closest?.(".drag-card") as HTMLElement | null;
      if (!card || !apiRef.current.canDrag(card)) return;
      e.preventDefault();
      clearGhost();
      dragRef.current = { card, x: e.clientX, y: e.clientY, pid: e.pointerId, moved: false, dx: 0, dy: 0, nodes: [] };
    }

    function move(e: PointerEvent) {
      const drag = dragRef.current;
      if (!drag || e.pointerId !== drag.pid) return;
      e.preventDefault();
      if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 4) {
        drag.moved = true;
        if (clickTimer.current) {
          window.clearTimeout(clickTimer.current);
          clickTimer.current = null;
        }
        const src = drag.card.getBoundingClientRect();
        const nodes = apiRef.current.stackFrom(drag.card);
        drag.nodes = nodes;
        nodes.forEach((n) => n.classList.add("is-lift"));
        const ghost = document.createElement("div");
        ghost.className = "drag-ghost";
        ghost.style.width = `${src.width}px`;
        nodes.forEach((n, i) => {
          const clone = n.cloneNode(true) as HTMLElement;
          clone.classList.remove("is-lift");
          clone.style.position = "absolute";
          clone.style.left = "0";
          clone.style.top = `${Math.round(i * src.height * 0.28)}px`;
          clone.style.width = `${src.width}px`;
          clone.style.height = `${src.height}px`;
          ghost.appendChild(clone);
        });
        ghost.style.height = `${src.height + Math.round(src.height * 0.28) * Math.max(0, nodes.length - 1)}px`;
        document.body.appendChild(ghost);
        drag.ghost = ghost;
        drag.dx = e.clientX - src.left;
        drag.dy = e.clientY - src.top;
      }
      if (drag.ghost) {
        drag.ghost.style.transform = `translate3d(${e.clientX - drag.dx}px, ${e.clientY - drag.dy}px, 0)`;
      }
    }

    function up(e: PointerEvent) {
      end(e, true);
    }
    function cancel(e: PointerEvent) {
      end(e, false);
    }

    window.addEventListener("pointerdown", down, opts);
    window.addEventListener("pointermove", move, opts);
    window.addEventListener("pointerup", up, opts);
    window.addEventListener("pointercancel", cancel, opts);
    return () => {
      window.removeEventListener("pointerdown", down, opts);
      window.removeEventListener("pointermove", move, opts);
      window.removeEventListener("pointerup", up, opts);
      window.removeEventListener("pointercancel", cancel, opts);
      if (clickTimer.current) window.clearTimeout(clickTimer.current);
      clearGhost();
    };
  }, [apiRef]);
}
