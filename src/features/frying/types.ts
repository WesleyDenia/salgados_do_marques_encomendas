export type FryingStore = { id: number; name: string };

export type FryingTask = {
  allocationId: number;
  orderId: number;
  status: string;
  orderItemId: number;
  customerName: string | null;
  customerContact: string | null;
  storeName: string | null;
  paymentStatus: "pending" | "partial" | "paid" | null;
  paidAmount: number;
  orderTotal: number;
  notes: string | null;
  productName: string;
  flavorNames: string[];
  isFrozen: boolean;
  batchUnits: number;
  preparationTimeSeconds: number;
  heatingTimeSeconds: number;
  pickupAt: string | null;
  readyBy: string | null;
  heatingStartAt: string | null;
  startAt: string | null;
  finishAt: string | null;
};

export type FryingSlot = { id: number; name: string; displayOrder: number; tasks: FryingTask[] };

export type FryingPlan = {
  date: string;
  timeZone: string;
  store: FryingStore;
  ordersCount: number;
  tasksCount: number;
  packagingTimeSeconds: number;
  earliestStartAt: string | null;
  warnings: string[];
  slots: FryingSlot[];
};

export type FryingAlarmRegistration = {
  queuedCount: number;
  skippedPastCount: number;
};

export type PreparationSlot = {
  id: number;
  storeId: number | null;
  name: string;
  heatingTimeSeconds: number;
  active: boolean;
  displayOrder: number;
};

export type PreparationSetting = {
  id: number;
  slotId: number;
  productId: number;
  batchSize: number;
  preparationTimeSeconds: number;
};

export type PreparationProduct = { id: number; name: string };

export type PreparationCapacity = {
  slots: PreparationSlot[];
  settings: PreparationSetting[];
  products: PreparationProduct[];
};

export type CreatePreparationSlotInput = {
  allowFryingLimitException?: boolean;
  storeId: number;
  name: string;
  heatingMinutes: number;
  cloneFromSlotId?: number;
};

export type SavePreparationTimeInput = {
  allowFryingLimitException?: boolean;
  storeId: number;
  slotId: number;
  productId: number;
  batchSize: number;
  preparationMinutes: number;
};

export type UpdatePreparationSlotInput = {
  allowFryingLimitException?: boolean;
  storeId: number;
  slotId: number;
  name: string;
  heatingMinutes: number;
};

export type DeletePreparationSlotInput = {
  allowFryingLimitException?: boolean;
  storeId: number;
  slotId: number;
};

export type UpdatePreparationTimeInput = SavePreparationTimeInput & {
  settingId: number;
};

export type DeletePreparationTimeInput = {
  allowFryingLimitException?: boolean;
  storeId: number;
  settingId: number;
};
