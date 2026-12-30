import assert from "node:assert/strict";
import test from "node:test";

import {
  formatFryingFlavor,
  formatFryingOrderStatus,
  formatNextPreparationDetails,
  getFryingOrderStatusAction,
  isFryingPreparationPending,
  parsePersistedFryingPlanningFilters,
  playPreparationAlert,
} from "@/features/frying/components/frying-planning-board";

test("formatFryingFlavor marks every flavor with its preparation type", () => {
  assert.equal(formatFryingFlavor("Coxinha de Frango", true), "COXINHA DE FRANGO - CONGELADO");
  assert.equal(formatFryingFlavor("Coxinha de Frango", false), "COXINHA DE FRANGO - FRITO");
});

test("formatNextPreparationDetails identifies the order and customer", () => {
  assert.equal(formatNextPreparationDetails(737, "Sónia Lopes"), "Encomenda #737 · SÓNIA LOPES");
  assert.equal(formatNextPreparationDetails(738, null), "Encomenda #738 · Cliente não identificado");
});

test("getFryingOrderStatusAction follows the operational order flow", () => {
  assert.deepEqual(getFryingOrderStatusAction("placed"), {
    label: "Aceitar",
    nextStatus: "accepted",
  });
  assert.deepEqual(getFryingOrderStatusAction("accepted"), {
    label: "Pronto",
    nextStatus: "ready",
  });
  assert.deepEqual(getFryingOrderStatusAction("ready"), {
    label: "Em preparação",
    nextStatus: "preparing",
  });
  assert.deepEqual(getFryingOrderStatusAction("preparing"), {
    label: "Concluir",
    nextStatus: "done",
  });
  assert.equal(formatFryingOrderStatus("preparing"), "Em preparação");
  assert.equal(getFryingOrderStatusAction("done"), null);
});

test("isFryingPreparationPending skips ready and completed orders", () => {
  assert.equal(isFryingPreparationPending("accepted"), true);
  assert.equal(isFryingPreparationPending("ready"), false);
  assert.equal(isFryingPreparationPending("done"), false);
});

test("playPreparationAlert plays the preparation chime three times", () => {
  let endedListener: (() => void) | undefined;
  let playCount = 0;
  const audio = {
    currentTime: 12,
    addEventListener: (_event: string, listener: () => void) => {
      endedListener = listener;
    },
    removeEventListener: () => {
      endedListener = undefined;
    },
    play: () => {
      playCount += 1;
      return Promise.resolve();
    },
  };

  playPreparationAlert(audio);
  endedListener?.();
  endedListener?.();
  endedListener?.();

  assert.equal(playCount, 3);
  assert.equal(audio.currentTime, 0);
  assert.equal(endedListener, undefined);
});

test("parsePersistedFryingPlanningFilters restores only complete planning filters", () => {
  assert.deepEqual(
    parsePersistedFryingPlanningFilters('{"date":"2026-11-25","storeId":4}'),
    { date: "2026-11-25", storeId: 4 },
  );
  assert.equal(parsePersistedFryingPlanningFilters('{"date":"invalid","storeId":4}'), null);
  assert.equal(parsePersistedFryingPlanningFilters('{"date":"2026-11-25","storeId":0}'), null);
});
