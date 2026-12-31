const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_CHART_POINTS = 4096;

// Keep daily resolution for ordinary ranges; long ranges sample dates and event
// boundaries without allocating an entry for every intervening calendar day.
function chartTimestamps(start: number, end: number, events: number[] = []) {
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return [];
  const days = Math.floor((end - start) / DAY_MS);
  if (days < MAX_CHART_POINTS) return Array.from({ length: days + 1 }, (_, i) => start + i * DAY_MS);
  const regularCount = MAX_CHART_POINTS / 2;
  const timestamps = new Set<number>([start, end]);
  for (let i = 1; i < regularCount - 1; i += 1) timestamps.add(start + Math.floor(i * days / (regularCount - 1)) * DAY_MS);
  const candidates = [...new Set(events.filter(t => t >= start && t <= end))].sort((a, b) => a - b);
  const room = MAX_CHART_POINTS - timestamps.size;
  for (let i = 0; i < Math.min(room, candidates.length); i += 1) {
    timestamps.add(candidates[Math.floor(i * (candidates.length - 1) / Math.max(1, Math.min(room, candidates.length) - 1))]);
  }
  return [...timestamps].sort((a, b) => a - b);
}

export type BalanceChartInputPoint = {
  date: string;
  balance: number;
  description?: string;
};

export function projectDailyShortfalls(
  timestamps: readonly number[],
  today: string,
  todayBalance: number,
  events: readonly BalanceChartInputPoint[],
) {
  const ordered = events.slice().sort((a, b) => a.date.localeCompare(b.date));
  const todayTime = dateOnlyToTimestamp(today);
  let index = 0;
  let closing = Math.min(0, todayBalance);
  let previous = 0;
  return timestamps.map((timestamp) => {
    if (timestamp < todayTime) return undefined;
    while (index < ordered.length && dateOnlyToTimestamp(ordered[index].date) < timestamp) {
      closing = Math.min(0, ordered[index++].balance);
    }
    // Capture the day's lowest event balance while carrying only the closing balance forward.
    let minimum = timestamp === todayTime ? closing : 0;
    const hasEvents = index < ordered.length && dateOnlyToTimestamp(ordered[index].date) === timestamp;
    while (index < ordered.length && dateOnlyToTimestamp(ordered[index].date) === timestamp) {
      closing = Math.min(0, ordered[index++].balance);
      minimum = Math.min(minimum, closing);
    }
    if (!hasEvents) minimum = closing;
    const balance = minimum < 0 || previous < 0 ? minimum : undefined;
    previous = minimum;
    return balance;
  });
}

export type DailyBalanceChartPoint = BalanceChartInputPoint & {
  timestamp: number;
  eventCount: number;
};

export type BalanceChartSegments = {
  actualLineSeries: DailyBalanceChartPoint[];
  forecastEventSeries: DailyBalanceChartPoint[];
  forecastLineSeries: DailyBalanceChartPoint[];
  xDomain: [number, number];
};

function parseDateParts(value: string) {
  const [year = "0", month = "1", day = "1"] = value.split("-");

  return {
    year: Number(year),
    month: Number(month),
    day: Number(day),
  };
}

