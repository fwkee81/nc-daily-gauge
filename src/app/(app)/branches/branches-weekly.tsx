"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronRight, TrendingDown, TrendingUp } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { format, parseISO } from "date-fns";
import { getMilestoneTier } from "@/lib/cup-milestones";
import type {
  BranchNewRenewalRow,
  BranchWeeklyCoachCupRow,
  BranchWeeklyDailyRow,
  BranchWeeklyPrevDailyRow,
  BranchWeeklySummaryRow,
  CustomerNcLevel,
} from "@/lib/types/database";

// The 4 stats that drill down into a customer list — value column keeps
// this key so BranchesWeekly can look their breakdown up in newRenewalsByKey.
const NEW_RENEWAL_LEVELS: { level: CustomerNcLevel; label: string }[] = [
  { level: "5-day", label: "New 5-Day" },
  { level: "10-day", label: "10-Day" },
  { level: "20-day", label: "20-Day" },
  { level: "30-day", label: "30-Day" },
];

// Percentage change vs last week, shown as a compact up/down badge under a
// stat's value — previous === 0 can't divide, so it falls back to "New"
// (something from nothing) or nothing at all (still nothing).
function TrendBadge({ current, previous }: { current: number; previous: number }) {
  if (previous === 0) {
    if (current === 0) return null;
    return (
      <span className="flex items-center gap-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
        <TrendingUp className="size-3" /> New
      </span>
    );
  }
  const pct = ((current - previous) / previous) * 100;
  const isUp = pct > 0;
  const isFlat = Math.round(pct) === 0;
  return (
    <span
      className={`flex items-center gap-0.5 text-[11px] font-medium ${
        isFlat
          ? "text-muted-foreground"
          : isUp
            ? "text-emerald-600 dark:text-emerald-400"
            : "text-red-600 dark:text-red-400"
      }`}
    >
      {!isFlat && (isUp ? <TrendingUp className="size-3" /> : <TrendingDown className="size-3" />)}
      {isFlat ? "Flat" : `${isUp ? "+" : ""}${pct.toFixed(0)}%`}
    </span>
  );
}

function Stat({
  label,
  value,
  decimals = 0,
  onClick,
  trend,
}: {
  label: string;
  value: number;
  decimals?: number;
  onClick?: () => void;
  trend?: { current: number; previous: number };
}) {
  const content = (
    <>
      <p className="flex items-center gap-1 text-xs text-muted-foreground">
        {onClick && <ChevronRight className="size-3" />}
        {label}
      </p>
      <p className="flex items-baseline gap-1.5">
        <span className="text-lg font-semibold">{Number(value).toFixed(decimals)}</span>
        {trend && (
          <span className="text-xs font-medium text-sky-600 dark:text-sky-400">
            was {trend.previous.toFixed(decimals)}
          </span>
        )}
      </p>
      {trend && <TrendBadge current={trend.current} previous={trend.previous} />}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        className="rounded-md border px-3 py-2 text-left transition-colors hover:bg-accent"
        onClick={onClick}
      >
        {content}
      </button>
    );
  }

  return <div className="rounded-md border px-3 py-2">{content}</div>;
}

const BAR_HEIGHT_PX = 64;

function DailyBars({
  daily,
  prevDaily,
  compare,
}: {
  daily: BranchWeeklyDailyRow[];
  prevDaily: BranchWeeklyPrevDailyRow[];
  compare: boolean;
}) {
  if (daily.length === 0) return null;
  const showCompare = compare && prevDaily.length > 0;
  const max = Math.max(...daily.map((d) => d.total_cups), ...(showCompare ? prevDaily.map((d) => d.total_cups) : []), 1);

  return (
    <div
      className="mb-4 grid items-end gap-2 rounded-md border bg-muted/30 p-3"
      style={{ gridTemplateColumns: `repeat(${daily.length}, minmax(0, 1fr))` }}
    >
      {daily.map((d, i) => {
        const tierEmoji = getMilestoneTier(d.total_cups)?.emoji;
        const prev = showCompare ? prevDaily[i] : undefined;
        return (
          <div key={d.date} className="flex flex-col items-center gap-1">
            <span className="flex items-center gap-0.5 text-xs font-medium">
              {d.total_cups}
              {tierEmoji && <span aria-hidden>{tierEmoji}</span>}
            </span>
            <div
              className="flex w-full items-end justify-center gap-1"
              style={{ height: BAR_HEIGHT_PX }}
            >
              {prev && (
                <div
                  className="w-5 rounded-t bg-muted-foreground/30"
                  style={{ height: Math.max(4, Math.round((prev.total_cups / max) * BAR_HEIGHT_PX)) }}
                  title={`${format(parseISO(prev.date), "d MMM")} (last week) · ${prev.total_cups} cups`}
                />
              )}
              <div
                className="w-5 rounded-t bg-primary"
                style={{ height: Math.max(4, Math.round((d.total_cups / max) * BAR_HEIGHT_PX)) }}
                title={`${format(parseISO(d.date), "d MMM")} · ${d.total_cups} cups`}
              />
            </div>
            <span className="text-[11px] text-muted-foreground">{format(parseISO(d.date), "EEE")}</span>
          </div>
        );
      })}
      {showCompare && (
        <div className="col-span-full mt-1 flex items-center justify-center gap-4 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1">
            <span className="inline-block size-2 rounded-sm bg-primary" /> This week
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block size-2 rounded-sm bg-muted-foreground/30" /> Last week
          </span>
        </div>
      )}
    </div>
  );
}

