/** `credit` of a story can be an id, a populated person ({ _id, fullName, ... }) or empty. */
export const creditId = (c) => (c && typeof c === "object" ? String(c._id || "") : c ? String(c) : "");

/** one shape for the picker / badges, whether it came from the credit search (isGuest) or from a populated story (accountType) */
export const asPerson = (p) => (p && typeof p === "object" && p._id
  ? { _id: String(p._id), username: p.username || "", fullName: p.fullName || p.username || "", profile: p.profile || "", designation: p.designation || "", isGuest: p.isGuest ?? p.accountType === "guest" }
  : null);

export const USERNAME_RE = /^[A-Za-z0-9_.-]{3,30}$/;
export const ABOUT_MIN = 20;
export const ABOUT_MAX = 800;

export const makePassword = () => {
  const c = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789@#$%";
  const a = new Uint32Array(12); crypto.getRandomValues(a);
  return [...a].map((n) => c[n % c.length]).join("");
};