function formatDateParts(date: Date) {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function toUtcDate(value: string) {
  const { year, month, day } = parseDateParts(value);

  return new Date(Date.UTC(year, month - 1, day));
}

export function dateOnlyToTimestamp(value: string) {
  const { year, month, day } = parseDateParts(value);

  return Date.UTC(year, month - 1, day) - JST_OFFSET_MS;
}

export function timestampToDateOnly(value: number) {
  return formatDateParts(new Date(value + JST_OFFSET_MS));
}

export function addDaysToDateOnly(value: string, days: number) {
  const date = toUtcDate(value);
  date.setUTCDate(date.getUTCDate() + days);

  return formatDateParts(date);
}

export function addMonthsToDateOnly(value: string, months: number) {
  const date = toUtcDate(value);
  date.setUTCMonth(date.getUTCMonth() + months);

  return formatDateParts(date);
}

export function aggregateBalancePointsByDate(points: BalanceChartInputPoint[]): DailyBalanceChartPoint[] {
  const byDate = new Map<
    string,
    {
      date: string;
      balance: number;
      descriptions: string[];
      eventCount: number;
    }
  >();

  for (const point of points) {
    const existing = byDate.get(point.date);
    const descriptions = existing?.descriptions ?? [];
    if (point.description) {
      descriptions.push(point.description);
    }

    byDate.set(point.date, {
      date: point.date,
      balance: point.balance,
      descriptions,
      eventCount: (existing?.eventCount ?? 0) + 1,
    });
  }

  return Array.from(byDate.values())
    .sort((left, right) => left.date.localeCompare(right.date))
    .map((point) => {
      const firstDescription = point.descriptions[0];

      return {
        date: point.date,
        timestamp: dateOnlyToTimestamp(point.date),
        balance: point.balance,
        description:
          firstDescription && point.eventCount > 1
            ? `${firstDescription} 他${point.eventCount - 1}件`
            : firstDescription,
        eventCount: point.eventCount,
      };
    });
}

function toDailyPoint(point: BalanceChartInputPoint): DailyBalanceChartPoint {
  return {
    ...point,
    timestamp: dateOnlyToTimestamp(point.date),
    eventCount: point.description ? 1 : 0,
  };
}

function sortDailyPoints(points: DailyBalanceChartPoint[]) {
  return [...points].sort((left, right) => left.timestamp - right.timestamp);
}

function createSyntheticPoint(date: string, balance: number): DailyBalanceChartPoint {
  return {
    date,
    timestamp: dateOnlyToTimestamp(date),
    balance,
    eventCount: 0,
  };
}

function upsertDailyPoint(points: DailyBalanceChartPoint[], point: DailyBalanceChartPoint) {
  return sortDailyPoints([...points.filter((item) => item.date !== point.date), point]);
}

function findLastPointBeforeOrAt<T extends { timestamp: number }>(points: T[], timestamp: number) {
  let low = 0;
  let high = points.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (points[middle].timestamp <= timestamp) low = middle + 1;
    else high = middle;
  }
  return points[low - 1];
}

function ensureRangeEndpoints(
  points: DailyBalanceChartPoint[],
  startTimestamp: number,
  endTimestamp: number,
  fallbackBalance: number,
) {
  if (endTimestamp < startTimestamp) {
    return [];
  }

  const startDate = timestampToDateOnly(startTimestamp);
  const endDate = timestampToDateOnly(endTimestamp);
  const sorted = sortDailyPoints(points);

  if (sorted.length === 0) {
    const startPoint = createSyntheticPoint(startDate, fallbackBalance);
    return startDate === endDate ? [startPoint] : [startPoint, createSyntheticPoint(endDate, fallbackBalance)];
  }

  const inRange = sorted.filter((point) => point.timestamp >= startTimestamp && point.timestamp <= endTimestamp);
  const lastBeforeOrAtStart = findLastPointBeforeOrAt(sorted, startTimestamp);
  const firstAfterStart = sorted.find((point) => point.timestamp > startTimestamp);
  const startBalance = lastBeforeOrAtStart?.balance ?? firstAfterStart?.balance ?? fallbackBalance;
  const lastBeforeOrAtEnd = findLastPointBeforeOrAt(sorted, endTimestamp);
  const endBalance = lastBeforeOrAtEnd?.balance ?? startBalance;
  const ranged = [...inRange];

  if (!ranged.some((point) => point.timestamp === startTimestamp)) {
    ranged.unshift(createSyntheticPoint(startDate, startBalance));
  }

  if (!ranged.some((point) => point.timestamp === endTimestamp)) {
    ranged.push(createSyntheticPoint(endDate, endBalance));
  }

  if (ranged.length === 1 && startTimestamp < endTimestamp) {
    const onlyPoint = ranged[0];
    if (onlyPoint.timestamp === startTimestamp) {
      ranged.push(createSyntheticPoint(endDate, onlyPoint.balance));
    } else {
      ranged.unshift(createSyntheticPoint(startDate, onlyPoint.balance));
    }
  }

  return ranged;
}

export function buildBalanceChartYDomain(values: number[], currentBalance: number): [number, number] {
  const targetValues = values.length > 0 ? values : [currentBalance];
  const minBalance = targetValues.reduce((min, value) => Math.min(min, value), Infinity);
  const maxBalance = targetValues.reduce((max, value) => Math.max(max, value), -Infinity);

  if (minBalance === maxBalance) {
    const padding = Math.max(Math.abs(currentBalance) * 0.08, 10_000);
    return [minBalance - padding, maxBalance + padding];
  }

  const padding = Math.max((maxBalance - minBalance) * 0.12, 10_000);
  return [minBalance - padding, maxBalance + padding];
}

const NICE_FRACTIONS = [1, 2, 2.5, 5, 10];

