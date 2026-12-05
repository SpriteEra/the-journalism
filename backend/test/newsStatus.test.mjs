import test from 'node:test';
import assert from 'node:assert/strict';
import { decideStatus, canTransition, assertTransition, flagsFor, TRANSITIONS, NEWS_STATUS } from '../utils/newsStatus.js';

const pub = { publish: true, approve: true, schedule: true, isAdmin: false, isOwner: true };
const rep = { publish: false, approve: false, schedule: true, isAdmin: false, isOwner: true };
const apv = { publish: false, approve: true, schedule: false, isAdmin: false, isOwner: false };
const adm = { ...pub, isAdmin: true };
const future = { mode: 'FUTURE', publishAt: new Date(Date.now() + 3600e3) };
const past = { mode: 'BACKDATED', publishAt: new Date('2024-01-01') };

test('archived: only edit or publish', () => {
  for (const s of NEWS_STATUS) if (s !== 'ARCHIVED') assert.equal(canTransition('ARCHIVED', s), s === 'PUBLISHED');
  assert.throws(() => assertTransition('ARCHIVED', 'DRAFT'), /archived/i);
  assert.equal(decideStatus({ current: 'ARCHIVED', intent: 'save', can: pub }).to, 'ARCHIVED');
  assert.equal(decideStatus({ current: 'ARCHIVED', intent: 'publish', can: pub }).to, 'PUBLISHED');
  assert.equal(decideStatus({ current: 'ARCHIVED', intent: 'publish', can: pub }).action, 'RESTORED');
  assert.throws(() => decideStatus({ current: 'ARCHIVED', intent: 'draft', can: pub }), /archived/i);
  assert.throws(() => decideStatus({ current: 'ARCHIVED', intent: 'schedule', can: pub, when: future }), /archived/i);
  assert.throws(() => decideStatus({ current: 'ARCHIVED', intent: 'publish', can: rep }), /news.publish/);
});
test('published can only be archived, never draft or rescheduled', () => {
  assert.throws(() => decideStatus({ current: 'PUBLISHED', intent: 'draft', can: pub }), /archive/i);
  assert.throws(() => decideStatus({ current: 'PUBLISHED', intent: 'schedule', can: pub, when: future }), /already published/);
  assert.equal(decideStatus({ current: 'PUBLISHED', intent: 'save', can: pub }).to, 'PUBLISHED');
  assert.deepEqual(TRANSITIONS.PUBLISHED, ['ARCHIVED']);
});
test('reporter without publish goes through review, publisher does not', () => {
  assert.equal(decideStatus({ current: null, intent: 'publish', can: rep }).to, 'PENDING_REVIEW');
  assert.equal(decideStatus({ current: null, intent: 'publish', can: pub }).to, 'PUBLISHED');
  assert.equal(decideStatus({ current: null, intent: 'schedule', can: rep, when: future }).to, 'PENDING_REVIEW');
  const s = decideStatus({ current: null, intent: 'schedule', can: pub, when: future });
  assert.equal(s.to, 'SCHEDULED'); assert.equal(s.publishAt, future.publishAt);
});
test('past date is admin only', () => {
  assert.throws(() => decideStatus({ current: null, intent: 'schedule', can: pub, when: past }), /admin/i);
  assert.throws(() => decideStatus({ current: null, intent: 'schedule', can: rep, when: past }), /admin/i);
  const d = decideStatus({ current: null, intent: 'schedule', can: adm, when: past });
  assert.equal(d.to, 'PUBLISHED'); assert.equal(d.publishAt, past.publishAt); assert.equal(d.backdated, true);
});
test('edit after approval sends it back to review unless you can publish', () => {
  assert.equal(decideStatus({ current: 'SCHEDULED', intent: 'save', can: { ...rep } }).to, 'PENDING_REVIEW');
  assert.equal(decideStatus({ current: 'APPROVED', intent: 'save', can: { ...rep } }).to, 'PENDING_REVIEW');
  assert.equal(decideStatus({ current: 'SCHEDULED', intent: 'save', can: pub }).to, 'SCHEDULED');
});
test('a plain save never publishes a scheduled story; approver cannot approve own story', () => {
  assert.equal(decideStatus({ current: 'SCHEDULED', intent: 'save', can: pub }).to, 'SCHEDULED');
  assert.equal(decideStatus({ current: 'PENDING_REVIEW', intent: 'publish', can: apv }).to, 'PUBLISHED');
  assert.equal(decideStatus({ current: 'PENDING_REVIEW', intent: 'publish', can: { ...apv, isOwner: true } }).to, 'PENDING_REVIEW');
  assert.equal(decideStatus({ current: 'SCHEDULED', intent: 'draft', can: pub }).action, 'UNSCHEDULED');
});
test('legacy flags follow status', () => {
  assert.deepEqual(flagsFor('PUBLISHED'), { draft: false, isPublished: true, need_approval: false });
  assert.deepEqual(flagsFor('PENDING_REVIEW'), { draft: false, isPublished: false, need_approval: true });
  assert.deepEqual(flagsFor('REJECTED'), { draft: true, isPublished: false, need_approval: false });
  assert.deepEqual(flagsFor('ARCHIVED'), { draft: false, isPublished: false, need_approval: false });
  assert.deepEqual(flagsFor('SCHEDULED'), { draft: false, isPublished: false, need_approval: false });
});
