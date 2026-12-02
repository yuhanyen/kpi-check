-- CreateTable
CREATE TABLE "day_statuses" (
    "userId" INTEGER NOT NULL,
    "workDate" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL,

    PRIMARY KEY ("userId", "workDate"),
    CONSTRAINT "day_statuses_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "entries" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "userId" INTEGER NOT NULL,
    "workDate" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "quantValue" REAL,
    "quantUnit" TEXT,
    "recommended" BOOLEAN NOT NULL DEFAULT false,
    "currentScore" INTEGER,
    "createdAt" DATETIME NOT NULL,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "entries_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "reactions" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "entryId" INTEGER NOT NULL,
    "managerId" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "comment" TEXT,
    "viaEmail" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL,
    "canceledAt" DATETIME,
    CONSTRAINT "reactions_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "entries" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "reactions_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "score_history" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "entryId" INTEGER NOT NULL,
    "managerId" INTEGER NOT NULL,
    "oldScore" INTEGER,
    "newScore" INTEGER NOT NULL,
    "source" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL,
    CONSTRAINT "score_history_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "entries" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "score_history_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "entry_reads" (
    "entryId" INTEGER NOT NULL,
    "managerId" INTEGER NOT NULL,
    "readAt" DATETIME NOT NULL,

    PRIMARY KEY ("entryId", "managerId"),
    CONSTRAINT "entry_reads_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "entries" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "entry_reads_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "userId" INTEGER NOT NULL,
    "entryId" INTEGER NOT NULL,
    "reactionId" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL,
    "readAt" DATETIME,
    "emailedAt" DATETIME,
    CONSTRAINT "notifications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "notifications_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "entries" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "notifications_reactionId_fkey" FOREIGN KEY ("reactionId") REFERENCES "reactions" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "rubric_versions" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "version" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "createdById" INTEGER,
    "createdAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "ai_evaluations" (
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
    "createdAt" DATETIME NOT NULL,
    "startedAt" DATETIME,
    "completedAt" DATETIME,
    CONSTRAINT "ai_evaluations_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "entries" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ai_evaluations_rubricVersionId_fkey" FOREIGN KEY ("rubricVersionId") REFERENCES "rubric_versions" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "email_logs" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "type" TEXT NOT NULL,
    "toUserId" INTEGER,
    "toEmail" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "html" TEXT NOT NULL,
    "scheduledAt" DATETIME NOT NULL,
    "sentAt" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextRetryAt" DATETIME,
    "error" TEXT,
    "note" TEXT,
    "createdAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "job_runs" (
    "job" TEXT NOT NULL,
    "runDate" TEXT NOT NULL,
    "startedAt" DATETIME NOT NULL,
    "finishedAt" DATETIME,
    "summary" TEXT,

    PRIMARY KEY ("job", "runDate")
);

-- CreateTable
CREATE TABLE "highlight_digests" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "runDate" TEXT NOT NULL,
    "sentAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "highlight_digest_items" (
    "digestId" INTEGER NOT NULL,
    "entryId" INTEGER NOT NULL,

    PRIMARY KEY ("digestId", "entryId"),
    CONSTRAINT "highlight_digest_items_digestId_fkey" FOREIGN KEY ("digestId") REFERENCES "highlight_digests" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "highlight_digest_items_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "entries" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "entries_userId_workDate_idx" ON "entries"("userId", "workDate");

-- CreateIndex
CREATE INDEX "entries_workDate_idx" ON "entries"("workDate");

-- CreateIndex
CREATE INDEX "entries_createdAt_idx" ON "entries"("createdAt");

-- CreateIndex
CREATE INDEX "reactions_entryId_idx" ON "reactions"("entryId");

-- CreateIndex
CREATE INDEX "score_history_entryId_idx" ON "score_history"("entryId");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_reactionId_key" ON "notifications"("reactionId");

-- CreateIndex
CREATE INDEX "notifications_userId_createdAt_idx" ON "notifications"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "rubric_versions_version_key" ON "rubric_versions"("version");

-- CreateIndex
CREATE INDEX "ai_evaluations_entryId_idx" ON "ai_evaluations"("entryId");

-- CreateIndex
CREATE INDEX "ai_evaluations_status_nextAttemptAt_idx" ON "ai_evaluations"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "email_logs_createdAt_idx" ON "email_logs"("createdAt");

-- CreateIndex
CREATE INDEX "email_logs_status_nextRetryAt_idx" ON "email_logs"("status", "nextRetryAt");

-- CreateIndex
CREATE UNIQUE INDEX "highlight_digest_items_entryId_key" ON "highlight_digest_items"("entryId");
