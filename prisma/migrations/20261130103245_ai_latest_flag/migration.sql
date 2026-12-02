-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_ai_evaluations" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "entryId" INTEGER NOT NULL,
    "rubricVersionId" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" DATETIME NOT NULL,
    "suggestedScore" INTEGER,
    "reason" TEXT,
    "isCandidate" BOOLEAN,
    "flags" TEXT,
    "error" TEXT,
    "requestJson" TEXT,
    "isLatest" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL,
    "startedAt" DATETIME,
    "completedAt" DATETIME,
    CONSTRAINT "ai_evaluations_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "entries" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ai_evaluations_rubricVersionId_fkey" FOREIGN KEY ("rubricVersionId") REFERENCES "rubric_versions" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_ai_evaluations" ("attempts", "completedAt", "createdAt", "entryId", "error", "flags", "id", "isCandidate", "nextAttemptAt", "reason", "requestJson", "rubricVersionId", "startedAt", "status", "suggestedScore") SELECT "attempts", "completedAt", "createdAt", "entryId", "error", "flags", "id", "isCandidate", "nextAttemptAt", "reason", "requestJson", "rubricVersionId", "startedAt", "status", "suggestedScore" FROM "ai_evaluations";
DROP TABLE "ai_evaluations";
ALTER TABLE "new_ai_evaluations" RENAME TO "ai_evaluations";
CREATE INDEX "ai_evaluations_entryId_idx" ON "ai_evaluations"("entryId");
CREATE INDEX "ai_evaluations_status_nextAttemptAt_idx" ON "ai_evaluations"("status", "nextAttemptAt");
CREATE INDEX "ai_evaluations_isLatest_idx" ON "ai_evaluations"("isLatest");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
