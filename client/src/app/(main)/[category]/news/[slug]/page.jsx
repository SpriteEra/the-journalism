import { notFound, permanentRedirect } from "next/navigation";
import ArticleView from "@/components/article/ArticleView";
import { getArticle } from "@/lib/data";
import { toMetadata } from "@/lib/adapters";
import { abs } from "@/lib/site";

/** the story is found by its slug; the section is checked against the real address */
const requestedPath = (category, slug) => `/${decodeURIComponent(category)}/news/${decodeURIComponent(slug)}`;

/** if the cached path differs from the requested one, confirm with fresh data before redirecting */
async function loadArticle(category, slug) {
  const key = decodeURIComponent(slug);
  const data = await getArticle(key);
  if (data?.canonicalPath && data.canonicalPath !== requestedPath(category, slug)) return getArticle(key, { fresh: true });
  return data;
}

export async function generateMetadata({ params }) {
  const { category, slug } = await params;
  const data = await loadArticle(category, slug);
  if (!data) return { title: "समाचार नहीं मिला", robots: { index: false } };
  return toMetadata(data.seo.meta, { canonical: abs(data.canonicalPath || requestedPath(category, slug)), fallback: { title: data.article.title, description: data.article.description } });
}

export default async function ArticlePage({ params }) {
  const { category, slug } = await params;
  const data = await loadArticle(category, slug);
  if (!data) notFound();
  // old section or old slug: permanent redirect to the real address
  if (data.canonicalPath && data.canonicalPath !== requestedPath(category, slug)) permanentRedirect(data.canonicalPath);
  return <ArticleView data={data} />;
}