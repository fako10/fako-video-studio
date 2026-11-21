import type { AllPlatform, Brand, Program, Project, VideoTypeInfo } from '../api-client.js';
import { escapeHtml, flashHtml, page } from './layout.js';

type Query = { flash?: string; flashType?: string };
const PLATFORMS: AllPlatform[] = ['TIKTOK', 'INSTAGRAM', 'FACEBOOK', 'YOUTUBE', 'SNAPCHAT'];
const PLATFORM_LABELS: Record<AllPlatform, string> = { TIKTOK: 'TikTok', INSTAGRAM: 'Instagram', FACEBOOK: 'Facebook', YOUTUBE: 'YouTube', SNAPCHAT: 'Snapchat' };
const DAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
const COLOR_FIELDS: { key: keyof NonNullable<Brand['colors']>; label: string }[] = [
    { key: 'primary', label: 'Principale' }, { key: 'secondary', label: 'Fond' }, { key: 'accent', label: 'Accent' },
    { key: 'background', label: 'Clair' }, { key: 'text', label: 'Texte' }
];
export const CONTENT_SOURCES = [
    { value: '', label: 'Aucune' }, { value: 'rijpermis', label: 'API RijPermis' }, { value: 'monpermisenpoche', label: 'API MonPermisEnPoche (à venir)' }
];
export const LANGUAGES = [{ value: 'fr', label: 'Français' }, { value: 'nl', label: 'Néerlandais' }];

const options = (items: { value: string; label: string }[], selected: string | null | undefined) =>
    items.map(item => `<option value="${escapeHtml(item.value)}"${item.value === (selected ?? '') ? ' selected' : ''}>${escapeHtml(item.label)}</option>`).join('');

// ---------- Projets ----------

export function projectsListPage(o: { username: string; projects: Project[]; currentId?: string; query?: Query }) {
    const rows = o.projects.map(p => `<tr>
  <td><strong>${escapeHtml(p.name)}</strong>${p.id === o.currentId ? ' <span class="pill good">courant</span>' : ''}</td>
  <td>${escapeHtml(p.brand?.name ?? '—')}</td>
  <td>${escapeHtml(p.language?.toUpperCase() ?? '—')}</td>
  <td>${p._count?.programs ?? 0}</td>
  <td><a href="/admin/projects/${escapeHtml(p.id)}/edit">Modifier</a></td>
</tr>`).join('');
    return page('Projets', `
<h1>Projets</h1>
${flashHtml(o.query ?? {})}
<div class="actions"><a class="button" href="/admin/projects/new">Nouveau projet</a></div>
<table><thead><tr><th>Projet</th><th>Marque</th><th>Langue</th><th>Programmes actifs</th><th></th></tr></thead>
<tbody>${rows || '<tr><td colspan="5" class="muted">Aucun projet.</td></tr>'}</tbody></table>`, { loggedIn: true, username: o.username });
}

export function projectFormPage(o: { username: string; project?: Project; brands: Brand[]; query?: Query; error?: string }) {
    const p = o.project;
    const voice = p?.voices?.find(v => v.language === p.language);
    return page(p ? `Projet ${p.name}` : 'Nouveau projet', `
<p><a href="/admin/projects">&larr; Projets</a></p>
<h1>${p ? `Projet ${escapeHtml(p.name)}` : 'Nouveau projet'}</h1>
${flashHtml(o.query ?? {})}${o.error ? `<div class="flash error">${escapeHtml(o.error)}</div>` : ''}
<form method="post" action="${p ? `/admin/projects/${escapeHtml(p.id)}` : '/admin/projects'}" class="stack">
  <label>Nom<input name="name" required maxlength="200" value="${escapeHtml(p?.name ?? '')}"></label>
  <label>Identifiant court (slug)<input name="slug" maxlength="100" pattern="[a-z0-9]+(-[a-z0-9]+)*" value="${escapeHtml(p?.slug ?? '')}"><span class="hint">Lettres minuscules, chiffres et tirets, par ex. rijpermis-fr.</span></label>
  <label>Marque<select name="brandId"><option value="">—</option>${o.brands.map(b => `<option value="${escapeHtml(b.id)}"${b.id === p?.brandId ? ' selected' : ''}>${escapeHtml(b.name)}</option>`).join('')}</select></label>
  <label>Langue<select name="language" required>${options(LANGUAGES, p?.language ?? 'fr')}</select></label>
  <label>Fuseau horaire<input name="timezone" required value="${escapeHtml(p?.timezone ?? 'Europe/Brussels')}"></label>
  <label>Source de contenu<select name="contentSource">${options(CONTENT_SOURCES, p?.contentSource)}</select></label>
  <label>Site web<input name="website" type="url" value="${escapeHtml(p?.website ?? '')}"></label>
  <fieldset><legend>Voix ElevenLabs (langue du projet)</legend>
    <label>Identifiant de voix<input name="voiceId" pattern="[A-Za-z0-9_-]+" value="${escapeHtml(voice?.voiceId ?? '')}"></label>
    <label>Modèle<input name="voiceModel" value="${escapeHtml(voice?.model ?? 'eleven_multilingual_v2')}"></label>
  </fieldset>
  <div class="actions"><button class="primary" type="submit">Enregistrer</button></div>
</form>`, { loggedIn: true, username: o.username });
}

