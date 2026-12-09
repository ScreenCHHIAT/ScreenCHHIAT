import React, { useEffect, useState } from 'react';
import { Laptop } from 'lucide-react';
import { BuiltinDisplayInfo } from '../../shared/types';

interface BuiltinDisplayCardProps {
  display: BuiltinDisplayInfo;
  onSetBrightness: (displayId: string, percent: number) => Promise<void>;
}

export const BuiltinDisplayCard: React.FC<BuiltinDisplayCardProps> = ({
  display,
  onSetBrightness,
}) => {
  const [draft, setDraft] = useState<number | null>(null);
  const percent = Math.round((display.current / display.max) * 100);
  const savedBrightness = display.savedBrightness;

  useEffect(() => {
    setDraft(null);
  }, [display.id, display.current, display.max]);

  return (
    <div className="card">
      <div className="monitor-title-row">
        <Laptop size={18} color="#38bdf8" />
        <span className="monitor-name">{display.name}</span>
        <span className="pill pill-success">Built-in display</span>
        <span className="screen-control-value">{draft ?? percent}%</span>
      </div>
      <input
        className="brightness-slider"
        type="range"
        min="0"
        max="100"
        value={draft ?? percent}
        aria-label={`${display.name} brightness`}
        onChange={(event) => setDraft(Number(event.currentTarget.value))}
        onPointerUp={(event) => {
          void onSetBrightness(display.id, Number(event.currentTarget.value));
          setDraft(null);
        }}
        onKeyUp={(event) => {
          if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
            void onSetBrightness(display.id, Number(event.currentTarget.value));
            setDraft(null);
          }
        }}
      />
      {savedBrightness !== undefined &&
        Math.abs(savedBrightness - percent) > 1 && (
          <button
            type="button"
            className="btn btn-sm"
            style={{ marginTop: 8 }}
            onClick={() => void onSetBrightness(display.id, savedBrightness)}
          >
            Restore saved brightness ({savedBrightness}%)
          </button>
        )}
    </div>
  );
};
