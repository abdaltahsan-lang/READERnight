"use client";

import { useEffect } from "react";
import { fontInfo, loadFont } from "@/lib/fonts";
import { settingsVars, type Settings } from "@/lib/settings";

export const DEMO_ENGLISH =
  "By the river, the small village wakes each morning to birdsong. Farmers head to the fields, children walk to school, and the air carries the smell of wet earth. On a quiet morning like this, a good book in hand is all anyone needs.";

export const DEMO_BANGLA =
  "নদীর ধারে ছোট্ট গ্রামটিতে প্রতিদিন ভোরে পাখির ডাকে ঘুম ভাঙে। কৃষকেরা মাঠে যায়, শিশুরা স্কুলের পথে হাঁটে, আর বাতাসে ভেসে আসে ভেজা মাটির গন্ধ। এমন শান্ত সকালে একটি ভালো বই হাতে নিয়ে বসলে মনটা ভরে ওঠে।";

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
    loadFont("Noto Sans Bengali");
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
          fontFamily: `${info.css}, 'Noto Sans Bengali', sans-serif`,
          background: "var(--rbg)",
          color: "var(--rtc)",
        }}
      >
        <p lang="en">{DEMO_ENGLISH}</p>
        <p lang="bn" style={{ fontFamily: `${info.css}, 'Noto Sans Bengali', sans-serif` }}>
          {DEMO_BANGLA}
        </p>
      </div>
      <p className="small muted" style={{ margin: "8px 0 0" }}>
        Live preview. Changes apply to the book when you press Done.
      </p>
    </div>
  );
}
