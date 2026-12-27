import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { apiClient } from "@/lib/api/http";

type Item = { productId: number; quantity: number; variantId?: number | null };

export function useFryingAvailability(storeId: number, date: string, items: Item[], orderId?: number | string, allowException = false, allowScheduleException = false) {
  const validItems = items.filter((item) => item.productId > 0 && item.quantity > 0);
  const payload = {
    store_id: storeId,
    date,
    order_id: orderId,
    allow_schedule_exception: allowScheduleException,
    items: validItems.map((item) => ({ product_id: item.productId, quantity: item.quantity, variant_id: item.variantId || null })),
  };
  const serializedPayload = JSON.stringify(payload);
  const [debouncedPayload, setDebouncedPayload] = useState(serializedPayload);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedPayload(serializedPayload), 400);
    return () => window.clearTimeout(timer);
  }, [serializedPayload]);
  return useQuery({
    queryKey: ["frying-availability", debouncedPayload],
    enabled: debouncedPayload === serializedPayload && storeId > 0 && Boolean(date) && validItems.length > 0 && validItems.length === items.length,
    queryFn: async () => (await apiClient.post<{ data: { times: string[]; exception_times: string[] } }>("/orders/availability/frying", JSON.parse(debouncedPayload))).data.data,
    select: (data) => allowException ? [...data.times, ...data.exception_times].sort() : data.times,
    staleTime: 0,
    refetchInterval: 30_000,
  });
}

export function usePartialFryingAvailability(input: {
  orderId?: number | string; storeId: number; date: string; itemId?: number; units: number;
  flavors: number[]; flavorsReady: boolean; allowScheduleException: boolean; allowException: boolean; generateChild: boolean;
}) {
  const payload = JSON.stringify({
    store_id: input.storeId, date: input.date, parent_order_item_id: input.itemId,
    requested_units: input.units, flavor_ids: input.flavors,
    allow_schedule_exception: input.allowScheduleException, generate_child_order: input.generateChild,
  });
  const [debounced, setDebounced] = useState(payload);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(payload), 400);
    return () => window.clearTimeout(timer);
  }, [payload]);
  return useQuery({
    queryKey: ["partial-frying-availability", input.orderId, debounced],
    enabled: Boolean(input.orderId && input.storeId && input.date && input.itemId && input.units > 0 && input.flavorsReady && debounced === payload),
    queryFn: async () => (await apiClient.post<{ data: { times: string[]; exception_times: string[] } }>(`/admin/orders/${input.orderId}/partial-withdrawals/availability`, JSON.parse(debounced))).data.data,
    select: (data) => input.allowException ? [...data.times, ...data.exception_times].sort() : data.times,
    refetchInterval: 30_000,
  });
}
