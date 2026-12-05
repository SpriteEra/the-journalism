import httpClient from '../api/httpClient'
import { useQuery } from "@tanstack/react-query";
import { cleanParams } from "../lib/api";
const fetchNews = async ({ queryKey }) => {
  const [_key, { page, limit, status, filters }] = queryKey;

  const { category, subCategory, district, state, location, createdAt, search, tag, from, to, author } = filters;

  const params = {
    page,
    limit,
    status,
    category,
    subCategory,
    tag,
    district,
    state,
    location,
    createdAt,
    search,
    from,
    to,
    author,
  };

  const { data } = await httpClient.get('/get-news', { params: cleanParams(params) });
  return data;
};

/**
 * One list for every status. `statuses` = ['PUBLISHED'] | ['DRAFT','REJECTED'] | ['SCHEDULED'] | ['ARCHIVED'] ...
 * Leave it out for the default of the News page (published; a reporter without news.view.all also sees their own waiting stories).
 * The server sorts the scheduled list by publish time, every other list newest first.
 */
export const useFetchNews = ({ page, limit, statuses, filters }) => {
  const status = Array.isArray(statuses) ? statuses.join(',') : statuses;
  return useQuery({
    queryKey: ['news', { page, limit, status, filters }],
    queryFn: fetchNews,
    placeholderData: (previous) => previous,
    staleTime: 1000 * 60 * 2,
  });
};

/** tab badges: { DRAFT: 3, PENDING_REVIEW: 1, SCHEDULED: 2, PUBLISHED: 840, REJECTED: 0, ARCHIVED: 12, APPROVED: 0 } (own news, or everybody's with news.view.all) */
export const useNewsStatusCounts = (enabled = true) =>
  useQuery({
    queryKey: ['news-counts'],
    queryFn: async () => (await httpClient.get('/news-status-counts')).data.counts,
    enabled,
    staleTime: 20_000,
    refetchOnWindowFocus: true,
  });

/** who moved the story through which status (newest last, max 100) */
export const useNewsStatusLog = (news_id, enabled = true) =>
  useQuery({
    queryKey: ['news-status-log', news_id],
    queryFn: async () => (await httpClient.get(`/news-status-log/${news_id}`)).data,      // { log, derived, status }
    enabled: enabled && Boolean(news_id),
    staleTime: 0,
  });

/** is this URL free? Never says "free" for a story that is already published (its URL is locked). */
export const checkNewsSlug = async (slug, news_id) =>
  (await httpClient.get('/news-slug-check', { params: { slug, ...(news_id ? { news_id } : {}) } })).data;

/** status actions. Each one is atomic on the server and returns { success, message, status } */
export const newsApi = {
  publishNow: (news_id, extra = {}) => httpClient.put('/publish-news', { news_id, ...extra }).then((r) => r.data),
  archive: (news_id, reason = '') => httpClient.put(`/archive-news/${news_id}`, { reason }).then((r) => r.data),
  publishArchived: (news_id) => httpClient.put(`/publish-archived-news/${news_id}`).then((r) => r.data),
  unschedule: (news_id) => httpClient.put(`/unschedule-news/${news_id}`).then((r) => r.data),
  reschedule: (news_id, body) => httpClient.put(`/reschedule-news/${news_id}`, body).then((r) => r.data),
};
/** query keys to refresh after any status action */
export const NEWS_KEYS = ['news', 'news-counts', 'news-status-log', 'review-queue', 'featured-current'];

const fetchBreakingNews = async ({ queryKey }) => {
  const [_key, { page, limit, search }] = queryKey;
  const params = {
    page,
    limit,
    search,
  };

  const { data } = await httpClient.get('/get-breaking-news', { params });
  return data;
};

export const useFetchBreakingNews = ({ page, limit, search }) => {
  return useQuery({
    queryKey: ['breaking-news', { page, limit, search }],
    queryFn: fetchBreakingNews,
    placeholderData: (previous) => previous,
    staleTime: 1000 * 60 * 2,
  });
};



const fetchEventNews = async ({ queryKey }) => {
  const [_key, { page, limit, filters }] = queryKey;

  const { type, createdAt, search } = filters;

  const params = {
    page,
    limit,
    createdAt,
    type,
    search,
  };

  const { data } = await httpClient.get('/get-event-news', { params });
  return data;
};

export const useFetchEventNews = ({ page, limit, draft = false, filters }) => {
  return useQuery({
    queryKey: ['event-news', { page, limit, draft, filters }],
    queryFn: fetchEventNews,
    placeholderData: (previous) => previous,
    staleTime: 1000 * 60 * 2,
  });
};


const fetchSingleEventNews = async (news_id) => {
  const { data } = await httpClient.get(`/get-single-event-news/${news_id}`);
  return data;
};

export const useFetchSingleEventNews = (news_id) => {
  return useQuery({
    queryKey: ['single-event-news', news_id],
    queryFn: () => fetchSingleEventNews(news_id),
    keepPreviousData: false,
    staleTime: 0,
  });
};


const fetchGalleryNews = async ({ queryKey }) => {
  const [_key, { page, limit, draft, filters }] = queryKey;

  const { news_section_type, district, state, location, createdAt, search } = filters;

  const params = {
    page,
    limit,
    draft,
    news_section_type,
    district,
    state,
    location,
    createdAt,
    search,
  };

  const { data } = await httpClient.get('/gallery-news', { params });
  return data;
};

export const useFetchGalleryNews = ({ page, limit, draft = false, filters }) => {
  return useQuery({
    queryKey: ['gallery-news', { page, limit, draft, filters }],
    queryFn: fetchGalleryNews,
    placeholderData: (previous) => previous,
    staleTime: 1000 * 60 * 2,
  });
};


/** People who wrote news -for the "Created by" filter (needs news.view.all). */
export const useNewsAuthors = (enabled = true) =>
  useQuery({
    queryKey: ['news-authors'],
    queryFn: async () => (await httpClient.get('/news-authors')).data.authors,
    enabled,
    staleTime: 1000 * 60 * 5,
  });

/** One story with its full body (preview from the list). */
export const fetchSingleNews = async (news_id) => (await httpClient.get('/get-single-news', { params: { news_id } })).data.news;

/** The story featured at the top of the site right now (null when none) -needs news.feature. */
export const useFeaturedCurrent = (enabled = true) =>
  useQuery({
    queryKey: ['featured-current'],
    queryFn: async () => (await httpClient.get('/featured-news')).data.current,
    enabled,
    staleTime: 15_000,
  });

/** Search published stories to link under another story (needs only the right to write news). */
export const useNewsLinkSearch = (q, exclude, enabled = true) =>
  useQuery({
    queryKey: ['news-link-search', q, exclude],
    queryFn: async () => (await httpClient.get('/news-link-search', { params: { q, exclude } })).data.news,
    enabled,
    staleTime: 30_000,
    placeholderData: (prev) => prev,
  });