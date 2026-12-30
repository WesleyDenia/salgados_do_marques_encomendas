"use client";

import * as React from "react";
import { BellRing, Check, Clock3, LayoutGrid, List, PackageCheck, Printer } from "lucide-react";

import { EmptyState } from "@/components/feedback/empty-state";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useOrderSettings, useOrderStores } from "@/features/orders/hooks/use-order-queries";
import { useUpdateOrderStatus } from "@/features/orders/hooks/use-order-mutations";
import { buildOrderPrintHref, openPrintPreviewWindow } from "@/lib/printing";
import { normalizePlanningDay } from "@/features/planning/utils";
import type { FryingPlan, FryingSlot } from "../types";
import { useFryingPlan, useRegisterFryingAlarms, useReprocessFryingPlan } from "../hooks";

const FRYING_PLAN_VIEW_MODE_STORAGE_KEY = "frying-planning-view-mode";
const FRYING_PLAN_FILTERS_STORAGE_KEY = "frying-planning-filters";
const PREPARATION_ALERT_AUDIO_URL = "/universfield-attention-chime-123107.mp3";
const PREPARATION_ALERT_REPETITIONS = 3;

type ViewMode = "list" | "cards";

type PersistedFryingPlanningFilters = {
  date: string;
  storeId: number;
};

export function parsePersistedFryingPlanningFilters(
  value: string | null,
): PersistedFryingPlanningFilters | null {
  if (!value) {
    return null;
  }

  try {
    const parsed = JSON.parse(value) as Partial<PersistedFryingPlanningFilters>;

    if (
      typeof parsed.date !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(parsed.date) ||
      typeof parsed.storeId !== "number" ||
      !Number.isInteger(parsed.storeId) ||
      parsed.storeId <= 0
    ) {
      return null;
    }

    return { date: parsed.date, storeId: parsed.storeId };
  } catch {
    return null;
  }
}

type FryingOrderProduct = {
  name: string;
  flavorNames: string[];
  isFrozen: boolean;
};

type FryingOrderSummary = {
  orderId: number;
  status: string;
  customerName: string | null;
  customerContact: string | null;
  storeName: string | null;
  paymentStatus: "pending" | "partial" | "paid" | null;
  paidAmount: number;
  orderTotal: number;
  notes: string | null;
  products: Map<number, FryingOrderProduct>;
  slotNames: Set<string>;
  startAt: string | null;
  finishAt: string | null;
  pickupAt: string | null;
};

type PreparationAlertAudio = Pick<
  HTMLAudioElement,
  "addEventListener" | "currentTime" | "play" | "removeEventListener"
>;

function uppercase(value: string) {
  return value.toLocaleUpperCase("pt-PT");
}

function uppercaseOrFallback(value: string | null, fallback: string) {
  return value?.trim() ? uppercase(value.trim()) : fallback;
}

