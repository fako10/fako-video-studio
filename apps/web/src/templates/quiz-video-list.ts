import type { QuizVideo, QuizVideoListFilters } from '../api-client.js';
import { weekLabel, weekMondays } from '../time.js';
import { escapeHtml, flashHtml, page } from './layout.js';

const STATUS_LABELS: Record<string, string> = {
    PENDING: 'En attente', QUEUED: 'En file', PROCESSING: 'En cours', WAITING_APPROVAL: 'À valider',
    COMPLETED: 'Terminée', FAILED: 'Échec'
};

function statusPill(status: string): string {
    const kind = status === 'COMPLETED' ? 'good' : status === 'FAILED' ? 'bad' : status === 'WAITING_APPROVAL' ? 'neutral' : 'neutral';
    return `<span class="pill ${kind}">${escapeHtml(STATUS_LABELS[status] ?? status)}</span>`;
}

export const VIDEO_TYPE_LABELS: Record<string, string> = {
    'daily-quiz': 'Quiz du jour', 'explain-concept': 'Explication d\'un concept', 'group-invite': 'Invitation au groupe', 'weekly-recap': 'Récap hebdomadaire', 'quiz-story': 'Story quiz'
};

/** Sujet lisible d'une vidéo, quel que soit son type. */
export function videoSubject(video: QuizVideo): string {
    if (video.title) return video.title;
    const question = video.snapshot as { question?: string } | null;
    return question?.question ?? video.category ?? '—';
}

export function quizVideoListPage(options: {
    username: string; quizVideos: QuizVideo[]; total: number; filters: QuizVideoListFilters; timezone?: string; query?: { flash?: string; flashType?: string }; now?: Date;
}): string {
    const timezone = options.timezone ?? 'Europe/Brussels';
    const weeks = weekMondays(options.now ?? new Date(), timezone);
    const weekOptions = [
        { value: weeks.previous, label: `Semaine dernière (${weekLabel(weeks.previous)})` },
        { value: weeks.current, label: `Cette semaine (${weekLabel(weeks.current)})` },
        { value: weeks.next, label: `Semaine prochaine (${weekLabel(weeks.next)})` },
        { value: weeks.afterNext, label: `Dans 2 semaines (${weekLabel(weeks.afterNext)})` }
    ];
    if (options.filters.week && !weekOptions.some(w => w.value === options.filters.week)) {
        weekOptions.push({ value: options.filters.week, label: `Semaine ${weekLabel(options.filters.week)}` });
    }
    const plannedAt = (video: QuizVideo) => video.scheduledSlot?.scheduledAt
        ? new Date(video.scheduledSlot.scheduledAt).toLocaleString('fr-BE', { timeZone: timezone, weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
        : '—';
    const { quizVideos, total, filters } = options;
    const limit = filters.limit ?? 20;
    const offset = filters.offset ?? 0;
    const qs = (overrides: Partial<QuizVideoListFilters>) => {
        const merged = { ...filters, ...overrides };
        const params = new URLSearchParams();
        if (merged.language) params.set('language', merged.language);
        if (merged.status) params.set('status', merged.status);
        if (merged.videoType) params.set('videoType', merged.videoType);
        if (merged.date) params.set('date', merged.date);
        if (merged.week) params.set('week', merged.week);
        params.set('offset', String(merged.offset ?? 0));
        return params.toString();
    };

    const rows = quizVideos.map(video => `<tr>
      <td data-label="Aperçu">${video.fileKey ? '🎬' : '—'}</td>
      <td data-label="Langue">${escapeHtml(video.language.toUpperCase())}</td>
      <td data-label="Type">${escapeHtml(VIDEO_TYPE_LABELS[video.videoType ?? 'daily-quiz'] ?? video.videoType)}${video.program ? `<br><span class="muted">${escapeHtml(video.program.name)}</span>` : ''}</td>
      <td data-label="Sujet">${escapeHtml(videoSubject(video))}</td>
      <td data-label="Publication prévue">${escapeHtml(plannedAt(video))}</td>
      <td data-label="Générée le">${escapeHtml(new Date(video.createdAt).toLocaleString('fr-BE', { timeZone: timezone }))}</td>
      <td data-label="Durée">${video.durationSeconds ? `${video.durationSeconds.toFixed(1)} s` : '—'}</td>
      <td data-label="Statut">${statusPill(video.status)}</td>
      <td data-label="Action"><a href="/admin/quiz-videos/${video.id}">Consulter</a>${video.fileKey ? ` · <a href="/admin/quiz-videos/${video.id}/download" download>Télécharger</a>` : ''}</td>
    </tr>`).join('');

    return page('Vidéos', `
<h1>Vidéos générées</h1>
${flashHtml(options.query ?? {})}
<form class="filters" method="get" action="/admin/quiz-videos">
  <label>Langue
    <select name="language">
      <option value="">Toutes</option>
      <option value="fr" ${filters.language === 'fr' ? 'selected' : ''}>Français</option>
      <option value="nl" ${filters.language === 'nl' ? 'selected' : ''}>Néerlandais</option>
    </select>
  </label>
  <label>Statut
    <select name="status">
      <option value="">Tous</option>
      ${Object.entries(STATUS_LABELS).map(([value, label]) => `<option value="${value}" ${filters.status === value ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('')}
    </select>
  </label>
  <label>Type
    <select name="videoType">
      <option value="">Tous</option>
      ${Object.entries(VIDEO_TYPE_LABELS).map(([value, label]) => `<option value="${value}" ${filters.videoType === value ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('')}
    </select>
  </label>
  <label>Semaine de publication
    <select name="week">
      <option value="">Toutes</option>
      ${weekOptions.map(w => `<option value="${escapeHtml(w.value)}" ${filters.week === w.value ? 'selected' : ''}>${escapeHtml(w.label)}</option>`).join('')}
    </select>
  </label>
  <label>Générée le<input type="date" name="date" value="${escapeHtml(filters.date ?? '')}"></label>
  <button type="submit">Filtrer</button>
</form>

${filters.week ? `<div class="actions"><a class="button primary" href="/admin/quiz-videos/week-download?week=${escapeHtml(filters.week)}" download>Télécharger toute la semaine (ZIP)</a>
  <span class="muted">Toutes les vidéos prêtes de la semaine ${escapeHtml(weekLabel(filters.week))}, stories comprises, rangées par jour.</span></div>` : ''}

<table>
  <thead><tr><th>Aperçu</th><th>Langue</th><th>Type</th><th>Sujet</th><th>Publication prévue</th><th>Générée le</th><th>Durée</th><th>Statut</th><th></th></tr></thead>
  <tbody>${rows || `<tr><td colspan="9" style="text-align:center; color:var(--muted);">Aucune vidéo ne correspond à ces filtres.</td></tr>`}</tbody>
</table>

<div class="pagination">
  ${offset > 0 ? `<a href="/admin/quiz-videos?${qs({ offset: Math.max(0, offset - limit) })}">&larr; Précédent</a>` : ''}
  <span style="color:var(--muted);">${Math.min(offset + 1, total)}–${Math.min(offset + limit, total)} sur ${total}</span>
  ${offset + limit < total ? `<a href="/admin/quiz-videos?${qs({ offset: offset + limit })}">Suivant &rarr;</a>` : ''}
</div>
`, { loggedIn: true, username: options.username });
}
