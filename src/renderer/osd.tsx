import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { OsdPayload } from '../shared/types';
import { installPlatformApi } from './platformApi';

function OsdView() {
  const [payload, setPayload] = useState<OsdPayload>({
    title: 'DisplayPort 1',
    subtitle: 'ScreenCHHIAT',
    badge: '0x0F',
    status: 'success',
    durationMs: 2000,
  });

  useEffect(() => {
    if (!window.api) return;
    const off = window.api.onShowOsd((next) => {
      setPayload(next);
    });
    return off;
  }, []);

  const borderColor =
    payload.status === 'error'
      ? 'rgba(248, 113, 113, 0.55)'
      : payload.status === 'info'
        ? 'rgba(129, 140, 248, 0.55)'
        : 'rgba(56, 189, 248, 0.55)';

  const badgeBg =
    payload.status === 'error'
      ? 'rgba(127, 29, 29, 0.65)'
      : 'rgba(12, 74, 110, 0.65)';

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 10,
        boxSizing: 'border-box',
      }}
    >
      <div
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 14,
          padding: '14px 18px',
          borderRadius: 16,
          background: 'rgba(15, 23, 42, 0.92)',
          border: `1px solid ${borderColor}`,
          boxShadow: '0 14px 36px rgba(0, 0, 0, 0.5)',
          color: '#f8fafc',
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 15, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {payload.title}
          </div>
          <div style={{ fontSize: 12, color: '#94a3b8', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginTop: 2 }}>
            {payload.subtitle}
          </div>
        </div>
        {payload.badge && (
          <div
            style={{
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
              fontSize: 12,
              fontWeight: 700,
              padding: '5px 10px',
              borderRadius: 9,
              background: badgeBg,
              border: `1px solid ${borderColor}`,
              color: '#e0f2fe',
              flexShrink: 0,
            }}
          >
            {payload.badge}
          </div>
        )}
      </div>
    </div>
  );
}

void installPlatformApi(false).then(() => {
  createRoot(document.getElementById('osd-root')!).render(<OsdView />);
});
