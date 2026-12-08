import React, { useMemo, useState } from 'react';
import { LineChart, BarChart3, ShieldAlert } from 'lucide-react';

const CLASS_ORDER = ['Idle', 'Low', 'Medium', 'High', 'Very High'];

const CLASS_COLORS = {
  Idle: { bg: '#E6ECE6', text: '#264436', bar: '#84A98C' },
  Low: { bg: '#E3F2FD', text: '#0C4A6E', bar: '#38BDF8' },
  Medium: { bg: '#FEF3C7', text: '#78350F', bar: '#F59E0B' },
  High: { bg: '#FFEDD5', text: '#9A3412', bar: '#F97316' },
  'Very High': { bg: '#FEE2E2', text: '#7F1D1D', bar: '#DC2626' },
};

const SERIES_OPTIONS = [
  {
    key: 'temp_humidity',
    label: 'Temperature (°C) & Humidity (%)',
    lines: [
      { field: 'temperature_c', name: 'Temperature (°C)', color: '#D1495B', min: 20, max: 45 },
      { field: 'humidity_percent', name: 'Humidity (%)', color: '#2A9D8F', min: 35, max: 90 },
    ],
  },
  {
    key: 'gas_dust',
    label: 'MQ-135 Raw & Relative Dust Index',
    lines: [
      { field: 'mq135_analog_raw_0_1023', name: 'MQ-135 Raw (0–1023)', color: '#EDAE49', min: 150, max: 950 },
      { field: 'gp2y1010_relative_dust_index', name: 'Relative Dust Index', color: '#0E3B2E', min: 0, max: 100 },
    ],
  },
  {
    key: 'ventilation',
    label: 'Fan Demand (%) & Dust Raw (0–1023)',
    lines: [
      { field: 'fan_demand_percent', name: 'Fan Demand (%)', color: '#0E3B2E', min: 30, max: 100 },
      { field: 'gp2y1010_analog_raw_0_1023', name: 'GP2Y1010 Raw (0–1023)', color: '#64748B', min: 250, max: 950 },
    ],
  },
];

