"use client";

import * as React from "react";
import { format } from "date-fns";
import { zodResolver } from "@hookform/resolvers/zod";
import { Plus, Trash2 } from "lucide-react";
import {
  type FieldError,
  type Resolver,
  useFieldArray,
  useForm,
} from "react-hook-form";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import {
  useOrderProducts,
  useOrderSettings,
  useOrderStores,
} from "@/features/orders/hooks/use-order-queries";
import {
  useCreateOrder,
  useUpdateOrder,
} from "@/features/orders/hooks/use-order-mutations";
import {
  OrderSubmissionOptionsDialog,
  type OrderSubmissionOptions,
} from "@/features/orders/components/order-submission-options-dialog";
import { CustomerAutocomplete } from "@/features/orders/components/customer-autocomplete";
import {
  OrderCreateSchema,
  type NormalizedOrderCreateInput,
} from "@/features/orders/schemas/order-schemas";
import {
  ORDER_PAYMENT_STATUS_LABELS,
  ORDER_PAYMENT_STATUSES,
  type Order,
  type OrderTag,
} from "@/features/orders/types";
import {
  getDateInputValueInTimeZone,
  getTimeInputValueInTimeZone,
} from "@/features/orders/utils/operational-timezone";
import type { ApiError } from "@/types/api";
import { useFryingAvailability } from "@/features/orders/hooks/use-frying-availability";
import type { Path, UseFormSetError } from "react-hook-form";
import { buildOrderPrintHref, openPrintPreviewWindow } from "@/lib/printing";

type OrderFormInput = NormalizedOrderCreateInput;
type OrderFormValues = NormalizedOrderCreateInput;

const EMPTY_PRODUCTS: Array<{
  id: number;
  name: string;
}> = [];

const defaultValues: OrderFormInput = {
  storeId: 0,
  customerName: "",
  customerId: null,
  customerContact: "",
  saveCustomer: false,
  tagIds: [],
  items: [
    {
      productId: 0,
      quantity: 1,
    },
  ],
  observations: "",
  date: format(new Date(), "yyyy-MM-dd"),
  time: "",
  allowScheduleException: false,
  allowPreparationCapacityOverflow: false,
  paymentStatus: "pending",
  paidAmount: 0,
};

function buildDefaultValues(
  order?: Order | null,
  timeZone = "Europe/Lisbon",
): OrderFormInput {
  if (!order) {
    return defaultValues;
  }

  return {
    storeId: order.store?.id ?? 0,
    customerName: order.customerName ?? order.user?.name ?? "",
    customerId: null,
    customerContact: order.customerContact ?? "",
    saveCustomer: false,
    tagIds: order.tags.map((tag) => tag.id),
    items:
      order.items.length > 0
        ? order.items.map((item) => ({
            parentOrderItemId: item.parentOrderItemId ?? null,
            productId: item.productId,
            quantity: item.quantity,
            variantId: item.variantId ?? null,
            flavorIds: item.flavorIds ?? [],
          }))
        : defaultValues.items,
    observations: order.notes ?? "",
    date: order.pickupDate ?? getDateInputValueInTimeZone(order.scheduledAt, timeZone),
    time: order.pickupTime ?? getTimeInputValueInTimeZone(order.scheduledAt, timeZone),
    allowScheduleException: false,
    allowPreparationCapacityOverflow: false,
    paymentStatus: order.paymentStatus ?? "pending",
    paidAmount: order.paidAmount ?? 0,
  };
}

const resolveOrderForm =
  zodResolver as unknown as (
    schema: typeof OrderCreateSchema,
  ) => Resolver<OrderFormInput, unknown, OrderFormValues>;

function FieldMessage({ error }: Readonly<{ error?: { message?: string } }>) {
  if (!error?.message) {
    return null;
  }

  return <p className="text-xs font-medium text-destructive">{error.message}</p>;
}

function getFirstValidationMessage(error: ApiError) {
  const entry = Object.values(error.validationErrors ?? {}).find(
    (messages) => messages.length > 0,
  );

  return entry?.[0] ?? null;
}

