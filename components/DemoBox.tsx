"use client";

import { useEffect } from "react";
import { fontInfo, loadFont } from "@/lib/fonts";
import { settingsVars, type Settings } from "@/lib/settings";

export const DEMO_ENGLISH =
  "By the river, the small village wakes each morning to birdsong. Farmers head to the fields, children walk to school, and the air carries the smell of wet earth. On a quiet morning like this, a good book in hand is all anyone needs.";

export default function DemoBox({
  settings,
  className = "",
}: {
  settings: Settings;
  className?: string;
}) {
  const vars = settingsVars(settings);
  const info = fontInfo(settings.font);

  useEffect(() => {
    loadFont(settings.font);
  }, [settings.font]);

  return (
    <div
      className={`demo ${className}`.trim()}
      style={{
        ...vars,
        background: "var(--rbg)",
        color: "var(--rtc)",
      }}
      aria-label="Live text preview"
    >
      <div
        className="demo-text rtext"
        style={{
          ...vars,
          padding: "0 2px",
          background: "var(--rbg)",
          color: "var(--rtc)",
        }}
      >
        <p lang="en">{DEMO_ENGLISH}</p>
      </div>
      <p className="small muted" style={{ margin: "8px 0 0" }}>
        Live preview. Changes apply to the book when you press Done.
      </p>
    </div>
  );
}
