import { Link } from "wouter"
import { site } from "@workspace/site-config"
import { Button } from "@/components/ui/button"
import { pick, t } from "@/i18n"

export function Hero() {
  return (
    <section className="relative pt-32 pb-20 md:pt-48 md:pb-24 overflow-hidden border-b border-border/30">
      {/* Decorative bg element */}
      <div className="absolute top-0 right-0 -translate-y-12 translate-x-1/3 w-[800px] h-[800px] rounded-full bg-primary/5 blur-3xl pointer-events-none" />
      <div className="absolute bottom-0 left-0 translate-y-1/3 -translate-x-1/3 w-[600px] h-[600px] rounded-full bg-secondary/40 blur-3xl pointer-events-none" />

      <div className="container px-4 md:px-6 mx-auto max-w-5xl relative z-10 text-center">
        <h1 className="text-5xl md:text-7xl font-serif font-medium tracking-tight text-balance text-foreground mb-8">
          {pick(site.hero.title)}<br/>
          <span className="text-primary italic">{pick(site.hero.highlight)}</span>
        </h1>

        <p className="mt-6 text-xl md:text-2xl text-muted-foreground max-w-2xl mx-auto text-balance leading-relaxed">
          {pick(site.hero.subtitle)}
        </p>

        <div className="mt-12 flex flex-col sm:flex-row items-center justify-center gap-4">
          <Link href="/learn">
            <Button size="lg" className="w-full sm:w-auto text-lg px-8 rounded-full h-14 shadow-md hover:shadow-lg transition-all">
              {t("nav.exploreCatalog")}
            </Button>
          </Link>
          {site.sections.workshops && (
            <Link href="/workshops">
              <Button size="lg" variant="outline" className="w-full sm:w-auto text-lg px-8 rounded-full h-14 bg-background/50 backdrop-blur-sm">
                {t("nav.seeWorkshops")}
              </Button>
            </Link>
          )}
        </div>
      </div>
    </section>
  )
}
