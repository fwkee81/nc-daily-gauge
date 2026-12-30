"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { addDays, differenceInCalendarDays, format } from "date-fns";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { PaginationBar } from "@/components/ui/pagination-bar";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Combobox, type ComboboxOption } from "@/components/combobox";
import type { FriendshipPass, FriendshipPassSource } from "@/lib/types/database";
import { awardFriendshipPasses, updateFriendshipPass, voidFriendshipPass } from "./actions";

export type FriendshipPassRow = FriendshipPass & {
  customer: { name: string; coach_id: string | null } | null;
  issued_by_coach: { name: string } | null;
  voided_by_coach: { name: string } | null;
  used_checkin: { customer: { name: string } | null } | null;
};

const SOURCE_LABEL: Record<FriendshipPassSource, string> = {
  pjs: "PJS",
  "30day_upgrade": "30-Day upgrade",
  special: "Special",
};

const SOURCE_DEFAULT_COUNT: Record<FriendshipPassSource, number | null> = {
  pjs: 3,
  "30day_upgrade": 2,
  special: null,
};

const PASSES_PAGE_SIZE = 20;

function fmtDate(iso: string) {
  return format(new Date(iso), "d MMM yyyy");
}

type PassStatus = "active" | "used" | "voided" | "expired";

function statusOf(pass: FriendshipPassRow): PassStatus {
  if (pass.voided) return "voided";
  if (pass.used_at) return "used";
  if (differenceInCalendarDays(new Date(pass.expires_at), new Date()) < 0) return "expired";
  return "active";
}

const STATUS_BADGE: Record<PassStatus, { label: string; variant: "default" | "secondary" | "destructive" }> = {
  active: { label: "Active", variant: "default" },
  used: { label: "Used", variant: "secondary" },
  voided: { label: "Voided", variant: "destructive" },
  expired: { label: "Expired", variant: "destructive" },
};

