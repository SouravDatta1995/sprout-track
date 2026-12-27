-- Add ActiveTimer table, BathLog.duration, and Baby.wakeWindowMinutes (SQLite)

CREATE TABLE "ActiveTimer" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "kind" TEXT NOT NULL,
    "label" TEXT,
    "playType" TEXT,
    "activeSide" TEXT,
    "leftDuration" INTEGER NOT NULL DEFAULT 0,
    "rightDuration" INTEGER NOT NULL DEFAULT 0,
    "subCategory" TEXT,
    "notes" TEXT,
    "isPaused" BOOLEAN NOT NULL DEFAULT false,
    "duration" INTEGER NOT NULL DEFAULT 0,
    "currentStartTime" DATETIME,
    "sessionStartTime" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "goalSeconds" INTEGER,
    "goalVersion" INTEGER NOT NULL DEFAULT 1,
    "targetEndAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "babyId" TEXT NOT NULL,
    "familyId" TEXT,
    "caretakerId" TEXT,
    CONSTRAINT "ActiveTimer_babyId_fkey" FOREIGN KEY ("babyId") REFERENCES "Baby" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ActiveTimer_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "ActiveTimer_caretakerId_fkey" FOREIGN KEY ("caretakerId") REFERENCES "Caretaker" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "ActiveTimer_babyId_kind_idx" ON "ActiveTimer"("babyId", "kind");
CREATE INDEX "ActiveTimer_familyId_idx" ON "ActiveTimer"("familyId");
CREATE INDEX "ActiveTimer_targetEndAt_idx" ON "ActiveTimer"("targetEndAt");

ALTER TABLE "BathLog" ADD COLUMN "duration" INTEGER;
ALTER TABLE "Baby" ADD COLUMN "wakeWindowMinutes" INTEGER;
