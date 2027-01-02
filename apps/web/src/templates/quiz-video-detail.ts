import type { PublicationPlan, QuizVideo } from '../api-client.js';
import { utcToLocalInput } from '../time.js';
import { escapeHtml, flashHtml, page } from './layout.js';
import { VIDEO_TYPE_LABELS, videoSubject } from './quiz-video-list.js';

function pretty(value: unknown): string {
    if (value === null || value === undefined) return '—';
    if (typeof value === 'object') return escapeHtml(JSON.stringify(value));
    return escapeHtml(value);
}

const PLATFORM_LABELS: Record<string, string> = { TIKTOK: 'TikTok', INSTAGRAM: 'Instagram', FACEBOOK: 'Facebook', YOUTUBE: 'YouTube', SNAPCHAT: 'Snapchat' };

/** Contenu propre au type de vidéo, à relire avant validation. */
function contentCard(v: QuizVideo): string {
    const type = v.videoType ?? 'daily-quiz';
    const content = (v.content ?? {}) as Record<string, any>;
    if (type === 'explain-concept' && content.script) {
        return `<div class="card"><h2 style="margin-top:0;">Contenu à relire</h2>
  ${content.sourced === false ? '<div class="flash error">Contenu non sourcé : écrit par l\'IA sans faits issus de la source. Vérifiez chaque affirmation.</div>' : ''}
  <dl class="trace">
    <dt>Thème</dt><dd>${escapeHtml(content.topic)}</dd>
    <dt>Titre</dt><dd>${escapeHtml(content.script.title)}</dd>
    <dt>Accroche</dt><dd>${escapeHtml(content.script.hook)}</dd>
    <dt>Points clés</dt><dd>${(content.script.points as string[]).map(p => `• ${escapeHtml(p)}`).join('<br>')}</dd>
    <dt>Astuce</dt><dd>${escapeHtml(content.script.tip)}</dd>
    <dt>Voix off</dt><dd>${Object.values(content.script.narration as Record<string, string>).map(escapeHtml).join('<br>')}</dd>
    <dt>Faits utilisés</dt><dd>${(content.facts as { questionId: string; text: string }[] ?? []).map(f => `${escapeHtml(f.questionId)} — ${escapeHtml(f.text)}`).join('<br>') || '—'}</dd>
  </dl></div>`;
    }
    if (type === 'group-invite' && content.script) {
        return `<div class="card"><h2 style="margin-top:0;">Contenu à relire</h2><dl class="trace">
    <dt>Titre</dt><dd>${escapeHtml(content.script.title)}</dd>
    <dt>Étapes</dt><dd>${(content.script.steps as string[]).map(s => `• ${escapeHtml(s)}`).join('<br>')}</dd>
    <dt>Voix off</dt><dd>${Object.values(content.script.narration as Record<string, string>).map(escapeHtml).join('<br>')}</dd>
    <dt>Origine</dt><dd>Variante ${Number(content.variant) + 1}${content.aiRewritten ? ', reformulée par l\'IA' : ''}</dd>
  </dl></div>`;
    }
    if (type === 'quiz-story' && content.question) {
        return `<div class="card"><h2 style="margin-top:0;">Contenu à relire</h2><dl class="trace">
    <dt>Question</dt><dd>${escapeHtml(content.question.question)}</dd>
    <dt>Propositions</dt><dd>${(content.question.options as { id: string; text: string }[]).map(o => `${o.id === content.question.correctOptionIds?.[0] ? '✅' : '•'} ${escapeHtml(o.text)}`).join('<br>')}</dd>
    <dt>Origine</dt><dd>Question ${Number(content.questionIndex) + 1} du <a href="/admin/quiz-videos/${escapeHtml(content.sourceVideoId)}">quiz du même jour</a> · ${escapeHtml(content.questionId)}</dd>
  </dl></div>`;
    }
    if (type === 'weekly-recap') {
        return `<div class="card"><h2 style="margin-top:0;">Contenu à relire</h2><dl class="trace">
    <dt>Concepts</dt><dd>${(content.concepts as { title: string }[] ?? []).map(c => `• ${escapeHtml(c.title)}`).join('<br>') || '—'}</dd>
    <dt>Questions</dt><dd>${(content.questions as { question: string }[] ?? []).length} question(s)</dd>
  </dl></div>`;
    }
    const question = v.snapshot as { question?: string } | null;
    return `<div class="card">
  <h2 style="margin-top:0;">Traçabilité de la source</h2>
  <dl class="trace">
    <dt>Identifiant question</dt><dd>${pretty(v.questionId)}</dd>
    <dt>Énoncé</dt><dd>${pretty(question?.question)}</dd>
    <dt>contentHash</dt><dd>${pretty(v.contentHash)}</dd>
    <dt>snapshotHash</dt><dd>${pretty(v.snapshotHash)}</dd>
    <dt>Fournisseur</dt><dd>${pretty(v.sourceId)} (${pretty(v.origin)})</dd>
    <dt>Vérification de publication</dt><dd>${escapeHtml(v.checkStatus)}${v.checkedAt ? ` — ${escapeHtml(new Date(v.checkedAt).toLocaleString('fr-BE'))}` : ''}</dd>
    ${(content.extraQuestions as { questionId: string; contentHash: string; snapshot?: { question?: string } }[] ?? []).map((extra, index) => `
    <dt>Question ${index + 2}</dt><dd>${pretty(extra.snapshot?.question)}<br><span class="muted">${escapeHtml(extra.questionId)} · ${escapeHtml(extra.contentHash)}</span></dd>`).join('')}
  </dl>
</div>`;
}

