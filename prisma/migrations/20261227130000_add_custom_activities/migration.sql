-- Add CustomActivity table for reusable family activities with retained countdown timers (SQLite)

CREATE TABLE "CustomActivity" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "familyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "baseType" TEXT NOT NULL DEFAULT 'CUSTOM',
    "defaultDurationMinutes" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "deletedAt" DATETIME,
    CONSTRAINT "CustomActivity_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "CustomActivity_familyId_name_key" ON "CustomActivity"("familyId", "name");
CREATE INDEX "CustomActivity_familyId_deletedAt_idx" ON "CustomActivity"("familyId", "deletedAt");
