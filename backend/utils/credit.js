import mongoose from 'mongoose';
import User from '../model/user.model.js';
import ErrorHandler from './errorHandler.js';
import { P } from '../config/permissions.js';

/**
 * "Give credit": an optional byline on a news / live news.
 *   author = who really wrote (and owns) the story  -> permissions, approval, analytics, counts. NEVER changes here.
 *   credit = who the website shows as the author     -> optional; empty = the website shows `author`.
 */

/** public fields of a person that can be shown as a byline / in the credit picker (never email, phone, role ...) */
export const CREDIT_PUBLIC_FIELDS = 'username fullName profile designation about accountType';

/** populate() option used by admin lists / singles and the public API */
export const CREDIT_POPULATE = { path: 'credit', select: 'username fullName profile designation about accountType', match: { isDeleted: { $ne: true } } };

/** a person who may be credited: not deleted and not blocked (guests included) */
export const creditableQuery = () => ({
    isDeleted: { $ne: true },
    is_blocked: { $ne: true },
});

const isEmpty = (v) => v === null || v === '' || v === 'null' || v === 'undefined';

/**
 * Reads the `credit` field of a create / update request.
 *   not sent                -> undefined  (leave as it is)
 *   '' / null               -> null       (clear)
 *   a user id               -> ObjectId   (validated)
 * Returns undefined when nothing would change, so a form that always posts `credit` does not need the permission.
 *
 * @param req        fastify request (needs req.user and req.can)
 * @param raw        body.credit
 * @param opts.authorId the story's real author (crediting the author is the same as "no credit")
 * @param opts.current  the credit already stored on the story (update only)
 */
export const resolveCredit = async (req, raw, { authorId, current } = {}) => {
    if (raw === undefined) return undefined;
    const currentId = current ? String(current._id || current) : '';

    let next = null;
    if (!isEmpty(raw)) {
        const id = String(raw);
        if (!mongoose.Types.ObjectId.isValid(id)) throw new ErrorHandler(400, 'Credit: invalid reporter id');
        if (id === String(req.user._id)) throw new ErrorHandler(400, 'You cannot give credit to yourself');
        next = id === String(authorId || '') ? null : id;      // crediting the real author = no credit
    }
    if ((next || '') === currentId) return undefined;         // nothing changes

    if (!req.can(P.CREDIT_GIVE)) throw new ErrorHandler(403, `Missing permission: ${P.CREDIT_GIVE}`);
    if (next === null) return null;

    const person = await User.exists({ _id: next, ...creditableQuery() });
    if (!person) throw new ErrorHandler(400, 'Credit: this person is not available (deleted or blocked)');
    return new mongoose.Types.ObjectId(next);
};

/** story document -> the person the website should show: credit first, then the real author */
export const displayAuthor = (doc) => (doc?.credit && typeof doc.credit === 'object' && doc.credit._id ? doc.credit : doc?.author);

/** public populate for the byline: only deleted people are skipped, so the website falls back to the real author */
export const creditPopulate = (select = 'fullName username') => ({ path: 'credit', select, match: { isDeleted: { $ne: true } } });

/** lean story -> same story, but `author` is the person to show (credit first) and `credit` is gone. Use on public responses. */
export const withCredit = (doc) => {
    if (!doc || typeof doc !== 'object') return doc;
    const { credit, ...rest } = doc;
    if (credit && typeof credit === 'object' && credit._id !== undefined) return { ...rest, author: credit, credited: true };   // `credited` lets the website / SEO know the byline is not the story's owner
    return rest;
};

/** stories whose website byline is this person: credited to them, or written by them with no credit given */
export const bylineOf = (userId) => ({ $or: [{ credit: userId }, { author: userId, credit: null }] });