function niceStep(roughStep: number) {
  if (roughStep <= 0) {
    return 1;
  }

  const exponent = Math.floor(Math.log10(roughStep));
  const base = 10 ** exponent;

  for (const fraction of NICE_FRACTIONS) {
    const candidate = fraction * base;
    if (candidate >= roughStep - Number.EPSILON) {
      return candidate;
    }
  }

  return 10 * base;
}

/**
 * Y ドメインを 1 / 2 / 2.5 / 5 × 10^n の nice ticks に丸める。
 * ¥1,843,972 のようなきりの悪い目盛りを避けるため、生のパディング済みドメインを
 * step 単位に切り上げ/切り下げる。
 */
export function buildNiceYAxis(
  values: number[],
  currentBalance: number,
  targetTickCount = 5,
): { domain: [number, number]; ticks: number[] } {
  const [rawMin, rawMax] = buildBalanceChartYDomain(values, currentBalance);
  const span = rawMax - rawMin;

  if (!(span > 0)) {
    return { domain: [rawMin, rawMax], ticks: [rawMin, rawMax] };
  }

  const step = niceStep(span / targetTickCount);
  const niceMin = Math.floor(rawMin / step) * step;
  const niceMax = Math.ceil(rawMax / step) * step;
  const ticks: number[] = [];

  for (let value = niceMin; value <= niceMax + step * 0.5; value += step) {
    ticks.push(Math.round(value));
  }

  return { domain: [niceMin, niceMax], ticks };
}

export type MovingAveragePoint = {
  date: string;
  timestamp: number;
  balance: number;
};

export type MovingAverageSeries = {
  actual: MovingAveragePoint[];
  forecast: MovingAveragePoint[];
};

export function buildMovingAverageSeries(
  actualLineSeries: DailyBalanceChartPoint[],
  windowDays: number,
  forecastLineSeries: DailyBalanceChartPoint[] = [],
): MovingAverageSeries {
  if ((actualLineSeries.length === 0 && forecastLineSeries.length === 0) || windowDays <= 0) {
    return { actual: [], forecast: [] };
  }

  const sortedActual = sortDailyPoints(actualLineSeries);
  const sortedForecast = sortDailyPoints(forecastLineSeries);

  const startTimestamp = Math.min(
    sortedActual[0]?.timestamp ?? Infinity,
    sortedForecast[0]?.timestamp ?? Infinity,
  );
  const actualLastTimestamp = sortedActual[sortedActual.length - 1]?.timestamp;
  const forecastLastTimestamp = sortedForecast[sortedForecast.length - 1]?.timestamp;
  const endTimestamp = Math.max(
    actualLastTimestamp ?? -Infinity,
    forecastLastTimestamp ?? -Infinity,
  );

  if (endTimestamp < startTimestamp) {
    return { actual: [], forecast: [] };
  }

  const points: MovingAveragePoint[] = [];
  const breakpoints = [...new Set([
    ...sortedActual.map(point => point.timestamp), ...sortedForecast.map(point => point.timestamp),
    ...(actualLastTimestamp === undefined ? [] : [actualLastTimestamp + DAY_MS]), endTimestamp + DAY_MS,
  ])].sort((a, b) => a - b);
  const runs: Array<{ start: number; end: number; offset: number; area: number; balance: number }> = [];
  let elapsedDays = 0;
  let area = 0;
  for (let i = 0; i < breakpoints.length - 1; i += 1) {
    const start = breakpoints[i];
    const end = breakpoints[i + 1];
    const point = (actualLastTimestamp !== undefined && start <= actualLastTimestamp
      ? findLastPointBeforeOrAt(sortedActual, start) : undefined) ?? findLastPointBeforeOrAt(sortedForecast, start);
    if (!point) continue;
    runs.push({ start, end, offset: elapsedDays, area, balance: point.balance });
    const days = (end - start) / DAY_MS;
    elapsedDays += days;
    area += point.balance * days;
  }
  const areaAt = (offset: number) => {
    let low = 0;
    let high = runs.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (runs[middle].offset <= offset) low = middle + 1;
      else high = middle;
    }
    const run = runs[low - 1];
    return run ? run.area + (offset - run.offset) * run.balance : 0;
  };
  let runIndex = 0;
  for (const timestamp of chartTimestamps(startTimestamp, endTimestamp, breakpoints)) {
    while (runIndex < runs.length && runs[runIndex].end <= timestamp) runIndex += 1;
    const run = runs[runIndex];
    if (!run || timestamp < run.start) continue;
    const end = run.offset + (timestamp - run.start) / DAY_MS + 1;
    const start = Math.max(0, end - Math.max(1, Math.floor(windowDays)));
    points.push({ date: timestampToDateOnly(timestamp), timestamp, balance: (areaAt(end) - areaAt(start)) / (end - start) });
  }

  if (actualLastTimestamp === undefined) {
    return { actual: [], forecast: points };
  }

  const actual: MovingAveragePoint[] = [];
  const forecast: MovingAveragePoint[] = [];

  for (const point of points) {
    if (point.timestamp <= actualLastTimestamp + Number.EPSILON) {
      actual.push(point);
    } else {
      forecast.push(point);
    }
  }

  // 実績末尾の移動平均値を予測系列の先頭に複製し、境界で線が途切れないようにする。
  if (forecast.length > 0 && actual.length > 0) {
    forecast.unshift({ ...actual[actual.length - 1] });
  }

  return { actual, forecast };
}

