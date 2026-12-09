"use client";
import { useState } from "react";

export function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <span className="label">{label}</span>
      <div className="flex gap-2">
        <input readOnly value={value} className="input font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
        <button type="button" className="btn-ghost" onClick={() => navigator.clipboard.writeText(value).then(() => setCopied(true))}>
          {copied ? "Copiado" : "Copiar"}
        </button>
      </div>
    </div>
  );
}
