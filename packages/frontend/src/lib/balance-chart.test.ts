import { describe, expect, it } from "vitest";
import {
  buildBalanceChartSegments,
  buildDenseChartData,
  buildMovingAverageSeries,
  dateOnlyToTimestamp,
  projectDailyShortfalls,
  timestampToDateOnly,
} from "./balance-chart";

describe("projectDailyShortfalls", () => {
  it("starts at today, keeps an intraday shortfall, and carries the closing balance", () => {
    const dates = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((day) => `2026-07-0${day}`);
    expect(projectDailyShortfalls(dates.map(dateOnlyToTimestamp), dates[1], 1_500, [
      { date: dates[2], balance: -1_000 },
      { date: dates[2], balance: 400 },
      { date: dates[5], balance: -2_000 },
      { date: dates[7], balance: 1_000 },
    ])).toEqual([undefined, undefined, -1_000, 0, undefined, -2_000, -2_000, 0, undefined]);
  });

  it("includes a shortfall that already exists on the current date", () => {
    const today = "2026-07-01";
    expect(projectDailyShortfalls([dateOnlyToTimestamp(today)], today, -500, [
      { date: today, balance: 2_000 },
    ])).toEqual([-500]);
  });
});

describe("buildMovingAverageSeries", () => {
  it("returns an empty array for empty input", () => {
    expect(buildMovingAverageSeries([], 7)).toEqual({ actual: [], forecast: [] });
  });

  it("returns an empty array when windowDays is not positive", () => {
    const points = [
      { date: "2026-07-01", timestamp: dateOnlyToTimestamp("2026-07-01"), balance: 100_000, eventCount: 1 },
    ];

    expect(buildMovingAverageSeries(points, 0)).toEqual({ actual: [], forecast: [] });
    expect(buildMovingAverageSeries(points, -1)).toEqual({ actual: [], forecast: [] });
  });

  it("returns a single point for a single-day actual line", () => {
    const points = [
      { date: "2026-07-01", timestamp: dateOnlyToTimestamp("2026-07-01"), balance: 100_000, eventCount: 1 },
    ];

    const { actual: result } = buildMovingAverageSeries(points, 7);

    expect(result).toEqual([
      { date: "2026-07-01", timestamp: dateOnlyToTimestamp("2026-07-01"), balance: 100_000 },
    ]);
  });

  it("uses a 7-day backward window and averages only past closing values", () => {
    const segments = buildBalanceChartSegments({
      actualPoints: Array.from({ length: 10 }, (_, index) => ({
        date: `2026-07-${String(index + 1).padStart(2, "0")}`,
        balance: (index + 1) * 1_000,
      })),
      displayStartDate: "2026-07-01",
      displayEndDate: "2026-07-10",
      currentBalance: 10_000,
    });

    const { actual: result } = buildMovingAverageSeries(segments.actualLineSeries, 7);

    expect(result.length).toBe(10);
    expect(result[0]).toEqual({
      date: "2026-07-01",
      timestamp: dateOnlyToTimestamp("2026-07-01"),
      balance: 1_000,
    });
    expect(result[1]).toEqual({
      date: "2026-07-02",
      timestamp: dateOnlyToTimestamp("2026-07-02"),
      balance: 1_500,
    });
    expect(result[6]).toEqual({
      date: "2026-07-07",
      timestamp: dateOnlyToTimestamp("2026-07-07"),
      balance: 4_000,
    });
    expect(result[7]).toEqual({
      date: "2026-07-08",
      timestamp: dateOnlyToTimestamp("2026-07-08"),
      balance: 5_000,
    });
    expect(result[9]).toEqual({
      date: "2026-07-10",
      timestamp: dateOnlyToTimestamp("2026-07-10"),
      balance: 7_000,
    });
  });

  it("uses a 30-day backward window when requested", () => {
    const segments = buildBalanceChartSegments({
      actualPoints: Array.from({ length: 10 }, (_, index) => ({
        date: `2026-07-${String(index + 1).padStart(2, "0")}`,
        balance: (index + 1) * 1_000,
      })),
      displayStartDate: "2026-07-01",
      displayEndDate: "2026-07-10",
      currentBalance: 10_000,
    });

    const { actual: result } = buildMovingAverageSeries(segments.actualLineSeries, 30);

    expect(result[9].balance).toBe(5_500);
  });

  it("uses the available days for the head period when the window is not yet filled", () => {
    const segments = buildBalanceChartSegments({
      actualPoints: [
        { date: "2026-07-01", balance: 1_000 },
        { date: "2026-07-02", balance: 2_000 },
        { date: "2026-07-03", balance: 3_000 },
      ],
      displayStartDate: "2026-07-01",
      displayEndDate: "2026-07-03",
      currentBalance: 3_000,
    });

    const { actual: result } = buildMovingAverageSeries(segments.actualLineSeries, 7);

    expect(result.map((point) => point.balance)).toEqual([1_000, 1_500, 2_000]);
  });

  it("does not include future closing values in the average", () => {
    const segments = buildBalanceChartSegments({
      actualPoints: [
        { date: "2026-07-01", balance: 100_000 },
        { date: "2026-07-02", balance: 100_000 },
        { date: "2026-07-03", balance: 100_000 },
        { date: "2026-07-04", balance: 100_000 },
        { date: "2026-07-05", balance: 100_000 },
        { date: "2026-07-06", balance: 200_000 },
        { date: "2026-07-07", balance: 200_000 },
        { date: "2026-07-08", balance: 200_000 },
        { date: "2026-07-09", balance: 200_000 },
        { date: "2026-07-10", balance: 200_000 },
      ],
      displayStartDate: "2026-07-01",
      displayEndDate: "2026-07-10",
      currentBalance: 200_000,
    });

    const { actual: result } = buildMovingAverageSeries(segments.actualLineSeries, 7);

    // Day 5 (index 4) should only average the first 5 days of 100,000
    expect(result[4].balance).toBe(100_000);
    // Day 6 (index 5) should be (5 * 100_000 + 200_000) / 6
    expect(result[5].balance).toBe((5 * 100_000 + 200_000) / 6);
  });

  it("preserves the step-after closing value on days without an explicit transaction", () => {
    const segments = buildBalanceChartSegments({
      actualPoints: [
        { date: "2026-07-01", balance: 10_000 },
        { date: "2026-07-05", balance: 50_000 },
      ],
      displayStartDate: "2026-07-01",
      displayEndDate: "2026-07-05",
      currentBalance: 50_000,
    });

    const { actual: result } = buildMovingAverageSeries(segments.actualLineSeries, 7);

    expect(result.map((point) => point.balance)).toEqual([10_000, 10_000, 10_000, 10_000, 18_000]);
  });

  it("uses the step-after closing value from the extended range endpoints", () => {
    const segments = buildBalanceChartSegments({
      actualPoints: [{ date: "2026-07-03", balance: 30_000 }],
      displayStartDate: "2026-07-01",
      displayEndDate: "2026-07-05",
      currentBalance: 30_000,
    });

    const { actual: result } = buildMovingAverageSeries(segments.actualLineSeries, 7);

    expect(result.length).toBe(5);
    expect(result.map((point) => point.balance)).toEqual([30_000, 30_000, 30_000, 30_000, 30_000]);
    expect(result.map((point) => timestampToDateOnly(point.timestamp))).toEqual([
      "2026-07-01",
      "2026-07-02",
      "2026-07-03",
      "2026-07-04",
      "2026-07-05",
    ]);
  });

  it("returns the same result for actual-only input when forecast is omitted", () => {
    const actual = [
      { date: "2026-07-01", timestamp: dateOnlyToTimestamp("2026-07-01"), balance: 10_000, eventCount: 1 },
      { date: "2026-07-02", timestamp: dateOnlyToTimestamp("2026-07-02"), balance: 20_000, eventCount: 1 },
      { date: "2026-07-03", timestamp: dateOnlyToTimestamp("2026-07-03"), balance: 30_000, eventCount: 1 },
    ];

    const result = buildMovingAverageSeries(actual, 7);

    expect(result.actual.map((point) => point.balance)).toEqual([10_000, 15_000, 20_000]);
    expect(result.forecast).toEqual([]);
  });

  it("extends the moving average into the forecast window using a cumulative window", () => {
    const actual = [
      { date: "2026-07-01", timestamp: dateOnlyToTimestamp("2026-07-01"), balance: 10_000, eventCount: 1 },
      { date: "2026-07-02", timestamp: dateOnlyToTimestamp("2026-07-02"), balance: 20_000, eventCount: 1 },
      { date: "2026-07-03", timestamp: dateOnlyToTimestamp("2026-07-03"), balance: 30_000, eventCount: 1 },
    ];
    const forecast = [
      { date: "2026-07-04", timestamp: dateOnlyToTimestamp("2026-07-04"), balance: 20_000, eventCount: 1 },
      { date: "2026-07-05", timestamp: dateOnlyToTimestamp("2026-07-05"), balance: 50_000, eventCount: 1 },
      { date: "2026-07-06", timestamp: dateOnlyToTimestamp("2026-07-06"), balance: 80_000, eventCount: 1 },
    ];

    const { actual: actualTrend, forecast: forecastTrend } = buildMovingAverageSeries(actual, 7, forecast);

    expect(actualTrend.map((point) => point.balance)).toEqual([10_000, 15_000, 20_000]);
    expect(forecastTrend.map((point) => point.balance)).toEqual([20_000, 20_000, 26_000, 35_000]);
  });

  it("duplicates the boundary moving average at the head of the forecast series", () => {
    const actual = [
      { date: "2026-07-01", timestamp: dateOnlyToTimestamp("2026-07-01"), balance: 10_000, eventCount: 1 },
      { date: "2026-07-02", timestamp: dateOnlyToTimestamp("2026-07-02"), balance: 20_000, eventCount: 1 },
      { date: "2026-07-03", timestamp: dateOnlyToTimestamp("2026-07-03"), balance: 30_000, eventCount: 1 },
    ];
    const forecast = [
      { date: "2026-07-04", timestamp: dateOnlyToTimestamp("2026-07-04"), balance: 20_000, eventCount: 1 },
      { date: "2026-07-05", timestamp: dateOnlyToTimestamp("2026-07-05"), balance: 50_000, eventCount: 1 },
    ];

    const { actual: actualTrend, forecast: forecastTrend } = buildMovingAverageSeries(actual, 7, forecast);

    const lastActual = actualTrend[actualTrend.length - 1];
    const firstForecast = forecastTrend[0];

    expect(lastActual).toEqual(firstForecast);
    expect(lastActual?.timestamp).toBe(dateOnlyToTimestamp("2026-07-03"));
    expect(lastActual?.balance).toBe(20_000);
  });

  it("does not crash when the actual series is empty and only forecast is given", () => {
    const forecast = [
      { date: "2026-07-04", timestamp: dateOnlyToTimestamp("2026-07-04"), balance: 20_000, eventCount: 1 },
      { date: "2026-07-05", timestamp: dateOnlyToTimestamp("2026-07-05"), balance: 50_000, eventCount: 1 },
      { date: "2026-07-06", timestamp: dateOnlyToTimestamp("2026-07-06"), balance: 80_000, eventCount: 1 },
    ];

    const result = buildMovingAverageSeries([], 7, forecast);

    expect(result.actual).toEqual([]);
    expect(result.forecast.map((point) => point.balance)).toEqual([20_000, 35_000, 50_000]);
  });
});

