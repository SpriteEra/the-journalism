/**
 * Single source of truth for every permission in the system.
 *
 * Rules
 *  - A permission key is `<module>.<action>[.<scope>]`, lowercase, e.g. `news.update.own`.
 *  - `*` = everything (only the built-in `admin` role has it).
 *  - `news.*` style wildcards are allowed inside a role, but NEVER inside a user override.
 *  - Roles can only contain keys that exist in this file (validated on create / update).
 *  - "own" = the record was authored by the caller, "any" = someone else's record too.
 *
 * Three kinds of content permission (same idea for every content type):
 *  - create / manage.own / update.own  -> work on MY items
 *  - manage.any / update.any           -> edit OTHER people's items
 *  - publish                           -> MY items skip review
 *  - approve                           -> VERIFY other people's items (approve / reject)
 */

export const PERMISSIONS = {
    // ── news ────────────────────────────────────────────────────────────────
    NEWS_CREATE: 'news.create',
    NEWS_VIEW_OWN: 'news.view.own',
    NEWS_VIEW_ALL: 'news.view.all',
    NEWS_UPDATE_OWN: 'news.update.own',
    NEWS_UPDATE_ANY: 'news.update.any',
    NEWS_DELETE_OWN: 'news.delete.own',   // reporters: own DRAFTS only unless they also have news.publish
    NEWS_DELETE_ANY: 'news.delete.any',
    NEWS_PUBLISH: 'news.publish',         // publish without waiting for approval
    NEWS_APPROVE: 'news.approve',         // approve other people's pending news
    NEWS_SCHEDULE: 'news.schedule',
    NEWS_EDIT_ARCHIVED: 'news.edit_archived',   // edit a story that sits in the archive (archived news is edit-only; publishing it again needs news.publish)
    NEWS_FEATURE: 'news.feature',         // pick the one FEATURED story shown at the very top of the site (admin by default)
    NEWS_EDIT_SLUG: 'news.edit_slug',

    // ── live news ───────────────────────────────────────────────────────────
    LIVE_CREATE: 'live.create',
    LIVE_MANAGE_OWN: 'live.manage.own',
    LIVE_MANAGE_ANY: 'live.manage.any',
    LIVE_PUBLISH: 'live.publish',
    LIVE_APPROVE: 'live.approve',
    LIVE_EDIT_SLUG: 'live.edit_slug',

    // ── shorts & videos ─────────────────────────────────────────────────────
    VIDEO_CREATE: 'video.create',
    VIDEO_MANAGE_OWN: 'video.manage.own',
    VIDEO_MANAGE_ANY: 'video.manage.any',
    VIDEO_PUBLISH: 'video.publish',
    VIDEO_APPROVE: 'video.approve',
    VIDEO_SHORTS_MANAGE: 'video.shorts.manage',
    VIDEO_SYNC: 'video.sync',

    // ── YouTube news ────────────────────────────────────────────────────────
    YT_CREATE: 'yt.create',
    YT_MANAGE_OWN: 'yt.manage.own',
    YT_MANAGE_ANY: 'yt.manage.any',     // was 'yt.manage'
    YT_PUBLISH: 'yt.publish',
    YT_APPROVE: 'yt.approve',

    // ── media library (shared images for Live + News) ───────────────────────
    MEDIA_VIEW: 'media.view',             // open the library / pick an image in the Live and News forms
    MEDIA_UPLOAD: 'media.upload',
    MEDIA_MANAGE_OWN: 'media.manage.own', // edit / replace / delete images I uploaded
    MEDIA_MANAGE_ANY: 'media.manage.any', // ... anybody's images
    MEDIA_DEFAULT: 'media.default',       // choose / remove the default image (admin by default)

    // ── gallery (disabled for now) ──────────────────────────────────────────
    // GALLERY_CREATE: 'gallery.create',
    // GALLERY_MANAGE_OWN: 'gallery.manage.own',
    // GALLERY_MANAGE_ANY: 'gallery.manage.any',
    // GALLERY_PUBLISH: 'gallery.publish',
    // GALLERY_APPROVE: 'gallery.approve',

    // ── events (disabled for now) ───────────────────────────────────────────
    // EVENT_CREATE: 'event.create',
    // EVENT_MANAGE_OWN: 'event.manage.own',
    // EVENT_MANAGE_ANY: 'event.manage.any',
    // EVENT_PUBLISH: 'event.publish',
    // EVENT_APPROVE: 'event.approve',
    // EVENT_CATEGORY_MANAGE: 'event.category.manage',

    // ── taxonomy ────────────────────────────────────────────────────────────
    TAXONOMY_VIEW: 'taxonomy.view',       // read category / state / district lists (needed by the news form)
    CATEGORY_CREATE: 'category.create',
    CATEGORY_UPDATE: 'category.update',
    CATEGORY_DELETE: 'category.delete',
    STATE_CREATE: 'state.create',
    STATE_UPDATE: 'state.update',
    STATE_DELETE: 'state.delete',
    // DISTRICT_CREATE: 'district.create',
    // DISTRICT_UPDATE: 'district.update',
    // DISTRICT_DELETE: 'district.delete',

    TOPIC_VIEW: 'tag.view',               // open the tag management list / details (admin screen)
    TOPIC_CREATE: 'tag.create',
    TOPIC_UPDATE: 'tag.update',
    TOPIC_DELETE: 'tag.delete',
    TOPIC_MERGE: 'tag.merge',

    // ── site tools ──────────────────────────────────────────────────────────
    HOME_SECTION_MANAGE: 'homeSection.manage',
    // BREAKING_MANAGE: 'breaking.manage',
    ADS_MANAGE: 'ads.manage',
    // PANCHANG_MANAGE: 'panchang.manage',
    TOOLS_AI: 'tools.ai',

    // ── trash ───────────────────────────────────────────────────────────────
    TRASH_VIEW_OWN: 'trash.view.own',
    TRASH_VIEW_ALL: 'trash.view.all',
    TRASH_RESTORE: 'trash.restore',

    // ── analytics / reporting ───────────────────────────────────────────────
    ANALYTICS_VIEW: 'analytics.view',                 // dedicated admin analytics dashboard
    ANALYTICS_REFRESH: 'analytics.refresh',           // force-refresh cached analytics
    REPORTER_PERFORMANCE_OWN: 'reporter.performance.own',
    REPORTER_PERFORMANCE_ALL: 'reporter.performance.all',

    // ── activity logs (kept 10 days, then deleted automatically) ──
    LOGS_VIEW: 'logs.view',                           // admin-panel log: who did what inside this dashboard
    LOGS_USER_VIEW: 'logs.user.view',                 // user-panel log: actions from the public website / app

    // ── people ──────────────────────────────────────────────────────────────
    USER_VIEW: 'user.view',
    USER_CREATE: 'user.create',
    USER_UPDATE: 'user.update',
    USER_DELETE: 'user.delete',
    USER_BLOCK: 'user.block',
    USER_TRUST: 'user.trust',
    USER_PASSWORD_RESET: 'user.password.reset',
    USER_ASSIGN_ROLE: 'user.assign.role',
    USER_PERMISSIONS: 'user.permissions',             // per-user grant / deny overrides

    // ── credit & guest reporters ────────────────────────────────────────────
    CREDIT_GIVE: 'credit.give',           // ONLY: give the byline of a news / live news to a reporter or guest (does not allow creating guests)
    GUEST_CREATE: 'guest.create',         // ONLY: create a guest (fullName, username, profile, about, designation). A guest can never sign in.
    // Promoting a guest to reporter needs `user.create` (the same permission that creates reporters).

    // ── roles ───────────────────────────────────────────────────────────────
    ROLE_VIEW: 'role.view',
    ROLE_CREATE: 'role.create',
    ROLE_UPDATE: 'role.update',
    ROLE_DELETE: 'role.delete',
};

