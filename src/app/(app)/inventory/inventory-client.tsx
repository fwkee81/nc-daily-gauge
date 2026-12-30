"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { addMonths, format, parse } from "date-fns";
import { Plus, ArrowDownToLine, ArrowUpFromLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { whatsappShareLink } from "@/lib/whatsapp";
import { WhatsAppIcon } from "@/components/whatsapp-link";
import type { InventoryStockLevelRow, InventoryTransaction } from "@/lib/types/database";
import { StockDialog } from "./stock-dialog";
import { AddProductDialog } from "./add-product-dialog";
import { TransactionsTable } from "./transactions-table";

// The products coaches reach for every day — shown as a prominent grid up
// top so they don't have to scan the full catalog. Everything else still
// shows up below, under "Other products". Matched by exact product name
// (see the seed list in supabase/migrations/051_inventory.sql).
const FREQUENT_GROUPS: { label: string; names: string[] }[] = [
  {
    label: "F1 Shakes",
    names: [
      "F1 Vanilla",
      "F1 Chocolate",
      "F1 Summer Berries",
      "F1 Banana",
      "F1 Cookies",
      "F1 Latte",
      "F1 Red Bean",
    ],
  },
  {
    label: "Aloe",
    names: ["Aloe Original", "Aloe Mandarin", "Aloe Mango"],
  },
  {
    label: "Tea",
    names: ["Tea Lemon 100g", "Tea Peach 100g", "Tea Ginger 100g", "Guarana Tea"],
  },
];

interface ProductOption {
  id: string;
  name: string;
  vp: number;
}

interface PersonOption {
  id: string;
  name: string;
}

export function InventoryClient({
  isAdmin,
  clubName,
  products,
  stockLevels,
  customers,
  coaches,
  transactions,
  month,
  hasExplicitMonth,
}: {
  isAdmin: boolean;
  clubName: string | null;
  products: ProductOption[];
  stockLevels: InventoryStockLevelRow[];
  customers: PersonOption[];
  coaches: PersonOption[];
  transactions: InventoryTransaction[];
  month: string;
  hasExplicitMonth: boolean;
}) {
  const router = useRouter();
  const [stockDialog, setStockDialog] = useState<"in" | "out" | null>(null);
  const [addProductOpen, setAddProductOpen] = useState(false);

  function goToMonth(m: string) {
    router.push(`/inventory?month=${m}`);
  }

  // The server defaults "this month" using its own clock (Vercel runs in
  // UTC), which can be a day off from the club's actual local date right
  // around a month boundary. If no month was explicitly requested,
  // self-correct to the browser's local month right after hydration.
  // Mirrors Daily Report / Finance / NC Metrics.
  useEffect(() => {
    if (hasExplicitMonth) return;
    const clientMonth = format(new Date(), "yyyy-MM");
    if (clientMonth !== month) {
      router.replace(`/inventory?month=${clientMonth}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const parsedMonth = parse(month, "yyyy-MM", new Date());

  const customerNameById = useMemo(() => new Map(customers.map((c) => [c.id, c.name])), [customers]);
  const coachNameById = useMemo(() => new Map(coaches.map((c) => [c.id, c.name])), [coaches]);
  const productNameById = useMemo(() => new Map(products.map((p) => [p.id, p.name])), [products]);

  const stockByName = useMemo(
    () => new Map(stockLevels.map((s) => [s.product_name, s])),
    [stockLevels]
  );
  const frequentNames = useMemo(
    () => new Set(FREQUENT_GROUPS.flatMap((g) => g.names)),
    []
  );
  const otherStock = useMemo(
    () =>
      stockLevels
        .filter((s) => !frequentNames.has(s.product_name))
        .sort((a, b) => a.product_name.localeCompare(b.product_name)),
    [stockLevels, frequentNames]
  );

  function handleDone() {
    router.refresh();
  }

  // Current stock only — not the movement history below, which can get long
  // and isn't what someone checking "do we need to restock X" wants to read.
  // Built fresh at click time (not memoized off the page's render time) so
  // the timestamp is accurate even if the page has been sitting open a
  // while before someone taps Share.
  function openStockListShare() {
    const lines = stockLevels
      .slice()
      .sort((a, b) => a.product_name.localeCompare(b.product_name))
      .map((s) => `${s.product_name}: ${s.on_hand}`);
    const message = [
      `📦 Stock list — ${clubName ?? "Club"}`,
      format(new Date(), "d MMM yyyy, h:mm a"),
      "",
      ...lines,
    ].join("\n");
    window.open(whatsappShareLink(message), "_blank", "noopener,noreferrer");
  }

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Inventory</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {clubName ?? "Your club"} — stock in/out for Herbalife products.
          </p>
        </div>
        {isAdmin && (
          <Button
            variant="ghost"
            size="sm"
            className="gap-1.5 text-muted-foreground"
            onClick={() => setAddProductOpen(true)}
          >
            <Plus className="size-4" /> Add product
          </Button>
        )}
      </div>

      <div className="mt-4 flex gap-3">
        <Button
          variant="secondary"
          className="h-14 flex-1 gap-2 rounded-xl text-base font-semibold"
          onClick={() => setStockDialog("in")}
        >
          <ArrowDownToLine className="size-5" /> Stock in
        </Button>
        <Button
          className="h-14 flex-1 gap-2 rounded-xl text-base font-semibold"
          onClick={() => setStockDialog("out")}
        >
          <ArrowUpFromLine className="size-5" /> Stock out
        </Button>
      </div>

      <div className="mt-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Current stock</h2>
          {stockLevels.length > 0 && (
            <button
              type="button"
              onClick={openStockListShare}
              className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm text-[#25D366] transition-colors hover:bg-accent"
            >
              <WhatsAppIcon className="size-4" /> Share stock list
            </button>
          )}
        </div>

        {FREQUENT_GROUPS.map((group) => {
          const items = group.names
            .map((name) => stockByName.get(name))
            .filter((s): s is InventoryStockLevelRow => Boolean(s));
          if (items.length === 0) return null;

          return (
            <div key={group.label} className="mt-4">
              <h3 className="text-sm font-medium text-muted-foreground">{group.label}</h3>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
                {items.map((s) => (
                  <div key={s.product_id} className="rounded-md border px-3 py-2.5">
                    <p className="text-sm leading-tight font-medium">{s.product_name}</p>
                    <p
                      className={cn(
                        "mt-1 text-xl font-semibold",
                        s.on_hand < 0 && "text-destructive"
                      )}
                    >
                      {s.on_hand}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          );
        })}

        {otherStock.length > 0 && (
          <div className="mt-6">
            <h3 className="text-sm font-medium text-muted-foreground">Other products</h3>
            <div className="mt-2 divide-y rounded-md border">
              {otherStock.map((s) => (
                <div
                  key={s.product_id}
                  className="flex items-center justify-between px-3 py-2 text-sm"
                >
                  <span>{s.product_name}</span>
                  <span className={cn("font-medium", s.on_hand < 0 && "text-destructive")}>
                    {s.on_hand}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {stockLevels.length === 0 && (
          <p className="mt-3 text-sm text-muted-foreground">No products yet.</p>
        )}
      </div>

      <div className="mt-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Recent movements — {format(parsedMonth, "MMMM yyyy")}</h2>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => goToMonth(format(addMonths(parsedMonth, -1), "yyyy-MM"))}
            >
              ← Prev month
            </Button>
            <Input
              type="month"
              className="w-auto"
              value={month}
              onChange={(e) => goToMonth(e.target.value)}
            />
            <Button
              variant="outline"
              size="sm"
              onClick={() => goToMonth(format(addMonths(parsedMonth, 1), "yyyy-MM"))}
            >
              Next month →
            </Button>
          </div>
        </div>
        <div className="mt-3">
          <TransactionsTable
            transactions={transactions}
            isAdmin={isAdmin}
            productNameById={productNameById}
            customerNameById={customerNameById}
            coachNameById={coachNameById}
          />
        </div>
      </div>

      {stockDialog && (
        <StockDialog
          direction={stockDialog}
          open={Boolean(stockDialog)}
          onOpenChange={(open) => !open && setStockDialog(null)}
          products={products}
          customers={customers}
          onDone={handleDone}
        />
      )}

      {isAdmin && (
        <AddProductDialog
          open={addProductOpen}
          onOpenChange={setAddProductOpen}
          onDone={handleDone}
        />
      )}
    </div>
  );
}