// ---------- Marques ----------

const swatches = (colors: Brand['colors']) => COLOR_FIELDS.map(f => colors?.[f.key] ? `<span class="swatch" style="background:${escapeHtml(colors[f.key])}" title="${f.label}"></span>` : '').join('');

export function brandsListPage(o: { username: string; brands: Brand[]; query?: Query }) {
    const rows = o.brands.map(b => `<tr>
  <td><strong>${escapeHtml(b.name)}</strong> <span class="muted">${escapeHtml(b.slug)}</span></td>
  <td>${b.websiteUrl ? `<a href="${escapeHtml(b.websiteUrl)}" rel="noopener noreferrer">${escapeHtml(b.websiteUrl)}</a>` : '—'}</td>
  <td>${swatches(b.colors)}</td>
  <td>${escapeHtml((b.projects ?? []).map(p => p.name).join(', ') || '—')}</td>
  <td><a href="/admin/brands/${escapeHtml(b.id)}/edit">Modifier</a></td>
</tr>`).join('');
    return page('Marques', `
<h1>Marques</h1>
${flashHtml(o.query ?? {})}
<div class="actions"><a class="button" href="/admin/brands/new">Nouvelle marque</a></div>
<table><thead><tr><th>Marque</th><th>Site</th><th>Couleurs</th><th>Projets</th><th></th></tr></thead>
<tbody>${rows || '<tr><td colspan="5" class="muted">Aucune marque.</td></tr>'}</tbody></table>`, { loggedIn: true, username: o.username });
}

export function brandFormPage(o: { username: string; brand?: Brand; query?: Query; error?: string }) {
    const b = o.brand;
    const defaults = { primary: '#1e6fe8', secondary: '#0a1540', accent: '#ff5a1f', background: '#ffffff', text: '#0a1540' };
    return page(b ? `Marque ${b.name}` : 'Nouvelle marque', `
<p><a href="/admin/brands">&larr; Marques</a></p>
<h1>${b ? `Marque ${escapeHtml(b.name)}` : 'Nouvelle marque'}</h1>
${flashHtml(o.query ?? {})}${o.error ? `<div class="flash error">${escapeHtml(o.error)}</div>` : ''}
<form method="post" action="${b ? `/admin/brands/${escapeHtml(b.id)}` : '/admin/brands'}" class="stack">
  <label>Nom<input name="name" required maxlength="200" value="${escapeHtml(b?.name ?? '')}"></label>
  <label>Identifiant court (slug)<input name="slug" required maxlength="100" pattern="[a-z0-9]+(-[a-z0-9]+)*" value="${escapeHtml(b?.slug ?? '')}"></label>
  <label>Site web (lien des vidéos)<input name="websiteUrl" type="url" value="${escapeHtml(b?.websiteUrl ?? '')}"></label>
  <label>Logo<input name="logoKey" pattern="[a-z0-9-]+/[A-Za-z0-9._-]+" value="${escapeHtml(b?.logoKey ?? '')}"><span class="hint">Chemin dans assets/brands, par ex. rijpermis/logo.jpg.</span></label>
  <fieldset><legend>Palette (utilisée par les vidéos)</legend>
    ${COLOR_FIELDS.map(f => `<label class="inline"><input type="color" name="color_${f.key}" value="${escapeHtml(b?.colors?.[f.key] ?? defaults[f.key])}"> ${f.label}</label>`).join('')}
  </fieldset>
  <div class="actions"><button class="primary" type="submit">Enregistrer</button></div>
</form>`, { loggedIn: true, username: o.username });
}