export type ChartDataPoint = {
  date: string;
  timestamp: number;
  order: number;
  actualBalance?: number;
  actualDescription?: string;
  forecastBalance?: number;
  forecastDescription?: string;
  trendBalance?: number;
  trendForecastBalance?: number;
};

export function buildDenseChartData({
  actualLineSeries,
  forecastLineSeries,
  trendLineSeries,
  trendForecastLineSeries = [],
  xDomain,
}: {
  actualLineSeries: DailyBalanceChartPoint[];
  forecastLineSeries: DailyBalanceChartPoint[];
  trendLineSeries: MovingAveragePoint[];
  trendForecastLineSeries?: MovingAveragePoint[];
  xDomain: [number, number];
}): ChartDataPoint[] {
  const points: ChartDataPoint[] = [];
  const trendByTimestamp = new Map(
    trendLineSeries.map((point) => [point.timestamp, point.balance]),
  );
  const trendForecastByTimestamp = new Map(
    trendForecastLineSeries.map((point) => [point.timestamp, point.balance]),
  );
  const actualByTimestamp = new Map(
    actualLineSeries.map((point) => [point.timestamp, point]),
  );
  const forecastByTimestamp = new Map(
    forecastLineSeries.map((point) => [point.timestamp, point]),
  );

  const actualFirst = actualLineSeries[0]?.timestamp;
  const actualLast = actualLineSeries[actualLineSeries.length - 1]?.timestamp;
  const forecastFirst = forecastLineSeries[0]?.timestamp;
  const forecastLast = forecastLineSeries[forecastLineSeries.length - 1]?.timestamp;

  const timestamps = chartTimestamps(xDomain[0], xDomain[1], [
    ...actualLineSeries.map(point => point.timestamp), ...forecastLineSeries.map(point => point.timestamp),
  ]);
  for (const timestamp of timestamps) {
    const actualInRange =
      actualFirst !== undefined &&
      actualLast !== undefined &&
      timestamp >= actualFirst &&
      timestamp <= actualLast;
    const forecastInRange =
      forecastFirst !== undefined &&
      forecastLast !== undefined &&
      timestamp >= forecastFirst &&
      timestamp <= forecastLast;

    const actualPoint = actualInRange
      ? findLastPointBeforeOrAt(actualLineSeries, timestamp)
      : undefined;
    const forecastPoint = forecastInRange
      ? findLastPointBeforeOrAt(forecastLineSeries, timestamp)
      : undefined;

    const exactActualPoint = actualByTimestamp.get(timestamp);
    const exactForecastPoint = forecastByTimestamp.get(timestamp);

    points.push({
      date: timestampToDateOnly(timestamp),
      timestamp,
      order: 0,
      actualBalance: actualPoint?.balance,
      actualDescription: exactActualPoint?.description,
      forecastBalance: forecastPoint?.balance,
      forecastDescription: exactForecastPoint?.description,
      trendBalance: trendByTimestamp.get(timestamp) ?? (timestamp >= (trendLineSeries[0]?.timestamp ?? Infinity) && timestamp <= (trendLineSeries.at(-1)?.timestamp ?? -Infinity) ? findLastPointBeforeOrAt(trendLineSeries, timestamp)?.balance : undefined),
      trendForecastBalance: trendForecastByTimestamp.get(timestamp) ?? (timestamp >= (trendForecastLineSeries[0]?.timestamp ?? Infinity) && timestamp <= (trendForecastLineSeries.at(-1)?.timestamp ?? -Infinity) ? findLastPointBeforeOrAt(trendForecastLineSeries, timestamp)?.balance : undefined),
    });
  }

  return points;
}