function buildTagTextColor(color: string) {
  const normalized = color.replace("#", "");

  if (normalized.length !== 6) {
    return "#111827";
  }

  const red = Number.parseInt(normalized.slice(0, 2), 16);
  const green = Number.parseInt(normalized.slice(2, 4), 16);
  const blue = Number.parseInt(normalized.slice(4, 6), 16);
  const luminance = (0.299 * red + 0.587 * green + 0.114 * blue) / 255;

  return luminance > 0.65 ? "#111827" : "#FFFFFF";
}

function slotAvailabilityMessage(code: string) {
  return code === "SLOT_CAPACITY_FULL"
    ? "Capacidade atingida para este horário."
    : code === "SLOT_LEAD_TIME_VIOLATION"
      ? "Pedido demasiado em cima da hora para este horário."
      : code === "SLOT_DATE_BLOCKED"
        ? "Data bloqueada manualmente pelo administrador."
        : code === "SLOT_NO_WINDOW"
          ? "Não existe janela de retirada disponível para este horário."
          : code;
}

export function mapBackendErrorsToForm(
  error: ApiError,
  setError: UseFormSetError<OrderFormValues>,
) {
  if (error.validationErrors?.store_id?.[0]) {
    setError("storeId", {
      type: "server",
      message: error.validationErrors.store_id[0],
    });
  }

  if (error.validationErrors?.customer_name?.[0]) {
    setError("customerName", {
      type: "server",
      message: error.validationErrors.customer_name[0],
    });
  }

  if (error.validationErrors?.customer_contact?.[0]) {
    setError("customerContact", {
      type: "server",
      message: error.validationErrors.customer_contact[0],
    });
  }

  if (error.validationErrors?.scheduled_at?.[0]) {
    const message = slotAvailabilityMessage(error.validationErrors.scheduled_at[0]);

    setError("date", {
      type: "server",
      message,
    });
    setError("time", {
      type: "server",
      message,
    });
  }

  if (error.validationErrors?.slot?.[0]) {
    const message = slotAvailabilityMessage(error.validationErrors.slot[0]);

    setError("time", {
      type: "server",
      message: message,
    });
  }

  if (error.validationErrors?.payment_status?.[0]) {
    setError("paymentStatus", {
      type: "server",
      message: error.validationErrors.payment_status[0],
    });
  }

  if (error.validationErrors?.paid_amount?.[0]) {
    setError("paidAmount", {
      type: "server",
      message: error.validationErrors.paid_amount[0],
    });
  }

  if (error.validationErrors?.items?.[0]) {
    setError("items", {
      type: "server",
      message: error.validationErrors.items[0],
    });
  }

  Object.entries(error.validationErrors ?? {}).forEach(([key, messages]) => {
    if (!messages || messages.length === 0) return;

    const match = key.match(/^items\.(\d+)\.(product_id|quantity)$/);
    if (match) {
      const index = Number(match[1]);
      const fieldName = match[2] === "product_id" ? "productId" : "quantity";
      setError(`items.${index}.${fieldName}` as Path<OrderFormInput>, {
        type: "server",
        message: messages[0],
      });
    }
  });
}

