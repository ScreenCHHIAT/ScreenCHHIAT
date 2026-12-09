import React, { useState } from 'react';
import { X } from 'lucide-react';

interface HotkeyRecorderProps {
  value: string;
  onChange: (accelerator: string) => void;
  placeholder?: string;
}

function keyFromEvent(e: React.KeyboardEvent): string | null {
  const code = e.code;
  const key = e.key;

  // Ignore bare modifier presses
  if (
    key === 'Control' ||
    key === 'Shift' ||
    key === 'Alt' ||
    key === 'Meta' ||
    key === 'OS'
  ) {
    return null;
  }

  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Numpad') && code.length === 7) return `num${code.slice(6)}`;
  if (/^F\d{1,2}$/.test(key)) return key;

  const map: Record<string, string> = {
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    ' ': 'Space',
    Spacebar: 'Space',
    Escape: 'Escape',
    Enter: 'Return',
    Tab: 'Tab',
    Backspace: 'Backspace',
    Delete: 'Delete',
    Home: 'Home',
    End: 'End',
    PageUp: 'PageUp',
    PageDown: 'PageDown',
    '-': '-',
    '=': '=',
    '[': '[',
    ']': ']',
    '\\': '\\',
    ';': ';',
    "'": "'",
    ',': ',',
    '.': '.',
    '/': '/',
    '`': '`',
  };

  if (map[key]) return map[key];
  if (key.length === 1) return key.toUpperCase();
  return null;
}

export const HotkeyRecorder: React.FC<HotkeyRecorderProps> = ({
  value,
  onChange,
  placeholder = 'Click & press shortcut…',
}) => {
  const [recording, setRecording] = useState(false);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (!recording) return;
    e.preventDefault();
    e.stopPropagation();

    if (e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
      setRecording(false);
      return;
    }

    const mainKey = keyFromEvent(e);
    if (!mainKey) return;

    const parts: string[] = [];
    if (e.ctrlKey || e.metaKey) parts.push('CommandOrControl');
    if (e.altKey) parts.push('Alt');
    if (e.shiftKey) parts.push('Shift');

    // Require at least one modifier unless function key F1-F24
    if (parts.length === 0 && !/^F\d{1,2}$/.test(mainKey)) {
      return;
    }

    parts.push(mainKey);
    onChange(parts.join('+'));
    setRecording(false);
  };

  return (
    <div className="hotkey-recorder">
      <button
        type="button"
        className={`hotkey-box ${recording ? 'recording' : ''}`}
        onClick={() => setRecording((r) => !r)}
        onBlur={() => setRecording(false)}
        onKeyDown={handleKeyDown}
        title="Click then press a key combination (e.g. Ctrl+Alt+1 or F9)"
      >
        {recording ? 'Press keys now (Esc to cancel)…' : value || placeholder}
      </button>
      {value && (
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => onChange('')}
          title="Clear shortcut"
        >
          <X size={13} />
        </button>
      )}
    </div>
  );
};
