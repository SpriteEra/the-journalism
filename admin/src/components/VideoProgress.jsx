export default function VideoProgress({ job }) {
  if (!job) return null;
  return (
    <div className="space-y-1" aria-live="polite">
      <div className="flex justify-between text-xs text-fg-muted">
        <span>{job.stage === "saving" ? "Saving video" : "Uploading"}</span>
        <span>{job.percent}%</span>
      </div>
      <div className="h-2 rounded-full bg-surface-3 overflow-hidden">
        <div className="h-full bg-primary transition-all duration-300" style={{ width: `${job.percent}%` }} />
      </div>
    </div>
  );
}
