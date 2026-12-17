import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeWeekSlots, isoDayOfWeek, isValidSlotTime, mondayOf, weekStartFor, weeklyBatchDueAt, zonedDateString, zonedTimeToUtc } from '../src/schedule.js';

const TZ = 'Europe/Brussels';
const everyDay = [1, 2, 3, 4, 5, 6, 7];

test('converts a winter (CET, UTC+1) local time to the correct UTC instant', () => {
    assert.equal(zonedTimeToUtc(2026, 1, 15, 9, 0, TZ).toISOString(), '2026-01-15T08:00:00.000Z');
});

test('converts a summer (CEST, UTC+2) local time to the correct UTC instant', () => {
    assert.equal(zonedTimeToUtc(2026, 7, 15, 9, 0, TZ).toISOString(), '2026-07-15T07:00:00.000Z');
});

test('a slot scheduled right at the spring-forward transition still resolves to a sensible UTC instant', () => {
    // Europe/Brussels: clocks jump 02:00 -> 03:00 on the last Sunday of March.
    const before = zonedTimeToUtc(2026, 3, 28, 1, 0, TZ);
    const after = zonedTimeToUtc(2026, 3, 29, 9, 0, TZ);
    assert.ok(after.getTime() > before.getTime());
    assert.equal(zonedDateString(after, TZ), '2026-03-29');
});

test('isoDayOfWeek suit la norme ISO (lundi = 1, dimanche = 7)', () => {
    assert.equal(isoDayOfWeek('2026-11-16'), 1);
    assert.equal(isoDayOfWeek('2026-11-22'), 7);
});

test('isValidSlotTime n\'accepte que HH:mm', () => {
    assert.ok(isValidSlotTime('09:00'));
    assert.ok(isValidSlotTime('23:59'));
    assert.ok(!isValidSlotTime('9:00'));
    assert.ok(!isValidSlotTime('25:00'));
});

test('mondayOf et weekStartFor donnent le lundi de la semaine, dans le fuseau du projet', () => {
    assert.equal(mondayOf('2026-12-17'), '2026-12-14');
    assert.equal(mondayOf('2026-12-14'), '2026-12-14');
    assert.equal(mondayOf('2026-12-20'), '2026-12-14');
    // Dimanche 20/12 à 23:30 à Bruxelles = 22:30 UTC : encore la semaine du 14.
    const sundayNight = zonedTimeToUtc(2026, 12, 20, 23, 30, TZ);
    assert.equal(weekStartFor(sundayNight, TZ, 'current'), '2026-12-14');
    assert.equal(weekStartFor(sundayNight, TZ, 'next'), '2026-12-21');
    // Lundi 21/12 à 00:30 à Bruxelles = dimanche 23:30 UTC : déjà la semaine du 21.
    assert.equal(weekStartFor(zonedTimeToUtc(2026, 12, 21, 0, 30, TZ), TZ, 'current'), '2026-12-21');
});

test('computeWeekSlots liste chaque créneau de la semaine dans l\'ordre, avec l\'heure de publication en UTC', () => {
    const slots = computeWeekSlots('2026-12-21', { slots: ['21:00', '09:00'], daysOfWeek: everyDay }, TZ);
    assert.equal(slots.length, 14);
    assert.deepEqual(slots.slice(0, 3).map(s => `${s.scheduledDate} ${s.slotTime}`), ['2026-12-21 09:00', '2026-12-21 21:00', '2026-12-22 09:00']);
    assert.equal(slots[0].scheduledAt.toISOString(), '2026-12-21T08:00:00.000Z');
    assert.equal(slots.at(-1)!.scheduledDate, '2026-12-27');
});

test('computeWeekSlots respecte les jours actifs (récap du dimanche) et ignore les heures invalides', () => {
    assert.deepEqual(computeWeekSlots('2026-12-21', { slots: ['18:00'], daysOfWeek: [7] }, TZ).map(s => `${s.scheduledDate} ${s.slotTime}`), ['2026-12-27 18:00']);
    assert.equal(computeWeekSlots('2026-12-21', { slots: ['9h'], daysOfWeek: everyDay }, TZ).length, 0);
});

test('computeWeekSlots suit le changement d\'heure à l\'intérieur de la semaine', () => {
    // Semaine du 23/03/2026 : passage à l'heure d'été le dimanche 29.
    const slots = computeWeekSlots('2026-03-23', { slots: ['09:00'], daysOfWeek: [1, 7] }, TZ);
    assert.deepEqual(slots.map(s => s.scheduledAt.toISOString()), ['2026-03-23T08:00:00.000Z', '2026-03-29T07:00:00.000Z']);
});

test('weeklyBatchDueAt : par défaut le samedi à 10:00 qui précède la semaine concernée', () => {
    assert.equal(weeklyBatchDueAt('2026-12-21', { weeklyBatchDay: 6, weeklyBatchTime: '10:00' }, TZ).toISOString(), '2026-12-19T09:00:00.000Z');
    assert.equal(weeklyBatchDueAt('2026-12-21', { weeklyBatchDay: 1, weeklyBatchTime: '07:30' }, TZ).toISOString(), '2026-12-14T06:30:00.000Z');
    assert.equal(weeklyBatchDueAt('2026-12-21', { weeklyBatchDay: 7, weeklyBatchTime: '22:00' }, TZ).toISOString(), '2026-12-20T21:00:00.000Z');
});