function approveForm(v: QuizVideo, plan: PublicationPlan, timezone: string): string {
    const suggested = plan.suggestedScheduledAt ? utcToLocalInput(new Date(plan.suggestedScheduledAt), timezone) : '';
    const accounts = plan.accounts.map(a => `<label class="inline">
      <input type="checkbox" name="account_${escapeHtml(a.socialAccountId)}" value="true"${a.selectedByDefault ? ' checked' : ''}${a.eligible ? '' : ' disabled'}>
      ${escapeHtml(PLATFORM_LABELS[a.platform] ?? a.platform)} — ${escapeHtml(a.displayName ?? '')}
      ${a.eligible ? '' : `<span class="hint">(${escapeHtml(a.reasons.join(', '))})</span>`}
    </label>`).join('');
    const missing = (plan.targetPlatforms ?? []).filter(platform => !plan.accounts.some(a => a.platform === platform && a.eligible));
    return `<div class="card">
  <h2 style="margin-top:0;">Valider et programmer</h2>
  <form method="post" action="/admin/quiz-videos/${escapeHtml(v.id)}/approve-and-schedule" class="stack" style="max-width:none">
    <label>Légende<textarea name="caption" rows="5" maxlength="2200" required>${escapeHtml(plan.caption)}</textarea></label>
    <label>Hashtags<input name="hashtags" value="${escapeHtml(plan.hashtags.join(' '))}"></label>
    <fieldset><legend>Publier sur</legend>${accounts || '<span class="hint">Aucun compte social connecté pour ce projet : la vidéo sera seulement validée.</span>'}</fieldset>
    ${missing.length ? `<p class="hint">Réseaux prévus par le programme sans compte connecté : ${escapeHtml(missing.map(p => PLATFORM_LABELS[p] ?? p).join(', '))}.</p>` : ''}
    <label>Date et heure de publication (${escapeHtml(timezone)})<input type="datetime-local" name="scheduledAtLocal" value="${escapeHtml(suggested)}"></label>
    <label>Commentaire (facultatif)<input name="comment" maxlength="2000"></label>
    <div class="actions">
      <button class="primary" type="submit">Valider et programmer</button>
      <a class="button danger" href="/admin/quiz-videos/${escapeHtml(v.id)}/confirm?decision=REJECTED">Rejeter</a>
    </div>
    ${plan.publishingEnabled ? '' : '<p class="hint">La publication automatique est désactivée sur le serveur (SOCIAL_PUBLISHING_ENABLED) : les publications seront programmées mais ne partiront pas.</p>'}
  </form>
</div>`;
}

