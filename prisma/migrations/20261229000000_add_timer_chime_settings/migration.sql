ALTER TABLE "ActiveTimer" ADD COLUMN "chimeIntervalSeconds" INTEGER;
ALTER TABLE "ActiveTimer" ADD COLUMN "chimeSound" TEXT;

ALTER TABLE "CustomActivity" ADD COLUMN "chimeIntervalSeconds" INTEGER;
ALTER TABLE "CustomActivity" ADD COLUMN "chimeSound" TEXT;
