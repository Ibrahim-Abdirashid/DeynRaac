import { Queue, Worker, Job } from 'bullmq';
import IORedis from 'ioredis';
import { prisma } from '@/lib/prisma';
import { getMessagingProvider, normalizeWhatsAppPhone } from '@/lib/providers/messaging/MessagingProvider';
import { generateStatementPdf, type StatementData } from '@/lib/pdf/statementGenerator';
import path from 'path';
import fs from 'fs';

const QUEUE_NAME = 'message-jobs';

export interface MessageJobData {
  jobId: string;
  customerId: string;
  phone: string;
  personalizedMessage: string;
  statementId: string | null;
  customerName: string;
  balance: number;
  currency: string;
  month?: string;
  year?: string;
  batchId: string;
  companyId: string;
  pdfBase64?: string;
  pdfFilename?: string;
}

let connection: IORedis | null = null;
let messageQueue: Queue<MessageJobData> | null = null;
let messageWorker: Worker<MessageJobData> | null = null;

function getConnection(): IORedis {
  if (!connection) {
    connection = new IORedis(process.env.REDIS_URL || 'redis://localhost:6379', {
      maxRetriesPerRequest: null,
    });
  }
  return connection;
}

export function getMessageQueue(): Queue<MessageJobData> {
  if (!messageQueue) {
    messageQueue = new Queue<MessageJobData>(QUEUE_NAME, {
      connection: getConnection(),
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: false,
        removeOnFail: false,
      },
    });
  }
  return messageQueue;
}

export async function enqueueMessageJob(data: MessageJobData): Promise<string> {
  const queue = getMessageQueue();
  const job = await queue.add(`send-${data.customerId}`, data, {
    jobId: data.jobId,
  });
  return job.id!;
}

export async function pauseQueue(): Promise<void> {
  await getMessageQueue().pause();
}

export async function resumeQueue(): Promise<void> {
  await getMessageQueue().resume();
}

export async function removeMessageQueueJobs(jobIds: string[]): Promise<number> {
  if (jobIds.length === 0) return 0;

  const queue = getMessageQueue();
  await queue.pause();

  try {
    const activeJobs = await queue.getActive();
    const requestedIds = new Set(jobIds);
    const activeRequestedJobs = activeJobs.filter((job) => requestedIds.has(String(job.id)));
    if (activeRequestedJobs.length > 0) {
      throw new Error('Cannot reset history while matching messages are actively sending. Wait for them to finish and try again.');
    }

    let removed = 0;
    for (const jobId of jobIds) {
      const job = await queue.getJob(jobId);
      if (job) {
        await job.remove();
        removed += 1;
      }
    }
    return removed;
  } finally {
    await queue.resume();
  }
}

export async function getQueueStats() {
  const queue = getMessageQueue();
  const [waiting, active, completed, failed, delayed] = await Promise.all([
    queue.getWaitingCount(),
    queue.getActiveCount(),
    queue.getCompletedCount(),
    queue.getFailedCount(),
    queue.getDelayedCount(),
  ]);
  const isPaused = await queue.isPaused();
  return { waiting, active, completed, failed, delayed, isPaused, workerActive: messageWorker?.isRunning() ?? false };
}

export interface QueueTriggerResult {
  pendingFound: number;
  requeued: number;
  promoted: number;
  alreadyQueued: number;
}

