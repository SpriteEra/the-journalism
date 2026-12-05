import NewsList from "../components/news/NewsList";

const DraftNews = () =>
    <NewsList
        tab="draft"
        statuses={["DRAFT", "REJECTED"]}
        title="Drafts"
        description="Stories that are saved but not published yet. Rejected stories show the reviewer's reason."
        emptyText="No drafts"
        showCreate={false}
    />
export default DraftNews;
