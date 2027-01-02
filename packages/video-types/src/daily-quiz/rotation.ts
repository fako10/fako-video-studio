import type { PrismaClient } from '@prisma/client';
import type { Language } from '@fako/content-sources';

export type QuestionUsage = { count: number; lastUsedAt: Date };
export type UsageStats = { byQuestion: Map<string, QuestionUsage>; byCategory: Map<string, Date> };

// Derived entirely from existing daily-quiz Video rows — no separate usage-history table. A FAILED
// generation (never produced a usable video) doesn't count as "having used" the question; anything
// that got as far as a review decision (approved, rejected, or still pending) does.
export async function getQuestionUsageStats(prisma: PrismaClient, projectId: string, language: Language): Promise<UsageStats> {
    const rows = await prisma.video.findMany({
        where: { projectId, language, videoType: 'daily-quiz', status: { not: 'FAILED' }, questionId: { not: null } },
        select: { questionId: true, category: true, createdAt: true, content: true },
        orderBy: { createdAt: 'asc' }
    });
    const byQuestion = new Map<string, QuestionUsage>();
    const byCategory = new Map<string, Date>();
    for (const row of rows) {
        if (!row.questionId) continue;
        const previous = byQuestion.get(row.questionId);
        byQuestion.set(row.questionId, { count: (previous?.count ?? 0) + 1, lastUsedAt: row.createdAt });
        if (row.category) byCategory.set(row.category, row.createdAt);
        // Questions supplémentaires du même quiz (deux questions par vidéo).
        const extras = (row.content as { extraQuestions?: { questionId?: unknown; category?: unknown }[] } | null)?.extraQuestions;
        for (const extra of Array.isArray(extras) ? extras : []) {
            if (typeof extra?.questionId !== 'string') continue;
            const used = byQuestion.get(extra.questionId);
            byQuestion.set(extra.questionId, { count: (used?.count ?? 0) + 1, lastUsedAt: row.createdAt });
            if (typeof extra.category === 'string') byCategory.set(extra.category, row.createdAt);
        }
    }
    return { byQuestion, byCategory };
}
