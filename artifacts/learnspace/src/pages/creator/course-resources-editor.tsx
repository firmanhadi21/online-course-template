import { useRef, useState, type FormEvent } from "react";
import { useAuth } from "@clerk/react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getListCreatorCourseResourcesQueryKey,
  useCompleteCourseResourceUpload,
  useCreateCourseResourceLink,
  useDeleteCreatorCourseResource,
  useListCreatorCourseResources,
  useRequestCourseResourceUpload,
} from "@workspace/api-client-react";
import { Download, ExternalLink, FileArchive, Link2, Trash2, UploadCloud } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { t } from "@/i18n";
import { formatFileSize } from "@/lib/file-size";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader,
  AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

const MAX_FILE_BYTES = 250 * 1024 * 1024;
const ACCEPTED_FILES = ".pdf,.csv,.tsv,.json,.geojson,.zip,.gpkg,.parquet,.tif,.tiff,.vrt,.asc,.shp,.shx,.dbf,.prj,.cpg,.qgs,.qgz,.qml,.model3,.kml,.kmz,.nc,.xlsx,.xls,.docx,.pptx,.txt,.md,.png,.jpg,.jpeg";

function errorMessage(error: unknown): string {
  if (typeof error === "object" && error !== null && "data" in error) {
    const data = (error as { data?: { error?: unknown } }).data;
    if (typeof data?.error === "string") return data.error;
  }
  return error instanceof Error ? error.message : t("creator.resources.genericError");
}

function uploadFile(url: string, file: File, onProgress: (value: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    request.setRequestHeader("Content-Type", "application/octet-stream");
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round(event.loaded / event.total * 100));
    };
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) resolve();
      else reject(new Error(t("creator.resources.uploadHttpError", { status: request.status })));
    };
    request.onerror = () => reject(new Error(t("creator.resources.uploadNetworkError")));
    request.onabort = () => reject(new Error(t("creator.resources.uploadAborted")));
    request.send(file);
  });
}