export const P = PERMISSIONS;

/** Human readable catalogue (grouped), served by GET /admin/permissions so the UI can render checkboxes. */
export const PERMISSION_CATALOG = [
    {
        group: 'News',
        items: [
            [P.NEWS_CREATE, 'Create news (drafts, or submit for approval)'],
            [P.NEWS_VIEW_OWN, 'See own news in the dashboard'],
            [P.NEWS_VIEW_ALL, 'See every reporter\'s news + the review queue'],
            [P.NEWS_UPDATE_OWN, 'Edit own news'],
            [P.NEWS_UPDATE_ANY, 'Edit anybody\'s news'],
            [P.NEWS_DELETE_OWN, 'Delete own news (drafts only, unless they can publish)'],
            [P.NEWS_DELETE_ANY, 'Delete anybody\'s news'],
            [P.NEWS_PUBLISH, 'Publish own news directly, without approval'],
            [P.NEWS_SCHEDULE, 'Schedule news for later'],
            [P.NEWS_EDIT_ARCHIVED, 'Edit archived news (archived news can only be edited and published again)'],
            [P.NEWS_FEATURE, 'Choose the featured story at the top of the site'],
            [P.NEWS_EDIT_SLUG, 'Change the link of a published story (old link redirects)'],
        ]
    },
    {
        group: 'Live news',
        items: [
            [P.LIVE_CREATE, 'Create live news'],
            [P.LIVE_MANAGE_OWN, 'Edit and manage own live news'],
            [P.LIVE_MANAGE_ANY, 'Edit and manage anybody\'s live news'],
            [P.LIVE_PUBLISH, 'Go live directly, without approval'],
            [P.LIVE_EDIT_SLUG, 'Change the link of a published live news (old link redirects)'],
        ]
    },
    {
        group: 'Shorts & videos',
        items: [
            [P.VIDEO_CREATE, 'Upload shorts / videos'],
            [P.VIDEO_MANAGE_OWN, 'Edit and manage own shorts / videos'],
            [P.VIDEO_MANAGE_ANY, 'Edit and manage anybody\'s shorts / videos'],
            [P.VIDEO_PUBLISH, 'Publish shorts / videos directly, without approval'],
            [P.VIDEO_SHORTS_MANAGE, 'Manage auto-imported YouTube shorts'],
            [P.VIDEO_SYNC, 'Run / view YouTube sync'],
        ]
    },
    {
        group: 'YouTube news',
        items: [
            [P.YT_CREATE, 'Add YouTube video news'],
            [P.YT_MANAGE_OWN, 'Edit and manage own YouTube news'],
            [P.YT_MANAGE_ANY, 'Edit and manage anybody\'s YouTube news'],
            [P.YT_PUBLISH, 'Publish YouTube news directly, without approval'],
        ]
    },
    {
        group: 'Media library',
        items: [
            [P.MEDIA_VIEW, 'View the media library and pick images'],
            [P.MEDIA_UPLOAD, 'Upload images'],
            [P.MEDIA_MANAGE_OWN, 'Edit, replace and delete own images'],
            [P.MEDIA_MANAGE_ANY, 'Edit, replace and delete anybody\'s images'],
            [P.MEDIA_DEFAULT, 'Choose the default image used by News and Live'],
        ]
    },
    // {
    //     group: 'Gallery',
    //     items: [
    //         [P.GALLERY_CREATE, 'Create gallery news'],
    //         [P.GALLERY_MANAGE_OWN, 'Manage own gallery news'],
    //         [P.GALLERY_MANAGE_ANY, 'Manage anybody\'s gallery news'],
    //         [P.GALLERY_PUBLISH, 'Publish gallery news directly, without approval'],
    //     ]
    // },
    // {
    //     group: 'Events',
    //     items: [
    //         [P.EVENT_CREATE, 'Create event news'],
    //         [P.EVENT_MANAGE_OWN, 'Manage own event news'],
    //         [P.EVENT_MANAGE_ANY, 'Manage anybody\'s event news'],
    //         [P.EVENT_PUBLISH, 'Publish event news directly, without approval'],
    //         [P.EVENT_CATEGORY_MANAGE, 'Manage event categories'],
    //     ]
    // },
    {
        group: 'Approvals (verify other people\'s work)',
        items: [
            [P.NEWS_APPROVE, 'Approve or reject news'],
            [P.LIVE_APPROVE, 'Approve or reject live news'],
            [P.VIDEO_APPROVE, 'Approve or reject shorts / videos'],
            [P.YT_APPROVE, 'Approve or reject YouTube news'],
            // [P.GALLERY_APPROVE, 'Approve or reject gallery news'],
            // [P.EVENT_APPROVE, 'Approve or reject event news'],
        ]
    },
    {
        group: 'Categories, states & districts',
        items: [
            [P.TAXONOMY_VIEW, 'View the category / state / district lists'],
            [P.CATEGORY_CREATE, 'Create categories & sub-categories'],
            [P.CATEGORY_UPDATE, 'Edit categories'],
            [P.CATEGORY_DELETE, 'Delete categories'],
            [P.STATE_CREATE, 'Create states'],
            [P.STATE_UPDATE, 'Edit states'],
            [P.STATE_DELETE, 'Delete states'],
            // [P.DISTRICT_CREATE, 'Create districts'], [P.DISTRICT_UPDATE, 'Edit districts'], [P.DISTRICT_DELETE, 'Delete districts'],
        ]
    },
    {
        group: 'Topics',
        items: [
            [P.TOPIC_VIEW, 'View the topics management list'],
            [P.TOPIC_CREATE, 'Create topics (also from the news form)'],
            [P.TOPIC_UPDATE, 'Edit topics'],
            [P.TOPIC_DELETE, 'Delete topics'],
            [P.TOPIC_MERGE, 'Merge duplicate topics'],
        ]
    },
    {
        group: 'Site tools & trash',
        items: [
            [P.HOME_SECTION_MANAGE, 'Manage home page sections'],
            [P.ADS_MANAGE, 'Manage advertisements'],
            // [P.BREAKING_MANAGE, 'Manage breaking news'],
            // [P.PANCHANG_MANAGE, 'Manage panchang'],
            [P.TOOLS_AI, 'Use AI tag / trend tools'],
            [P.TRASH_VIEW_OWN, 'See own trash'],
            [P.TRASH_VIEW_ALL, 'See everybody\'s trash'],
            [P.TRASH_RESTORE, 'Restore trashed items'],
        ]
    },
    {
        group: 'Analytics',
        items: [
            [P.ANALYTICS_VIEW, 'Open the admin analytics dashboard'],
            [P.ANALYTICS_REFRESH, 'Force-refresh cached analytics'],
            [P.REPORTER_PERFORMANCE_OWN, 'See own performance report'],
            [P.REPORTER_PERFORMANCE_ALL, 'See every reporter\'s performance + leaderboard'],
        ]
    },
    {
        group: 'Activity logs',
        items: [
            [P.LOGS_VIEW, 'See the admin-panel activity log (last 10 days)'],
            [P.LOGS_USER_VIEW, 'See the user-panel activity log (last 10 days)'],
        ]
    },
    {
        group: 'Users & roles',
        items: [
            [P.USER_VIEW, 'List users'],
            [P.USER_CREATE, 'Create users'],
            [P.USER_UPDATE, 'Edit users'],
            [P.USER_DELETE, 'Delete users'],
            [P.USER_BLOCK, 'Block / unblock users'],
            [P.USER_TRUST, 'Change auto-publish (trusted) switch'],
            [P.USER_PASSWORD_RESET, 'Reset other users\' passwords'],
            [P.USER_ASSIGN_ROLE, 'Assign roles to users'],
            [P.USER_PERMISSIONS, 'Grant / deny single permissions per user'],
            [P.CREDIT_GIVE, 'Give credit (byline) of a news / live news to a reporter or guest (only this)'],
            [P.GUEST_CREATE, 'Create guests: name, username, photo, about, designation (only this; guests cannot sign in)'],
            [P.ROLE_VIEW, 'View roles'],
            [P.ROLE_CREATE, 'Create roles'],
            [P.ROLE_UPDATE, 'Edit roles'],
            [P.ROLE_DELETE, 'Delete roles'],
        ]
    },
].map((g) => ({ group: g.group, items: g.items.map(([key, label]) => ({ key, label })) }));

