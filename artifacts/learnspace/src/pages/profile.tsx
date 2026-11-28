import { useEffect, useState, type FormEvent } from "react";
import { Link } from "wouter";
import { UserProfile, useUser } from "@clerk/react";
import { Bell, BookOpen, CalendarDays, Megaphone, Ticket } from "lucide-react";
import { Footer } from "@/components/footer";
import { Navbar } from "@/components/navbar";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/hooks/use-toast";
import { t } from "@/i18n";
import { site } from "@workspace/site-config";

type NotificationPreferences = {
  courseUpdates: boolean;
  workshopUpdates: boolean;
  productNews: boolean;
  membershipMessages: boolean;
};

const defaultPreferences: NotificationPreferences = {
  courseUpdates: true,
  workshopUpdates: true,
  productNews: false,
  membershipMessages: true,
};

function readNotificationPreferences(
  metadata: Record<string, unknown> | undefined,
): NotificationPreferences {
  const value = metadata?.notificationPreferences;
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return defaultPreferences;
  }

  const preferences = value as Record<string, unknown>;
  return {
    courseUpdates:
      typeof preferences.courseUpdates === "boolean"
        ? preferences.courseUpdates
        : defaultPreferences.courseUpdates,
    workshopUpdates:
      typeof preferences.workshopUpdates === "boolean"
        ? preferences.workshopUpdates
        : defaultPreferences.workshopUpdates,
    productNews:
      typeof preferences.productNews === "boolean"
        ? preferences.productNews
        : defaultPreferences.productNews,
    membershipMessages:
      typeof preferences.membershipMessages === "boolean"
        ? preferences.membershipMessages
        : defaultPreferences.membershipMessages,
  };
}

function NotificationPreferencesPage() {
  const { isLoaded, user } = useUser();
  const [preferences, setPreferences] =
    useState<NotificationPreferences>(defaultPreferences);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (user) {
      setPreferences(readNotificationPreferences(user.unsafeMetadata));
    }
  }, [user]);

  const options = [
    {
      key: "courseUpdates" as const,
      icon: BookOpen,
      title: t("account.notifications.courseUpdates"),
      description: t("account.notifications.courseUpdatesBody"),
    },
    {
      key: "workshopUpdates" as const,
      icon: CalendarDays,
      title: t("account.notifications.workshopUpdates"),
      description: t("account.notifications.workshopUpdatesBody"),
    },
    {
      key: "productNews" as const,
      icon: Megaphone,
      title: t("account.notifications.productNews", { site: site.name }),
      description: t("account.notifications.productNewsBody", { site: site.name }),
    },
    {
      key: "membershipMessages" as const,
      icon: Ticket,
      title: t("account.notifications.membershipMessages"),
      description: t("account.notifications.membershipMessagesBody", { site: site.name }),
    },
  ].filter(
    ({ key }) =>
      (key !== "workshopUpdates" || site.sections.workshops || site.sections.webinars) &&
      (key !== "membershipMessages" || site.sections.learningPass),
  );

  const savePreferences = async (event: FormEvent) => {
    event.preventDefault();
    if (!user) return;

    setIsSaving(true);
    try {
      await user.update({
        unsafeMetadata: {
          ...user.unsafeMetadata,
          notificationPreferences: preferences,
        },
      });
      toast({
        title: t("account.notifications.saved"),
        description: t("account.notifications.savedBody"),
      });
    } catch {
      toast({
        title: t("account.notifications.saveFailed"),
        description: t("account.notifications.saveFailedBody"),
        variant: "destructive",
      });
    } finally {
      setIsSaving(false);
    }
  };

  if (!isLoaded) {
    return <p className="p-6 text-muted-foreground">{t("account.notifications.loading")}</p>;
  }

  return (
    <form onSubmit={savePreferences} className="w-full max-w-2xl p-6 sm:p-8">
      <div className="mb-8">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">
          {t("account.notifications.eyebrow")}
        </p>
        <h2 className="mt-2 font-serif text-3xl">{t("account.notifications.title")}</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {t("account.notifications.body")}
        </p>
      </div>

      <div className="divide-y divide-border rounded-2xl border border-border bg-background">
        {options.map(({ key, icon: Icon, title, description }) => (
          <label
            key={key}
            className="flex cursor-pointer items-start gap-4 p-5 sm:items-center"
          >
            <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary sm:mt-0">
              <Icon className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-medium text-foreground">{title}</span>
              <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">
                {description}
              </span>
            </span>
            <Switch
              checked={preferences[key]}
              onCheckedChange={(checked) =>
                setPreferences((current) => ({ ...current, [key]: checked }))
              }
              aria-label={title}
            />
          </label>
        ))}
      </div>

      <Button type="submit" className="mt-6 rounded-full px-6" disabled={isSaving}>
        {isSaving ? t("account.notifications.saving") : t("account.notifications.save")}
      </Button>
    </form>
  );
}

export default function ProfilePage() {
  const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />
      <main className="flex-1 px-4 pb-20 pt-28 sm:px-6">
        <div className="mx-auto mb-10 max-w-5xl">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">
            {t("account.profile.eyebrow")}
          </p>
          <h1 className="mt-3 font-serif text-4xl sm:text-5xl">{t("account.profile.title")}</h1>
          <p className="mt-3 max-w-2xl text-muted-foreground">
            {t("account.profile.subtitle")}
          </p>
        </div>

        <p className="mx-auto mb-4 max-w-5xl text-sm text-muted-foreground">
          {t("account.profile.communityPrompt")} <Link href="/community" data-testid="link-profile-community" className="font-medium text-primary underline">{t("account.profile.connectDiscord")}</Link>
        </p>
        <div className="mx-auto max-w-5xl overflow-hidden rounded-3xl border border-border bg-card shadow-sm">
          <UserProfile
            routing="path"
            path={`${basePath}/profile`}
            appearance={{
              elements: {
                rootBox: "w-full",
                cardBox: "w-full max-w-none rounded-none bg-card shadow-none",
                card: "w-full bg-card shadow-none",
              },
            }}
          >
            <UserProfile.Page
              label={t("account.profile.notificationsTab")}
              url="notifications"
              labelIcon={<Bell className="h-4 w-4" />}
            >
              <NotificationPreferencesPage />
            </UserProfile.Page>
          </UserProfile>
        </div>
      </main>
      <Footer />
    </div>
  );
}