export function buildBalanceChartSegments({
  actualPoints,
  forecastPoints = [],
  todayPoint,
  displayStartDate,
  displayEndDate,
  currentBalance,
}: {
  actualPoints: BalanceChartInputPoint[];
  forecastPoints?: BalanceChartInputPoint[];
  todayPoint?: BalanceChartInputPoint;
  displayStartDate?: string;
  displayEndDate?: string;
  currentBalance: number;
}): BalanceChartSegments {
  const actualSeries = aggregateBalancePointsByDate(actualPoints);
  const forecastEventSeries = aggregateBalancePointsByDate(forecastPoints);
  const boundaryPoint = todayPoint ? toDailyPoint(todayPoint) : null;
  const actualBaseSeries = boundaryPoint ? upsertDailyPoint(actualSeries, boundaryPoint) : actualSeries;
  const forecastBaseSeries = boundaryPoint
    ? sortDailyPoints([boundaryPoint, ...forecastEventSeries])
    : forecastEventSeries;
  const allTimestamps = [...actualBaseSeries, ...forecastBaseSeries].map((point) => point.timestamp);
  const fallbackStart = allTimestamps.length > 0 ? Math.min(...allTimestamps) : dateOnlyToTimestamp(displayStartDate ?? "1970-01-01");
  const fallbackEnd = allTimestamps.length > 0 ? Math.max(...allTimestamps) : fallbackStart;
  const xDomain: [number, number] = [
    displayStartDate
      ? dateOnlyToTimestamp(displayStartDate)
      : fallbackStart === fallbackEnd
        ? fallbackStart - DAY_MS * 7
        : fallbackStart,
    displayEndDate
      ? dateOnlyToTimestamp(displayEndDate)
      : fallbackStart === fallbackEnd
        ? fallbackEnd + DAY_MS * 7
        : fallbackEnd,
  ];
  const actualEndTimestamp = boundaryPoint
    ? Math.min(Math.max(boundaryPoint.timestamp, xDomain[0]), xDomain[1])
    : xDomain[1];
  const forecastStartTimestamp = boundaryPoint
    ? Math.min(Math.max(boundaryPoint.timestamp, xDomain[0]), xDomain[1])
    : xDomain[0];
  // 予測系列は「今日」境界か実際の予測データがあるときだけ生成する。
  // どちらも無い（取引履歴のような事実のみのチャート）場合は空にして、
  // 現在残高の高さに水平な破線が湧く（合成端点の副作用）のを防ぐ。
  const hasForecastContext = boundaryPoint !== null || forecastEventSeries.length > 0;

  return {
    actualLineSeries: ensureRangeEndpoints(actualBaseSeries, xDomain[0], actualEndTimestamp, currentBalance),
    forecastEventSeries,
    forecastLineSeries: hasForecastContext
      ? ensureRangeEndpoints(
          forecastBaseSeries,
          forecastStartTimestamp,
          xDomain[1],
          boundaryPoint?.balance ?? currentBalance,
        )
      : [],
    xDomain,
  };
}

export function isMoreThanThreeMonths(startDate: string, endDate: string) {
  return endDate > addMonthsToDateOnly(startDate, 3);
}

function getStartOfNextMonth(value: string) {
  const { year, month } = parseDateParts(value);

  return formatDateParts(new Date(Date.UTC(year, month, 1)));
}

export function buildTimeScaleTicks(startDate: string, endDate: string) {
  if (endDate < startDate) {
    return [];
  }

  const ticks: number[] = [];
  const useMonthTicks = isMoreThanThreeMonths(startDate, endDate);
  let cursor = useMonthTicks ? getStartOfNextMonth(startDate) : startDate;

  const startParts = parseDateParts(startDate);
  const endParts = parseDateParts(endDate);
  const monthStep = Math.max(1, Math.ceil(((endParts.year - startParts.year) * 12 + endParts.month - startParts.month) / 24));
  while (cursor <= endDate && ticks.length < 24) {
    ticks.push(dateOnlyToTimestamp(cursor));
    cursor = useMonthTicks ? addMonthsToDateOnly(cursor, monthStep) : addDaysToDateOnly(cursor, 7);
  }

  if (ticks.length === 0) {
    ticks.push(dateOnlyToTimestamp(startDate));
  }

  return ticks;
}

/**
 * X 軸ラベル。年の繰り返しをやめ、先頭と年替わりのみ「'26 7月」を出し、以降は「8月」。
 * 月内表示（週次ティック）のときは「7/6」形式。
 */
