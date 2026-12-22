// utils/slugQuery.js (separate file, so newsRoute.js can use it without a circular import)
export const slugFilter = (slug) => ({ $or: [{ slug }, { slugHistory: slug }] });