// ---------- Programmes ----------

export function programsListPage(o: { username: string; project: Project; programs: Program[]; videoTypes: VideoTypeInfo[]; query?: Query }) {
    const label = (id: string) => o.videoTypes.find(t => t.id === id)?.label ?? id;
    const rows = o.programs.map(p => `<tr>
  <td><strong>${escapeHtml(p.name)}</strong><br><span class="muted">${escapeHtml(label(p.videoType))}</span></td>
  <td>${p.enabled ? '<span class="pill good">actif</span>' : '<span class="pill neutral">inactif</span>'}</td>
  <td>${escapeHtml(p.slots.join(', ') || '—')}<br><span class="muted">${p.daysOfWeek.length === 7 ? 'tous les jours' : escapeHtml(p.daysOfWeek.map(d => DAYS[d - 1]).join(', '))}</span></td>
  <td>${p.minDurationSeconds}–${p.maxDurationSeconds} s</td>
  <td>${escapeHtml(p.platforms.map(x => PLATFORM_LABELS[x]).join(', ') || '—')}</td>
  <td><a href="/admin/programs/${escapeHtml(p.id)}/edit">Modifier</a>
    <form method="post" action="/admin/programs/${escapeHtml(p.id)}/toggle" style="display:inline"><button type="submit">${p.enabled ? 'Désactiver' : 'Activer'}</button></form></td>
</tr>`).join('');
    return page('Programmes', `
<h1>Programmes — ${escapeHtml(o.project.name)}</h1>
${flashHtml(o.query ?? {})}
<p class="muted">Un programme active un type de vidéo dans ce projet, avec ses créneaux. Les vidéos sont générées à l'avance puis attendent votre validation.</p>
<form method="get" action="/admin/programs/new" class="filters">
  <label>Ajouter un programme<select name="videoType">${o.videoTypes.map(t => `<option value="${escapeHtml(t.id)}">${escapeHtml(t.label)}</option>`).join('')}</select></label>
  <button type="submit">Continuer</button>
</form>
<table><thead><tr><th>Programme</th><th>État</th><th>Créneaux</th><th>Durée</th><th>Réseaux</th><th></th></tr></thead>
<tbody>${rows || '<tr><td colspan="6" class="muted">Aucun programme.</td></tr>'}</tbody></table>`, { loggedIn: true, username: o.username });
}

type ParamProperty = NonNullable<VideoTypeInfo['paramsSchema']['properties']>[string];

function paramField(name: string, schema: ParamProperty, value: unknown) {
    const field = `param_${name}`;
    if (schema.type === 'boolean') return `<label class="inline"><input type="checkbox" name="${field}" value="true"${value ? ' checked' : ''}> ${escapeHtml(name)}</label>`;
    if (schema.type === 'integer') return `<label>${escapeHtml(name)}<input type="number" name="${field}" value="${escapeHtml(value ?? '')}"${schema.minimum !== undefined ? ` min="${schema.minimum}"` : ''}${schema.maximum !== undefined ? ` max="${schema.maximum}"` : ''}></label>`;
    if (schema.type === 'array') return `<label>${escapeHtml(name)}<textarea name="${field}" rows="3">${escapeHtml(Array.isArray(value) ? value.join('\n') : '')}</textarea><span class="hint">Une valeur par ligne.</span></label>`;
    return `<label>${escapeHtml(name)}<input name="${field}" value="${escapeHtml(value ?? '')}"${schema.maxLength ? ` maxlength="${schema.maxLength}"` : ''}></label>`;
}

export const PARAM_LABEL_HELP = 'Paramètres propres au type de vidéo.';

