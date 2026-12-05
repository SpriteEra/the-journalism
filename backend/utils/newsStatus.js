import ErrorHandler from './errorHandler.js';

/**
 * News lifecycle. `status` is the single source of truth.
 *
 *   DRAFT ──submit──▶ PENDING_REVIEW ──approve──▶ APPROVED ──┬─▶ SCHEDULED ──(time reached)──▶ PUBLISHED ──▶ ARCHIVED
 *     ▲                    │                                 └─▶ PUBLISHED                                       │
 *     │                 reject                                                                                     │
 *     └──────────────── REJECTED ◀─┘                                      ARCHIVED ──(edit only, publish)────────┘
 *
 * An ARCHIVED story can only be edited (news.edit_archived) and published again. It can never go back to
 * DRAFT / PENDING_REVIEW / SCHEDULED, so its URL (and Google's copy of it) never changes.
 */
export const NEWS_STATUS = Object.freeze(['DRAFT', 'PENDING_REVIEW', 'APPROVED', 'SCHEDULED', 'PUBLISHED', 'REJECTED', 'ARCHIVED']);

export const LOG_ACTIONS = Object.freeze([
    'CREATED', 'UPDATED', 'SUBMITTED_FOR_REVIEW', 'APPROVED', 'REJECTED',
    'SCHEDULED', 'SCHEDULE_UPDATED', 'UNSCHEDULED',
    'PUBLISHED', 'ARCHIVED', 'RESTORED',
]);

/** newest entries kept on the document (older ones are dropped). The full history of edits lives in UpdateStack. */
export const STATUS_LOG_LIMIT = 100;

export const TRANSITIONS = Object.freeze({
    DRAFT: ['PENDING_REVIEW', 'SCHEDULED', 'PUBLISHED'],
    PENDING_REVIEW: ['APPROVED', 'SCHEDULED', 'PUBLISHED', 'REJECTED', 'DRAFT'],     // DRAFT = the author withdraws it
    APPROVED: ['SCHEDULED', 'PUBLISHED', 'PENDING_REVIEW', 'DRAFT'],                  // PENDING_REVIEW = edited after approval
    SCHEDULED: ['PUBLISHED', 'DRAFT', 'PENDING_REVIEW', 'ARCHIVED'],                  // DRAFT = unschedule
    REJECTED: ['DRAFT', 'PENDING_REVIEW'],
    PUBLISHED: ['ARCHIVED'],
    ARCHIVED: ['PUBLISHED'],                                                          // the ONLY way out of the archive
});

export const canTransition = (from, to) => Boolean(TRANSITIONS[from]?.includes(to));

export const assertTransition = (from, to) => {
    if (from === to) return;
    if (!canTransition(from, to)) {
        const hint = from === 'ARCHIVED' ? ' An archived story can only be edited and published again.'
            : from === 'PUBLISHED' ? ' A published story can only be archived.' : '';
        throw new ErrorHandler(409, `A ${from} story cannot become ${to}.${hint}`);
    }
};

/** The old boolean flags, derived from `status`. Other controllers still read them, so they are kept in sync in ONE place. */
export const flagsFor = (status) => ({
    draft: status === 'DRAFT' || status === 'REJECTED',
    isPublished: status === 'PUBLISHED',
    need_approval: status === 'PENDING_REVIEW',
});

/** One entry of News.statusLog */
export const logEntry = ({ action, from = null, to = null, by = null, system = false, note = '', metadata = {} }) => ({
    action,
    fromStatus: from,
    toStatus: to,
    performedBy: system ? null : by,
    performedByType: system ? 'SYSTEM' : 'USER',
    performedAt: new Date(),
    note: String(note || '').slice(0, 500),
    metadata,
});

// ───────────────────────── who decides what ─────────────────────────

