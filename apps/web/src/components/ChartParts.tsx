import type { HourlyPoint } from "@vindy/core";
import type { ReactNode } from "react";
import { useFormatter } from "../AppContext.tsx";
import { ConditionIcon } from "./ConditionIcon.tsx";
import {
  COLD_SCALE_C,
  WARM_SCALE_C,
  estimateHourLabelWidth,
  estimateTempLabelWidth,
  type GuideBounds,
} from "./chartGeometry.ts";

const PILL_GAP_PX = 4;
const PILL_PADDING_PX = 12;
const TEMP_LABEL_GAP_PX = 4;

export interface TickTemperature {
  idx: number;
  cx: number;
  ty: number;
  labelY: number;
  text: string;
}

export interface SelectedTemperature {
  x: number;
  dotY: number;
  labelY: number;
  text: string;
}

function collidesWithSelected(tick: TickTemperature, selected: SelectedTemperature | undefined): boolean {
  if (!selected) return false;
  const reach = (estimateTempLabelWidth(selected.text) + estimateTempLabelWidth(tick.text)) / 2;
  return Math.abs(tick.cx - selected.x) < reach + TEMP_LABEL_GAP_PX;
}

export interface ChartGradientsProps {
  curveId: string;
  areaId: string;
  tempY: (celsius: number) => number;
  top: number;
  baseline: number;
}

export function ChartGradients({ curveId, areaId, tempY, top, baseline }: ChartGradientsProps) {
  return (
    <>
      <linearGradient
        id={curveId}
        gradientUnits="userSpaceOnUse"
        x1={0}
        x2={0}
        y1={tempY(COLD_SCALE_C)}
        y2={tempY(WARM_SCALE_C)}
      >
        <stop offset="0%" className="day-chart-stop-cold" />
        <stop offset="100%" className="day-chart-stop-warm" />
      </linearGradient>
      <linearGradient id={areaId} gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={top} y2={baseline}>
        <stop offset="0%" className="day-chart-area-top" />
        <stop offset="68%" className="day-chart-area-mid" />
        <stop offset="100%" className="day-chart-area-bot" />
      </linearGradient>
    </>
  );
}

function TempLabelCutout({ x, y, text, opacity }: { x: number; y: number; text: string; opacity: number }) {
  const width = estimateTempLabelWidth(text) + 14;
  return <rect x={x - width / 2} y={y - 13} width={width} height={17} rx={3} fill="#000" opacity={opacity} />;
}

export interface FreezingLineMaskProps {
  id: string;
  width: number;
  height: number;
  ticks: readonly TickTemperature[];
  selected: SelectedTemperature | undefined;
}

export function FreezingLineMask({ id, width, height, ticks, selected }: FreezingLineMaskProps) {
  return (
    <mask id={id} maskUnits="userSpaceOnUse" x={0} y={0} width={width} height={height}>
      <rect x={0} y={0} width={width} height={height} fill="#fff" />
      {ticks.map((tick) => (
        <TempLabelCutout
          key={tick.idx}
          x={tick.cx}
          y={tick.labelY}
          text={tick.text}
          opacity={collidesWithSelected(tick, selected) ? 0 : 1}
        />
      ))}
      {selected && <TempLabelCutout x={selected.x} y={selected.labelY} text={selected.text} opacity={1} />}
    </mask>
  );
}

export interface FreezingLineProps {
  maskId: string;
  xLeft: number;
  xRight: number;
  y: number;
  labelInside?: boolean;
}

export function FreezingLine({ maskId, xLeft, xRight, y, labelInside = false }: FreezingLineProps) {
  const format = useFormatter();
  return (
    <>
      <line
        className="day-chart-zero-line"
        x1={labelInside ? xLeft - 2 : xLeft - 6}
        y1={y}
        x2={xRight + 2}
        y2={y}
        mask={`url(#${maskId})`}
      />
      <text
        x={labelInside ? xLeft + 2 : xLeft - 9}
        y={labelInside ? y - 3 : y + 3.5}
        textAnchor={labelInside ? "start" : "end"}
        className="day-chart-zero-label day-chart-halo"
      >
        {format.degrees(0)}
      </text>
    </>
  );
}

export interface TickDotsProps {
  ticks: readonly TickTemperature[];
  selected: SelectedTemperature | undefined;
  selectedIndex: number | undefined;
}

export function TickDots({ ticks, selected, selectedIndex }: TickDotsProps) {
  return ticks.map((tick) => (
    <circle
      key={tick.idx}
      className={
        tick.idx !== selectedIndex && collidesWithSelected(tick, selected)
          ? "day-chart-dot is-faded"
          : "day-chart-dot"
      }
      cx={tick.cx}
      cy={tick.ty}
      r={2.4}
    />
  ));
}