describe("buildDenseChartData", () => {
  it("returns one dense row per day in the xDomain", () => {
    const segments = buildBalanceChartSegments({
      actualPoints: [
        { date: "2026-07-01", balance: 10_000 },
        { date: "2026-07-03", balance: 30_000 },
      ],
      displayStartDate: "2026-07-01",
      displayEndDate: "2026-07-05",
      currentBalance: 30_000,
    });

    const chartData = buildDenseChartData({
      actualLineSeries: segments.actualLineSeries,
      forecastLineSeries: segments.forecastLineSeries,
      trendLineSeries: [],
      xDomain: segments.xDomain,
    });

    expect(chartData.map((point) => point.date)).toEqual([
      "2026-07-01",
      "2026-07-02",
      "2026-07-03",
      "2026-07-04",
      "2026-07-05",
    ]);
  });

  it("uses step-after actual values only within the actual line range and is undefined after the actual last point", () => {
    const segments = buildBalanceChartSegments({
      actualPoints: [
        { date: "2026-07-01", balance: 10_000 },
        { date: "2026-07-05", balance: 50_000 },
      ],
      forecastPoints: [
        { date: "2026-07-06", balance: 60_000 },
        { date: "2026-07-08", balance: 80_000 },
      ],
      todayPoint: { date: "2026-07-04", balance: 40_000 },
      displayStartDate: "2026-07-01",
      displayEndDate: "2026-07-08",
      currentBalance: 40_000,
    });

    const chartData = buildDenseChartData({
      actualLineSeries: segments.actualLineSeries,
      forecastLineSeries: segments.forecastLineSeries,
      trendLineSeries: [],
      xDomain: segments.xDomain,
    });

    expect(chartData.map((point) => point.actualBalance)).toEqual([
      10_000, 10_000, 10_000, 40_000, undefined, undefined, undefined, undefined,
    ]);
  });

  it("is undefined for forecast before the forecast start and defined from the forecast start", () => {
    const segments = buildBalanceChartSegments({
      actualPoints: [
        { date: "2026-07-01", balance: 10_000 },
        { date: "2026-07-05", balance: 50_000 },
      ],
      forecastPoints: [
        { date: "2026-07-06", balance: 60_000 },
        { date: "2026-07-08", balance: 80_000 },
      ],
      todayPoint: { date: "2026-07-04", balance: 40_000 },
      displayStartDate: "2026-07-01",
      displayEndDate: "2026-07-08",
      currentBalance: 40_000,
    });

    const chartData = buildDenseChartData({
      actualLineSeries: segments.actualLineSeries,
      forecastLineSeries: segments.forecastLineSeries,
      trendLineSeries: [],
      xDomain: segments.xDomain,
    });

    expect(chartData.map((point) => point.forecastBalance)).toEqual([
      undefined, undefined, undefined, 40_000, 40_000, 60_000, 60_000, 80_000,
    ]);
  });

  it("maps the trend balance for days inside the actual range and omits it outside", () => {
    const segments = buildBalanceChartSegments({
      actualPoints: [
        { date: "2026-07-01", balance: 10_000 },
        { date: "2026-07-02", balance: 20_000 },
        { date: "2026-07-03", balance: 30_000 },
      ],
      forecastPoints: [
        { date: "2026-07-05", balance: 50_000 },
      ],
      todayPoint: { date: "2026-07-03", balance: 30_000 },
      displayStartDate: "2026-07-01",
      displayEndDate: "2026-07-06",
      currentBalance: 30_000,
    });
    const { actual: trendLineSeries } = buildMovingAverageSeries(segments.actualLineSeries, 2);

    const chartData = buildDenseChartData({
      actualLineSeries: segments.actualLineSeries,
      forecastLineSeries: segments.forecastLineSeries,
      trendLineSeries,
      xDomain: segments.xDomain,
    });

    expect(chartData.map((point) => point.trendBalance)).toEqual([
      10_000, 15_000, 25_000, undefined, undefined, undefined,
    ]);
  });

  it("contains both actual and forecast balances at the same-day boundary", () => {
    const segments = buildBalanceChartSegments({
      actualPoints: [
        { date: "2026-07-01", balance: 10_000 },
        { date: "2026-07-04", balance: 40_000 },
      ],
      forecastPoints: [
        { date: "2026-07-06", balance: 60_000 },
        { date: "2026-07-08", balance: 80_000 },
      ],
      todayPoint: { date: "2026-07-04", balance: 40_000 },
      displayStartDate: "2026-07-01",
      displayEndDate: "2026-07-08",
      currentBalance: 40_000,
    });

    const chartData = buildDenseChartData({
      actualLineSeries: segments.actualLineSeries,
      forecastLineSeries: segments.forecastLineSeries,
      trendLineSeries: [],
      xDomain: segments.xDomain,
    });

    const boundary = chartData.find((point) => point.date === "2026-07-04");
    expect(boundary).toEqual({
      date: "2026-07-04",
      timestamp: dateOnlyToTimestamp("2026-07-04"),
      order: 0,
      actualBalance: 40_000,
      actualDescription: undefined,
      forecastBalance: 40_000,
      forecastDescription: undefined,
      trendBalance: undefined,
      trendForecastBalance: undefined,
    });
  });

  it("preserves actual and forecast descriptions only on exact days", () => {
    const segments = buildBalanceChartSegments({
      actualPoints: [
        { date: "2026-07-01", balance: 10_000, description: "Salary" },
        { date: "2026-07-04", balance: 40_000, description: "Today" },
      ],
      forecastPoints: [
        { date: "2026-07-06", balance: 60_000, description: "Rent" },
      ],
      todayPoint: { date: "2026-07-04", balance: 40_000, description: "Today" },
      displayStartDate: "2026-07-01",
      displayEndDate: "2026-07-06",
      currentBalance: 40_000,
    });

    const chartData = buildDenseChartData({
      actualLineSeries: segments.actualLineSeries,
      forecastLineSeries: segments.forecastLineSeries,
      trendLineSeries: [],
      xDomain: segments.xDomain,
    });

    const actualDay = chartData.find((point) => point.date === "2026-07-01");
    const forecastDay = chartData.find((point) => point.date === "2026-07-06");
    const interpolatedDay = chartData.find((point) => point.date === "2026-07-02");
    const boundaryDay = chartData.find((point) => point.date === "2026-07-04");

    expect(actualDay?.actualDescription).toBe("Salary");
    expect(forecastDay?.forecastDescription).toBe("Rent");
    expect(interpolatedDay?.actualDescription).toBeUndefined();
    expect(interpolatedDay?.forecastDescription).toBeUndefined();
    expect(boundaryDay?.actualDescription).toBe("Today");
    expect(boundaryDay?.forecastDescription).toBe("Today");
  });
});

describe("bounded long-range charts", () => {
  it("handles thousands of years with bounded output and exact rolling-window values", () => {
    const points = [
      { date: "1000-01-01", balance: 100 },
      { date: "9999-12-30", balance: 200 },
      { date: "9999-12-31", balance: 300 },
    ].map(point => ({ ...point, timestamp: dateOnlyToTimestamp(point.date), eventCount: 1 }));
    const trend = buildMovingAverageSeries(points, 7);
    expect(trend.actual.length).toBeLessThanOrEqual(4096);
    expect(trend.actual[0].balance).toBe(100);
    expect(trend.actual.at(-1)?.balance).toBe((5 * 100 + 200 + 300) / 7);
    const chart = buildDenseChartData({ actualLineSeries: points, forecastLineSeries: [], trendLineSeries: trend.actual, xDomain: [points[0].timestamp, points[2].timestamp] });
    expect(chart.length).toBeLessThanOrEqual(4096);
    expect(chart[0].actualBalance).toBe(100);
    expect(chart.at(-1)?.actualBalance).toBe(300);
    expect(chart.find(point => point.date === "9999-12-30")?.actualBalance).toBe(200);
  });
});
