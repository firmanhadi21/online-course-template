import { Link } from "wouter";
import { LoaderCircle, RefreshCw } from "lucide-react";
import { site } from "@workspace/site-config";

import { Button } from "@/components/ui/button";
import { t } from "@/i18n";

export function ContentLoading({ label = t("common.loadingContent") }: { label?: string }) {
  return (
    <div className="flex min-h-[60vh] items-center justify-center px-4">
      <div className="flex items-center gap-3 text-sm text-muted-foreground">
        <LoaderCircle className="h-5 w-5 animate-spin text-primary" />
        <span>{label}…</span>
      </div>
    </div>
  );
}

export function ContentError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex min-h-[60vh] items-center justify-center px-4">
      <div className="max-w-md rounded-2xl border border-border/60 bg-card/60 p-8 text-center">
        <h1 className="text-2xl font-serif">{t("common.contentUnavailable")}</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          {t("common.contentUnavailableBody", { site: site.name })}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button onClick={onRetry} className="rounded-full">
            <RefreshCw className="mr-2 h-4 w-4" /> {t("common.retry")}
          </Button>
          <Link href="/learn">
            <Button variant="outline" className="rounded-full">{t("common.catalog")}</Button>
          </Link>
        </div>
      </div>
    </div>
  );
}
