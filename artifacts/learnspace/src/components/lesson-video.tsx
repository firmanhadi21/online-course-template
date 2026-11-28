import { useEffect, useState } from "react";
import { getYouTubeEmbedUrl } from "@/lib/youtube";
import { t } from "@/i18n";

function YouTubeVideo({ title, embedUrl }: { title: string; embedUrl: string }) {
  return (
    <div className="mb-10 overflow-hidden rounded-2xl border border-border/60 bg-black shadow-sm">
      <div className="aspect-video">
        <iframe
          src={embedUrl}
          title={t("lesson.video.title", { title })}
          className="h-full w-full"
          loading="lazy"
          referrerPolicy="strict-origin-when-cross-origin"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen
        />
      </div>
    </div>
  );
}

/** Plays the uploaded MP4 of a lesson when one exists; renders nothing when it does not. */
function UploadedLessonVideo({
  courseSlug,
  lessonSlug,
  title,
  hideUnavailable,
}: {
  courseSlug: string;
  lessonSlug: string;
  title: string;
  hideUnavailable: boolean;
}) {
  const [availability, setAvailability] = useState<"checking" | "available" | "missing" | "error">("checking");
  const [playbackError, setPlaybackError] = useState(false);
  const videoUrl = `/api/course-videos/${encodeURIComponent(courseSlug)}/${encodeURIComponent(lessonSlug)}`;

  useEffect(() => {
    let active = true;
    fetch(videoUrl, { method: "HEAD", credentials: "include" })
      .then((response) => {
        if (active) setAvailability(response.ok ? "available" : response.status === 404 ? "missing" : "error");
      })
      .catch(() => {
        if (active) setAvailability("error");
      });
    return () => {
      active = false;
    };
  }, [videoUrl]);

  if (availability === "available" && !playbackError) {
    return (
      <div className="mb-10 overflow-hidden rounded-2xl border border-border/60 bg-black shadow-sm">
        <video
          className="aspect-video w-full"
          src={videoUrl}
          controls
          preload="metadata"
          playsInline
          aria-label={t("lesson.video.title", { title })}
          onError={() => setPlaybackError(true)}
        />
      </div>
    );
  }

  if (!hideUnavailable && (availability === "error" || playbackError)) {
    return (
      <p className="mb-10 rounded-xl border border-border/60 bg-card/60 p-4 text-sm text-muted-foreground" role="status">
        {t("lesson.video.error")}
      </p>
    );
  }

  return null;
}

export function LessonVideo({
  courseSlug,
  lessonSlug,
  title,
  youtubeUrl,
  hideUnavailable = false,
}: {
  courseSlug: string;
  lessonSlug: string;
  title: string;
  youtubeUrl?: string | null;
  hideUnavailable?: boolean;
}) {
  const youtubeEmbedUrl = youtubeUrl ? getYouTubeEmbedUrl(youtubeUrl) : null;
  if (youtubeEmbedUrl) return <YouTubeVideo title={title} embedUrl={youtubeEmbedUrl} />;

  return (
    <UploadedLessonVideo
      key={`${courseSlug}/${lessonSlug}`}
      courseSlug={courseSlug}
      lessonSlug={lessonSlug}
      title={title}
      hideUnavailable={hideUnavailable}
    />
  );
}