export async function triggerCompanyPendingJobs(companyId: string): Promise<QueueTriggerResult> {
  ensureMessageWorkerStarted();
  const queue = getMessageQueue();
  await queue.resume();

  const pendingJobs = await prisma.messageJob.findMany({
    where: { status: 'pending', batch: { companyId } },
    include: { customer: true, batch: true },
    orderBy: { createdAt: 'asc' },
  });
  const result: QueueTriggerResult = { pendingFound: pendingJobs.length, requeued: 0, promoted: 0, alreadyQueued: 0 };

  for (const pendingJob of pendingJobs) {
    const redisJob = await queue.getJob(pendingJob.id);
    if (redisJob) {
      const state = await redisJob.getState();
      if (state === 'delayed') {
        await redisJob.promote();
        result.promoted += 1;
        continue;
      }
      if (['waiting', 'waiting-children', 'active', 'prioritized'].includes(state)) {
        result.alreadyQueued += 1;
        continue;
      }
      await redisJob.remove();
    }

    await enqueueMessageJob({
      jobId: pendingJob.id,
      customerId: pendingJob.customerId,
      phone: pendingJob.phone,
      personalizedMessage: pendingJob.personalizedMessage,
      statementId: pendingJob.statementId,
      customerName: pendingJob.customer.name,
      balance: Number(pendingJob.customer.totalBalance),
      currency: pendingJob.customer.currency,
      month: new Date(2000, pendingJob.batch.month - 1).toLocaleString('en-US', { month: 'long' }),
      year: String(pendingJob.batch.year),
      batchId: pendingJob.batchId,
      companyId,
    });
    await prisma.messageLog.create({
      data: { jobId: pendingJob.id, event: 'retried', detail: 'Queue manually re-signaled from Message Queue' },
    });
    result.requeued += 1;
  }

  if (pendingJobs.length > 0) {
    await prisma.messageBatch.updateMany({
      where: { companyId, jobs: { some: { id: { in: pendingJobs.map((job) => job.id) } } } },
      data: { status: 'processing', completedAt: null },
    });
  }

  return result;
}

