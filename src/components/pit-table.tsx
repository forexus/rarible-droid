import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export function PitTable({
  center,
  seats,
}: {
  center: ReactNode;
  seats: { className?: string; children: ReactNode }[];
}) {
  return (
    <div className="pit-table">
      <img className="pit-felt" src="/felt-table.png" alt="" />
      <div className="pit-center">{center}</div>
      <div className="pit-seats">
        {seats.map((seat, i) => (
          <div key={i} className={cn("pit-seat", `p${i}`, seat.className)}>
            {seat.children}
          </div>
        ))}
      </div>
    </div>
  );
}