export function BranchesWeekly({
  summary,
  newRenewals,
  coachCups,
  ownClubId,
  date,
  month,
}: {
  summary: BranchWeeklySummaryRow[];
  newRenewals: BranchNewRenewalRow[];
  coachCups: BranchWeeklyCoachCupRow[];
  ownClubId: string | null;
  date: string;
  month: string;
}) {
  const [breakdownOpen, setBreakdownOpen] = useState<{
    clubName: string;
    label: string;
    rows: BranchNewRenewalRow[];
  } | null>(null);
  const [coachCupOpen, setCoachCupOpen] = useState<{
    clubName: string;
    rows: BranchWeeklyCoachCupRow[];
  } | null>(null);
  const [compareEnabled, setCompareEnabled] = useState(false);

  const newRenewalsByKey = useMemo(() => {
    const map = new Map<string, BranchNewRenewalRow[]>();
    for (const row of newRenewals) {
      const key = `${row.club_id}::${row.nc_level}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(row);
    }
    return map;
  }, [newRenewals]);

  const coachCupsByClub = useMemo(() => {
    const map = new Map<string, BranchWeeklyCoachCupRow[]>();
    for (const row of coachCups) {
      if (!map.has(row.club_id)) map.set(row.club_id, []);
      map.get(row.club_id)!.push(row);
    }
    return map;
  }, [coachCups]);

  if (summary.length === 0) {
    return (
      <p className="mt-6 text-sm text-muted-foreground">
        Nothing to show yet — this shows up once your club is registered.
      </p>
    );
  }

  return (
    <div className="mt-6 space-y-3">
      <label className="flex items-center gap-2 text-sm">
        <Switch checked={compareEnabled} onCheckedChange={setCompareEnabled} />
        <Label className="font-normal">Compare to last week</Label>
      </label>

      {summary.map((branch) => {
        const isOwn = branch.club_id === ownClubId;
        const hasActivity = branch.operating_days > 0;
        const statByLevel: Record<CustomerNcLevel, number | undefined> = {
          "5-day": branch.total_5day,
          "10-day": branch.total_10day,
          "20-day": branch.total_20day,
          "30-day": branch.total_30day,
          "Ala Carte": undefined,
          "Take Home": undefined,
        };
        const prevStatByLevel: Record<CustomerNcLevel, number | undefined> = {
          "5-day": branch.prev_total_5day,
          "10-day": branch.prev_total_10day,
          "20-day": branch.prev_total_20day,
          "30-day": branch.prev_total_30day,
          "Ala Carte": undefined,
          "Take Home": undefined,
        };
        const showTrend = compareEnabled && branch.prev_operating_days > 0;

        return (
          <Card key={branch.club_id}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                {branch.club_name}
                {isOwn && <Badge>Your club</Badge>}
              </CardTitle>
              <CardDescription>
                {hasActivity ? (
                  <>
                    Last {branch.operating_days} operating day
                    {branch.operating_days === 1 ? "" : "s"}
                    {branch.window_start &&
                      branch.window_end &&
                      ` · ${format(parseISO(branch.window_start), "d MMM")} – ${format(parseISO(branch.window_end), "d MMM")}`}
                  </>
                ) : (
                  "No check-ins yet"
                )}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <DailyBars daily={branch.daily} prevDaily={branch.prev_daily} compare={compareEnabled} />
              <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
                <Stat
                  label="Total Cups"
                  value={branch.total_cups}
                  trend={showTrend ? { current: branch.total_cups, previous: branch.prev_total_cups } : undefined}
                />
                <Stat
                  label="Avg Cups/Day"
                  value={branch.operating_days > 0 ? branch.total_cups / branch.operating_days : 0}
                  decimals={1}
                  trend={
                    showTrend
                      ? {
                          current: branch.total_cups / branch.operating_days,
                          previous: branch.prev_total_cups / branch.prev_operating_days,
                        }
                      : undefined
                  }
                />
                <Stat
                  label="Coach's Cup"
                  value={branch.coach_cup_total}
                  onClick={() =>
                    setCoachCupOpen({
                      clubName: branch.club_name,
                      rows: coachCupsByClub.get(branch.club_id) ?? [],
                    })
                  }
                  trend={
                    showTrend
                      ? { current: branch.coach_cup_total, previous: branch.prev_coach_cup_total }
                      : undefined
                  }
                />
                {NEW_RENEWAL_LEVELS.map(({ level, label }) => {
                  const value = statByLevel[level];
                  if (value === undefined) return null;
                  const rows = newRenewalsByKey.get(`${branch.club_id}::${level}`) ?? [];
                  return (
                    <Stat
                      key={level}
                      label={label}
                      value={value}
                      onClick={() => setBreakdownOpen({ clubName: branch.club_name, label, rows })}
                      trend={showTrend ? { current: value, previous: prevStatByLevel[level] ?? 0 } : undefined}
                    />
                  );
                })}
                <Stat label="Consumption VP" value={branch.consumption_vp} decimals={2} />
              </div>
            </CardContent>
            <div className="flex flex-wrap gap-2 px-6 pb-6">
              <Link
                href={`/reports/daily?club=${branch.club_id}&date=${date}`}
                className="inline-flex items-center gap-1 rounded-md border px-3 py-1.5 text-sm transition-colors hover:bg-accent"
              >
                Daily Report <ChevronRight className="size-4 text-muted-foreground" />
              </Link>
              <Link
                href={`/reports/metrics?club=${branch.club_id}&month=${month}`}
                className="inline-flex items-center gap-1 rounded-md border px-3 py-1.5 text-sm transition-colors hover:bg-accent"
              >
                NC Metrics <ChevronRight className="size-4 text-muted-foreground" />
              </Link>
              <Link
                href={`/admin/customers?club=${branch.club_id}`}
                className="inline-flex items-center gap-1 rounded-md border px-3 py-1.5 text-sm transition-colors hover:bg-accent"
              >
                Customers <ChevronRight className="size-4 text-muted-foreground" />
              </Link>
              <Link
                href={`/wellness-report?club=${branch.club_id}`}
                className="inline-flex items-center gap-1 rounded-md border px-3 py-1.5 text-sm transition-colors hover:bg-accent"
              >
                Wellness Report <ChevronRight className="size-4 text-muted-foreground" />
              </Link>
            </div>
          </Card>
        );
      })}

      <Dialog open={!!breakdownOpen} onOpenChange={(open) => !open && setBreakdownOpen(null)}>
        <DialogContent className="max-h-[80vh] overflow-y-auto sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {breakdownOpen?.clubName} — {breakdownOpen?.label}
            </DialogTitle>
          </DialogHeader>
          <ul className="divide-y">
            {breakdownOpen?.rows.map((r, i) => (
              <li
                key={`${r.customer_name}-${r.created_at}-${i}`}
                className="flex items-center justify-between py-2 text-sm"
              >
                <span className="flex items-center gap-1.5">
                  {r.kind === "new" ? <Badge>New</Badge> : <Badge variant="secondary">Renewal</Badge>}
                  {r.customer_name}
                </span>
                <span className="text-muted-foreground">{r.coach_name ?? "—"}</span>
              </li>
            ))}
            {breakdownOpen?.rows.length === 0 && (
              <p className="py-4 text-center text-sm text-muted-foreground">No customers yet.</p>
            )}
          </ul>
        </DialogContent>
      </Dialog>

      <Dialog open={!!coachCupOpen} onOpenChange={(open) => !open && setCoachCupOpen(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{coachCupOpen?.clubName} — Coach&apos;s Cup, average per coach</DialogTitle>
          </DialogHeader>
          <ul className="divide-y">
            {coachCupOpen?.rows.map((c) => (
              <li key={c.coach_id} className="flex items-center justify-between py-2 text-sm">
                <span>{c.coach_name}</span>
                <span className="flex items-center gap-2">
                  <span className="text-muted-foreground">{c.total_cups} cups</span>
                  <span className="font-semibold">{c.avg_cups_per_day.toFixed(2)}/day</span>
                </span>
              </li>
            ))}
            {coachCupOpen?.rows.length === 0 && (
              <p className="py-4 text-center text-sm text-muted-foreground">
                No coach&apos;s cup check-ins yet.
              </p>
            )}
          </ul>
        </DialogContent>
      </Dialog>
    </div>
  );
}