// Worker — processes one message job at a time
export function startWorker(): Worker<MessageJobData> {
  const worker = new Worker<MessageJobData>(
    QUEUE_NAME,
    async (job: Job<MessageJobData>) => {
      const data = job.data;
      const provider = getMessagingProvider();

      const persistedJob = await prisma.messageJob.findUnique({
        where: { id: data.jobId },
        select: {
          status: true,
          customerId: true,
          batchId: true,
          statementId: true,
          personalizedMessage: true,
          customer: { select: { name: true, phone: true, currency: true, totalBalance: true } },
          batch: { select: { companyId: true } },
          statement: { select: { customerId: true } },
        },
      });
      if (!persistedJob) throw new Error(`Message job ${data.jobId} no longer exists`);
      if (persistedJob.customerId !== data.customerId || persistedJob.batchId !== data.batchId) {
        throw new Error('Queue payload does not match the persisted customer and batch binding');
      }
      if (persistedJob.statementId !== data.statementId) {
        throw new Error('Queue payload statement does not match the persisted message job');
      }
      if (persistedJob.batch.companyId !== data.companyId) {
        throw new Error('Queue payload company does not match the persisted batch company');
      }
      if (!persistedJob.statementId || persistedJob.statement?.customerId !== persistedJob.customerId) {
        throw new Error('Statement is not bound to the queued customer');
      }
      if (persistedJob?.status === 'pending') {
        await prisma.$transaction([
          prisma.messageJob.update({
            where: { id: data.jobId },
            data: { status: 'sending', lastAttemptAt: new Date(), attemptCount: { increment: 1 } },
          }),
          prisma.messageBatch.update({
            where: { id: data.batchId },
            data: { pendingCount: { decrement: 1 }, processingCount: { increment: 1 } },
          }),
        ]);
      } else {
        await prisma.messageJob.update({
          where: { id: data.jobId },
          data: { status: 'sending', lastAttemptAt: new Date(), attemptCount: { increment: 1 } },
        });
      }

      await prisma.messageLog.create({
        data: {
          jobId: data.jobId,
          event: 'sending',
          detail: `Attempt ${job.attemptsMade + 1}`,
        },
      });

      let pdfBuffer: Buffer | undefined;
      let pdfFilename: string | undefined;

      if (data.pdfBase64 && data.pdfFilename) {
        pdfBuffer = Buffer.from(data.pdfBase64, 'base64');
        pdfFilename = data.pdfFilename;
      }

      // Regenerate only as a fallback for retries or legacy queue payloads.
      if (!pdfBuffer && data.statementId) {
        try {
          const statement = await prisma.statement.findUnique({
            where: { id: data.statementId },
            include: {
              customer: { include: { company: true } },
              items: true,
            },
          });

          if (statement) {
            const statementData: StatementData = {
              companyName: statement.customer.company.name,
              companyPhone: statement.customer.company.phone ?? undefined,
              companyEmail: statement.customer.company.email ?? undefined,
              companyAddress: statement.customer.company.address ?? undefined,
              paymentInstructions: statement.customer.company.paymentInstructions ?? undefined,
              customerName: statement.customer.name,
              customerPhone: statement.customer.phone,
              customerExternalId: statement.customer.externalId ?? undefined,
              statementMonth: statement.month,
              statementYear: statement.year,
              statementDate: new Date(),
              currency: statement.currency,
              totalBalance: Number(statement.totalBalance),
              invoices: statement.items.map((item) => ({
                invoiceNumber: item.invoiceNumber,
                invoiceDate: item.invoiceDate,
                dueDate: item.dueDate,
                invoiceAmount: Number(item.invoiceAmount),
                paidAmount: Number(item.paidAmount),
                remainingAmount: Number(item.remainingAmount),
                status: item.status,
              })),
            };
            const configuredOutputDir = process.env.PDF_STORAGE_PATH ?? './storage/pdfs';
            const outputDir = path.isAbsolute(configuredOutputDir)
              ? configuredOutputDir
              : path.resolve(process.cwd(), configuredOutputDir);
            const pdfPath = await generateStatementPdf(statementData, outputDir);
            await prisma.statement.update({ where: { id: statement.id }, data: { pdfPath } });
            pdfBuffer = fs.readFileSync(pdfPath);
            pdfFilename = path.basename(pdfPath);
          }
        } catch (err) {
          console.error('Failed to load PDF for job', data.jobId, err);
          throw new Error(`Statement PDF preparation failed: ${err instanceof Error ? err.message : 'unknown error'}`);
        }
      }

      if (!pdfBuffer || !pdfFilename) throw new Error('Statement PDF is required for WhatsApp dispatch');

      const result = await provider.sendDocumentMessage({
        to: normalizeWhatsAppPhone(persistedJob.customer.phone),
        body: persistedJob.personalizedMessage,
        document: pdfBuffer,
        filename: pdfFilename,
        caption: persistedJob.personalizedMessage,
        customerName: persistedJob.customer.name,
        month: data.month,
        year: data.year,
        currency: persistedJob.customer.currency,
        balance: Number(persistedJob.customer.totalBalance),
        sessionId: persistedJob.batch.companyId,
      });

      if (!result.success) {
        throw new Error(result.error ?? 'Message sending failed');
      }

      // Update job as sent
      await prisma.messageJob.update({
        where: { id: data.jobId },
        data: {
          status: 'sent',
          sentAt: new Date(),
          externalMessageId: result.externalId,
          failureReason: null,
        },
      });

      await prisma.messageLog.create({
        data: {
          jobId: data.jobId,
          event: 'sent',
          detail: `External ID: ${result.externalId}`,
        },
      });

      // Update batch counters
      await prisma.messageBatch.update({
        where: { id: data.batchId },
        data: {
          sentCount: { increment: 1 },
          processingCount: { decrement: 1 },
        },
      });

      // Check if batch is now complete
      const batch = await prisma.messageBatch.findUnique({
        where: { id: data.batchId },
      });
      if (batch && batch.pendingCount <= 0 && batch.processingCount <= 0) {
        await prisma.messageBatch.update({
          where: { id: data.batchId },
          data: { status: 'completed', completedAt: new Date() },
        });
      }
    },
    {
      connection: getConnection(),
      concurrency: 3,
    }
  );

  // Handle job failure
  worker.on('failed', async (job, err) => {
    if (!job) return;
    const data = job.data;
    const isFinalAttempt = job.attemptsMade >= (job.opts.attempts ?? 3);

    if (isFinalAttempt) {
      await prisma.messageJob.update({
        where: { id: data.jobId },
        data: {
          status: 'failed',
          failureReason: err.message,
          lastAttemptAt: new Date(),
        },
      });

      await prisma.messageLog.create({
        data: {
          jobId: data.jobId,
          event: 'failed',
          detail: err.message,
        },
      });

      await prisma.messageBatch.update({
        where: { id: data.batchId },
        data: {
          failedCount: { increment: 1 },
          processingCount: { decrement: 1 },
        },
      });

      const batch = await prisma.messageBatch.findUnique({ where: { id: data.batchId } });
      if (batch && batch.pendingCount <= 0 && batch.processingCount <= 0) {
        await prisma.messageBatch.update({
          where: { id: data.batchId },
          data: { status: 'completed', completedAt: new Date() },
        });
      }
    }
  });

  worker.on('error', (err) => {
    console.error('[Worker] Error:', err);
  });

  console.log('[Worker] Message queue worker started');
  return worker;
}

export function ensureMessageWorkerStarted(): Worker<MessageJobData> {
  if (!messageWorker) messageWorker = startWorker();
  return messageWorker;
}
