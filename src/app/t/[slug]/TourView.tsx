"use client";
import { useState } from "react";
import { SplatViewer } from "@/components/SplatViewer";

export function TourView({ rooms, compact = false }: { rooms: { id: string; name: string; url: string }[]; compact?: boolean }) {
  const [current, setCurrent] = useState(rooms[0]?.id);
  const room = rooms.find((r) => r.id === current) ?? rooms[0];
  if (!room) return <p className="p-6 text-sm text-muted">Este tour ainda não tem cômodos prontos.</p>;
  return (
    <div className="flex h-full flex-col gap-2">
      <SplatViewer key={room.id} url={room.url} className={compact ? "flex-1" : "h-[72vh]"} />
      {rooms.length > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {rooms.map((r) => (
            <button key={r.id} onClick={() => setCurrent(r.id)} className={`shrink-0 rounded-full px-3 py-1.5 text-sm ${r.id === room.id ? "bg-ink text-white" : "border border-line bg-white"}`}>
              {r.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
