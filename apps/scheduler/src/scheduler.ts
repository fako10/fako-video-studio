import { createPrismaClient } from '@fako/db';
import { runWeeklyBatchTick } from '@fako/video-pipeline';
import { loadRequestDeps, loadSchedulerConfig } from './config.js';
import { logger } from './logger.js';

if ((process.env.SCHEDULER_ENABLED ?? 'false') !== 'true') {
    logger.info('Scheduler disabled (SCHEDULER_ENABLED is not "true"); exiting.');
    process.exit(0);
}

const config = loadSchedulerConfig();
const deps = loadRequestDeps();
const prisma = createPrismaClient();

let ticking = false;
async function tick() {
    if (ticking) return;
    ticking = true;
    try {
        for (const { batch, summary, slots } of await runWeeklyBatchTick(prisma, deps, config)) {
            const context = { batchId: batch.id, projectId: batch.projectId, weekStart: batch.weekStart.toISOString().slice(0, 10), trigger: batch.trigger };
            for (const slot of slots.filter(s => s.status === 'FAILED')) {
                logger.error({ ...context, programId: slot.programId, videoType: slot.videoType, scheduledDate: slot.scheduledDate, slotTime: slot.slotTime, reason: slot.reason }, 'Weekly batch slot failed');
            }
            if (batch.status === 'FAILED') logger.error({ ...context, reason: batch.error }, 'Weekly batch failed');
            else logger.info({ ...context, ...summary, failures: undefined }, 'Weekly batch done');
        }
    } catch (error) {
        logger.error({ err: error instanceof Error ? error.message : String(error) }, 'Scheduler tick failed; will retry on the next tick');
    } finally {
        ticking = false;
    }
}

const intervalMs = Number(process.env.SCHEDULER_TICK_INTERVAL_MS ?? 60000);
if (!Number.isSafeInteger(intervalMs) || intervalMs < 1000) throw new Error('Invalid SCHEDULER_TICK_INTERVAL_MS');
const timer = setInterval(() => void tick(), intervalMs);
void tick();

let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, async () => {
        if (stopping) return;
        stopping = true;
        clearInterval(timer);
        await prisma.$disconnect();
    });
}
