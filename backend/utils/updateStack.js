import UpdateStack from "../model/updatedstack.model.js";

/**
 * userId = a real person -> stores who did it
 * userId = null/undefined -> done by the system (scheduler, cron, automation): no user fields at all
 */
export const stackPush = (stackId, userId, description) => {
    if (!stackId) return;
    const entry = { updatedAt: new Date(), description };
    if (userId) {
        entry.updatedBy = userId;
        entry.updatedByModel = 'User';
    }
    return UpdateStack.updateOne({ _id: stackId }, { $push: { updates: entry } }).catch(() => { });
};