export function CourseResourcesEditor({ courseSlug, active }: { courseSlug: string; active: boolean }) {
  const queryClient = useQueryClient();
  const { userId } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const resources = useListCreatorCourseResources(courseSlug, {
    query: {
      enabled: active && Boolean(courseSlug),
      queryKey: [...getListCreatorCourseResourcesQueryKey(courseSlug), userId],
    },
  });
  const requestUpload = useRequestCourseResourceUpload();
  const completeUpload = useCompleteCourseResourceUpload();
  const createLink = useCreateCourseResourceLink();
  const deleteResource = useDeleteCreatorCourseResource();
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [isUploading, setIsUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [uploadStage, setUploadStage] = useState("");
  const [error, setError] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [linkTitle, setLinkTitle] = useState("");
  const [linkDescription, setLinkDescription] = useState("");
  const [externalUrl, setExternalUrl] = useState("");
  const [linkError, setLinkError] = useState("");

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: getListCreatorCourseResourcesQueryKey(courseSlug) });

  const handleUpload = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!file || isUploading) return;
    if (file.size === 0 || file.size > MAX_FILE_BYTES) {
      setError(t("creator.resources.sizeError"));
      return;
    }
    if (!title.trim()) {
      setError(t("creator.resources.titleRequired"));
      return;
    }
    setIsUploading(true);
    setError("");
    setProgress(0);
    setUploadStage(t("creator.resources.stagePreparing"));
    let ticketCreated = false;
    try {
      const ticket = await requestUpload.mutateAsync({
        slug: courseSlug,
        data: { fileName: file.name, title: title.trim(), description: description.trim(), sizeBytes: file.size },
      });
      ticketCreated = true;
      setUploadStage(t("creator.resources.stageUploading"));
      await uploadFile(ticket.uploadUrl, file, setProgress);
      setUploadStage(t("creator.resources.stageVerifying"));
      await completeUpload.mutateAsync({ slug: courseSlug, resourceId: ticket.id });
      await refresh();
      setFile(null);
      setTitle("");
      setDescription("");
      if (fileInputRef.current) fileInputRef.current.value = "";
      toast({ title: t("creator.resources.fileAddedTitle"), description: t("creator.resources.fileAddedBody") });
    } catch (uploadError) {
      setError(errorMessage(uploadError));
      if (ticketCreated) await refresh();
    } finally {
      setIsUploading(false);
      setUploadStage("");
    }
  };

  const handleDelete = async (resourceId: string) => {
    setDeletingId(resourceId);
    try {
      await deleteResource.mutateAsync({ slug: courseSlug, resourceId });
      await refresh();
      toast({ title: t("creator.resources.fileDeleted") });
    } catch (deleteError) {
      toast({ title: t("creator.resources.deleteFailed"), description: errorMessage(deleteError), variant: "destructive" });
    } finally {
      setDeletingId(null);
    }
  };

  const handleAddLink = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (createLink.isPending) return;
    if (!linkTitle.trim() || !externalUrl.trim()) {
      setLinkError(t("creator.resources.linkRequired"));
      return;
    }
    setLinkError("");
    try {
      await createLink.mutateAsync({
        slug: courseSlug,
        data: {
          title: linkTitle.trim(),
          description: linkDescription.trim(),
          externalUrl: externalUrl.trim(),
        },
      });
      await refresh();
      setLinkTitle("");
      setLinkDescription("");
      setExternalUrl("");
      toast({ title: t("creator.resources.linkAddedTitle"), description: t("creator.resources.linkAddedBody") });
    } catch (linkFailure) {
      setLinkError(errorMessage(linkFailure));
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-white/10 bg-[#282924] p-5 sm:p-6">
        <h3 className="font-serif text-xl text-white">{t("creator.resources.uploadTitle")}</h3>
        <p className="mt-2 text-sm leading-relaxed text-white/60">
          {t("creator.resources.uploadBody")}
        </p>
        <form className="mt-6 space-y-4" onSubmit={(event) => void handleUpload(event)}>
          <div className="space-y-2">
            <Label htmlFor="course-resource-file" className="text-white/80">{t("creator.resources.fileLabel")}</Label>
            <Input
              ref={fileInputRef}
              id="course-resource-file"
              type="file"
              accept={ACCEPTED_FILES}
              disabled={isUploading}
              onChange={(event) => {
                const next = event.currentTarget.files?.[0] ?? null;
                setFile(next);
                setTitle(next?.name.replace(/\.[^.]+$/, "") ?? "");
                setError("");
              }}
              className="border-white/15 bg-[#1F201C] text-white file:text-white"
            />
            <p className="text-xs text-white/40">{t("creator.resources.fileHelp")}</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="course-resource-title" className="text-white/80">{t("creator.resources.displayTitle")}</Label>
            <Input
              id="course-resource-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={240}
              disabled={isUploading}
              placeholder={t("creator.resources.displayTitlePlaceholder")}
              className="border-white/15 bg-[#1F201C] text-white"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="course-resource-description" className="text-white/80">{t("creator.resources.descriptionLabel")}</Label>
            <Textarea
              id="course-resource-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={1000}
              disabled={isUploading}
              placeholder={t("creator.resources.fileDescriptionPlaceholder")}
              className="min-h-[80px] border-white/15 bg-[#1F201C] text-white"
            />
          </div>
          {file && <p className="text-xs text-white/50">{file.name} · {formatFileSize(file.size)}</p>}
          {isUploading && (
            <div role="status" className="space-y-2 text-sm text-white/70">
              <p>{uploadStage} {progress > 0 ? `${progress}%` : ""}</p>
              <progress className="h-2 w-full accent-[#bf5a46]" max={100} value={progress} aria-label={t("creator.resources.progressLabel")} />
            </div>
          )}
          {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
          <Button type="submit" disabled={!file || isUploading} className="bg-[#bf5a46] text-white hover:bg-[#bf5a46]/90">
            <UploadCloud className="mr-2 h-4 w-4" />
            {isUploading ? t("creator.resources.uploading") : t("creator.resources.uploadSubmit")}
          </Button>
        </form>
      </div>

      <div className="rounded-xl border border-white/10 bg-[#282924] p-5 sm:p-6">
        <h3 className="font-serif text-xl text-white">{t("creator.resources.linkTitle")}</h3>
        <p className="mt-2 text-sm leading-relaxed text-white/60">
          {t("creator.resources.linkBody")}
        </p>
        <form className="mt-6 space-y-4" onSubmit={(event) => void handleAddLink(event)}>
          <div className="space-y-2">
            <Label htmlFor="course-data-link-title" className="text-white/80">{t("creator.resources.displayTitle")}</Label>
            <Input id="course-data-link-title" value={linkTitle}
              onChange={(event) => setLinkTitle(event.target.value)}
              maxLength={240} required disabled={createLink.isPending}
              placeholder={t("creator.resources.displayTitlePlaceholder")}
              className="border-white/15 bg-[#1F201C] text-white" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="course-data-link-url" className="text-white/80">{t("creator.resources.linkUrlLabel")}</Label>
            <Input id="course-data-link-url" type="url" inputMode="url" value={externalUrl}
              onChange={(event) => setExternalUrl(event.target.value)}
              maxLength={2048} required disabled={createLink.isPending}
              placeholder="https://drive.google.com/..."
              className="border-white/15 bg-[#1F201C] text-white" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="course-data-link-description" className="text-white/80">{t("creator.resources.descriptionLabel")}</Label>
            <Textarea id="course-data-link-description" value={linkDescription}
              onChange={(event) => setLinkDescription(event.target.value)}
              maxLength={1000} disabled={createLink.isPending}
              placeholder={t("creator.resources.linkDescriptionPlaceholder")}
              className="min-h-[80px] border-white/15 bg-[#1F201C] text-white" />
          </div>
          {linkError && <p role="alert" className="text-sm text-red-300">{linkError}</p>}
          <Button type="submit" disabled={createLink.isPending || !linkTitle.trim() || !externalUrl.trim()}
            className="bg-[#bf5a46] text-white hover:bg-[#bf5a46]/90">
            <Link2 className="mr-2 h-4 w-4" />
            {createLink.isPending ? t("creator.resources.saving") : t("creator.resources.linkSubmit")}
          </Button>
        </form>
      </div>

      <div className="rounded-xl border border-white/10 bg-[#282924] p-5 sm:p-6">
        <h3 className="font-serif text-xl text-white">{t("creator.resources.listTitle")}</h3>
        {resources.isLoading ? (
          <p role="status" className="mt-4 text-sm text-white/50">{t("creator.resources.loading")}</p>
        ) : resources.isError ? (
          <div className="mt-4 space-y-3">
            <p role="alert" className="text-sm text-red-300">{t("creator.resources.loadFailed")}</p>
            <Button type="button" variant="outline" onClick={() => void resources.refetch()}>{t("creator.resources.retry")}</Button>
          </div>
        ) : resources.data?.length ? (
          <ul className="mt-4 divide-y divide-white/10">
            {resources.data.map((resource) => (
              <li key={resource.id} className="flex flex-wrap items-start gap-4 py-4">
                {resource.kind === "link"
                  ? <Link2 className="mt-1 h-5 w-5 shrink-0 text-[#bf5a46]" />
                  : <FileArchive className="mt-1 h-5 w-5 shrink-0 text-[#bf5a46]" />}
                <div className="min-w-0 flex-1">
                  <p className="break-words font-medium text-white">{resource.title}</p>
                  {resource.description && <p className="mt-1 whitespace-pre-wrap text-sm text-white/60">{resource.description}</p>}
                  {resource.kind === "link"
                    ? <p className="mt-1 break-all text-xs text-white/40">{resource.externalUrl}</p>
                    : <p className="mt-1 break-all text-xs text-white/40">{resource.fileName} · {formatFileSize(resource.sizeBytes ?? 0)}</p>}
                  {resource.kind === "file" && resource.status !== "ready" && <p className="mt-1 text-xs text-amber-300">{t("creator.resources.uploadIncomplete")}</p>}
                </div>
                <div className="flex items-center gap-2">
                  {resource.kind === "link" && resource.externalUrl
                    ? <a href={resource.externalUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center rounded-md px-3 py-2 text-xs text-white/70 hover:bg-white/10 hover:text-white">
                        <ExternalLink className="mr-1.5 h-4 w-4" /> {t("creator.resources.openLink")}
                      </a>
                    : resource.status === "ready" && resource.downloadUrl
                      ? <a href={resource.downloadUrl} download={resource.fileName ?? undefined} className="inline-flex items-center rounded-md px-3 py-2 text-xs text-white/70 hover:bg-white/10 hover:text-white">
                          <Download className="mr-1.5 h-4 w-4" /> {t("creator.resources.download")}
                        </a>
                      : null}
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button type="button" variant="ghost" size="sm" disabled={deletingId === resource.id} className="text-red-300 hover:bg-red-400/10 hover:text-red-200">
                        <Trash2 className="mr-1.5 h-4 w-4" /> {t("creator.resources.delete")}
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>{resource.kind === "link" ? t("creator.resources.deleteLinkTitle") : t("creator.resources.deleteFileTitle")}</AlertDialogTitle>
                        <AlertDialogDescription>
                          {resource.kind === "file" ? t("creator.resources.deleteFileBody", { title: resource.title }) : t("creator.resources.deleteLinkBody", { title: resource.title })}
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>{t("creator.resources.cancel")}</AlertDialogCancel>
                        <AlertDialogAction onClick={() => void handleDelete(resource.id)} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                          {resource.kind === "link" ? t("creator.resources.deleteLinkConfirm") : t("creator.resources.deleteFileConfirm")}
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 text-sm text-white/50">{t("creator.resources.empty")}</p>
        )}
      </div>
    </div>
  );
}