import NewsList from "../components/news/NewsList";

/** Archived stories are off the website. They can only be edited (news.edit_archived) and published again at the same link. */
const ArchivedNews = () =>
    <NewsList
        tab="archived"
        statuses={["ARCHIVED"]}
        title="Archived news"
        description="Off the website. You can edit a story here and publish it again at the same link."
        emptyText="Nothing is archived"
        showCreate={false}
    />;
export default ArchivedNews;