export const ALL_PERMISSION_KEYS = Object.freeze(Object.values(PERMISSIONS));
export const WILDCARD = '*';

/** What a "trusted" user (legacy switch) additionally gets: publish only, never approve. */
export const TRUSTED_PERMISSIONS = Object.freeze([P.NEWS_PUBLISH, P.NEWS_SCHEDULE, P.LIVE_PUBLISH, P.VIDEO_PUBLISH, P.YT_PUBLISH /*, P.GALLERY_PUBLISH, P.EVENT_PUBLISH */]);

/** Built-in roles. `admin` can never lose `*`; `reporter` matches what reporters could do before roles existed. */
export const SYSTEM_ROLES = Object.freeze({
    admin: {
        displayName: 'Admin',
        description: 'Full access to everything. Cannot be edited or deleted.',
        permissions: [WILDCARD],
    },
    reporter: {
        displayName: 'Reporter',
        description: 'Writes news. Needs approval unless trusted. Default role for new users.',
        permissions: [
            P.NEWS_CREATE, P.NEWS_VIEW_OWN, P.NEWS_UPDATE_OWN, P.NEWS_DELETE_OWN,
            P.TAXONOMY_VIEW, P.TOPIC_CREATE,
            P.LIVE_CREATE, P.LIVE_MANAGE_OWN, P.VIDEO_CREATE, P.VIDEO_MANAGE_OWN,
            // P.GALLERY_CREATE, P.GALLERY_MANAGE_OWN, P.EVENT_CREATE, P.EVENT_MANAGE_OWN,
            P.TOOLS_AI, P.TRASH_VIEW_OWN, P.REPORTER_PERFORMANCE_OWN,
            P.YT_CREATE, P.YT_MANAGE_OWN,
            P.MEDIA_VIEW, P.MEDIA_UPLOAD, P.MEDIA_MANAGE_OWN,
            P.CREDIT_GIVE, P.GUEST_CREATE,
        ],
    },
    // role of a guest until somebody with `user.create` promotes them to reporter: holds NO permission (and a guest cannot log in anyway)
    guest: {
        displayName: 'Guest',
        description: 'Byline-only person. Has no permissions and cannot sign in. Replaced by a real role when promoted to reporter.',
        permissions: [],
    },
});

