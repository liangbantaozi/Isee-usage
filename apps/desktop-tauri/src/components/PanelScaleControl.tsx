import { useEffect, useState } from "react";

const SCALE_PRESETS = [100, 120, 140, 160] as const;
const SCALE_MIN = 100;
const SCALE_MAX = 200;

function clampScalePercent(value: number): number {
  if (!Number.isFinite(value)) return SCALE_MIN;
  return Math.min(SCALE_MAX, Math.max(SCALE_MIN, Math.round(value)));
}

export function PanelScaleControl({
  value,
  disabled = false,
  onChange,
}: {
  value: number;
  disabled?: boolean;
  onChange: (nextPercent: number) => void;
}) {
  const normalized = clampScalePercent(value);
  const [draft, setDraft] = useState<string>(String(normalized));

  useEffect(() => {
    setDraft(String(normalized));
  }, [normalized]);

  const commitDraft = () => {
    const parsed = Number(draft);
    const next = clampScalePercent(parsed);
    setDraft(String(next));
    if (next !== normalized) {
      onChange(next);
    }
  };

  return (
    <div className="coldy-scale-control" data-testid="panel-scale-control">
      <div className="coldy-scale-presets" role="group" aria-label="快捷比例档位">
        {SCALE_PRESETS.map((preset) => {
          const active = normalized === preset;
          return (
            <button
              key={preset}
              type="button"
              className={`coldy-scale-pill${active ? " coldy-scale-pill--active" : ""}`}
              aria-pressed={active}
              disabled={disabled}
              onClick={() => onChange(preset)}
            >
              {preset}%
            </button>
          );
        })}
      </div>
      <div className="coldy-scale-custom">
        <input
          type="number"
          className="coldy-scale-input"
          aria-label="自定义面板比例百分比"
          min={SCALE_MIN}
          max={SCALE_MAX}
          step={5}
          disabled={disabled}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commitDraft}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commitDraft();
            }
          }}
        />
        <span className="coldy-scale-unit">%</span>
        <button
          type="button"
          className="coldy-scale-apply-btn"
          disabled={disabled}
          onClick={commitDraft}
        >
          应用
        </button>
      </div>
    </div>
  );
}