export interface TickTemperatureLabelsProps {
  ticks: readonly TickTemperature[];
  selected: SelectedTemperature | undefined;
}

export function TickTemperatureLabels({ ticks, selected }: TickTemperatureLabelsProps) {
  return ticks.map((tick) => (
    <text
      key={tick.idx}
      x={tick.cx}
      y={tick.labelY}
      textAnchor="middle"
      className={
        collidesWithSelected(tick, selected)
          ? "day-chart-temp day-chart-halo is-faded"
          : "day-chart-temp day-chart-halo"
      }
    >
      {tick.text}
    </text>
  ));
}

export function SelectedGuide({ x, bounds }: { x: number; bounds: GuideBounds }) {
  return (
    <line
      className="day-chart-sel-guide"
      x1={0}
      y1={bounds.guideTop}
      x2={0}
      y2={bounds.guideBot}
      opacity={bounds.visible ? 0.65 : 0}
      style={{ transform: `translateX(${x.toFixed(1)}px)` }}
    />
  );
}

export function SelectedDot({ x, dotY }: SelectedTemperature) {
  return (
    <circle
      className="day-chart-sel-dot"
      cx={0}
      cy={0}
      r={4.5}
      style={{ transform: `translate(${x.toFixed(1)}px, ${dotY.toFixed(1)}px)` }}
    />
  );
}

export function SelectedTemperatureLabel({ x, labelY, text }: SelectedTemperature) {
  return (
    <g
      className="day-chart-sel-temp-group"
      style={{ transform: `translate(${x.toFixed(1)}px, ${labelY.toFixed(1)}px)` }}
    >
      <text className="day-chart-sel-temp day-chart-halo" x={0} y={0} textAnchor="middle">
        {text}
      </text>
    </g>
  );
}

function hourPillWidth(text: string): number {
  return Math.max(26, estimateHourLabelWidth(text) + PILL_PADDING_PX);
}

export function clampHourPillX(x: number, text: string, stageWidth: number, margin = 4): number {
  const half = hourPillWidth(text) / 2;
  const minX = half + margin;
  const maxX = stageWidth - half - margin;
  if (minX > maxX) return stageWidth / 2;
  return Math.max(minX, Math.min(maxX, x));
}

export function collidesWithHourPill(label: { x: number; text: string }, pill: { x: number; text: string }): boolean {
  const reach = (hourPillWidth(pill.text) + estimateHourLabelWidth(label.text)) / 2;
  return Math.abs(label.x - pill.x) < reach + PILL_GAP_PX;
}

export function SelectedHourPill({ x, y, text }: { x: number; y: number; text: string }) {
  const width = hourPillWidth(text);
  return (
    <g
      className="day-chart-sel-hour-group"
      style={{ transform: `translate(${x.toFixed(1)}px, ${y}px)` }}
    >
      <rect className="day-chart-sel-hour-bg" x={-width / 2} y={-11.5} width={width} height={15} rx={5} />
      <text className="day-chart-sel-hour-txt" x={0} y={0} textAnchor="middle">
        {text}
      </text>
    </g>
  );
}

export interface ChartWindProps {
  point: HourlyPoint;
  x: number;
  arrowY: number;
  textY: number;
  children?: ReactNode;
}

export function ChartWind({ point, x, arrowY, textY, children }: ChartWindProps) {
  const format = useFormatter();
  return (
    <g>
      {point.windDirection !== undefined && (
        <g
          className="day-chart-wind-arrow"
          transform={`translate(${(x - 6).toFixed(1)} ${arrowY}) rotate(${point.windDirection} 6 6)`}
        >
          <path d="M6 1v10M6 11 3 8M6 11l3-3" />
        </g>
      )}
      {point.windSpeed !== undefined && (
        <text x={x} y={textY} textAnchor="middle" className="day-chart-wind">
          {format.windSpeedValue(point.windSpeed)}
          {children}
        </text>
      )}
    </g>
  );
}

export interface ChartIconColumn {
  point: HourlyPoint;
  cx: number;
}

export interface ChartIconsProps {
  columns: readonly ChartIconColumn[];
  chartWidth: number;
  top: number;
  size: number;
}

export function ChartIcons({ columns, chartWidth, top, size }: ChartIconsProps) {
  return (
    <div className="day-chart-icons-layer" aria-hidden="true">
      {columns.map(({ point, cx }) => (
        <div
          key={point.time}
          className="day-chart-ico"
          style={{ left: `${((cx / chartWidth) * 100).toFixed(3)}%`, top: `${top}px` }}
        >
          <ConditionIcon condition={point.condition} isDaylight={point.isDaylight} size={size} decorative />
        </div>
      ))}
    </div>
  );
}
