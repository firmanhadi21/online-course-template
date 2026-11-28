import { useEffect } from "react";
import { Link } from "wouter";
import { CheckCircle2, MonitorPlay } from "lucide-react";
import { useListWorkshops } from "@workspace/api-client-react";
import { site } from "@workspace/site-config";
import { Footer } from "@/components/footer";
import { Navbar } from "@/components/navbar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatIDR, getWorkshopAvailabilityLabel, getWorkshopPricingLabel } from "@/lib/workshop-labels";
import { t } from "@/i18n";

function WorkshopsList() {
  const workshopsQuery = useListWorkshops({ eventType: "workshop" });
  const workshops = workshopsQuery.data ?? [];

  return (
    <section id="workshops" className="py-24 bg-foreground text-background">
      <div className="container px-4 mx-auto max-w-5xl">
        <div className="mb-16 md:text-center max-w-2xl mx-auto">
          <h2 className="text-4xl md:text-5xl font-serif mb-6 text-balance">{t("events.workshops.listTitle")}</h2>
          <p className="text-xl text-muted-foreground leading-relaxed text-pretty">
            {t("events.workshops.listIntro")}
          </p>
        </div>

        {workshopsQuery.isLoading ? (
          <div className="space-y-6">
            {[1, 2].map((i) => (
              <div key={i} className="h-40 animate-pulse rounded-2xl bg-background/5" />
            ))}
          </div>
        ) : workshopsQuery.isError ? (
          <div className="rounded-2xl border border-white/10 bg-background/5 p-10 text-center text-muted-foreground" data-testid="error-workshops-list">
            {t("events.workshops.listError")}
          </div>
        ) : workshops.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-background/5 p-10 text-center text-muted-foreground" data-testid="empty-workshops-list">
            {t("events.workshops.listEmpty")}
          </div>
        ) : (
          <div className="space-y-6">
            {workshops.map((workshop) => (
              <div
                key={workshop.slug}
                className="group bg-background/5 border border-white/10 rounded-2xl p-6 md:p-10 hover:bg-background/10 transition-colors duration-300 flex flex-col md:flex-row gap-8 justify-between"
                data-testid={`card-workshop-${workshop.slug}`}
              >
                <div className="flex-1">
                  <div className="flex flex-wrap items-center gap-3 mb-4">
                    <h3 className="text-2xl md:text-3xl font-serif text-balance">{workshop.title}</h3>
                    {workshop.availability !== "available" && (
                      <Badge variant="outline" className="text-white/50 border-white/20 uppercase tracking-widest text-[10px]">
                        {getWorkshopAvailabilityLabel(workshop.availability)}
                      </Badge>
                    )}
                    {workshop.pricingType === "paid" && (
                      <Badge className="bg-purple-500/15 text-purple-300 border-transparent uppercase tracking-widest text-[10px]">
                        {getWorkshopPricingLabel(workshop.pricingType)}
                      </Badge>
                    )}
                  </div>
                  <p className="text-muted-foreground text-lg text-pretty max-w-xl mb-6">
                    {workshop.shortDescription}
                  </p>
                  <div className="flex flex-wrap gap-4 text-sm font-medium text-white/70">
                    <span className="flex items-center gap-1.5"><MonitorPlay className="w-4 h-4" /> {workshop.format}</span>
                    {workshop.hasLearningPassDiscount && (
                      <span className="flex items-center gap-1.5 text-emerald-300" data-testid={`text-workshop-discount-${workshop.slug}`}>
                        <CheckCircle2 className="w-4 h-4" /> {t("events.workshop.discountApplied", { percent: workshop.discountPercent })}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-col md:items-end justify-between border-t border-white/10 md:border-t-0 pt-6 md:pt-0 shrink-0 md:min-w-[200px]">
                  <div className="mb-6 md:mb-0 text-right md:text-right">
                    {workshop.standardPrice === 0 ? (
                      <div className="text-3xl font-serif">{t("events.labels.free")}</div>
                    ) : workshop.hasLearningPassDiscount ? (
                      <>
                        <div className="text-sm text-white/40 line-through">{formatIDR(workshop.standardPrice)}</div>
                        <div className="text-3xl font-serif text-emerald-300" data-testid={`text-workshop-price-${workshop.slug}`}>{formatIDR(workshop.discountedPrice)}</div>
                      </>
                    ) : (
                      <div className="text-3xl font-serif" data-testid={`text-workshop-price-${workshop.slug}`}>{formatIDR(workshop.standardPrice)}</div>
                    )}
                  </div>
                  <Link href={`/workshops/${workshop.slug}`}>
                    <Button
                      variant={workshop.availability === "available" ? "default" : "outline"}
                      className={workshop.availability === "available"
                        ? "bg-primary text-primary-foreground hover:bg-primary/90 rounded-xl"
                        : "bg-transparent text-white border-white/20 hover:bg-white hover:text-black rounded-xl"
                      }
                      data-testid={`link-workshop-${workshop.slug}`}
                    >
                      {workshop.isPurchased
                        ? t("events.workshops.viewRegistration")
                        : workshop.availability === "available" ? t("events.common.viewDetails") : t("events.workshops.learnMore")}
                    </Button>
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

export default function Workshops() {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = t("events.workshops.docTitle", { site: site.name });
    return () => {
      document.title = previousTitle;
    };
  }, []);

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />
      <main className="flex-1 pt-16">
        <section className="border-b border-border/40 bg-card/20 py-20 md:py-28">
          <div className="container mx-auto max-w-5xl px-4 text-center">
            <p className="mb-4 text-sm font-medium uppercase tracking-[0.2em] text-primary">
              {site.name}
            </p>
            <h1 className="font-serif text-4xl md:text-6xl">{t("events.workshops.title")}</h1>
            <p className="mx-auto mt-6 max-w-2xl text-lg leading-relaxed text-muted-foreground md:text-xl">
              {t("events.workshops.intro")}
            </p>
          </div>
        </section>
        <div className="bg-foreground text-background">
          <WorkshopsList />
        </div>
      </main>
      <Footer />
    </div>
  );
}
