"use client";

import { useState } from "react";
import DemoBox from "@/components/DemoBox";
import { FONT_GROUPS } from "@/lib/fonts";
import {
  COMIC_SLIDERS,
  DEFAULT_SETTINGS,
  TEXT_SLIDERS,
  THEMES,
  type Settings,
  type ThemeKey,
} from "@/lib/settings";
import type { BookKind } from "@/lib/types";

export default function SettingsSheet({
  settings,
  kind,
  onLive,
  onApply,
  onCancel,
}: {
  settings: Settings;
  kind: BookKind;
  onLive: (settings: Settings) => void;
  onApply: (settings: Settings) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<Settings>(settings);

  function update(patch: Partial<Settings>) {
    const next = { ...draft, ...patch };
    setDraft(next);
    onLive(next);
  }

  const sliders = kind === "comic" ? COMIC_SLIDERS : TEXT_SLIDERS;

  return (
    <div className="scrim" onClick={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label="Reading settings">
        <div className="sheet-head">
          <button className="btn ghost" onClick={onCancel}>
            Cancel
          </button>
          <span className="sheet-title">{kind === "comic" ? "Comic settings" : "Reading settings"}</span>
          <button className="btn primary" onClick={() => onApply(draft)}>
            Done
          </button>
        </div>

        <DemoBox settings={draft} />

        {kind === "text" ? (
          <>
            <div className="srow two">
              <span>Font</span>
              <select
                className="input"
                value={draft.font}
                onChange={(e) => update({ font: e.target.value })}
              >
                {FONT_GROUPS.map(([group, , names]) => (
                  <optgroup label={group} key={group}>
                    {names.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>

            {sliders.map(([key, label, min, max, step, unit]) => (
              <div className="srow" key={key}>
                <label htmlFor={`s_${key}`}>{label}</label>
                <input
                  id={`s_${key}`}
                  type="range"
                  min={min}
                  max={max}
                  step={step}
                  value={Number(draft[key])}
                  onChange={(e) => update({ [key]: Number(e.target.value) } as Partial<Settings>)}
                />
                <output htmlFor={`s_${key}`}>
                  {String(draft[key])}
                  {unit}
                </output>
              </div>
            ))}

            <div className="srow two">
              <span>Style</span>
              <div className="toggles">
                <button
                  type="button"
                  className="toggle"
                  aria-pressed={draft.wt >= 600}
                  onClick={() => update({ wt: draft.wt >= 600 ? 400 : 700 })}
                >
                  <b>Bold</b>
                </button>
                <button
                  type="button"
                  className="toggle"
                  aria-pressed={draft.it}
                  onClick={() => update({ it: !draft.it })}
                >
                  <i>Italic</i>
                </button>
                <button
                  type="button"
                  className="toggle"
                  aria-pressed={draft.ul}
                  onClick={() => update({ ul: !draft.ul })}
                >
                  <u>Underline</u>
                </button>
                <button
                  type="button"
                  className="toggle"
                  aria-pressed={draft.sc}
                  onClick={() => update({ sc: !draft.sc })}
                >
                  <span style={{ fontVariant: "small-caps" }}>Small caps</span>
                </button>
                <button
                  type="button"
                  className="toggle"
                  aria-pressed={draft.up}
                  onClick={() => update({ up: !draft.up })}
                >
                  UPPER
                </button>
              </div>
            </div>

            <div className="srow two">
              <span>Align</span>
              <select
                className="input"
                value={draft.al}
                onChange={(e) => update({ al: e.target.value === "justify" ? "justify" : "left" })}
              >
                <option value="left">Left</option>
                <option value="justify">Justified</option>
              </select>
            </div>

            <div className="srow two">
              <span>Theme</span>
              <div className="swatches">
                {(Object.keys(THEMES) as ThemeKey[]).map((key) => (
                  <button
                    type="button"
                    key={key}
                    className="swatch"
                    aria-pressed={draft.theme === key}
                    aria-label={key}
                    style={{ background: THEMES[key][0] }}
                    onClick={() => update({ theme: key })}
                  />
                ))}
              </div>
            </div>

            <label className="check">
              <input
                type="checkbox"
                checked={draft.ind}
                onChange={(e) => update({ ind: e.target.checked })}
              />
              Book-style paragraph indent
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={draft.foot}
                onChange={(e) => update({ foot: e.target.checked })}
              />
              Show page number footer
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={draft.reflow}
                onChange={(e) => update({ reflow: e.target.checked })}
              />
              Join lines into paragraphs (no gaps)
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={draft.hyph}
                onChange={(e) => update({ hyph: e.target.checked })}
              />
              Rejoin words split by hyphens
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={draft.nums}
                onChange={(e) => update({ nums: e.target.checked })}
              />
              Hide lone page numbers
            </label>
          </>
        ) : (
          <>
            {sliders.map(([key, label, min, max, step, unit]) => (
              <div className="srow" key={key}>
                <label htmlFor={`c_${key}`}>{label}</label>
                <input
                  id={`c_${key}`}
                  type="range"
                  min={min}
                  max={max}
                  step={step}
                  value={Number(draft[key])}
                  onChange={(e) => update({ [key]: Number(e.target.value) } as Partial<Settings>)}
                />
                <output htmlFor={`c_${key}`}>
                  {String(draft[key])}
                  {unit}
                </output>
              </div>
            ))}

            <label className="check">
              <input
                type="checkbox"
                checked={draft.cb}
                onChange={(e) => update({ cb: e.target.checked })}
              />
              Dark speech bubbles
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={draft.cd}
                onChange={(e) => update({ cd: e.target.checked })}
              />
              Dark gaps and margins
            </label>
            <p className="note small">
              If bubbles stay white, lower the white cut-off. If artwork turns dark, raise it.
            </p>
          </>
        )}

        <button
          className="btn block ghost"
          style={{ marginTop: 12 }}
          onClick={() => update(DEFAULT_SETTINGS)}
        >
          Reset to defaults
        </button>
      </div>
    </div>
  );
}
