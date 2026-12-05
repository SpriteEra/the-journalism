import "dotenv/config";
import mongoose from "mongoose";
import News from "../model/news.models.js";
import ScheduleNews from "../model/scheduleNews.model.js";
import { makeNewsSlug, pickPrimary } from "../utils/newsRoute.js";
import { logEntry } from "../utils/newsStatus.js";
import moment from "moment-timezone";

/**
 * One-time, non-destructive migration from the legacy `scheduleNews` collection
 * into the unified `news` collection. Source records are intentionally retained.
 *
 * Run after taking a MongoDB backup:
 *   node scripts/migrate-scheduled-news-to-unified-news.js
 */
const uri = process.env.MONGO_URL;
if (!uri) throw new Error("MONGO_URL is required");

const toPublishAt = (doc) => {
  if (doc.publishAt) return new Date(doc.publishAt);
  if (doc.post_time?.date && doc.post_time?.time) {
    const d = moment.tz(`${doc.post_time.date} ${doc.post_time.time}`, "YYYY-MM-DD hh:mm A", "Asia/Kolkata");
    if (d.isValid()) return d.toDate();
  }
  return null;
};

await mongoose.connect(uri);
try {
  const legacy = await ScheduleNews.find({}).lean();
  let migrated = 0;
  let skipped = 0;
  let failed = 0;

  for (const old of legacy) {
    try {
      if (await News.exists({ news_id: old.news_id })) {
        skipped += 1;
        continue;
      }

      const isDraft = Boolean(old.draft);
      const publishAt = toPublishAt(old);
      if (!isDraft && !publishAt) {
        console.warn(`[skip] ${old.news_id}: scheduled item has no valid publishAt`);
        skipped += 1;
        continue;
      }

      const primaryRoute = await pickPrimary({
        input: old.primaryRoute?.ref ? { kind: old.primaryRoute.kind, id: String(old.primaryRoute.ref) } : undefined,
        categoryIds: old.category || [],
        subCategoryIds: old.subCategory || [],
        stateIds: old.state || [],
      });

      const now = new Date();
      const status = isDraft ? "DRAFT" : "SCHEDULED";
      const news = new News({
        news_id: old.news_id,
        slug: await makeNewsSlug(old.title),
        ...(primaryRoute ? { primaryRoute } : {}),
        title: old.title,
        banner: old.banner || "",
        ...(old.bannerMedia ? { bannerMedia: old.bannerMedia } : {}),
        description: old.description || "",
        content: old.content || [],
        category: old.category || [],
        subCategory: old.subCategory || [],
        state: old.state || [],
        district: old.district || [],
        location: old.location || "",
        tags: old.tags || [],
        aiGeneratedTags: old.aiGeneratedTags || [],
        keywords: old.keywords || { hi: [], en: [] },
        seo: old.seo || {},
        author: old.author,
        credit: old.credit || null,
        ref_reporter: old.ref_reporter || "",
        is_literature: Boolean(old.is_literature),
        isVideo: Boolean(old.isVideo),
        video: old.video || "",
        imageRef: old.imageRef || "",
        sendNotification: Boolean(old.sendNotification),
        status,
        ...(publishAt && !isDraft ? { publishAt, post_time: publishAt } : {}),
        statusLog: [
          logEntry({
            action: "CREATED",
            to: "DRAFT",
            by: old.author,
            note: "Migrated from legacy schedule collection",
          }),
          ...(!isDraft ? [logEntry({
            action: "SCHEDULED",
            from: "DRAFT",
            to: "SCHEDULED",
            by: old.author,
            note: "Migrated from legacy scheduled news",
            metadata: { publishAt },
          })] : []),
        ],
      });

      await news.save();
      migrated += 1;
    } catch (error) {
      failed += 1;
      console.error(`[failed] ${old.news_id}:`, error.message);
    }
  }

  console.log(JSON.stringify({ sourceRecords: legacy.length, migrated, skipped, failed }, null, 2));
} finally {
  await mongoose.disconnect();
}
