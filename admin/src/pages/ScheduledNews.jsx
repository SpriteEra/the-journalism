import NewsList from "../components/news/NewsList";

/** Stories waiting for their publish time (status SCHEDULED), earliest first. Same list, filters and actions as every other news page. */
const ScheduledNews = () =>
    <NewsList
        tab="scheduled"
        statuses={["SCHEDULED"]}
        title="Scheduled news"
        description="Stories that will be published automatically at the time you set."
        emptyText="Nothing is scheduled"
    />;
export default ScheduledNews;
