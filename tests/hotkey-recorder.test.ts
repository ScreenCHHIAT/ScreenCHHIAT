import { describe, expect, it } from 'vitest';
import { acceleratorFromKeyboardEvent } from '../src/renderer/components/HotkeyRecorder';

const baseEvent = {
  code: '',
  key: '',
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
};

describe('acceleratorFromKeyboardEvent', () => {
  it('maps macOS Command and Control distinctly', () => {
    expect(
      acceleratorFromKeyboardEvent(
        { ...baseEvent, code: 'Digit1', key: '¡', metaKey: true, altKey: true },
        true,
      ),
    ).toBe('CommandOrControl+Alt+1');

    expect(
      acceleratorFromKeyboardEvent(
        { ...baseEvent, code: 'Digit1', key: '1', ctrlKey: true, altKey: true },
        true,
      ),
    ).toBe('Control+Alt+1');
  });

  it('maps Windows/Linux Ctrl to CommandOrControl', () => {
    expect(
      acceleratorFromKeyboardEvent(
        { ...baseEvent, code: 'Digit1', key: '1', ctrlKey: true, altKey: true },
        false,
      ),
    ).toBe('CommandOrControl+Alt+1');
  });

  it('uses event.code for Option+punctuation on macOS and emits Enter', () => {
    expect(
      acceleratorFromKeyboardEvent(
        { ...baseEvent, code: 'Minus', key: '–', altKey: true },
        true,
      ),
    ).toBe('Alt+-');

    expect(
      acceleratorFromKeyboardEvent(
        { ...baseEvent, code: 'Enter', key: 'Enter', ctrlKey: true },
        false,
      ),
    ).toBe('CommandOrControl+Enter');
  });

  it('allows bare function keys and ignores bare modifiers or unmodified letters', () => {
    expect(
      acceleratorFromKeyboardEvent({ ...baseEvent, code: 'F9', key: 'F9' }, true),
    ).toBe('F9');
    expect(
      acceleratorFromKeyboardEvent({ ...baseEvent, code: 'KeyA', key: 'a' }, true),
    ).toBeNull();
    expect(
      acceleratorFromKeyboardEvent(
        { ...baseEvent, code: 'MetaLeft', key: 'Meta', metaKey: true },
        true,
      ),
    ).toBeNull();
  });
});
