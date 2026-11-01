import { useState } from "react";
import { useExportData } from "@/api/hooks";
import { addDays, fromIsoDate, startOfWeek, toIsoDate } from "@/lib/dates";
import { useEscapeToClose } from "@/lib/useEscapeToClose";

const MAX_DAYS = 93;
const WEEKDAY_FORMATTER = new Intl.DateTimeFormat(undefined, { weekday: "narrow" });
const MONTH_YEAR_FORMATTER = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" });
const SHORT_DATE_FORMATTER = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

function dayCount(from: string, to: string): number {
  return Math.round((fromIsoDate(to).getTime() - fromIsoDate(from).getTime()) / 86_400_000) + 1;
}

export function ExportDataDialog({ onClose }: { onClose: () => void }) {
  useEscapeToClose(onClose);
  const exportData = useExportData();

  const today = new Date();
  const [start, setStart] = useState<string | null>(null);
  const [end, setEnd] = useState<string | null>(null);
  const [viewMonth, setViewMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const [status, setStatus] = useState<string | null>(null);

  const todayIso = toIsoDate(today);
  const gridStart = startOfWeek(viewMonth);
  const weeks: Date[][] = [];
  let cursor = gridStart;
  for (let w = 0; w < 6; w++) {
    const row: Date[] = [];
    for (let d = 0; d < 7; d++) {
      row.push(cursor);
      cursor = addDays(cursor, 1);
    }
    weeks.push(row);
  }
  const weekdayLabels = weeks[0].map((day) => WEEKDAY_FORMATTER.format(day));

  function pickDay(iso: string) {
    setStatus(null);
    if (start == null || end != null) {
      setStart(iso);
      setEnd(null);
    } else if (iso < start) {
      setEnd(start);
      setStart(iso);
    } else {
      setEnd(iso);
    }
  }

  function pickPreset(days: number) {
    setStatus(null);
    setEnd(todayIso);
    setStart(toIsoDate(addDays(today, -(days - 1))));
    setViewMonth(new Date(today.getFullYear(), today.getMonth(), 1));
  }

  const rangeStart = start;
  const rangeEnd = end ?? start;
  const days = rangeStart && rangeEnd ? dayCount(rangeStart, rangeEnd) : 0;
  const tooLong = days > MAX_DAYS;
  const canExport = days > 0 && !tooLong && !exportData.isPending;

  function inRange(iso: string): boolean {
    return rangeStart != null && rangeEnd != null && iso >= rangeStart && iso <= rangeEnd;
  }

  async function run(action: "copy" | "download") {
    if (!rangeStart || !rangeEnd) return;
    setStatus(null);
    exportData.mutate(
      { from: rangeStart, to: rangeEnd },
      {
        onSuccess: async (data) => {
          const text = JSON.stringify(data, null, 2);
          if (action === "copy") {
            try {
              await navigator.clipboard.writeText(text);
              setStatus("Copied to clipboard.");
            } catch {
              setStatus("Couldn't access the clipboard; use Download instead.");
            }
            return;
          }
          const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
          const link = document.createElement("a");
          link.href = url;
          link.download = `meal-tracker-${rangeStart}_to_${rangeEnd}.json`;
          link.click();
          URL.revokeObjectURL(url);
          setStatus("Downloaded.");
        },
      },
    );
  }

  const presetClass =
    "text-xs px-2.5 py-1 rounded-full border border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700";

  return (
    <>
      <div className="fixed inset-0 bg-black/30 z-40" onClick={onClose} />
      <div className="fixed inset-0 z-50 flex items-start justify-center pt-16 p-4 pointer-events-none">
        <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-xl w-full max-w-sm p-4 pointer-events-auto">
          <h2 className="text-base font-semibold text-gray-800 dark:text-gray-100 mb-1">Export data</h2>
          <p className="text-xs text-gray-400 dark:text-gray-400 mb-3">
            Logged meals, goals, weight and profile for a date range, as JSON you can paste into a chat.
          </p>

          <div className="flex gap-2 mb-3">
            <button className={presetClass} onClick={() => pickPreset(7)}>Last 7 days</button>
            <button className={presetClass} onClick={() => pickPreset(14)}>Last 14 days</button>
            <button className={presetClass} onClick={() => pickPreset(30)}>Last 30 days</button>
          </div>

          <div className="flex items-center justify-between mb-2">
            <button
              onClick={() => setViewMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1, 1))}
              className="w-8 h-8 rounded-full hover:bg-gray-100 dark:hover:bg-gray-700 flex items-center justify-center text-gray-500 dark:text-gray-300"
              aria-label="Previous month"
            >
              &larr;
            </button>
            <div className="font-semibold text-sm text-gray-800 dark:text-gray-100">{MONTH_YEAR_FORMATTER.format(viewMonth)}</div>
            <button
              onClick={() => setViewMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1, 1))}
              className="w-8 h-8 rounded-full hover:bg-gray-100 dark:hover:bg-gray-700 flex items-center justify-center text-gray-500 dark:text-gray-300"
              aria-label="Next month"
            >
              &rarr;
            </button>
          </div>

          <table className="w-full border-separate border-spacing-y-1 border-spacing-x-0 mb-2">
            <thead>
              <tr>
                {weekdayLabels.map((label, i) => (
                  <th key={i} className="text-xs text-gray-400 dark:text-gray-400 font-normal pb-1">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {weeks.map((row) => (
                <tr key={toIsoDate(row[0])}>
                  {row.map((day) => {
                    const iso = toIsoDate(day);
                    const inMonth = day.getMonth() === viewMonth.getMonth();
                    const isEdge = iso === rangeStart || iso === rangeEnd;
                    const selected = inRange(iso);
                    return (
                      <td key={iso} className={`p-0 text-center ${selected && !isEdge ? "bg-blue-100 dark:bg-blue-500/20" : ""}`}>
                        <button
                          onClick={() => pickDay(iso)}
                          className={`w-9 h-9 rounded-full text-sm transition ${
                            isEdge
                              ? "bg-blue-500 text-white"
                              : `${inMonth ? "text-gray-800 dark:text-gray-100" : "text-gray-300 dark:text-gray-600"} hover:bg-gray-100 dark:hover:bg-gray-700`
                          } ${iso === todayIso && !isEdge ? "ring-2 ring-blue-400" : ""}`}
                        >
                          {day.getDate()}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>

          <div className="text-xs text-center text-gray-500 dark:text-gray-300 mb-3 min-h-4">
            {days === 0 && "Pick a start and end date, or a preset."}
            {days > 0 && !tooLong && rangeStart && rangeEnd && (
              <>
                {SHORT_DATE_FORMATTER.format(fromIsoDate(rangeStart))}
                {rangeEnd !== rangeStart && ` - ${SHORT_DATE_FORMATTER.format(fromIsoDate(rangeEnd))}`}
                {` (${days} ${days === 1 ? "day" : "days"})`}
                {end == null && " - pick an end date, or export just this day"}
              </>
            )}
            {tooLong && <span className="text-red-500">Max {MAX_DAYS} days per export.</span>}
          </div>

          {exportData.isError && (
            <p className="text-xs text-red-500 mb-2">{(exportData.error as Error).message}</p>
          )}
          {status && <p className="text-xs text-green-600 dark:text-green-400 mb-2">{status}</p>}

          <div className="flex gap-2">
            <button
              onClick={onClose}
              className="text-sm py-2 px-3 rounded-lg border border-gray-200 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700"
            >
              Close
            </button>
            <button
              onClick={() => run("download")}
              disabled={!canExport}
              className="flex-1 text-sm py-2 rounded-lg border border-blue-500 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-500/10 disabled:opacity-40"
            >
              Download
            </button>
            <button
              onClick={() => run("copy")}
              disabled={!canExport}
              className="flex-1 text-sm py-2 rounded-lg text-white bg-blue-500 hover:bg-blue-600 disabled:opacity-40"
            >
              {exportData.isPending ? "..." : "Copy"}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
