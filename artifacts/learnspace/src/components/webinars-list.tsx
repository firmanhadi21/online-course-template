import { Link } from "wouter"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { useListWorkshops } from "@workspace/api-client-react"
import { formatWebinarSchedule, getWebinarAccessLabel, getWorkshopAvailabilityLabel } from "@/lib/workshop-labels"
import { Video } from "lucide-react"
import { t } from "@/i18n"

export function WebinarsList() {
  const query = useListWorkshops({ eventType: "webinar" })
  const webinars = query.data ?? []

  return (
    <section id="webinars" className="py-24 bg-foreground text-background">
      <div className="container px-4 mx-auto max-w-5xl">
        <div className="mb-16 md:text-center max-w-2xl mx-auto">
          <h2 className="text-4xl md:text-5xl font-serif mb-6 text-balance">{t("events.webinars.listTitle")}</h2>
          <p className="text-xl text-muted-foreground leading-relaxed text-pretty">
            {t("events.webinars.listIntro")}
          </p>
        </div>

        {query.isLoading ? (
          <div className="space-y-6">
            {[1, 2].map((i) => (
              <div key={i} className="h-40 animate-pulse rounded-2xl bg-background/5" />
            ))}
          </div>
        ) : query.isError ? (
          <div className="rounded-2xl border border-white/10 bg-background/5 p-10 text-center text-muted-foreground" data-testid="error-webinars-list">
            {t("events.webinars.listError")}
          </div>
        ) : webinars.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-background/5 p-10 text-center text-muted-foreground" data-testid="empty-webinars-list">
            {t("events.webinars.listEmpty")}
          </div>
        ) : (
          <div className="space-y-6">
            {webinars.map((webinar) => (
              <div
                key={webinar.slug}
                className="group bg-background/5 border border-white/10 rounded-2xl p-6 md:p-10 hover:bg-background/10 transition-colors duration-300 flex flex-col md:flex-row gap-8 justify-between"
                data-testid={`card-webinar-${webinar.slug}`}
              >
                <div className="flex-1">
                  <div className="flex flex-wrap items-center gap-3 mb-4">
                    <h3 className="text-2xl md:text-3xl font-serif text-balance">{webinar.title}</h3>
                    {webinar.availability !== "available" && (
                      <Badge variant="outline" className="text-white/50 border-white/20 uppercase tracking-widest text-[10px]">
                        {getWorkshopAvailabilityLabel(webinar.availability)}
                      </Badge>
                    )}
                    {webinar.accessType === "member_only" ? (
                      <Badge className="bg-primary/15 text-primary border-transparent uppercase tracking-widest text-[10px]">
                        {getWebinarAccessLabel(webinar.accessType)}
                      </Badge>
                    ) : (
                      <Badge className="bg-emerald-500/15 text-emerald-300 border-transparent uppercase tracking-widest text-[10px]">
                        {t("events.labels.free")}
                      </Badge>
                    )}
                  </div>
                  <p className="text-muted-foreground text-lg text-pretty max-w-xl mb-6">
                    {webinar.shortDescription}
                  </p>
                  <div className="flex flex-wrap gap-4 text-sm font-medium text-white/70">
                    <span className="flex items-center gap-1.5"><Video className="w-4 h-4" /> {webinar.format}</span>
                    {webinar.scheduledAt && (
                      <span className="flex items-center gap-1.5 text-white/60" data-testid={`text-webinar-schedule-${webinar.slug}`}>
                         {t("events.webinars.schedule", { date: formatWebinarSchedule(webinar.scheduledAt) })}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-col md:items-end justify-between border-t border-white/10 md:border-t-0 pt-6 md:pt-0 shrink-0 md:min-w-[200px]">
                  <div className="mb-6 md:mb-0 text-right md:text-right">
                    <div className="text-3xl font-serif" data-testid={`text-webinar-access-${webinar.slug}`}>
                        {getWebinarAccessLabel(webinar.accessType)}
                    </div>
                  </div>
                  <Link href={`/webinars/${webinar.slug}`}>
                    <Button
                      variant={webinar.availability === "available" ? "default" : "outline"}
                      className={webinar.availability === "available"
                        ? "bg-primary text-primary-foreground hover:bg-primary/90 rounded-xl"
                        : "bg-transparent text-white border-white/20 hover:bg-white hover:text-black rounded-xl"
                      }
                      data-testid={`link-webinar-${webinar.slug}`}
                    >
                      {t("events.common.viewDetails")}
                    </Button>
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
