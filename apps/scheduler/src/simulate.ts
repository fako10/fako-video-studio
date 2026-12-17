import { createPrismaClient } from '@fako/db';
import { computeWeekSlots, weekStartFor, weeklyBatchDueAt } from '@fako/video-pipeline';

// Lecture seule : affiche, pour chaque projet, la prochaine génération hebdomadaire et les créneaux
// de la semaine suivante, sans jamais créer de ScheduledSlot ni de Video. Sans risque sur une vraie base.
const prisma = createPrismaClient();
try {
    const now = process.env.SCHEDULER_SIMULATE_NOW ? new Date(process.env.SCHEDULER_SIMULATE_NOW) : new Date();
    console.log(`Simulation à ${now.toISOString()}\n`);
    const projects = await prisma.project.findMany({ include: { programs: { where: { enabled: true }, orderBy: { createdAt: 'asc' } } }, orderBy: { name: 'asc' } });
    for (const project of projects) {
        const weekStart = weekStartFor(now, project.timezone, 'next');
        const due = weeklyBatchDueAt(weekStart, project, project.timezone);
        console.log(`${project.name} : semaine du ${weekStart}, génération automatique ${project.weeklyBatchEnabled ? `le ${due.toISOString()}` : 'désactivée'}`);
        if (!project.programs.length) console.log('  Aucun programme actif.');
        for (const program of project.programs) {
            const slots = computeWeekSlots(weekStart, program, project.timezone);
            console.log(`  ${program.name} (${program.videoType}) : ${slots.length} vidéo(s)`);
            for (const slot of slots) {
                const existing = await prisma.scheduledSlot.findUnique({ where: { programId_scheduledDate_slotTime: {
                    programId: program.id, scheduledDate: new Date(`${slot.scheduledDate}T00:00:00.000Z`), slotTime: slot.slotTime } } });
                console.log(`    ${slot.scheduledDate} ${slot.slotTime} -> ${existing ? `déjà traité (${existing.status})` : 'serait généré'}`);
            }
        }
    }
} finally {
    await prisma.$disconnect();
}