export const GUEST_ROLE = 'guest';

/**
 * Bump when new permissions are added to a built-in role's defaults. On boot, roles saved with an older
 * `defaultsVersion` get the NEW default keys added (nothing is ever removed, admin edits are kept).
 */

export const SYSTEM_ROLE_VERSION = 5;
export const SYSTEM_ROLE_ADDED_IN_V3 = Object.freeze({ reporter: [P.YT_CREATE, P.YT_MANAGE_OWN] });
export const SYSTEM_ROLE_ADDED_IN_V4 = Object.freeze({ reporter: [P.MEDIA_VIEW, P.MEDIA_UPLOAD, P.MEDIA_MANAGE_OWN] });
export const SYSTEM_ROLE_ADDED_IN_V5 = Object.freeze({ reporter: [P.CREDIT_GIVE, P.GUEST_CREATE] });

export const SYSTEM_ROLE_NAMES = Object.freeze(Object.keys(SYSTEM_ROLES));
export const DEFAULT_ROLE = 'reporter';

/** Keys that used to exist. Silently dropped when found in saved data or a request. */
export const RETIRED_PERMISSIONS = Object.freeze([
    'event.create', 'event.manage.own', 'event.manage.any', 'event.publish', 'event.approve', 'event.category.manage',
    'gallery.create', 'gallery.manage.own', 'gallery.manage.any', 'gallery.publish', 'gallery.approve',
    'breaking.manage', 'panchang.manage', 'district.create', 'district.update', 'district.delete', 'yt.manage', 'guest.verify', 'topic.create', 'topic.update', 'topic.delete', 'topic.merge',
]);