export function programFormPage(o: { username: string; project: Project; videoType: VideoTypeInfo; program?: Program; query?: Query; error?: string }) {
    const p = o.program;
    const params = { ...o.videoType.defaultParams, ...(p?.params ?? {}) };
    const properties = o.videoType.paramsSchema.properties ?? {};
    const days = p?.daysOfWeek ?? [1, 2, 3, 4, 5, 6, 7];
    const platforms = p?.platforms ?? [];
    return page(p ? `Programme ${p.name}` : 'Nouveau programme', `
<p><a href="/admin/programs">&larr; Programmes</a></p>
<h1>${p ? escapeHtml(p.name) : `Nouveau programme — ${escapeHtml(o.videoType.label)}`}</h1>
<p class="muted">${escapeHtml(o.videoType.description)}</p>
${flashHtml(o.query ?? {})}${o.error ? `<div class="flash error">${escapeHtml(o.error)}</div>` : ''}
<form method="post" action="${p ? `/admin/programs/${escapeHtml(p.id)}` : '/admin/programs'}" class="stack">
  ${p ? '' : `<input type="hidden" name="videoType" value="${escapeHtml(o.videoType.id)}">`}
  <label>Nom<input name="name" required maxlength="200" value="${escapeHtml(p?.name ?? o.videoType.label)}"></label>
  <label class="inline"><input type="checkbox" name="enabled" value="true"${p?.enabled ? ' checked' : ''}> Actif (génère automatiquement les vidéos)</label>
  <label>Heures de publication<input name="slots" value="${escapeHtml((p?.slots ?? []).join(', '))}" placeholder="09:00, 16:00"><span class="hint">Heures locales (${escapeHtml(o.project.timezone)}), séparées par des virgules.</span></label>
  <fieldset><legend>Jours</legend>${DAYS.map((d, i) => `<label class="inline"><input type="checkbox" name="day_${i + 1}" value="true"${days.includes(i + 1) ? ' checked' : ''}> ${d}</label>`).join('')}</fieldset>
  <label>Générer combien de jours à l'avance<input type="number" name="leadDays" min="0" max="7" value="${p?.leadDays ?? 1}"><span class="hint">1 = la veille, pour laisser le temps de valider.</span></label>
  <label>Durée minimale (s)<input type="number" name="minDurationSeconds" min="5" max="3600" value="${p?.minDurationSeconds ?? o.videoType.defaultDuration.minSeconds}"></label>
  <label>Durée maximale (s)<input type="number" name="maxDurationSeconds" min="5" max="3600" value="${p?.maxDurationSeconds ?? o.videoType.defaultDuration.maxSeconds}"></label>
  <fieldset><legend>Réseaux sociaux</legend>${PLATFORMS.map(x => `<label class="inline"><input type="checkbox" name="platform_${x}" value="true"${platforms.includes(x) ? ' checked' : ''}> ${PLATFORM_LABELS[x]}</label>`).join('')}</fieldset>
  ${Object.keys(properties).length ? `<fieldset style="display:grid"><legend>${PARAM_LABEL_HELP}</legend>${Object.entries(properties).map(([name, schema]) => paramField(name, schema, params[name])).join('')}</fieldset>` : ''}
  <div class="actions"><button class="primary" type="submit">Enregistrer</button></div>
</form>`, { loggedIn: true, username: o.username });
}

/** Lit les champs « param_* » d'un formulaire selon le schéma du type de vidéo. */
export function readParams(body: Record<string, string | undefined>, videoType: VideoTypeInfo): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    for (const [name, schema] of Object.entries(videoType.paramsSchema.properties ?? {})) {
        const raw = body[`param_${name}`];
        if (schema.type === 'boolean') result[name] = raw === 'true';
        else if (schema.type === 'integer') { if (raw !== undefined && raw !== '') result[name] = Number(raw); }
        else if (schema.type === 'array') result[name] = (raw ?? '').split(/\r?\n|,/).map(v => v.trim()).filter(Boolean);
        else if (raw !== undefined) result[name] = raw.trim();
    }
    return result;
}

export function readProgramForm(body: Record<string, string | undefined>) {
    return {
        name: (body.name ?? '').trim(),
        enabled: body.enabled === 'true',
        slots: (body.slots ?? '').split(',').map(v => v.trim()).filter(Boolean),
        daysOfWeek: [1, 2, 3, 4, 5, 6, 7].filter(d => body[`day_${d}`] === 'true'),
        leadDays: Number(body.leadDays ?? 1),
        minDurationSeconds: Number(body.minDurationSeconds),
        maxDurationSeconds: Number(body.maxDurationSeconds),
        platforms: PLATFORMS.filter(x => body[`platform_${x}`] === 'true')
    };
}
