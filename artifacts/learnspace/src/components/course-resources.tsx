import { useAuth } from "@clerk/react";
import { getListCourseResourcesQueryKey, useListCourseResources } from "@workspace/api-client-react";
import { Download, ExternalLink, FileArchive, Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatFileSize } from "@/lib/file-size";
import { t } from "@/i18n";

export function CourseResources({ courseSlug, enabled }: { courseSlug: string; enabled: boolean }) {
  const { isLoaded, userId } = useAuth();
  const canRead = enabled && isLoaded && Boolean(userId);
  const resources = useListCourseResources(courseSlug, {
    query: {
      enabled: canRead,
      queryKey: [...getListCourseResourcesQueryKey(courseSlug), userId],
    },
  });

  if (!canRead || (!resources.isLoading && !resources.isError && !resources.data?.length)) return null;

  return (
    <section aria-labelledby="course-resources-heading" className="space-y-4">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">{t("course.resources.eyebrow")}</p>
        <h2 id="course-resources-heading" className="mt-2 text-2xl font-serif leading-tight">{t("course.resources.title")}</h2>
        <p className="mt-2 text-sm text-muted-foreground">{t("course.resources.body")}</p>
      </div>
      <div className="rounded-2xl border border-border/60 bg-card/45 p-5 md:p-6">
        {resources.isLoading ? (
          <p role="status" className="text-sm text-muted-foreground">{t("course.resources.loading")}</p>
        ) : resources.isError ? (
          <div className="space-y-3">
            <p role="alert" className="text-sm text-muted-foreground">{t("course.resources.error")}</p>
            <Button type="button" variant="outline" size="sm" onClick={() => void resources.refetch()}>{t("course.resources.retry")}</Button>
          </div>
        ) : (
          <ul className="divide-y divide-border/60">
            {resources.data?.map((resource) => (
              <li key={resource.id} className="flex flex-wrap items-start gap-4 py-4 first:pt-0 last:pb-0">
                {resource.kind === "link"
                  ? <Link2 className="mt-1 h-5 w-5 shrink-0 text-primary" />
                  : <FileArchive className="mt-1 h-5 w-5 shrink-0 text-primary" />}
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{resource.title}</p>
                  {resource.description && <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{resource.description}</p>}
                  <p className="mt-1 break-all text-xs text-muted-foreground">
                    {resource.kind === "link" ? resource.externalUrl : `${resource.fileName} · ${formatFileSize(resource.sizeBytes ?? 0)}`}
                  </p>
                </div>
                {resource.kind === "link" && resource.externalUrl ? (
                  <a href={resource.externalUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center rounded-full border border-border px-4 py-2 text-sm font-medium transition-colors hover:border-primary/40 hover:text-primary">
                    <ExternalLink className="mr-2 h-4 w-4" /> {t("course.resources.open")}
                  </a>
                ) : resource.downloadUrl ? (
                  <a href={resource.downloadUrl} download={resource.fileName ?? undefined} className="inline-flex items-center rounded-full border border-border px-4 py-2 text-sm font-medium transition-colors hover:border-primary/40 hover:text-primary">
                    <Download className="mr-2 h-4 w-4" /> {t("course.resources.download")}
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