function time(value: string | null, timeZone: string) {
  if (!value) return "—";

  return new Intl.DateTimeFormat("pt-PT", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function earliest(left: string | null, right: string | null) {
  if (!left) return right;
  if (!right) return left;

  return new Date(left).getTime() <= new Date(right).getTime() ? left : right;
}

function latest(left: string | null, right: string | null) {
  if (!left) return right;
  if (!right) return left;

  return new Date(left).getTime() >= new Date(right).getTime() ? left : right;
}

function summarizeOrders(slots: FryingSlot[]): FryingOrderSummary[] {
  const summaries = new Map<number, FryingOrderSummary>();

  for (const slot of slots) {
    for (const task of slot.tasks) {
      const current = summaries.get(task.orderId) ?? {
        orderId: task.orderId,
        status: task.status,
        customerName: task.customerName,
        customerContact: task.customerContact,
        storeName: task.storeName,
        paymentStatus: task.paymentStatus,
        paidAmount: task.paidAmount,
        orderTotal: task.orderTotal,
        notes: task.notes,
        products: new Map<number, FryingOrderProduct>(),
        slotNames: new Set<string>(),
        startAt: null,
        finishAt: null,
        pickupAt: task.pickupAt,
      };
      const startAt = task.heatingStartAt ?? task.startAt;

      current.products.set(task.orderItemId, {
        name: task.productName,
        flavorNames: task.flavorNames,
        isFrozen: task.isFrozen,
      });
      current.slotNames.add(slot.name);
      current.startAt = earliest(current.startAt, startAt);
      current.finishAt = latest(current.finishAt, task.finishAt);
      current.pickupAt ??= task.pickupAt;
      summaries.set(task.orderId, current);
    }
  }

  return [...summaries.values()].sort((left, right) => {
    const leftStart = left.startAt ? new Date(left.startAt).getTime() : Number.MAX_SAFE_INTEGER;
    const rightStart = right.startAt ? new Date(right.startAt).getTime() : Number.MAX_SAFE_INTEGER;

    return leftStart - rightStart || left.orderId - right.orderId;
  });
}

function ProductList({ products }: Readonly<{ products: Map<number, FryingOrderProduct> }>) {
  return (
    <div className="space-y-3">
      {[...products.entries()].map(([itemId, product]) => (
        <div key={itemId}>
          <p className="font-medium text-slate-950">{uppercase(product.name)}</p>
          {product.flavorNames.length ? (
            <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-700">
              {product.flavorNames.map((flavor, index) => <li key={`${flavor}-${index}`}>{formatFryingFlavor(flavor, product.isFrozen)}</li>)}
            </ul>
          ) : null}
        </div>
      ))}
    </div>
  );
}

export function formatFryingFlavor(flavor: string, isFrozen: boolean) {
  return uppercase(`${flavor} - ${isFrozen ? "CONGELADO" : "FRITO"}`);
}

export function formatNextPreparationDetails(orderId: number, customerName: string | null) {
  return `Encomenda #${orderId} · ${uppercaseOrFallback(customerName, "Cliente não identificado")}`;
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" }).format(value);
}

export function getFryingOrderStatusAction(status?: string) {
  if (status === "placed") {
    return { label: "Aceitar", nextStatus: "accepted" };
  }

  if (status === "ready") {
    return { label: "Em preparação", nextStatus: "preparing" };
  }

  if (status === "preparing") {
    return { label: "Concluir", nextStatus: "done" };
  }

  if (["done", "completed", "canceled", "rejected"].includes(status ?? "")) {
    return null;
  }

  return { label: "Pronto", nextStatus: "ready" };
}

export function isFryingPreparationPending(status?: string) {
  return !["ready", "preparing", "done", "completed", "canceled", "rejected"].includes(status ?? "");
}

export function playPreparationAlert(
  audio: PreparationAlertAudio,
  repetitions = PREPARATION_ALERT_REPETITIONS,
) {
  let playedCount = 0;

  const playNext = () => {
    if (playedCount >= repetitions) {
      audio.removeEventListener("ended", playNext);
      return;
    }

    playedCount += 1;
    audio.currentTime = 0;
    void audio.play().catch(() => undefined);
  };

  audio.addEventListener("ended", playNext);
  playNext();
}

function paymentLabel(status: FryingOrderSummary["paymentStatus"]) {
  const labels = { pending: "Pendente", partial: "Parcial", paid: "Pago" };

  return status ? labels[status] : "Por definir";
}

function paidAmount(summary: FryingOrderSummary) {
  if (summary.paymentStatus === "paid") return summary.orderTotal;

  return Math.min(summary.orderTotal, Math.max(0, summary.paidAmount));
}

function PaymentDetails({ summary }: Readonly<{ summary: FryingOrderSummary }>) {
  const paid = paidAmount(summary);
  const remaining = Math.max(0, summary.orderTotal - paid);

  return (
    <div className="space-y-1 text-sm text-slate-700">
      <p className="font-semibold text-slate-950">Estado do pagamento</p>
      <p>{paymentLabel(summary.paymentStatus)}</p>
      {summary.paymentStatus === "paid" ? <p><span className="font-medium text-slate-950">Valor pago:</span> {formatCurrency(paid)}</p> : null}
      {summary.paymentStatus === "partial" ? <><p><span className="font-medium text-slate-950">Valor pago:</span> {formatCurrency(paid)}</p><p><span className="font-medium text-slate-950">Falta pagar:</span> {formatCurrency(remaining)}</p></> : null}
      {summary.paymentStatus === "pending" ? <p><span className="font-medium text-slate-950">Falta pagar:</span> {formatCurrency(remaining)}</p> : null}
    </div>
  );
}

function slotSummary(slotNames: Set<string>) {
  return [...slotNames].map(uppercase).join(", ");
}

function TimingDetails({
  summary,
  timeZone,
}: Readonly<{
  summary: FryingOrderSummary;
  timeZone: string;
}>) {
  return (
    <dl className="grid grid-cols-3 gap-x-3">
      <TimingDetail label="Início" value={time(summary.startAt, timeZone)} />
      <TimingDetail label="Término" value={time(summary.finishAt, timeZone)} />
      <TimingDetail label="Entrega" value={time(summary.pickupAt, timeZone)} />
    </dl>
  );
}

function TimingDetail({ label, value }: Readonly<{ label: string; value: string }>) {
  return (
    <div>
      <dt className="text-sm font-semibold text-slate-950">{label}</dt>
      <dd className="mt-1 text-lg font-medium tabular-nums text-slate-700">{value}</dd>
    </div>
  );
}

function PlanningCards({ summaries, data, onPrint, onStatusChange, isUpdatingOrder, orderStatuses, statusLabels }: Readonly<{
  summaries: FryingOrderSummary[];
  data: FryingPlan;
  onPrint: (summary: FryingOrderSummary) => void;
  onStatusChange: (summary: FryingOrderSummary, nextStatus: string) => void;
  isUpdatingOrder: (orderId: number) => boolean;
  orderStatuses: ReadonlyMap<number, string>;
  statusLabels?: Record<string, string>;
}>) {
  return (
    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
      {summaries.map((summary) => (
        <article key={summary.orderId} className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <header className="flex min-h-9 items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <Button type="button" variant="outline" size="sm" onClick={() => onPrint(summary)}>
              <Printer className="size-3.5" />
              Imprimir
            </Button>
            {(() => {
              const action = getFryingOrderStatusAction(
                orderStatuses.get(summary.orderId) ?? summary.status,
              );

              return action ? (
                <Button
                  type="button"
                  size="sm"
                  disabled={isUpdatingOrder(summary.orderId)}
                  onClick={() => onStatusChange(summary, action.nextStatus)}
                >
                  <Check className="size-3.5" />
                  {isUpdatingOrder(summary.orderId) ? "A atualizar…" : action.label}
                </Button>
              ) : null;
            })()}
          </header>
          <div className="mt-4 space-y-2">
            <h2 className="text-base font-semibold text-slate-950">Encomenda #{summary.orderId}</h2>
            <p className="text-sm text-slate-700"><span className="font-medium text-slate-950">Estado:</span> {formatFryingOrderStatus(orderStatuses.get(summary.orderId) ?? summary.status, statusLabels)}</p>
            <div className="space-y-1 text-sm text-slate-700">
              <p><span className="font-medium text-slate-950">Nome:</span> {uppercaseOrFallback(summary.customerName, "Cliente não identificado")}</p>
              <p><span className="font-medium text-slate-950">Tel:</span> {summary.customerContact ?? "Por definir"}</p>
              <p><span className="font-medium text-slate-950">Retirada na loja:</span> {uppercaseOrFallback(summary.storeName, "Loja não carregada")}</p>
            </div>
          </div>
          <div className="mt-4 border-t border-slate-200 pt-4">
            <ProductList products={summary.products} />
          </div>
          <div className="mt-4 border-t border-slate-200 pt-4">
            <PaymentDetails summary={summary} />
          </div>
          {summary.notes?.trim() ? <p className="mt-4 border-t border-slate-200 pt-4 text-sm leading-6 text-slate-700"><span className="font-medium text-slate-950">Observações:</span> {summary.notes.trim()}</p> : null}
          <div className="mt-4 border-t border-slate-200 pt-4">
            <TimingDetails summary={summary} timeZone={data.timeZone} />
          </div>
        </article>
      ))}
    </div>
  );
}

export function formatFryingOrderStatus(status: string, labels?: Record<string, string>) {
  const fallbackLabels: Record<string, string> = {
    placed: "Realizado", accepted: "Aceito", ready: "Pronto", preparing: "Em preparação",
    done: "Concluído", completed: "Concluído", canceled: "Cancelado", rejected: "Rejeitado",
  };
  return labels?.[status] ?? fallbackLabels[status] ?? status;
}

function PlanningList({ summaries, data, orderStatuses, statusLabels }: Readonly<{ summaries: FryingOrderSummary[]; data: FryingPlan; orderStatuses: ReadonlyMap<number, string>; statusLabels?: Record<string, string> }>) {
  return (
    <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
      <Table>
        <TableHeader>
          <TableRow className="bg-slate-50/80">
            <TableHead>Encomenda</TableHead>
            <TableHead>Estado</TableHead>
            <TableHead>Retirada na loja</TableHead>
            <TableHead>Produtos</TableHead>
            <TableHead>Estado do pagamento</TableHead>
            <TableHead>Observações</TableHead>
            <TableHead>Cuba</TableHead>
            <TableHead>Início</TableHead>
            <TableHead>Término</TableHead>
            <TableHead>Entrega</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {summaries.map((summary) => (
            <TableRow key={summary.orderId} className="hover:bg-slate-50/80">
              <TableCell className="font-semibold text-slate-950">#{summary.orderId}<span className="mt-1 block text-sm font-normal text-slate-600">{uppercaseOrFallback(summary.customerName, "Cliente não identificado")}</span><span className="mt-1 block text-sm font-normal text-slate-600">{summary.customerContact ?? "Por definir"}</span></TableCell>
              <TableCell className="text-sm text-slate-700">{formatFryingOrderStatus(orderStatuses.get(summary.orderId) ?? summary.status, statusLabels)}</TableCell>
              <TableCell className="text-base text-slate-700">{uppercaseOrFallback(summary.storeName, "Loja não carregada")}</TableCell>
              <TableCell className="text-sm text-slate-700"><ProductList products={summary.products} /></TableCell>
              <TableCell className="text-sm text-slate-700"><PaymentDetails summary={summary} /></TableCell>
              <TableCell className="max-w-56 whitespace-pre-wrap text-sm text-slate-700">{summary.notes?.trim() || null}</TableCell>
              <TableCell className="text-base text-slate-700">{slotSummary(summary.slotNames)}</TableCell>
              <TableCell className="text-base font-medium tabular-nums text-slate-900">{time(summary.startAt, data.timeZone)}</TableCell>
              <TableCell className="text-base font-medium tabular-nums text-slate-900">{time(summary.finishAt, data.timeZone)}</TableCell>
              <TableCell className="text-base font-medium tabular-nums text-slate-900">{time(summary.pickupAt, data.timeZone)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function FryingPlanningBoard() {
  const { toast } = useToast();
  const settings = useOrderSettings();
  const stores = useOrderStores();
  const zone = settings.data?.timezone ?? "Europe/Lisbon";
  const storeOptions = React.useMemo(() => stores.data?.data ?? [], [stores.data]);
  const [date, setDate] = React.useState(() => normalizePlanningDay(undefined, zone));
  const [storeId, setStoreId] = React.useState(0);
  const [viewMode, setViewMode] = React.useState<ViewMode>("list");
  const [filtersHydrated, setFiltersHydrated] = React.useState(false);

  React.useEffect(() => {
    const savedFilters = parsePersistedFryingPlanningFilters(
      window.localStorage.getItem(FRYING_PLAN_FILTERS_STORAGE_KEY),
    );

    if (savedFilters) {
      setDate(savedFilters.date);
      setStoreId(savedFilters.storeId);
    }

    setFiltersHydrated(true);
  }, []);

  React.useEffect(() => {
    if (!filtersHydrated || storeOptions.length === 0) {
      return;
    }

    if (storeOptions.some((store) => store.id === storeId)) {
      return;
    }

    setStoreId(storeOptions[0].id);
  }, [filtersHydrated, storeId, storeOptions]);

  React.useEffect(() => {
    if (!filtersHydrated || storeId <= 0) {
      return;
    }

    window.localStorage.setItem(
      FRYING_PLAN_FILTERS_STORAGE_KEY,
      JSON.stringify({ date, storeId } satisfies PersistedFryingPlanningFilters),
    );
  }, [date, filtersHydrated, storeId]);

  React.useEffect(() => {
    const savedViewMode = window.localStorage.getItem(FRYING_PLAN_VIEW_MODE_STORAGE_KEY);
    if (savedViewMode === "list" || savedViewMode === "cards") setViewMode(savedViewMode);
  }, []);
  const plan = useFryingPlan(date, storeId);
  const registerAlarms = useRegisterFryingAlarms();
  const reprocess = useReprocessFryingPlan();
  const updateOrderStatus = useUpdateOrderStatus();
  const [orderStatuses, setOrderStatuses] = React.useState<Map<number, string>>(
    () => new Map(),
  );
  const alertedOrderIds = React.useRef(new Set<number>());
  const alertAudio = React.useRef<HTMLAudioElement | null>(null);
  const data = plan.data;
  const summaries = React.useMemo(() => summarizeOrders(data?.slots ?? []), [data?.slots]);
  const nextPreparation = React.useMemo(
    () => summaries.find((summary) => isFryingPreparationPending(
      orderStatuses.get(summary.orderId) ?? summary.status,
    )),
    [orderStatuses, summaries],
  );

  React.useEffect(() => {
    return () => {
      alertAudio.current?.pause();
      alertAudio.current = null;
    };
  }, []);

  React.useEffect(() => {
    if (!nextPreparation?.startAt || alertedOrderIds.current.has(nextPreparation.orderId)) {
      return;
    }

    const triggerAt = new Date(nextPreparation.startAt).getTime();
    const delay = triggerAt - Date.now();

    if (!Number.isFinite(triggerAt) || delay <= 0) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      alertedOrderIds.current.add(nextPreparation.orderId);
      alertAudio.current?.pause();

      const audio = new Audio(PREPARATION_ALERT_AUDIO_URL);
      alertAudio.current = audio;
      playPreparationAlert(audio);
    }, delay);

    return () => window.clearTimeout(timeoutId);
  }, [nextPreparation?.orderId, nextPreparation?.startAt]);

  const printSummary = React.useCallback((summary: FryingOrderSummary) => {
    const printHref = buildOrderPrintHref(summary.orderId, {
      fryingTiming: {
        startLabel: time(summary.startAt, zone),
        finishLabel: time(summary.finishAt, zone),
        pickupLabel: time(summary.pickupAt, zone),
      },
    });

    openPrintPreviewWindow(printHref, (href, target, features) => window.open(href, target, features));
  }, [zone]);

  const updateOrderPreparationStatus = React.useCallback(
    (summary: FryingOrderSummary, nextStatus: string) => {
      updateOrderStatus.mutate(
        { orderId: summary.orderId, status: nextStatus },
        {
          onSuccess: (order) => {
            setOrderStatuses((current) => {
              const next = new Map(current);
              next.set(summary.orderId, order.status);
              return next;
            });
            void plan.refetch();
            toast(
              nextStatus === "accepted"
                ? `Encomenda #${summary.orderId} aceite.`
                : nextStatus === "ready"
                  ? `Encomenda #${summary.orderId} marcada como pronta.`
                  : nextStatus === "preparing"
                    ? `Encomenda #${summary.orderId} em preparação.`
                    : `Encomenda #${summary.orderId} concluída.`,
              "success",
            );
          },
          onError: (error) => {
            toast(
              error instanceof Error
                ? error.message
                : "Não foi possível atualizar o estado da encomenda.",
              "error",
            );
          },
        },
      );
    },
    [plan, toast, updateOrderStatus],
  );

  const isUpdatingOrder = React.useCallback(
    (orderId: number) =>
      updateOrderStatus.isPending && updateOrderStatus.variables?.orderId === orderId,
    [updateOrderStatus.isPending, updateOrderStatus.variables?.orderId],
  );

  const handleRegisterAlarms = React.useCallback(() => {
    if (!storeId || !data) {
      return;
    }

    registerAlarms.mutate(
      { date, storeId },
      {
        onSuccess: ({ queuedCount, skippedPastCount }) => {
          if (queuedCount === 0) {
            toast("Não há alarmes futuros para registar neste planeamento.", "info");
            return;
          }

          const queuedLabel = `${queuedCount} ${queuedCount === 1 ? "alarme registado" : "alarmes registados"} na fila.`;
          const skippedLabel = skippedPastCount > 0
            ? ` ${skippedPastCount} ${skippedPastCount === 1 ? "início já passou" : "inícios já passaram"}.`
            : "";

          toast(`${queuedLabel}${skippedLabel}`, "success");
        },
        onError: (error) => toast(error instanceof Error ? error.message : "Não foi possível registar os alarmes.", "error"),
      },
    );
  }, [data, date, registerAlarms, storeId, toast]);

  function updateViewMode(nextViewMode: ViewMode) {
    setViewMode(nextViewMode);
    window.localStorage.setItem(FRYING_PLAN_VIEW_MODE_STORAGE_KEY, nextViewMode);
  }

  return <div className="space-y-6">
    <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="grid min-w-0 flex-1 gap-4 sm:grid-cols-2">
          <label className="space-y-1.5 text-base font-medium text-slate-900">Data<Input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
          <label className="space-y-1.5 text-base font-medium text-slate-900">Loja<select className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm" value={storeId} onChange={(event) => setStoreId(Number(event.target.value))}><option value={0}>Selecione uma loja</option>{storeOptions.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button type="button" variant="outline" disabled={!storeId || reprocess.isPending} onClick={() => reprocess.mutate({ date, storeId }, {
            onSuccess: (result) => {
              void plan.refetch();
              toast(result.over_limit_order_ids.length ? `Reprocessado: encomendas acima do limite: ${result.over_limit_order_ids.map((id) => `#${id}`).join(", ")}.` : result.warnings.length ? `Reprocessado com ${result.warnings.length} aviso(s). Consulte o planeamento.` : `Reprocessado: ${result.orders_count} encomenda(s), sem ultrapassar o limite.`, result.over_limit_order_ids.length || result.warnings.length ? "info" : "success");
            },
            onError: () => toast("Não foi possível reprocessar o planeamento.", "error"),
          })}>{reprocess.isPending ? "A reprocessar…" : "Reprocessar"}</Button>
          <Button type="button" onClick={handleRegisterAlarms} disabled={!data || !storeId || registerAlarms.isPending}>
            <BellRing className="size-4" />
            {registerAlarms.isPending ? "A registrar alarmes…" : "Registrar alarmes"}
          </Button>
          <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1">
            <Button type="button" variant={viewMode === "list" ? "default" : "ghost"} size="icon-sm" className="size-8" aria-label="Exibir em lista" onClick={() => updateViewMode("list")}><List className="size-4" /></Button>
            <Button type="button" variant={viewMode === "cards" ? "default" : "ghost"} size="icon-sm" className="size-8" aria-label="Exibir em cartões" onClick={() => updateViewMode("cards")}><LayoutGrid className="size-4" /></Button>
          </div>
        </div>
      </div>
    </section>
    {plan.isLoading ? <p className="text-base text-muted-foreground">A calcular o planeamento…</p> : null}
    {plan.isError ? <EmptyState title="Não foi possível obter o planeamento" description="Confirme a loja e tente novamente." /> : null}
    {data ? <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Metric icon={<PackageCheck className="size-5" />} label="Encomendas" value={String(data.ordersCount)} />
        <Metric icon={<Clock3 className="size-5" />} label="Próximo preparo" value={time(nextPreparation?.startAt ?? null, data.timeZone)} detail={nextPreparation ? formatNextPreparationDetails(nextPreparation.orderId, nextPreparation.customerName) : "Sem preparos planeados"} />
      </div>
      {data.warnings.map((warning) => <p key={warning} className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-base text-amber-900">{warning}</p>)}
      {summaries.length === 0 ? <EmptyState title="Sem frituras planeadas" description="Não existem cubas ou tempos de fritura configurados para estas encomendas." /> : viewMode === "cards" ? <PlanningCards summaries={summaries} data={data} onPrint={printSummary} onStatusChange={updateOrderPreparationStatus} isUpdatingOrder={isUpdatingOrder} orderStatuses={orderStatuses} statusLabels={settings.data?.statusLabels} /> : <PlanningList summaries={summaries} data={data} orderStatuses={orderStatuses} statusLabels={settings.data?.statusLabels} />}
    </> : null}
  </div>;
}

function Metric({ icon, label, value, detail }: Readonly<{ icon: React.ReactNode; label: string; value: string; detail?: string }>) {
  return <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-center gap-2 text-slate-500">{icon}<p className="text-base">{label}</p></div><p className="mt-3 text-2xl font-semibold tabular-nums text-slate-950">{value}</p>{detail ? <p className="mt-1 truncate text-sm text-slate-600" title={detail}>{detail}</p> : null}</article>;
}
