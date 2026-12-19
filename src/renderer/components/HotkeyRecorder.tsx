import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

interface HotkeyRecorderProps {
  value: string;
  onChange: (accelerator: string) => void;
  placeholder?: string;
}

const CODE_KEY_MAP: Record<string, string> = {
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Space: 'Space',
  Escape: 'Escape',
  Enter: 'Enter',
  NumpadEnter: 'Enter',
  Tab: 'Tab',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backquote: '`',
};

const KEY_FALLBACK_MAP: Record<string, string> = {
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  ' ': 'Space',
  Spacebar: 'Space',
  Escape: 'Escape',
  Enter: 'Enter',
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

export type KeyboardEventLike = Pick<
  KeyboardEvent,
  'code' | 'key' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'
>;

function keyFromEvent(e: KeyboardEventLike): string | null {
  const code = e.code || '';
  const key = e.key || '';

  // Ignore bare modifier presses
  if (
    key === 'Control' ||
    key === 'Shift' ||
    key === 'Alt' ||
    key === 'Meta' ||
    key === 'OS' ||
    code.startsWith('Control') ||
    code.startsWith('Shift') ||
    code.startsWith('Alt') ||
    code.startsWith('Meta')
  ) {
    return null;
  }

  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Numpad') && code.length === 7) return `num${code.slice(6)}`;
  if (/^F\d{1,2}$/.test(code)) return code;
  if (/^F\d{1,2}$/.test(key)) return key;

  if (CODE_KEY_MAP[code]) return CODE_KEY_MAP[code];
  if (KEY_FALLBACK_MAP[key]) return KEY_FALLBACK_MAP[key];
  if (key.length === 1) return key.toUpperCase();
  return null;
}

export function acceleratorFromKeyboardEvent(
  e: KeyboardEventLike,
  isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform || navigator.userAgent),
): string | null {
  const mainKey = keyFromEvent(e);
  if (!mainKey) return null;

  const parts: string[] = [];
  if (isMac) {
    if (e.metaKey) parts.push('CommandOrControl');
    if (e.ctrlKey) parts.push('Control');
  } else if (e.ctrlKey || e.metaKey) {
    parts.push('CommandOrControl');
  }
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');

  // Require at least one modifier unless function key F1-F24
  if (parts.length === 0 && !/^F\d{1,2}$/.test(mainKey)) {
    return null;
  }

  parts.push(mainKey);
  return parts.join('+');
}

export const HotkeyRecorder: React.FC<HotkeyRecorderProps> = ({
  value,
  onChange,
  placeholder = 'Click & press shortcut…',
}) => {
  const [recording, setRecording] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // Listen on window in capture phase while recording: macOS WKWebView (Tauri)
  // does not focus <button> elements on mouse click, so a button-only onKeyDown
  // never fires there.
  useEffect(() => {
    if (!recording) return;

    const handleWindowKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
        setRecording(false);
        return;
      }

      const accelerator = acceleratorFromKeyboardEvent(e);
      if (!accelerator) return;

      onChange(accelerator);
      setRecording(false);
    };

    const handleWindowMouseDown = (e: MouseEvent) => {
      if (buttonRef.current && !buttonRef.current.contains(e.target as Node)) {
        setRecording(false);
      }
    };

    const handleWindowBlur = () => {
      setRecording(false);
    };

    window.addEventListener('keydown', handleWindowKeyDown, true);
    window.addEventListener('mousedown', handleWindowMouseDown, true);
    window.addEventListener('blur', handleWindowBlur);
    return () => {
      window.removeEventListener('keydown', handleWindowKeyDown, true);
      window.removeEventListener('mousedown', handleWindowMouseDown, true);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, [recording, onChange]);

  return (
    <div className="hotkey-recorder">
      <button
        ref={buttonRef}
        type="button"
        className={`hotkey-box ${recording ? 'recording' : ''}`}
        onClick={() => {
          buttonRef.current?.focus();
          setRecording((r) => !r);
        }}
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