/**
 * Every create / update request says what the person wants. The result of that wish depends on the story's current status and on what the
 * caller may do. Pure function (no database): the one place that answers "which status does this save end in?".
 *
 * intent:  'draft'    keep it private
 *          'publish'  make it live (or send it for review when the caller cannot publish)
 *          'schedule' make it live at `when.publishAt`
 *          'save'     only edit, keep the current status (a story that is already approved / scheduled goes back to review
 *                     if the editor cannot publish, because the approved text just changed)
 *
 * can:     { publish, approve, schedule, isOwner, isAdmin }
 * when:    result of resolvePublishAt() { mode: 'NOW' | 'FUTURE' | 'BACKDATED', publishAt } | null
 *
 * @returns {{ to: string, action: string, publishAt?: Date, backdated?: boolean, note?: string }}
 */
export const decideStatus = ({ current, intent, can, when }) => {
    const cur = current || null;
    const mayGoLive = Boolean(can.publish || (cur === 'PENDING_REVIEW' && can.approve && !can.isOwner));

    // ── archived: edit only, or publish ──
    if (cur === 'ARCHIVED') {
        if (intent === 'publish') {
            if (!can.publish) throw new ErrorHandler(403, 'Missing permission: news.publish');
            return { to: 'PUBLISHED', action: 'RESTORED', note: 'Published again from the archive' };
        }
        if (intent === 'save') return { to: 'ARCHIVED', action: 'UPDATED' };
        throw new ErrorHandler(409, 'An archived story can only be edited and published again');
    }

    // ── published: edit, or archive (separate action) ──
    if (cur === 'PUBLISHED') {
        if (intent === 'save' || intent === 'publish') return { to: 'PUBLISHED', action: 'UPDATED' };
        if (intent === 'draft') throw new ErrorHandler(409, 'A published story cannot go back to draft. Archive it instead');
        throw new ErrorHandler(409, 'This story is already published');
    }

    if (intent === 'draft') {
        return { to: 'DRAFT', action: cur ? (cur === 'SCHEDULED' ? 'UNSCHEDULED' : 'UPDATED') : 'CREATED' };
    }

    if (intent === 'save') {
        if (cur === 'APPROVED' || cur === 'SCHEDULED') {
            // edited after approval: whoever can publish keeps it as it is, everybody else sends it back to review
            if (can.publish || can.approve) return { to: cur, action: cur === 'SCHEDULED' ? 'SCHEDULE_UPDATED' : 'UPDATED' };
            return { to: 'PENDING_REVIEW', action: 'SUBMITTED_FOR_REVIEW', note: 'Edited after approval, needs review again' };
        }
        return { to: cur || 'DRAFT', action: cur ? 'UPDATED' : 'CREATED' };
    }

    if (intent === 'schedule') {
        if (!when) throw new ErrorHandler(400, 'You must provide post time and date for the news');
        if (when.mode === 'BACKDATED') {
            if (!can.isAdmin) throw new ErrorHandler(403, 'Only an admin can use a date in the past');
            return { to: 'PUBLISHED', action: 'PUBLISHED', publishAt: when.publishAt, backdated: true, note: 'Published with a past date by an admin' };
        }
        if (when.mode === 'NOW') return decideStatus({ current, intent: 'publish', can, when: null });
        // FUTURE
        if (mayGoLive) {
            return { to: 'SCHEDULED', action: cur === 'SCHEDULED' ? 'SCHEDULE_UPDATED' : 'SCHEDULED', publishAt: when.publishAt };
        }
        return { to: 'PENDING_REVIEW', action: 'SUBMITTED_FOR_REVIEW', publishAt: when.publishAt, note: 'Scheduled, waiting for approval' };
    }

    // intent === 'publish'
    if (mayGoLive) {
        const approving = cur === 'PENDING_REVIEW' || cur === 'APPROVED';
        return { to: 'PUBLISHED', action: 'PUBLISHED', publishAt: new Date(), note: approving ? 'Approved and published' : '' };
    }
    if (cur === 'PENDING_REVIEW') return { to: 'PENDING_REVIEW', action: 'UPDATED' };
    return { to: 'PENDING_REVIEW', action: 'SUBMITTED_FOR_REVIEW' };
};
