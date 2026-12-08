import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, Copy, Check, Cpu, AlertTriangle, Code2 } from 'lucide-react';

export default function FirmwareModal({ isOpen, onClose, firmware }) {
  const [copied, setCopied] = useState(false);
  const codeContainerRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const lines = useMemo(() => {
    if (!firmware?.code) return [];
    return firmware.code.split('\n');
  }, [firmware]);

  const sectionLineIndices = useMemo(() => {
    const findIdx = (needle) => lines.findIndex((l) => l.includes(needle));
    return [
      { label: 'Pin Config', line: Math.max(0, findIdx('DHT_PIN')) },
      { label: 'Sensor Sampling', line: Math.max(0, findIdx('sampleSensors')) },
      { label: 'Serial JSON Telemetry', line: Math.max(0, findIdx('emitJsonTelemetry')) },
      { label: 'Fan Safety Lock', line: Math.max(0, findIdx('applySafeFanOutput')) },
    ];
  }, [lines]);

  if (!isOpen) return null;

  const handleCopy = async () => {
    if (!firmware?.code) return;
    try {
      await navigator.clipboard.writeText(firmware.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API fallback ignored safely
    }
  };

  const jumpToLine = (lineIdx) => {
    const container = codeContainerRef.current;
    if (!container) return;
    const el = container.querySelector(`[data-line-index="${lineIdx}"]`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="firmware-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[#2C4A3E] bg-[#131917] text-[#FAF9F5] shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#0E3B2E] px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#FAF9F5]/10 text-[#A7F3D0]">
              <Code2 className="h-5 w-5" />
            </div>
            <div>
              <h3 id="firmware-modal-title" className="font-mono text-sm font-semibold">
                {firmware?.filename || 'esp32/ecohoods_controller.ino'}
              </h3>
              <p className="text-xs text-[#D8E2D7]">
                {firmware?.line_count || lines.length} lines • Actual repository ESP32 firmware
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-medium text-[#FAF9F5] transition-colors hover:bg-white/20"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy Code'}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close firmware modal"
              className="rounded-lg p-1.5 text-[#D8E2D7] transition-colors hover:bg-white/10 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Status & Jump Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#19231F] px-5 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-500/15 px-2.5 py-0.5 font-medium text-amber-200">
              <AlertTriangle className="h-3.5 w-3.5" />
              Uploaded to Hardware: {firmware?.uploaded_to_hardware ? 'Yes' : 'No (Pending Physical Flashing)'}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#84A98C]/40 bg-[#0E3B2E] px-2.5 py-0.5 font-medium text-[#D8E2D7]">
              <Cpu className="h-3.5 w-3.5" />
              ENABLE_FAN_ACTUATION = {firmware?.actuation_enabled ? '1' : '0 (Safe Lock)'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {sectionLineIndices.map((sec) => (
              <button
                key={sec.label}
                type="button"
                onClick={() => jumpToLine(sec.line)}
                className="rounded-md border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-[#D8E2D7] hover:bg-white/15"
              >
                {sec.label}
              </button>
            ))}
          </div>
        </div>

        {/* Source Code Listing */}
        <div
          ref={codeContainerRef}
          className="flex-1 overflow-auto bg-[#0F1412] p-4 font-mono text-[12.5px] leading-relaxed"
        >
          {lines.length === 0 ? (
            <p className="text-sm text-[#D8E2D7]">Loading firmware source from backend...</p>
          ) : (
            <table className="w-full border-collapse">
              <tbody>
                {lines.map((lineText, idx) => {
                  const trimmed = lineText.trim();
                  const isComment = trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*');
                  const isDirective = trimmed.startsWith('#define') || trimmed.startsWith('#include');
                  return (
                    <tr
                      key={idx}
                      data-line-index={idx}
                      className="hover:bg-white/5"
                    >
                      <td className="w-12 select-none pr-4 text-right text-[11px] text-[#64748B]">
                        {idx + 1}
                      </td>
                      <td
                        className={`whitespace-pre ${
                          isComment
                            ? 'text-[#6EE7B7]/75'
                            : isDirective
                            ? 'text-[#FCD34D]'
                            : 'text-[#E2E8F0]'
                        }`}
                      >
                        {lineText || ' '}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
