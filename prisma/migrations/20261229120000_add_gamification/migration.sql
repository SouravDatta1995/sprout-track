-- Add Care Team Gamification tables (SQLite)

CREATE TABLE "GamificationConfig" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "familyId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "weekStartsOn" INTEGER NOT NULL DEFAULT 0,
    "timeZone" TEXT NOT NULL DEFAULT 'UTC',
    "nightStartHour" INTEGER NOT NULL DEFAULT 22,
    "nightEndHour" INTEGER NOT NULL DEFAULT 5,
    "timelyWindowMinutes" INTEGER NOT NULL DEFAULT 30,
    "tier1LateMinutes" INTEGER NOT NULL DEFAULT 120,
    "tier1PenaltyPct" INTEGER NOT NULL DEFAULT 15,
    "tier2PenaltyPct" INTEGER NOT NULL DEFAULT 25,
    "handoffBonusPoints" INTEGER NOT NULL DEFAULT 5,
    "handoffMaxPerDay" INTEGER NOT NULL DEFAULT 3,
    "teamXpGoal" INTEGER NOT NULL DEFAULT 2000,
    "teamAccuracyGoal" INTEGER NOT NULL DEFAULT 85,
    "teamRewardNote" TEXT,
    "leaderRewardNote" TEXT,
    "weeklyDigestEnabled" BOOLEAN NOT NULL DEFAULT true,
    "priorityDefaults" TEXT,
    "taskOverrides" TEXT,
    "badgesSeeded" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "GamificationConfig_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "GamificationConfig_familyId_key" ON "GamificationConfig"("familyId");

CREATE TABLE "GamificationBadge" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "familyId" TEXT NOT NULL,
    "slug" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "icon" TEXT NOT NULL DEFAULT 'Award',
    "colorId" TEXT NOT NULL DEFAULT 'teal',
    "scope" TEXT NOT NULL,
    "metric" TEXT NOT NULL,
    "activityFilter" TEXT,
    "operator" TEXT NOT NULL DEFAULT 'highest',
    "threshold" REAL,
    "minLogs" INTEGER NOT NULL DEFAULT 0,
    "bonusPoints" INTEGER NOT NULL DEFAULT 0,
    "rewardNote" TEXT,
    "isBuiltIn" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "GamificationBadge_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "GamificationBadge_familyId_slug_key" ON "GamificationBadge"("familyId", "slug");
CREATE INDEX "GamificationBadge_familyId_active_idx" ON "GamificationBadge"("familyId", "active");

CREATE TABLE "GamificationPausedDay" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "familyId" TEXT NOT NULL,
    "dateKey" TEXT NOT NULL,
    "reason" TEXT,
    "createdByCaretakerId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "GamificationPausedDay_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "GamificationPausedDay_familyId_dateKey_key" ON "GamificationPausedDay"("familyId", "dateKey");
CREATE INDEX "GamificationPausedDay_familyId_idx" ON "GamificationPausedDay"("familyId");

CREATE TABLE "GamificationWeekAward" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "familyId" TEXT NOT NULL,
    "weekStartKey" TEXT NOT NULL,
    "weekEndKey" TEXT NOT NULL,
    "timeZone" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "summaryJson" TEXT NOT NULL,
    "digestSentAt" DATETIME,
    "finalizedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "GamificationWeekAward_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "GamificationWeekAward_familyId_weekStartKey_key" ON "GamificationWeekAward"("familyId", "weekStartKey");
CREATE INDEX "GamificationWeekAward_familyId_finalizedAt_idx" ON "GamificationWeekAward"("familyId", "finalizedAt");