function buildSvgPath(points, width, height, padX, padY, field, minVal, maxVal) {
  if (!points.length) return '';
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;
  const denom = Math.max(points.length - 1, 1);

  return points
    .map((pt, idx) => {
      const val = Number(pt[field] ?? minVal);
      const norm = Math.min(1, Math.max(0, (val - minVal) / Math.max(maxVal - minVal, 1e-6)));
      const x = padX + (idx / denom) * innerW;
      const y = padY + (1 - norm) * innerH;
      return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');
}

export function TelemetryHistoryChart({ history = [], predictionHistory = [] }) {
  const [selectedGroupKey, setSelectedGroupKey] = useState('temp_humidity');

  const activeGroup = useMemo(
    () => SERIES_OPTIONS.find((g) => g.key === selectedGroupKey) || SERIES_OPTIONS[0],
    [selectedGroupKey]
  );

  const recent = history.slice(-60);
  const svgW = 720;
  const svgH = 220;
  const padX = 22;
  const padY = 18;

  return (
    <div className="rounded-2xl border border-[#CBD3CA] bg-[#FAF9F5] p-5 shadow-soft">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <LineChart className="h-4 w-4 text-[#0E3B2E]" />
          <h3 className="font-serif text-lg font-semibold text-[#19231F]">
            Live Telemetry Trajectory
          </h3>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {SERIES_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => setSelectedGroupKey(opt.key)}
              className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                selectedGroupKey === opt.key
                  ? 'bg-[#0E3B2E] text-[#FAF9F5]'
                  : 'border border-[#CBD3CA] bg-white text-[#3F4A45] hover:bg-[#F1F0E8]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Legend */}
      <div className="mt-3 flex flex-wrap items-center gap-5 text-xs">
        {activeGroup.lines.map((ln) => {
          const latestVal = recent.length ? recent[recent.length - 1][ln.field] : null;
          return (
            <div key={ln.field} className="flex items-center gap-2">
              <span
                className="inline-block h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: ln.color }}
              />
              <span className="font-medium text-[#3F4A45]">{ln.name}:</span>
              <span className="font-mono font-semibold text-[#19231F]">
                {latestVal != null ? Number(latestVal).toFixed(1) : '--'}
              </span>
            </div>
          );
        })}
      </div>

      {/* SVG Canvas */}
      <div className="mt-3 overflow-hidden rounded-xl border border-[#E2E6DE] bg-white p-2">
        <svg viewBox={`0 0 ${svgW} ${svgH}`} className="h-48 w-full">
          {[0.25, 0.5, 0.75].map((frac) => {
            const y = padY + frac * (svgH - padY * 2);
            return (
              <line
                key={frac}
                x1={padX}
                y1={y}
                x2={svgW - padX}
                y2={y}
                stroke="#E5EBE4"
                strokeDasharray="4 4"
              />
            );
          })}

          {recent.length > 1 ? (
            activeGroup.lines.map((ln) => (
              <path
                key={ln.field}
                d={buildSvgPath(recent, svgW, svgH, padX, padY, ln.field, ln.min, ln.max)}
                fill="none"
                stroke={ln.color}
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))
          ) : (
            <text
              x={svgW / 2}
              y={svgH / 2}
              textAnchor="middle"
              fill="#64748B"
              fontSize="13"
            >
              Waiting for time-series samples...
            </text>
          )}
        </svg>
      </div>

      {/* Activity Classification Timeline Strip */}
      <div className="mt-4">
        <div className="flex items-center justify-between text-xs text-[#516059]">
          <span className="font-medium">Recent Activity Classification Timeline</span>
          <span>{recent.length} buffered points</span>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {predictionHistory.slice(-14).map((item, idx) => {
            const palette = CLASS_COLORS[item.predicted_activity] || CLASS_COLORS.Idle;
            return (
              <span
                key={`${item.t}-${idx}`}
                className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium"
                style={{ backgroundColor: palette.bg, color: palette.text }}
              >
                {item.predicted_activity}
                <span className="font-mono opacity-75">
                  {Number(item.fan_demand_percent).toFixed(0)}%
                </span>
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function ClassProbabilityBars({ probabilities = {}, predictedActivity = 'Idle' }) {
  return (
    <div className="space-y-2">
      {CLASS_ORDER.map((cls) => {
        const prob = Number(probabilities?.[cls] ?? 0);
        const pct = Math.min(100, Math.max(0, prob * 100));
        const isWinner = cls === predictedActivity;
        const barColor = CLASS_COLORS[cls]?.bar || '#84A98C';
        return (
          <div key={cls} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span
                className={
                  isWinner
                    ? 'font-semibold text-[#0E3B2E]'
                    : 'font-medium text-[#516059]'
                }
              >
                {cls}
              </span>
              <span className="font-mono text-xs text-[#19231F]">
                {pct.toFixed(1)}%
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-[#E6EBE5]">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${pct}%`,
                  backgroundColor: isWinner ? barColor : '#B7C4B9',
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function ModelEvaluationPanel({ modelInfo }) {
  if (!modelInfo?.evaluation) {
    return (
      <div className="rounded-2xl border border-[#CBD3CA] bg-[#FAF9F5] p-6 text-sm text-[#516059]">
        Loading scikit-learn Random Forest evaluation artifacts...
      </div>
    );
  }

  const { evaluation, hyperparameters, feature_columns: featureCols, limitation_notice } =
    modelInfo;
  const metrics = evaluation.metrics || {};
  const classes = evaluation.classes || CLASS_ORDER;
  const cm = evaluation.confusion_matrix || [];
  const rawImportances = evaluation.feature_importances;
  const importances = Array.isArray(rawImportances)
    ? rawImportances
    : rawImportances && typeof rawImportances === 'object'
    ? Object.entries(rawImportances)
        .map(([feature, importance]) => ({ feature, importance }))
        .sort((a, b) => Number(b.importance) - Number(a.importance))
    : [];

  return (
    <div className="space-y-6">
      {/* Synthetic Limitation Notice */}
      <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50/90 p-4 text-xs leading-relaxed text-amber-950">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
        <div>
          <span className="font-semibold">Synthetic Development Placeholder Notice: </span>
          {limitation_notice ||
            'Metrics below were measured on synthetic starter data (EcoHoods_Three_Sensor_Final_Scope_Starter.csv) during Phase 1 software verification and do not represent calibrated real-world kitchen accuracy.'}
        </div>
      </div>

      {/* Headline Test Metrics */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: 'Synthetic Test Accuracy', value: metrics.accuracy },
          { label: 'Balanced Accuracy', value: metrics.balanced_accuracy },
          { label: 'Macro F1 Score', value: metrics.f1_macro },
          { label: 'Weighted F1 Score', value: metrics.f1_weighted },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-xl border border-[#CBD3CA] bg-[#FAF9F5] p-4"
          >
            <p className="text-[11px] font-medium uppercase tracking-wider text-[#516059]">
              {item.label}
            </p>
            <p className="mt-1 font-mono text-2xl font-semibold text-[#0E3B2E]">
              {item.value != null ? `${(Number(item.value) * 100).toFixed(1)}%` : '--'}
            </p>
          </div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Confusion Matrix */}
        <div className="rounded-2xl border border-[#CBD3CA] bg-[#FAF9F5] p-5">
          <div className="mb-3 flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-[#0E3B2E]" />
            <h4 className="font-serif text-base font-semibold text-[#19231F]">
              Confusion Matrix (Hold-out Test Split)
            </h4>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-center text-xs">
              <thead>
                <tr>
                  <th className="p-2 text-left text-[11px] text-[#516059]">True \ Pred</th>
                  {classes.map((cls) => (
                    <th key={cls} className="p-2 font-semibold text-[#19231F]">
                      {cls}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {cm.map((row, rIdx) => (
                  <tr key={classes[rIdx] || rIdx} className="border-t border-[#E2E6DE]">
                    <td className="p-2 text-left font-semibold text-[#19231F]">
                      {classes[rIdx]}
                    </td>
                    {row.map((val, cIdx) => {
                      const isDiag = rIdx === cIdx;
                      return (
                        <td
                          key={cIdx}
                          className={`p-2 font-mono ${
                            isDiag
                              ? 'bg-[#0E3B2E]/10 font-bold text-[#0E3B2E]'
                              : val > 0
                              ? 'bg-amber-100/70 font-semibold text-amber-900'
                              : 'text-[#64748B]'
                          }`}
                        >
                          {val}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Feature Importances & Hyperparameters */}
        <div className="rounded-2xl border border-[#CBD3CA] bg-[#FAF9F5] p-5">
          <h4 className="mb-3 font-serif text-base font-semibold text-[#19231F]">
            Random Forest Feature Importance & Configuration
          </h4>
          <div className="space-y-2.5">
            {importances.map((item) => (
              <div key={item.feature} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono text-[#19231F]">{item.feature}</span>
                  <span className="font-mono font-semibold text-[#0E3B2E]">
                    {(Number(item.importance) * 100).toFixed(1)}%
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-[#E6EBE5]">
                  <div
                    className="h-full rounded-full bg-[#52796F]"
                    style={{ width: `${Math.min(100, Number(item.importance) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 rounded-xl border border-[#E2E6DE] bg-white p-3 text-xs text-[#3F4A45]">
            <p className="font-semibold text-[#19231F]">Trained Model Metadata</p>
            <p className="mt-1 font-mono text-[11px]">
              n_estimators: {hyperparameters?.n_estimators ?? '--'} • max_depth:{' '}
              {hyperparameters?.max_depth === null ? 'None' : hyperparameters?.max_depth ?? '--'} •
              random_state: {hyperparameters?.random_state ?? '--'}
            </p>
            <p className="mt-1 font-mono text-[11px]">
              Features ({featureCols?.length ?? 5}): {(featureCols || []).join(', ')}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
