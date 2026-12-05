import NewsList from "../components/news/NewsList";

const News = () =>
    <NewsList
        tab="published"
        title="News"
        description="Every published story. Use filters to narrow by category, place or date."
        emptyText="No stories yet"
    />;
export default News;
