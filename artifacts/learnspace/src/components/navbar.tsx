import { Link } from "wouter"
import { site } from "@workspace/site-config"
import { Button } from "@/components/ui/button"
import { useCreatorAccess } from "@/hooks/use-creator-access"
import { useLearningPassAccess } from "@/hooks/use-learning-pass-access"
import { useProgress } from "@/hooks/use-progress"
import { t } from "@/i18n"

export function Navbar() {
  const { isCreator, isCreatorAccessResolved } = useCreatorAccess()
  const { hasAccess, isAccessResolved } = useLearningPassAccess()
  const {
    user,
    isAuthenticated,
    isAuthLoading,
    syncStatus,
    logout,
  } = useProgress()

  return (
    <header className="fixed top-0 inset-x-0 z-50 bg-background/90 backdrop-blur-md border-b border-border/40 transition-all duration-300">
      <div className="container mx-auto px-4 h-16 flex items-center justify-between max-w-6xl">
        <div className="flex items-center gap-8">
          <Link href="/" aria-label={t("nav.homeAria", { site: site.name })} className="shrink-0 hover:opacity-80 transition-opacity">
            <img src={`${import.meta.env.BASE_URL}${site.logo.path}?v=${site.logo.version}`} alt={site.name} className="h-9 w-auto" />
          </Link>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-foreground/80">
            <Link href="/learn" className="hover:text-primary transition-colors" data-testid="nav-link-catalog">{t("nav.catalog")}</Link>
            {site.sections.blog && <Link href="/blog" className="hover:text-primary transition-colors" data-testid="nav-link-blog">{t("nav.blog")}</Link>}
            {site.sections.workshops && <Link href="/workshops" className="hover:text-primary transition-colors" data-testid="nav-link-workshops">{t("nav.workshops")}</Link>}
            {site.sections.webinars && <Link href="/webinars" className="hover:text-primary transition-colors" data-testid="nav-link-webinars">{t("nav.webinars")}</Link>}
            {isAuthenticated && <Link href="/community" className="hover:text-primary transition-colors" data-testid="nav-link-community">{t("nav.community")}</Link>}
            {site.sections.learningPass && isAccessResolved && !hasAccess && (
              <Link href="/learning-pass" className="hover:text-primary transition-colors" data-testid="nav-link-learning-pass">{t("nav.learningPass")}</Link>
            )}
          </nav>
        </div>

        <div className="flex items-center gap-2 sm:gap-4">
          {!isAuthLoading && (
            isAuthenticated ? (
              <>
                <span className="hidden text-xs text-muted-foreground lg:inline">
                  {syncStatus === "syncing"
                    ? t("nav.syncing")
                    : syncStatus === "offline"
                      ? t("nav.offline")
                      : user?.firstName ? t("nav.syncedFor", { name: user.firstName }) : t("nav.synced")}
                </span>
                <Link href="/community" className="md:hidden" data-testid="nav-link-community-mobile">
                  <Button type="button" size="sm" variant="ghost" className="rounded-full text-foreground/80">{t("nav.community")}</Button>
                </Link>
                <Link href="/profile">
                  <Button type="button" size="sm" variant="ghost" className="rounded-full text-foreground/80 hover:text-foreground">
                    {t("nav.profile")}
                  </Button>
                </Link>
                {isCreatorAccessResolved && isCreator && (
                  <Link href="/creator">
                    <Button type="button" size="sm" variant="ghost" className="rounded-full text-foreground/80 hover:text-foreground">
                      {t("nav.creator")}
                    </Button>
                  </Link>
                )}
                <Button type="button" size="sm" variant="outline" className="rounded-full" onClick={logout}>
                  {t("nav.logout")}
                </Button>
              </>
            ) : (
              <Link href="/sign-in">
                <Button type="button" size="sm" variant="outline" className="rounded-full">
                  {t("nav.login")}
                </Button>
              </Link>
            )
          )}
          <Link href="/learn" className="hidden sm:block">
            <Button size="sm" className="rounded-full shadow-sm bg-foreground text-background hover:bg-foreground/90">
              {t("nav.startLearning")}
            </Button>
          </Link>
        </div>
      </div>
    </header>
  )
}