export function OrderComposerDrawer({
  open,
  onOpenChange,
  mode = "create",
  initialOrder = null,
  onSuccess,
}: Readonly<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode?: "create" | "edit";
  initialOrder?: Order | null;
  onSuccess?: () => void;
}>) {
  const { toast } = useToast();
  const createOrderMutation = useCreateOrder();
  const updateOrderMutation = useUpdateOrder();
  const productsQuery = useOrderProducts();
  const settingsQuery = useOrderSettings();
  const storesQuery = useOrderStores();
  const operationalTimeZone = settingsQuery.data?.timezone ?? "Europe/Lisbon";
  const [pendingCreateValues, setPendingCreateValues] = React.useState<OrderFormValues | null>(null);
  
  const {
    control,
    formState: { errors },
    handleSubmit,
    register,
    reset,
    setError,
    setValue,
    watch,
  } = useForm<OrderFormInput, unknown, OrderFormValues>({
    resolver: resolveOrderForm(OrderCreateSchema),
    defaultValues: buildDefaultValues(initialOrder, operationalTimeZone),
    mode: "onChange",
  });

  const { fields, append, remove } = useFieldArray({
    control,
    name: "items",
  });

  const products = productsQuery.data?.data ?? EMPTY_PRODUCTS;
  const stores = storesQuery.data?.data;
  const availableTags = settingsQuery.data?.availableTags ?? [];
  const storeId = watch("storeId");
  const tagIds = watch("tagIds");
  const paymentStatus = watch("paymentStatus");
  const allowScheduleException = watch("allowScheduleException");
  const allowPreparationCapacityOverflow = watch("allowPreparationCapacityOverflow");
  const pickupDate = watch("date");
  const pickupTime = watch("time");
  const [timeIndefinite, setTimeIndefinite] = React.useState(!initialOrder?.pickupTime && !initialOrder?.scheduledAt);
  const items = watch("items");
  const fryingAvailability = useFryingAvailability(storeId, pickupDate, items, mode === "edit" ? initialOrder?.id : undefined, allowPreparationCapacityOverflow, allowScheduleException);

  const submitMutation = mode === "edit" ? updateOrderMutation : createOrderMutation;

  const toggleTagSelection = React.useCallback(
    (tag: OrderTag) => {
      const isSelected = tagIds.includes(tag.id);
      const isSelectable = tag.active || isSelected;

      if (!isSelectable) {
        return;
      }

      setValue(
        "tagIds",
        isSelected
          ? tagIds.filter((tagId) => tagId !== tag.id)
          : [...tagIds, tag.id],
        {
          shouldDirty: true,
          shouldValidate: true,
        },
      );
    },
    [setValue, tagIds],
  );

  React.useEffect(() => {
    if (!open) {
      return;
    }

    const values = buildDefaultValues(initialOrder, operationalTimeZone);
    reset(values);
    setTimeIndefinite(!values.time);
  }, [initialOrder, open, operationalTimeZone, reset]);

  const createOrderWithOptions = React.useCallback(
    (values: OrderFormValues, options: OrderSubmissionOptions) => {
      const previewWindow = options.printOrder && typeof window !== "undefined"
        ? openPrintPreviewWindow("about:blank", (href, target, features) => window.open(href, target, features))
        : null;

      createOrderMutation.mutate(
        {
          input: values,
          timeZone: operationalTimeZone,
          sendCustomerMessage: options.sendCustomerMessage,
          saveCustomer: options.saveCustomer,
        },
        {
          onSuccess: (order) => {
            if (options.printOrder) {
              const printHref = buildOrderPrintHref(order.id);

              if (previewWindow && !previewWindow.closed) {
                previewWindow.location.replace(printHref);
              } else if (typeof window !== "undefined") {
                openPrintPreviewWindow(
                  printHref,
                  (href, target, features) => window.open(href, target, features),
                );
              }
            }
            toast("Encomenda criada e enviada para o registo operacional.", "success");
            reset(defaultValues);
            onOpenChange(false);
            onSuccess?.();
          },
          onError: (error: ApiError) => {
            previewWindow?.close();
            const validationMessage = getFirstValidationMessage(error);
            mapBackendErrorsToForm(error, setError);
            toast(
              validationMessage || error.message || "Não foi possível criar a encomenda.",
              "error",
            );
          },
        },
      );
    },
    [createOrderMutation, onOpenChange, onSuccess, operationalTimeZone, reset, setError, toast],
  );

  const submitOrder = handleSubmit((values) => {
    if (mode === "create") {
      setPendingCreateValues(values);
      return;
    }

    const mutationOptions = {
      onSuccess: () => {
        toast(
          mode === "edit"
            ? "Encomenda atualizada para correção."
            : "Encomenda criada e enviada para o registo operacional.",
          "success",
        );
        reset(defaultValues);
        onOpenChange(false);
        onSuccess?.();
      },
      onError: (error: ApiError) => {
        const validationMessage = getFirstValidationMessage(error);

        mapBackendErrorsToForm(error, setError);

        toast(
          validationMessage ||
            error.message ||
            (mode === "edit"
              ? "Não foi possível atualizar a encomenda."
              : "Não foi possível criar a encomenda."),
          "error",
        );
      },
    };

    if (mode === "edit" && initialOrder) {
      updateOrderMutation.mutate(
        {
          orderId: initialOrder.id,
          input: values,
          timeZone: operationalTimeZone,
        },
        mutationOptions,
      );

      return;
    }

  });

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        <div className="flex items-start justify-between gap-4 border-b border-border/70 px-5 py-4">
          <SheetHeader>
            <SheetTitle>
              {mode === "edit" ? "Corrigir encomenda" : "Nova encomenda"}
            </SheetTitle>
            <SheetDescription>
              {mode === "edit"
                ? "Revise e corrija os dados operacionais antes de voltar ao registo."
                : "Registo rápido com dados essenciais para atendimento."}
            </SheetDescription>
          </SheetHeader>
          <SheetClose />
        </div>

        <form onSubmit={submitOrder} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5">
            <section className="grid gap-4 md:grid-cols-3">
              <div className="space-y-2">
                <label className="text-sm font-medium">Loja</label>
                <Select
                  value={storeId > 0 ? String(storeId) : undefined}
                  onValueChange={(value) =>
                    setValue("storeId", Number(value), {
                      shouldDirty: true,
                      shouldValidate: true,
                    })
                  }
                >
                  <SelectTrigger aria-invalid={Boolean(errors.storeId)}>
                    <SelectValue placeholder="Selecione uma loja">
                      {stores?.find((store) => store.id === storeId)?.name}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {(stores ?? []).map((store) => (
                      <SelectItem key={store.id} value={String(store.id)}>
                        {store.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldMessage error={errors.storeId} />
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium" htmlFor="customerName">
                  Cliente
                </label>
                <CustomerAutocomplete
                  id="customerName"
                  invalid={Boolean(errors.customerName)}
                  onChange={(customerName) => {
                    setValue("customerName", customerName, {
                      shouldDirty: true,
                      shouldValidate: true,
                    });
                    setValue("customerId", null, { shouldDirty: true });
                  }}
                  onSelect={(customer) => {
                    setValue("customerId", customer.id, { shouldDirty: true });
                    setValue("customerName", customer.name, {
                      shouldDirty: true,
                      shouldValidate: true,
                    });
                    setValue("customerContact", customer.phone ?? "", {
                      shouldDirty: true,
                      shouldValidate: true,
                    });
                  }}
                  value={watch("customerName")}
                />
                <FieldMessage error={errors.customerName} />
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium" htmlFor="customerContact">
                  Contacto
                </label>
                <Input
                  id="customerContact"
                  autoComplete="tel"
                  aria-invalid={Boolean(errors.customerContact)}
                  {...register("customerContact")}
                />
                <FieldMessage error={errors.customerContact} />
              </div>
            </section>

            <section className="space-y-3 rounded-lg border border-border/70 bg-card/60 p-4">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                  Tags operacionais
                </h3>
                <p className="text-sm text-muted-foreground">
                  Classifique a encomenda já no registo rápido para facilitar triagem e filtros.
                </p>
              </div>

              {availableTags.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {availableTags.map((tag) => {
                    const isSelected = tagIds.includes(tag.id);
                    const isSelectable = tag.active || isSelected;

                    return (
                      <button
                        key={tag.id}
                        type="button"
                        onClick={() => toggleTagSelection(tag)}
                        disabled={!isSelectable}
                        className="inline-flex min-h-10 items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium transition-opacity disabled:cursor-not-allowed disabled:opacity-45"
                        style={{
                          backgroundColor: isSelected ? tag.color : "#FFFFFF",
                          borderColor: tag.color,
                          color: isSelected ? buildTagTextColor(tag.color) : "#0F172A",
                        }}
                      >
                        <span
                          className="inline-flex h-2.5 w-2.5 rounded-full"
                          style={{
                            backgroundColor: isSelected
                              ? buildTagTextColor(tag.color)
                              : tag.color,
                          }}
                          aria-hidden
                        />
                        {tag.name}
                        {!tag.active ? " · inativa" : ""}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Ainda não existem tags configuradas em Governação operacional.
                </p>
              )}
            </section>

            <section className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                  Itens
                </h3>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => append({ productId: 0, quantity: 1 })}
                >
                  <Plus className="size-4" />
                  Adicionar item
                </Button>
              </div>

              <FieldMessage error={errors.items as FieldError | undefined} />

              <div className="space-y-3">
                {fields.map((field, index) => (
                  <div
                    key={field.id}
                    className="grid gap-3 rounded-lg border border-border/70 bg-card/60 p-3 md:grid-cols-[minmax(0,1.6fr)_7rem_2rem]"
                  >
                    <div className="space-y-2">
                      <label
                        className="text-sm font-medium"
                        htmlFor={`items.${index}.productId`}
                      >
                        Produto
                      </label>
                      <Select
                        value={
                          watch(`items.${index}.productId`) > 0
                            ? String(watch(`items.${index}.productId`))
                            : undefined
                        }
                        onValueChange={(value) =>
                          setValue(`items.${index}.productId`, Number(value), {
                            shouldDirty: true,
                            shouldValidate: true,
                          })
                        }
                      >
                        <SelectTrigger id={`items.${index}.productId`} aria-invalid={Boolean(errors.items?.[index]?.productId)}>
                          <SelectValue placeholder="Selecionar produto" />
                        </SelectTrigger>
                        <SelectContent>
                          {products.map((product) => (
                            <SelectItem key={product.id} value={String(product.id)}>
                              {product.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FieldMessage error={errors.items?.[index]?.productId} />
                    </div>

                    <div className="space-y-2">
                      <label
                        className="text-sm font-medium"
                        htmlFor={`items.${index}.quantity`}
                      >
                        Quantidade
                      </label>
                      <Input
                        id={`items.${index}.quantity`}
                        type="number"
                        min={1}
                        aria-invalid={Boolean(errors.items?.[index]?.quantity)}
                        {...register(`items.${index}.quantity`, {
                          valueAsNumber: true,
                        })}
                      />
                      <FieldMessage error={errors.items?.[index]?.quantity} />
                    </div>

                    <div className="flex items-end">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={fields.length === 1}
                        aria-label="Remover item"
                        onClick={() => remove(index)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {productsQuery.isLoading || storesQuery.isLoading ? (
              <p className="text-sm text-muted-foreground">
                A carregar catálogo de produtos e lojas disponíveis...
              </p>
            ) : null}

            {productsQuery.error || storesQuery.error ? (
              <p className="text-sm text-destructive">
                Não foi possível carregar o catálogo necessário para criar a
                encomenda no backend.
              </p>
            ) : null}

            <section className="grid gap-4 md:grid-cols-4">
              <div className="space-y-2">
                <label className="text-sm font-medium" htmlFor="date">
                  Data
                </label>
                <Input
                  id="date"
                  type="date"
                  aria-invalid={Boolean(errors.date)}
                  disabled={!pickupDate}
                  {...register("date")}
                />
                <label className="flex items-center gap-2 text-sm text-muted-foreground" htmlFor="drawer-date-indefinido">
                  <input
                    id="drawer-date-indefinido"
                    type="checkbox"
                    checked={!pickupDate}
                    onChange={(event) =>
                      setValue("date", event.currentTarget.checked ? "" : getDateInputValueInTimeZone(new Date().toISOString(), operationalTimeZone), {
                        shouldDirty: true,
                        shouldValidate: true,
                      })
                    }
                  />
                  Indefinido
                </label>
                <FieldMessage error={errors.date} />
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium" htmlFor="time">
                  Hora
                </label>
                <select
                  id="time"
                  aria-invalid={Boolean(errors.time)}
                  disabled={timeIndefinite}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  {...register("time")}
                >
                  <option value="">{fryingAvailability.isFetching ? "A calcular horários…" : "Selecione um horário"}</option>
                  {pickupTime && !fryingAvailability.data?.includes(pickupTime) ? <option value={pickupTime}>{pickupTime} (indisponível)</option> : null}
                  {fryingAvailability.data?.map((value) => <option key={value} value={value}>{value}</option>)}
                </select>
                {fryingAvailability.isError ? <p className="text-xs text-destructive">Não foi possível calcular os horários.</p> : null}
                <label className="flex items-center gap-2 text-sm text-muted-foreground" htmlFor="drawer-time-indefinido">
                  <input
                    id="drawer-time-indefinido"
                    type="checkbox"
                    checked={timeIndefinite}
                    onChange={(event) => {
                      const indefinite = event.currentTarget.checked;
                      setTimeIndefinite(indefinite);
                      if (indefinite) setValue("time", "", {
                        shouldDirty: true,
                        shouldValidate: true,
                      });
                    }}
                  />
                  Indefinido
                </label>
                <FieldMessage error={errors.time} />
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium">
                  Estado de pagamento
                </label>
                <Select
                  value={paymentStatus}
                  onValueChange={(value) =>
                    setValue(
                      "paymentStatus",
                      value as OrderFormValues["paymentStatus"],
                      {
                        shouldDirty: true,
                        shouldValidate: true,
                      },
                    )
                  }
                >
                  <SelectTrigger aria-invalid={Boolean(errors.paymentStatus)}>
                    <SelectValue placeholder="Selecionar estado" />
                  </SelectTrigger>
                  <SelectContent>
                    {ORDER_PAYMENT_STATUSES.map((option) => (
                      <SelectItem key={option} value={option}>
                        {ORDER_PAYMENT_STATUS_LABELS[option]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldMessage error={errors.paymentStatus} />
                {paymentStatus === "partial" ? (
                  <div className="space-y-2 pt-1">
                    <label className="text-sm font-medium" htmlFor="drawer-paid-amount">
                      Valor pago
                    </label>
                    <Input
                      id="drawer-paid-amount"
                      type="number"
                      min="0"
                      step="0.01"
                      inputMode="decimal"
                      aria-invalid={Boolean(errors.paidAmount)}
                      {...register("paidAmount")}
                    />
                    <FieldMessage error={errors.paidAmount} />
                  </div>
                ) : null}
              </div>
            </section>

            <section className="space-y-3 rounded-lg border border-amber-200 bg-amber-50/80 p-4">
              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 rounded border-border"
                  checked={allowScheduleException}
                  onChange={(event) =>
                    setValue("allowScheduleException", event.currentTarget.checked, {
                      shouldDirty: true,
                      shouldValidate: true,
                    })
                  }
                />
                <div className="space-y-1">
                  <span className="text-sm font-medium text-foreground">
                    Permitir exceção fora do horário da loja
                  </span>
                  <p className="text-sm text-muted-foreground">
                    Use apenas para lançamentos retroativos ou retiradas combinadas manualmente. Esta opção ignora horário de funcionamento e antecedência mínima.
                  </p>
                </div>
              </label>
              <label className="flex items-start gap-3 border-t border-amber-200 pt-3">
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 rounded border-border"
                  checked={allowPreparationCapacityOverflow}
                  onChange={(event) =>
                    setValue("allowPreparationCapacityOverflow", event.currentTarget.checked, {
                      shouldDirty: true,
                      shouldValidate: true,
                    })
                  }
                />
                <div className="space-y-1">
                  <span className="text-sm font-medium text-foreground">
                    Autorizar exceção de capacidade e antecipação
                  </span>
                  <p className="text-sm text-muted-foreground">
                    Permite horários que excedem a capacidade de preparo ou o limite de antecipação das frituras.
                  </p>
                </div>
              </label>
            </section>

            <section className="space-y-2">
              <label className="text-sm font-medium" htmlFor="observations">
                Observações
              </label>
              <Textarea
                id="observations"
                className="min-h-24"
                aria-invalid={Boolean(errors.observations)}
                {...register("observations")}
              />
            </section>
          </div>

          <div className="flex flex-col-reverse gap-3 border-t border-border/70 px-5 py-4 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitMutation.isPending}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={
                submitMutation.isPending ||
                products.length === 0 ||
                !stores?.length
              }
            >
              {submitMutation.isPending
                ? "A guardar..."
                : mode === "edit"
                  ? "Guardar correção"
                  : "Guardar encomenda"}
            </Button>
          </div>
        </form>
      </SheetContent>
      <OrderSubmissionOptionsDialog
        open={pendingCreateValues !== null}
        showSaveCustomer={pendingCreateValues?.customerId == null}
        onClose={(options) => {
          if (!pendingCreateValues) return;
          const values = pendingCreateValues;
          setPendingCreateValues(null);
          createOrderWithOptions(values, options);
        }}
      />
    </Sheet>
  );
}