export function FriendshipPassClient({
  passes,
  customers,
  currentCoachId,
}: {
  passes: FriendshipPassRow[];
  customers: { id: string; name: string }[];
  currentCoachId: string;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [awarding, setAwarding] = useState(false);
  const [voiding, setVoiding] = useState<FriendshipPassRow | null>(null);
  const [editing, setEditing] = useState<FriendshipPassRow | null>(null);
  const [page, setPage] = useState(1);
  // Same "whose customer is this" field Coach's Cup attribution uses
  // (customers.coach_id) — lets a coach narrow both tables below to just
  // the customers counted under her, instead of the whole club.
  const [onlyMine, setOnlyMine] = useState(false);

  const customerOptions: ComboboxOption[] = customers.map((c) => ({ value: c.id, label: c.name }));

  const scoped = useMemo(
    () => (onlyMine ? passes.filter((p) => p.customer?.coach_id === currentCoachId) : passes),
    [passes, onlyMine, currentCoachId]
  );

  // Active-and-soonest-expiring first — the whole point of this page is to
  // see who needs a nudge before their pass goes to waste.
  const sorted = useMemo(() => {
    const statusRank: Record<PassStatus, number> = { active: 0, expired: 1, used: 2, voided: 3 };
    return [...scoped].sort((a, b) => {
      const ra = statusRank[statusOf(a)];
      const rb = statusRank[statusOf(b)];
      if (ra !== rb) return ra - rb;
      return a.expires_at.localeCompare(b.expires_at);
    });
  }, [scoped]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter((p) => (p.customer?.name ?? "").toLowerCase().includes(q));
  }, [sorted, search]);

  const summary = useMemo(() => {
    const byCustomer = new Map<
      string,
      { customerId: string; name: string; count: number; soonestExpiresAt: string }
    >();
    for (const p of scoped) {
      if (statusOf(p) !== "active") continue;
      const name = p.customer?.name ?? "Unknown";
      const existing = byCustomer.get(p.customer_id);
      if (!existing) {
        byCustomer.set(p.customer_id, {
          customerId: p.customer_id,
          name,
          count: 1,
          soonestExpiresAt: p.expires_at,
        });
      } else {
        existing.count += 1;
        if (p.expires_at < existing.soonestExpiresAt) existing.soonestExpiresAt = p.expires_at;
      }
    }
    return [...byCustomer.values()].sort((a, b) => a.soonestExpiresAt.localeCompare(b.soonestExpiresAt));
  }, [scoped]);

  // Several passes awarded in the same Award call share source/reason/
  // issued_at/expires_at — in this flat table they're separate, identical-
  // looking rows with nothing to show the original batch size, same issue
  // as the per-customer dialog. Computed from the full unfiltered passes
  // list so the count reflects what was actually awarded regardless of the
  // "only mine" toggle or the name search below.
  const batchTotalByPassId = useMemo(() => {
    const groups = new Map<string, number>();
    for (const p of passes) {
      const key = `${p.customer_id}|${p.source}|${p.reason}|${p.issued_at}|${p.expires_at}`;
      groups.set(key, (groups.get(key) ?? 0) + 1);
    }
    const result = new Map<string, number>();
    for (const p of passes) {
      const key = `${p.customer_id}|${p.source}|${p.reason}|${p.issued_at}|${p.expires_at}`;
      result.set(p.id, groups.get(key)!);
    }
    return result;
  }, [passes]);

  const [viewingCustomer, setViewingCustomer] = useState<{ id: string; name: string } | null>(null);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PASSES_PAGE_SIZE));
  const pageSafe = Math.min(page, pageCount);
  const paged = filtered.slice((pageSafe - 1) * PASSES_PAGE_SIZE, pageSafe * PASSES_PAGE_SIZE);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Friendship Pass</h1>
        <Button size="sm" onClick={() => setAwarding(true)}>
          Award Friendship Pass
        </Button>
      </div>

      <div className="flex items-center gap-2">
        <Switch id="only-mine" checked={onlyMine} onCheckedChange={setOnlyMine} />
        <Label htmlFor="only-mine" className="font-normal">
          Just my customers
        </Label>
      </div>

      <div>
        <h2 className="text-lg font-semibold">Who has active passes</h2>
        <div className="mt-2 overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Customer</TableHead>
                <TableHead className="text-right">Active passes</TableHead>
                <TableHead>Nearest expiry</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {summary.map((s) => {
                const daysLeft = differenceInCalendarDays(new Date(s.soonestExpiresAt), new Date());
                return (
                  <TableRow key={s.name}>
                    <TableCell className="font-medium">
                      <button
                        type="button"
                        className="text-primary underline-offset-4 hover:underline"
                        onClick={() => setViewingCustomer({ id: s.customerId, name: s.name })}
                      >
                        {s.name}
                      </button>
                    </TableCell>
                    <TableCell className="text-right">
                      <Badge variant="secondary">{s.count}</Badge>
                    </TableCell>
                    <TableCell className={cn(daysLeft <= 14 && "font-medium text-destructive")}>
                      {fmtDate(s.soonestExpiresAt)} ({daysLeft}d left)
                    </TableCell>
                  </TableRow>
                );
              })}
              {summary.length === 0 && (
                <TableRow>
                  <TableCell colSpan={3} className="text-center text-muted-foreground">
                    Nobody currently holds an active Friendship Pass.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      <div>
        <h2 className="text-lg font-semibold">All passes</h2>
        <Input
          className="mt-2 max-w-sm"
          placeholder="Search by name..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <div className="mt-2 overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Customer</TableHead>
                <TableHead>Source</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead className="text-right">Qty</TableHead>
                <TableHead>Issued by</TableHead>
                <TableHead>Issued</TableHead>
                <TableHead>Expires</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Used by</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {paged.map((p) => {
                const status = statusOf(p);
                const badge = STATUS_BADGE[status];
                return (
                  <TableRow key={p.id} className={status === "voided" ? "opacity-50" : undefined}>
                    <TableCell className="font-medium">
                      {p.customer?.name ? (
                        <button
                          type="button"
                          className="text-primary underline-offset-4 hover:underline"
                          onClick={() => setViewingCustomer({ id: p.customer_id, name: p.customer!.name })}
                        >
                          {p.customer.name}
                        </button>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell>{SOURCE_LABEL[p.source]}</TableCell>
                    <TableCell className="max-w-[200px] truncate" title={p.reason}>
                      {p.reason}
                    </TableCell>
                    <TableCell className="text-right">{batchTotalByPassId.get(p.id) ?? 1}</TableCell>
                    <TableCell>{p.issued_by_coach?.name ?? "—"}</TableCell>
                    <TableCell className="whitespace-nowrap">{fmtDate(p.issued_at)}</TableCell>
                    <TableCell className="whitespace-nowrap">{fmtDate(p.expires_at)}</TableCell>
                    <TableCell>
                      <Badge variant={badge.variant}>{badge.label}</Badge>
                      {status === "voided" && p.void_reason && (
                        <span className="ml-1 text-xs text-muted-foreground">— {p.void_reason}</span>
                      )}
                    </TableCell>
                    <TableCell>{status === "used" ? p.used_checkin?.customer?.name ?? "—" : "—"}</TableCell>
                    <TableCell>
                      <div className="flex gap-1">
                        {(status === "active" || status === "expired") && (
                          <Button size="sm" variant="outline" onClick={() => setEditing(p)}>
                            Edit
                          </Button>
                        )}
                        {status === "active" && (
                          <Button size="sm" variant="outline" onClick={() => setVoiding(p)}>
                            Void
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
              {filtered.length === 0 && (
                <TableRow>
                  <TableCell colSpan={10} className="text-center text-muted-foreground">
                    No Friendship Passes found.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
          <PaginationBar
            page={pageSafe}
            pageCount={pageCount}
            totalItems={filtered.length}
            pageSize={PASSES_PAGE_SIZE}
            onPageChange={setPage}
          />
        </div>
      </div>

      {awarding && (
        <AwardDialog
          customerOptions={customerOptions}
          open={awarding}
          onOpenChange={setAwarding}
          onDone={() => {
            setAwarding(false);
            router.refresh();
          }}
        />
      )}

      {editing && (
        <EditDialog
          pass={editing}
          open={!!editing}
          onOpenChange={(open) => !open && setEditing(null)}
          onDone={() => {
            setEditing(null);
            router.refresh();
          }}
        />
      )}

      {voiding && (
        <VoidDialog
          pass={voiding}
          open={!!voiding}
          onOpenChange={(open) => !open && setVoiding(null)}
          onDone={() => {
            setVoiding(null);
            router.refresh();
          }}
        />
      )}

      {viewingCustomer && (
        <CustomerPassesDialog
          customerName={viewingCustomer.name}
          passes={passes.filter((p) => p.customer_id === viewingCustomer.id)}
          open={!!viewingCustomer}
          onOpenChange={(open) => !open && setViewingCustomer(null)}
        />
      )}
    </div>
  );
}

// Everything about one customer's Friendship Passes in one place — issued,
// used (and for whom), voided, expired — instead of making a coach dig
// through "All passes" and search by name to piece that together.
function CustomerPassesDialog({
  customerName,
  passes,
  open,
  onOpenChange,
}: {
  customerName: string;
  passes: FriendshipPassRow[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const sorted = useMemo(
    () => [...passes].sort((a, b) => b.issued_at.localeCompare(a.issued_at)),
    [passes]
  );

  // Each "Award" call creates one row per pass (e.g. count=2 inserts 2 rows
  // sharing the same source/reason/issued_at/expires_at), so when the same
  // batch has several passes they look identical in the list below with
  // nothing to count them by — group by that shared key so a total is
  // visible up front instead of having to count matching cards by eye.
  const summary = useMemo(() => {
    const groups = new Map<
      string,
      { source: FriendshipPassSource; reason: string; expiresAt: string; passes: FriendshipPassRow[] }
    >();
    for (const p of sorted) {
      const key = `${p.source}|${p.reason}|${p.issued_at}|${p.expires_at}`;
      const existing = groups.get(key);
      if (existing) {
        existing.passes.push(p);
      } else {
        groups.set(key, { source: p.source, reason: p.reason, expiresAt: p.expires_at, passes: [p] });
      }
    }
    return Array.from(groups.values());
  }, [sorted]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{customerName}&apos;s Friendship Passes</DialogTitle>
        </DialogHeader>
        {summary.length > 0 && (
          <div className="space-y-1.5 rounded-md border bg-muted/40 p-3 text-sm">
            {summary.map((g, i) => {
              const counts: Record<PassStatus, number> = { active: 0, used: 0, voided: 0, expired: 0 };
              for (const p of g.passes) counts[statusOf(p)]++;
              const parts = (
                ["active", "used", "voided", "expired"] as PassStatus[]
              )
                .filter((s) => counts[s] > 0)
                .map((s) => `${counts[s]} ${STATUS_BADGE[s].label.toLowerCase()}`);
              return (
                <div key={i} className="flex items-baseline justify-between gap-2">
                  <span>
                    {SOURCE_LABEL[g.source]} — {g.reason}
                  </span>
                  <span className="shrink-0 text-muted-foreground">
                    {g.passes.length} total ({parts.join(", ")})
                  </span>
                </div>
              );
            })}
          </div>
        )}
        <div className="max-h-[70vh] space-y-3 overflow-y-auto">
          {sorted.map((p) => {
            const status = statusOf(p);
            const badge = STATUS_BADGE[status];
            return (
              <div key={p.id} className="space-y-1 rounded-md border p-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">
                    {SOURCE_LABEL[p.source]} — {p.reason}
                  </span>
                  <Badge variant={badge.variant}>{badge.label}</Badge>
                </div>
                <p className="text-muted-foreground">
                  Issued by {p.issued_by_coach?.name ?? "—"} on {fmtDate(p.issued_at)} · Expires{" "}
                  {fmtDate(p.expires_at)}
                </p>
                {status === "used" && (
                  <p className="text-muted-foreground">
                    Used for {p.used_checkin?.customer?.name ?? "—"}&apos;s check-in
                  </p>
                )}
                {status === "voided" && (
                  <p className="text-muted-foreground">
                    Voided by {p.voided_by_coach?.name ?? "—"}
                    {p.voided_at && ` on ${fmtDate(p.voided_at)}`}
                    {p.void_reason && ` — ${p.void_reason}`}
                  </p>
                )}
              </div>
            );
          })}
          {sorted.length === 0 && (
            <p className="text-center text-sm text-muted-foreground">No Friendship Passes found.</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function AwardDialog({
  customerOptions,
  open,
  onOpenChange,
  onDone,
}: {
  customerOptions: ComboboxOption[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}) {
  const defaultExpiresAt = format(addDays(new Date(), 90), "yyyy-MM-dd");
  const todayStr = format(new Date(), "yyyy-MM-dd");

  const [customerId, setCustomerId] = useState<string | null>(null);
  const [source, setSource] = useState<FriendshipPassSource>("pjs");
  const [customCount, setCustomCount] = useState("");
  const [reason, setReason] = useState("");
  const [showExpiryOverride, setShowExpiryOverride] = useState(false);
  const [expiresAt, setExpiresAt] = useState(defaultExpiresAt);
  const [isPending, setIsPending] = useState(false);

  const defaultCount = SOURCE_DEFAULT_COUNT[source];
  const isCustomCount = defaultCount === null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!customerId) {
      toast.error("Choose a customer.");
      return;
    }
    const count = isCustomCount ? Number(customCount) : defaultCount;
    if (!Number.isInteger(count) || count! < 1 || count! > 20) {
      toast.error("Count must be a whole number between 1 and 20.");
      return;
    }
    if (!reason.trim()) {
      toast.error("Enter a reason.");
      return;
    }
    if (showExpiryOverride && expiresAt < todayStr) {
      toast.error("Expiry date must be today or later.");
      return;
    }
    setIsPending(true);
    const result = await awardFriendshipPasses(
      customerId,
      source,
      count!,
      reason.trim(),
      showExpiryOverride ? expiresAt : null
    );
    setIsPending(false);

    if (result?.error) {
      toast.error(result.error);
      return;
    }
    toast.success(`${count} Friendship Pass${count === 1 ? "" : "es"} awarded.`);
    onDone();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Award Friendship Pass</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1">
            <Label>Customer *</Label>
            <Combobox
              options={customerOptions}
              value={customerId}
              onChange={setCustomerId}
              placeholder="Select customer..."
              searchPlaceholder="Search customers..."
            />
          </div>

          <div className="space-y-1">
            <Label>Source *</Label>
            <Select value={source} onValueChange={(v) => v && setSource(v as FriendshipPassSource)}>
              <SelectTrigger className="w-full">
                <SelectValue>{SOURCE_LABEL[source]}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="pjs">PJS — 3 passes</SelectItem>
                <SelectItem value="30day_upgrade">30-Day upgrade — 2 passes</SelectItem>
                <SelectItem value="special">Special — custom count</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {isCustomCount ? (
            <div className="space-y-1">
              <Label>Count *</Label>
              <Input
                type="number"
                min={1}
                max={20}
                value={customCount}
                onChange={(e) => setCustomCount(e.target.value)}
                required
              />
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Issues {defaultCount} passes.</p>
          )}

          <div>
            {!showExpiryOverride ? (
              <button
                type="button"
                className="text-sm text-muted-foreground underline underline-offset-4"
                onClick={() => setShowExpiryOverride(true)}
              >
                Expires {format(new Date(`${defaultExpiresAt}T00:00:00`), "d MMM yyyy")} (90 days) —
                change expiry date
              </button>
            ) : (
              <div className="space-y-1">
                <Label>Expiry date</Label>
                <Input
                  type="date"
                  min={todayStr}
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                />
              </div>
            )}
          </div>

          <div className="space-y-1">
            <Label>Reason *</Label>
            <Textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={source === "pjs" ? "e.g. New PJS sign-up" : "e.g. Hit first 30-Day upgrade"}
              rows={2}
              required
            />
          </div>

          <Button type="submit" disabled={isPending} className="w-full">
            {isPending ? "Awarding..." : "Award"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EditDialog({
  pass,
  open,
  onOpenChange,
  onDone,
}: {
  pass: FriendshipPassRow;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}) {
  const todayStr = format(new Date(), "yyyy-MM-dd");
  const [source, setSource] = useState<FriendshipPassSource>(pass.source);
  const [reason, setReason] = useState(pass.reason);
  const [expiresAt, setExpiresAt] = useState(pass.expires_at);
  const [isPending, setIsPending] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!reason.trim()) {
      toast.error("Enter a reason.");
      return;
    }
    if (expiresAt < todayStr) {
      toast.error("Expiry date must be today or later.");
      return;
    }
    setIsPending(true);
    const result = await updateFriendshipPass(pass.id, source, reason.trim(), expiresAt);
    setIsPending(false);

    if (result?.error) {
      toast.error(result.error);
      return;
    }
    toast.success("Friendship Pass updated.");
    onDone();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit pass — {pass.customer?.name}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1">
            <Label>Source *</Label>
            <Select value={source} onValueChange={(v) => v && setSource(v as FriendshipPassSource)}>
              <SelectTrigger className="w-full">
                <SelectValue>{SOURCE_LABEL[source]}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="pjs">PJS</SelectItem>
                <SelectItem value="30day_upgrade">30-Day upgrade</SelectItem>
                <SelectItem value="special">Special</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label>Expiry date *</Label>
            <Input
              type="date"
              min={todayStr}
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
              required
            />
          </div>

          <div className="space-y-1">
            <Label>Reason *</Label>
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} required />
          </div>

          <Button type="submit" disabled={isPending} className="w-full">
            {isPending ? "Saving..." : "Save changes"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function VoidDialog({
  pass,
  open,
  onOpenChange,
  onDone,
}: {
  pass: FriendshipPassRow;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const [isPending, setIsPending] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!reason.trim()) {
      toast.error("Enter a reason for voiding this pass.");
      return;
    }
    setIsPending(true);
    const result = await voidFriendshipPass(pass.id, reason.trim());
    setIsPending(false);

    if (result?.error) {
      toast.error(result.error);
      return;
    }
    toast.success("Friendship Pass voided.");
    onDone();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Void this pass — {pass.customer?.name}?</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <p className="text-sm text-muted-foreground">
            This can&apos;t be undone. The pass will no longer be usable on a walk-in check-in.
          </p>
          <div className="space-y-1">
            <Label>Reason *</Label>
            <Textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Awarded to the wrong customer by mistake"
              rows={2}
              required
            />
          </div>
          <Button type="submit" disabled={isPending} className="w-full">
            {isPending ? "Voiding..." : "Void pass"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
