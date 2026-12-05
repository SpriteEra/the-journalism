import User from '../model/user.model.js';
import UpdateStack from '../model/updatedstack.model.js';
import tryCatch from '../utils/asyncFunction.js';
import ErrorHandler from '../utils/errorHandler.js';
import { GUEST_ROLE } from '../config/permissions.js';
import { dropProfilePhoto, parseAuthorFields, storeProfilePhoto } from '../utils/authorProfile.js';
import { CREDIT_PUBLIC_FIELDS, creditableQuery } from '../utils/credit.js';
import { guestPlaceholderEmail, randomPassword, USERNAME_RE } from '../utils/guest.js';
import mongoose from 'mongoose';

const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const card = (u) => ({
    _id: u._id, username: u.username, fullName: u.fullName || u.username, profile: u.profile || '', designation: u.designation || '',
    isGuest: u.accountType === 'guest',
});

/**
 * GET /admin/credit/reporters?search=&limit=20&exclude=<userId>
 * People that can be given credit. The caller is never listed. Only public fields come back (no email / phone / role).
 * Guests are listed too (so the same guest is not created twice).
 */
export const searchCreditReporters = tryCatch(async (req, res) => {
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 20, 1), 50);
    const search = String(req.query.search || '').trim().slice(0, 60);
    const exclude = [req.user._id];
    if (req.query.exclude && mongoose.Types.ObjectId.isValid(req.query.exclude)) exclude.push(req.query.exclude);   // e.g. the story's author

    const q = { ...creditableQuery(), _id: { $nin: exclude } };
    if (search) { const rx = new RegExp(escapeRegex(search), 'i'); q.$or = [{ fullName: rx }, { username: rx }]; }

    const rows = await User.find(q).sort({ fullName: 1, username: 1 }).limit(limit).select(CREDIT_PUBLIC_FIELDS).lean();
    res.status(200).json({ success: true, reporters: rows.map(card) });
});

/**
 * POST /admin/credit/guest-reporter   multipart: fullName*, username*, about?, designation?, profile? (photo)
 * needs ONLY `guest.create` (it does not need, and does not give, `credit.give`).
 * Creates a guest: it can be credited by people who hold `credit.give`, but it can never sign in. Only fields above are read;
 * anything else in the body (email, password, role, location, social ...) is ignored. Promote it with PATCH /admin/guests/:id/promote.
 */
export const createGuestReporter = tryCatch(async (req, res) => {
    const b = req.body || {};
    const username = String(b.username ?? '').trim();
    if (!USERNAME_RE.test(username)) throw new ErrorHandler(400, 'Username must be 3-30 characters: letters, numbers, dot, dash or underscore');
    if (await User.exists({ username: new RegExp(`^${escapeRegex(username)}$`, 'i') })) throw new ErrorHandler(400, 'This username is already taken');

    // only these three text fields are read; about / designation are optional for a guest
    const picked = { fullName: b.fullName };
    if (String(b.about ?? '').trim()) picked.about = b.about;
    if (b.designation !== undefined) picked.designation = b.designation;
    const fields = parseAuthorFields(picked, { require: false });
    if (!fields.fullName) throw new ErrorHandler(400, 'Full name is required (at least 2 characters)');

    const profile = req.files?.profile ? await storeProfilePhoto(req.files.profile) : '';
    const user = new User({
        username, email: guestPlaceholderEmail(username), password: randomPassword(),
        role: GUEST_ROLE, accountType: 'guest', guest: { createdBy: req.user._id },
        ...fields, profile: profile || '',
    });
    const stack = new UpdateStack({
        relatedId: user._id, type: 'User',
        updates: [{ updatedBy: req.user._id, updatedByModel: 'User', description: 'Guest created (cannot sign in until promoted to reporter)' }],
    });
    user.update_stack = stack._id;
    try { await user.save(); }
    catch (e) {
        if (profile) await dropProfilePhoto(profile);
        if (e?.code === 11000) throw new ErrorHandler(400, 'This username is already taken');
        throw e;
    }
    await stack.save();

    res.status(201).json({ success: true, message: 'Guest created. They cannot sign in; somebody who can create reporters can promote them later.', reporter: card(user) });
});
