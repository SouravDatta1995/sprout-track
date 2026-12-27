-- Add Medicine.dosesPerDay for daily dose counting with gap-based scheduling (SQLite)

ALTER TABLE "Medicine" ADD COLUMN "dosesPerDay" INTEGER;