export function formatChartAxisTick(value: number, ticks: number[], useMonthTicks: boolean) {
  const dateOnly = timestampToDateOnly(value);
  const { year, month, day } = parseDateParts(dateOnly);

  if (!useMonthTicks) {
    return `${month}/${day}`;
  }

  const index = ticks.indexOf(value);
  const previousYear =
    index > 0 ? parseDateParts(timestampToDateOnly(ticks[index - 1])).year : null;

  if (index <= 0 || year !== previousYear) {
    return `'${String(year).slice(-2)} ${month}月`;
  }

  return `${month}月`;
}

type PathContext = {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void;
};

type Vertex = [number, number];

const DEFAULT_CORNER_RADIUS = 7;

/** データ点を stepAfter（前の値で水平 → 新しい値へ垂直）の頂点列に展開する。 */
function toStepAfterVertices(points: Vertex[]): Vertex[] {
  if (points.length === 0) {
    return [];
  }

  const vertices: Vertex[] = [points[0]];
  for (let index = 1; index < points.length; index += 1) {
    const [x, y] = points[index];
    const previousY = points[index - 1][1];
    vertices.push([x, previousY]);
    vertices.push([x, y]);
  }

  return vertices;
}

/** 折れ線の各頂点を半径 radius で面取りしてパスに書き出す。start が true なら直前のパスに連結する（面の下辺用）。 */
function emitRoundedPolyline(context: PathContext, vertices: Vertex[], radius: number, connect: boolean) {
  if (vertices.length === 0) {
    return;
  }

  if (connect) {
    context.lineTo(vertices[0][0], vertices[0][1]);
  } else {
    context.moveTo(vertices[0][0], vertices[0][1]);
  }
  if (vertices.length <= 2) {
    for (let index = 1; index < vertices.length; index += 1) {
      context.lineTo(vertices[index][0], vertices[index][1]);
    }
    return;
  }

  for (let index = 1; index < vertices.length - 1; index += 1) {
    const [px, py] = vertices[index - 1];
    const [cx, cy] = vertices[index];
    const [nx, ny] = vertices[index + 1];
    const d1 = Math.hypot(cx - px, cy - py);
    const d2 = Math.hypot(nx - cx, ny - cy);
    if (d1 === 0 || d2 === 0) {
      context.lineTo(cx, cy);
      continue;
    }

    const r = Math.min(radius, d1 / 2, d2 / 2);
    context.lineTo(cx + ((px - cx) / d1) * r, cy + ((py - cy) / d1) * r);
    context.quadraticCurveTo(cx, cy, cx + ((nx - cx) / d2) * r, cy + ((ny - cy) / d2) * r);
  }

  const last = vertices[vertices.length - 1];
  context.lineTo(last[0], last[1]);
}

/**
 * 角を丸めた stepAfter 曲線ファクトリ（Recharts / d3-shape の CurveFactory 互換）。
 * 残高が階段関数である意味論（#283・C-6）は保ちつつ、90 度の角を面取りして
 * 「ガッタガタ」した見た目をやわらげる。line と area の両方（面の上辺・下辺）に対応する。
 */
export function roundedStepAfter(radius = DEFAULT_CORNER_RADIUS) {
  return function curveRoundedStepAfter(context: PathContext) {
    let buffer: Vertex[] = [];
    // d3 の area は上辺→下辺の 2 本を続けて描くため、下辺は moveTo ではなく lineTo で連結する必要がある。
    // lineFlag: NaN=単純な線 / 0=面の上辺（moveTo）/ 1=面の下辺（lineTo で連結）。
    let lineFlag = Number.NaN;

    return {
      areaStart() {
        lineFlag = 0;
      },
      areaEnd() {
        lineFlag = Number.NaN;
      },
      lineStart() {
        buffer = [];
      },
      lineEnd() {
        emitRoundedPolyline(context, toStepAfterVertices(buffer), radius, lineFlag === 1);
        if (lineFlag === 0 || lineFlag === 1) {
          lineFlag = 1 - lineFlag;
        }
      },
      point(x: number, y: number) {
        buffer.push([Number(x), Number(y)]);
      },
    };
  };
}

export function getDashboardChartStartDate(today: string) {
  return addMonthsToDateOnly(today, -1);
}

export function getDashboardChartEndDate(today: string, months: number) {
  return addMonthsToDateOnly(today, months);
}

export { DAY_MS };
