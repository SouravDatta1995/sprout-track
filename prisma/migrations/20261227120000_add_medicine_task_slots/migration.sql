-- Add explicit task slot attribution for MedicineLog and MedicineSlotSkip table (SQLite)

ALTER TABLE "MedicineLog" ADD COLUMN "scheduledFor" TEXT;
CREATE INDEX "MedicineLog_scheduledFor_idx" ON "MedicineLog"("scheduledFor");

CREATE TABLE "MedicineSlotSkip" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "familyId" TEXT NOT NULL,
    "babyId" TEXT NOT NULL,
    "medicineId" TEXT NOT NULL,
    "slotKey" TEXT NOT NULL,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MedicineSlotSkip_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "MedicineSlotSkip_babyId_fkey" FOREIGN KEY ("babyId") REFERENCES "Baby" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MedicineSlotSkip_medicineId_fkey" FOREIGN KEY ("medicineId") REFERENCES "Medicine" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "MedicineSlotSkip_babyId_medicineId_slotKey_key" ON "MedicineSlotSkip"("babyId", "medicineId", "slotKey");
CREATE INDEX "MedicineSlotSkip_familyId_idx" ON "MedicineSlotSkip"("familyId");
CREATE INDEX "MedicineSlotSkip_medicineId_idx" ON "MedicineSlotSkip"("medicineId");
