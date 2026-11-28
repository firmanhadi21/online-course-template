import { useParams, Link } from "wouter";
import { Navbar } from "@/components/navbar";
import { Footer } from "@/components/footer";
import { ContentLoading } from "@/components/content-state";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ArrowLeft, MonitorPlay, Users, CheckCircle2, AlertCircle } from "lucide-react";
import NotFound from "@/pages/not-found";
import { useGetWorkshop } from "@workspace/api-client-react";
import { useAuth } from "@clerk/react";
import { WorkshopCheckoutButton } from "@/components/workshop-checkout";
import {
  formatIDR,
  getWorkshopAvailabilityLabel,
  getWorkshopPricingLabel,
} from "@/lib/workshop-labels";
import { site } from "@workspace/site-config";
import { t } from "@/i18n";

export default function WorkshopDetail() {
  const { workshopSlug } = useParams<{ workshopSlug: string }>();
  const workshopQuery = useGetWorkshop(workshopSlug ?? "");
  const workshop = workshopQuery.data;
  const { isLoaded: isAuthLoaded, userId } = useAuth();

  if (workshopQuery.isLoading) {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <Navbar />
        <main className="flex-1 pt-16"><ContentLoading label={t("events.workshop.loading")} /></main>
        <Footer />
      </div>
    );
  }

  if (workshopQuery.isError) {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <Navbar />
        <main className="flex-1 pt-16">
          <div className="flex min-h-[60vh] items-center justify-center px-4">
            <div className="max-w-md rounded-2xl border border-border/60 bg-card/60 p-8 text-center">
              <h1 className="text-2xl font-serif">{t("events.workshop.unavailableTitle")}</h1>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                {t("events.workshop.unavailableBody", { site: site.name })}
              </p>
              <Button onClick={() => void workshopQuery.refetch()} className="mt-6 rounded-full">
                {t("events.common.retry")}
              </Button>
            </div>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  if (!workshop) return <NotFound />;

  const isSignedIn = isAuthLoaded && Boolean(userId);
  const isFree = workshop.standardPrice === 0;
  const isClosed = workshop.availability === "closed";
  const signInHref = `/sign-in?returnTo=${encodeURIComponent(`/workshops/${workshop.slug}`)}`;

  return (
    <div className="flex flex-col min-h-screen bg-background">
      <Navbar />

      <main className="flex-1 pt-24 pb-24">
        <div className="bg-card/30 border-b border-border/50 pb-16">
          <div className="container px-4 mx-auto max-w-4xl pt-8">
            <Link href="/workshops" className="inline-flex items-center text-sm text-muted-foreground hover:text-primary transition-colors mb-8">
              <ArrowLeft className="w-4 h-4 mr-2" /> {t("events.workshop.back")}
            </Link>

            <div className="flex flex-wrap gap-3 mb-6">
              <Badge className={workshop.pricingType === "paid"
                ? "bg-purple-500/10 text-purple-600 dark:text-purple-400 border-transparent"
                : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-transparent"
              }>
                {getWorkshopPricingLabel(workshop.pricingType)}
              </Badge>
              <Badge variant="outline" className="border-border/80">
                {getWorkshopAvailabilityLabel(workshop.availability)}
              </Badge>
            </div>

            <h1 className="text-4xl md:text-5xl font-serif font-medium tracking-tight mb-6 text-balance">
              {workshop.title}
            </h1>

            <p className="text-xl text-muted-foreground leading-relaxed mb-10 max-w-3xl text-pretty">
              {workshop.description}
            </p>

            <div className="flex flex-wrap items-center gap-6 text-sm text-foreground/80 mb-10 bg-background/50 p-4 rounded-xl border border-border/50 inline-flex">
              <div className="flex items-center gap-2"><MonitorPlay className="w-4 h-4 text-muted-foreground" /> {workshop.format}</div>
              {workshop.capacity !== null && (
                <div className="flex items-center gap-2"><Users className="w-4 h-4 text-muted-foreground" /> {t("events.workshop.capacity", { count: workshop.capacity })}</div>
              )}
            </div>

            <div className="rounded-2xl border border-border/60 bg-background/60 p-6 sm:p-8">
              <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  {isFree ? (
                    <div className="text-3xl font-serif">{t("events.labels.free")}</div>
                  ) : workshop.hasLearningPassDiscount ? (
                    <div>
                      <div className="text-sm text-muted-foreground line-through">{formatIDR(workshop.standardPrice)}</div>
                      <div className="text-3xl font-serif text-emerald-600 dark:text-emerald-400">{formatIDR(workshop.discountedPrice)}</div>
                      <div className="mt-1 flex items-center gap-1.5 text-sm text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="w-4 h-4" /> {t("events.workshop.discountApplied", { percent: workshop.discountPercent })}
                      </div>
                    </div>
                  ) : (
                    <div className="text-3xl font-serif">{formatIDR(workshop.standardPrice)}</div>
                  )}
                </div>

                {!isAuthLoaded ? (
                  <Button size="lg" disabled className="h-14 px-8 text-lg rounded-full shadow-md">
                    {t("events.common.loading")}
                  </Button>
                ) : workshop.isPurchased ? (
                  <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-medium">
                    <CheckCircle2 className="w-5 h-5" /> {t("events.workshop.registered")}
                  </div>
                ) : isClosed ? (
                  <Button size="lg" disabled className="h-14 px-8 text-lg rounded-full shadow-md">
                    {t("events.workshop.registrationClosed")}
                  </Button>
                ) : isFree ? (
                  <p className="text-sm text-muted-foreground max-w-xs">
                    {t("events.workshop.freeNote", { site: site.name })}
                  </p>
                ) : !isSignedIn ? (
                  <Link href={signInHref}>
                    <Button size="lg" className="h-14 px-8 text-lg rounded-full shadow-md">
                      {t("events.common.signInToRegister")}
                    </Button>
                  </Link>
                ) : (
                  <WorkshopCheckoutButton
                    slug={workshop.slug}
                    label={t("events.workshop.registerFor", { price: formatIDR(workshop.discountedPrice) })}
                    className="h-14 px-8 text-lg rounded-full shadow-md"
                  />
                )}
              </div>

              {site.sections.learningPass && site.learningPass.workshopDiscountPercent > 0 && workshop.pricingType === "paid" && !workshop.hasLearningPassDiscount && !workshop.isPurchased && !isFree && (
                <div className="mt-5 flex items-start gap-3 rounded-xl border border-purple-500/20 bg-purple-500/[0.05] p-4 text-sm text-muted-foreground">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-purple-600 dark:text-purple-400" />
                  <p>{t("events.workshop.passDiscountHint", { percent: site.learningPass.workshopDiscountPercent })}</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
