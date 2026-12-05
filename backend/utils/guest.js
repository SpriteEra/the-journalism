import crypto from 'crypto';

/**
 * A guest is a byline-only person (name, username, photo, about, designation). It exists so a story can show it,
 * but it can NOT use the system: no session, no refresh, no socket, no password reset, no login - until somebody who
 * holds `user.create` promotes it to a reporter. Promoting turns accountType into 'staff', so this one check covers every gate.
 */
export const isGuestAccount = (user) => user?.accountType === 'guest';

export const GUEST_BLOCK_MESSAGE = 'This account is a guest and cannot sign in.';

/** same wording as a wrong password, so a login attempt never reveals that a username belongs to a guest */
export const GUEST_LOGIN_MESSAGE = 'Invalid credentials';

/** the public author page URL only accepts [A-Za-z0-9_.-] */
export const USERNAME_RE = /^[A-Za-z0-9_.-]{3,30}$/;
/** placeholder address that can never receive mail: replaced when the guest is promoted */
export const guestPlaceholderEmail = (username) => `${String(username).toLowerCase()}@guest.invalid`;
export const isPlaceholderEmail = (email) => /@guest\.invalid$/i.test(String(email || ''));
/** nobody ever sees this: the guest has no password they could use */
export const randomPassword = () => crypto.randomBytes(32).toString('hex');
