import { useParams, Link } from "wouter";
import { Navbar } from "@/components/navbar";
import { Footer } from "@/components/footer";
import { ContentLoading } from "@/components/content-state";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  ArrowLeft,
  Video,
  Lock,
  Calendar,
  CalendarCheck,
  CalendarX,
  ExternalLink,
  User,
} from "lucide-react";
import NotFound from "@/pages/not-found";
import {
  getGetWorkshopQueryKey,
  useCancelWebinarReservation,
  useGetWorkshop,
  useReserveWebinar,
  type WorkshopDetail,
} from "@workspace/api-client-react";
import { useAuth } from "@clerk/react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "@/hooks/use-toast";
import { formatWebinarSchedule, getWebinarAccessLabel, getWorkshopAvailabilityLabel } from "@/lib/workshop-labels";
import { site } from "@workspace/site-config";
import { t } from "@/i18n";

export default function WebinarDetail() {
  const { webinarSlug } = useParams<{ webinarSlug: string }>();
  const { isLoaded: isAuthLoaded, userId } = useAuth();
  const queryClient = useQueryClient();
  const detailQueryKey = [...getGetWorkshopQueryKey(webinarSlug ?? ""), userId ?? "anonymous"] as const;
  const query = useGetWorkshop(webinarSlug ?? "", {
    query: {
      enabled: isAuthLoaded && Boolean(webinarSlug),
      queryKey: detailQueryKey,
      staleTime: 0,
      refetchOnMount: "always",
    },
    request: { credentials: "include" },
  });
  const webinar = query.data;
  const reserve = useReserveWebinar({ request: { credentials: "include" } });
  const cancelReservation = useCancelWebinarReservation({
    request: { credentials: "include" },
  });

  if (!isAuthLoaded || query.isLoading) {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <Navbar />
        <main className="flex-1 pt-16"><ContentLoading label={t("events.webinar.loading")} /></main>
        <Footer />
      </div>
    );
  }

  if (query.isError) {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <Navbar />
        <main className="flex-1 pt-16">
          <div className="flex min-h-[60vh] items-center justify-center px-4">
            <div className="max-w-md rounded-2xl border border-border/60 bg-card/60 p-8 text-center">
              <h1 className="text-2xl font-serif">{t("events.webinar.unavailableTitle")}</h1>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                {t("events.webinar.unavailableBody", { site: site.name })}
              </p>
              <Button onClick={() => void query.refetch()} className="mt-6 rounded-full" data-testid="button-retry-webinar">
                {t("events.common.retry")}
              </Button>
            </div>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  if (!webinar || webinar.eventType !== "webinar") return <NotFound />;

  const isSignedIn = isAuthLoaded && Boolean(userId);
  const isClosed = webinar.availability === "closed";
  const isMemberOnly = webinar.accessType === "member_only";
  const hasAccess = webinar.hasAccess;
  const signInHref = `/sign-in?returnTo=${encodeURIComponent(`/webinars/${webinar.slug}`)}`;
  const reservationPending = reserve.isPending || cancelReservation.isPending;

  const updateReservation = (isReserved: boolean) => {
    const mutation = isReserved ? cancelReservation : reserve;
    mutation.mutate(
      { slug: webinar.slug },
      {
        onSuccess: (reservation) => {
          queryClient.setQueryData<WorkshopDetail>(detailQueryKey, (current) =>
            current ? { ...current, isReserved: reservation.isReserved } : current,
          );
          toast({
            title: reservation.isReserved ? t("events.webinar.reservedTitle") : t("events.webinar.cancelledTitle"),
            description: reservation.isReserved
              ? t("events.webinar.reservedBody")
              : t("events.webinar.cancelledBody"),
          });
        },
        onError: () => {
          toast({
            title: t("events.webinar.updateErrorTitle"),
            description: t("events.webinar.updateErrorBody"),
            variant: "destructive",
          });
        },
      },
    );
  };

  const reservationControl = isSignedIn ? (
    <Button
      size="lg"
      variant={webinar.isReserved ? "outline" : "default"}
      className="h-14 rounded-full px-8 text-base"
      disabled={reservationPending}
      onClick={() => updateReservation(webinar.isReserved)}
      data-testid={webinar.isReserved ? "button-cancel-webinar-reservation" : "button-reserve-webinar"}
    >
      {webinar.isReserved ? (
        <><CalendarX className="mr-2 h-5 w-5" />{reservationPending ? t("events.webinar.cancelling") : t("events.webinar.cancel")}</>
      ) : (
        <><CalendarCheck className="mr-2 h-5 w-5" />{reservationPending ? t("events.webinar.saving") : t("events.webinar.reserve")}</>
      )}
    </Button>
  ) : (
    <Link href={signInHref}>
      <Button size="lg" className="h-14 rounded-full px-8 text-base" data-testid="button-signin-reservation">
        <CalendarCheck className="mr-2 h-5 w-5" /> {t("events.webinar.signInToReserve")}
      </Button>
    </Link>
  );

  return (
    <div className="flex flex-col min-h-screen bg-background">
      <Navbar />

      <main className="flex-1 pt-24 pb-24">
        <div className="bg-card/30 border-b border-border/50 pb-16">
          <div className="container px-4 mx-auto max-w-4xl pt-8">
            <Link href="/webinars" className="inline-flex items-center text-sm text-muted-foreground hover:text-primary transition-colors mb-8">
              <ArrowLeft className="w-4 h-4 mr-2" /> {t("events.webinar.back")}
            </Link>

            <div className="flex flex-wrap gap-3 mb-6">
              {isMemberOnly ? (
                <Badge className="bg-primary/10 text-primary border-transparent">
                  {getWebinarAccessLabel(webinar.accessType)}
                </Badge>
              ) : (
                <Badge className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-transparent">
                  {t("events.labels.free")}
                </Badge>
              )}
              <Badge variant="outline" className="border-border/80">
                {getWorkshopAvailabilityLabel(webinar.availability)}
              </Badge>
            </div>

            <h1 className="text-4xl md:text-5xl font-serif font-medium tracking-tight mb-6 text-balance" data-testid="text-webinar-title">
              {webinar.title}
            </h1>

            <p className="text-xl text-muted-foreground leading-relaxed mb-10 max-w-3xl text-pretty">
              {webinar.description}
            </p>

            <div className="flex flex-wrap items-center gap-6 text-sm text-foreground/80 mb-10 bg-background/50 p-4 rounded-xl border border-border/50 inline-flex">
              <div className="flex items-center gap-2"><Video className="w-4 h-4 text-muted-foreground" /> {webinar.format}</div>
              {webinar.hostName && (
                <div className="flex items-center gap-2"><User className="w-4 h-4 text-muted-foreground" /> {webinar.hostName}</div>
              )}
              {webinar.scheduledAt && (
                <div className="flex items-center gap-2"><Calendar className="w-4 h-4 text-muted-foreground" /> {formatWebinarSchedule(webinar.scheduledAt)}</div>
              )}
            </div>

            <div className="rounded-2xl border border-border/60 bg-background/60 p-6 sm:p-8">
              {!isAuthLoaded ? (
                <div className="h-14 bg-muted animate-pulse rounded-full w-48" />
              ) : (
                <>
                  {isClosed ? (
                    <div>
                       <h3 className="text-xl font-serif mb-2">{t("events.webinar.closedTitle")}</h3>
                       <p className="text-muted-foreground text-sm">{t("events.webinar.closedBody")}</p>
                       {webinar.isReserved && <div className="mt-5">{reservationControl}</div>}
                    </div>
                  ) : hasAccess ? (
                    <div className="space-y-8">
                      <div>
                        <h3 className="text-xl font-serif mb-3">{t("events.webinar.reservationTitle")}</h3>
                        <p className="mb-5 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                          {t("events.webinar.reservationBody")}
                        </p>
                        {reservationControl}
                      </div>
                      <div className="border-t border-border pt-8">
                      <h3 className="text-xl font-serif mb-4">{t("events.webinar.accessTitle")}</h3>
                      {webinar.meetingUrl ? (
                         <div className="space-y-4">
                           <a href={webinar.meetingUrl} target="_blank" rel="noopener noreferrer">
                              <Button size="lg" className="h-14 px-8 text-lg rounded-full shadow-md w-full sm:w-auto" data-testid="link-join-meeting">
                                {t("events.webinar.join")} <ExternalLink className="ml-2 w-5 h-5" />
                              </Button>
                           </a>
                           {webinar.meetingDetails && (
                             <div className="mt-4 p-4 rounded-xl bg-card border border-border text-sm text-muted-foreground">
                               <p className="font-medium text-foreground mb-1">{t("events.webinar.extraInfo")}</p>
                               <div className="whitespace-pre-wrap leading-relaxed">{webinar.meetingDetails}</div>
                             </div>
                           )}
                         </div>
                      ) : (
                         <div className="text-muted-foreground p-4 bg-muted/50 rounded-xl border border-border text-sm" data-testid="text-no-meeting-url">
                            {t("events.webinar.noMeetingUrl")}
                         </div>
                      )}
                      </div>
                    </div>
                  ) : (
                    <div>
                      <h3 className="text-xl font-serif mb-4 flex items-center gap-2">
                        <Lock className="w-5 h-5 text-primary" /> {t("events.webinar.lockedTitle")}
                      </h3>
                      <p className="text-muted-foreground mb-6 text-pretty">
                        {t("events.webinar.lockedBody")}
                      </p>
                      {!isSignedIn ? (
                        <Link href={signInHref}>
                          <Button size="lg" className="h-14 px-8 text-lg rounded-full shadow-md" data-testid="button-signin">
                            {t("events.webinar.signInToAccess")}
                          </Button>
                        </Link>
                      ) : site.sections.learningPass && (
                        <Link href="/learning-pass">
                          <Button size="lg" className="h-14 px-8 text-lg rounded-full shadow-md bg-primary text-primary-foreground" data-testid="button-learning-pass">
                            {t("events.webinar.getPass")}
                          </Button>
                        </Link>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