export function quizVideoDetailPage(options: { username: string; video: QuizVideo; plan?: PublicationPlan | null; timezone?: string; query?: { flash?: string; flashType?: string } }): string {
    const v = options.video;
    const canReview = v.status === 'WAITING_APPROVAL' && v.validationStatus === 'PENDING_APPROVAL';
    const typeLabel = VIDEO_TYPE_LABELS[v.videoType ?? 'daily-quiz'] ?? v.videoType ?? 'Vidéo';

    return page(`Vidéo ${v.id.slice(0, 8)}`, `
<p><a href="/admin/quiz-videos">&larr; Retour à la liste</a></p>
<h1>${escapeHtml(typeLabel)} ${escapeHtml(v.language.toUpperCase())} — ${escapeHtml(videoSubject(v))}</h1>
${flashHtml(options.query ?? {})}

${v.fileKey ? `<video class="vertical" controls preload="metadata" src="/admin/quiz-videos/${v.id}/preview"></video>
<div class="actions" style="justify-content:center"><a class="button secondary" href="/admin/quiz-videos/${v.id}/download" download>Télécharger le MP4</a></div>` : '<p style="color:var(--muted);">Aucun fichier vidéo disponible pour le moment.</p>'}

${v.errorMessage ? `<div class="flash error">Erreur : ${escapeHtml(v.errorMessage)}</div>` : ''}

${canReview && options.plan ? approveForm(v, options.plan, options.timezone ?? 'Europe/Brussels') : ''}

${canReview && !options.plan ? `
<div class="actions">
  <a class="button" href="/admin/quiz-videos/${v.id}/confirm?decision=APPROVED">Approuver</a>
  <a class="button danger" href="/admin/quiz-videos/${v.id}/confirm?decision=REJECTED">Rejeter</a>
</div>
<p style="color:var(--muted); font-size:.85rem;">L'approbation ne publie rien automatiquement sur les réseaux sociaux.</p>
` : ''}

${v.status === 'COMPLETED' ? `
<div class="actions">
  <a class="button" href="/admin/publications/new?videoId=${v.id}">Programmer une publication</a>
  <a class="button secondary" href="/admin/publications?videoId=${v.id}">Voir ses publications</a>
</div>
` : ''}

<div class="card">
  <h2 style="margin-top:0;">Statut</h2>
  <dl class="trace">
    <dt>Programme</dt><dd>${pretty(v.program?.name)}</dd>
    <dt>Statut de génération</dt><dd>${escapeHtml(v.status)}</dd>
    <dt>Statut de validation</dt><dd>${escapeHtml(v.validationStatus)}</dd>
    <dt>Validé par</dt><dd>${pretty(v.reviewedBy)}</dd>
    <dt>Le</dt><dd>${v.reviewedAt ? escapeHtml(new Date(v.reviewedAt).toLocaleString('fr-BE')) : '—'}</dd>
    <dt>Commentaire</dt><dd>${pretty(v.reviewComment)}</dd>
  </dl>
</div>

${contentCard(v)}

<div class="card">
  <h2 style="margin-top:0;">Rendu</h2>
  <dl class="trace">
    <dt>Durée</dt><dd>${v.durationSeconds ? `${v.durationSeconds.toFixed(1)} s` : '—'}</dd>
    <dt>Fournisseur TTS</dt><dd>${pretty(v.ttsProvider)}</dd>
    <dt>Consommation TTS</dt><dd>${pretty(v.ttsUsage)}</dd>
    <dt>Générée le</dt><dd>${v.generatedAt ? escapeHtml(new Date(v.generatedAt).toLocaleString('fr-BE')) : '—'}</dd>
    <dt>Tentatives</dt><dd>${v.attempts}</dd>
  </dl>
</div>
`, { loggedIn: true, username: options.username });
}
