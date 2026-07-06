-- CreateTable
CREATE TABLE "ManualOverride" (
    "id" SERIAL NOT NULL,
    "kind" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ManualOverride_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ManualOverride_kind_key_value_key" ON "ManualOverride"("kind", "key", "value");

-- Migrate the retired code QUALIFIER_OVERRIDE (Mexico → R32) into the DB.
INSERT INTO "ManualOverride" ("kind", "key", "value") VALUES ('QUALIFIER', 'R32', 'Mexico');
