import { Separator } from "@/components/ui/separator"
import { Link } from "wouter"
import { site } from "@workspace/site-config"
import { getLocale, pick, setLocale, t, type Locale } from "@/i18n"

const LANGUAGES: { code: Locale; label: string }[] = [
  { code: "id", label: "Bahasa Indonesia" },
  { code: "en", label: "English" },
]

export function Footer() {
  const locale = getLocale()
  return (
    <footer className="bg-background py-12 md:py-16">
      <div className="container px-4 mx-auto max-w-6xl">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-12 mb-12">
          <div className="md:col-span-2">
            <h3 className="font-serif text-2xl font-medium text-foreground mb-4">{site.name}</h3>
            <p className="text-muted-foreground max-w-sm text-balance">{pick(site.tagline)}</p>
          </div>

          <div>
            <h4 className="font-medium text-foreground mb-4">{t("nav.footerNavigation")}</h4>
            <ul className="space-y-3 text-sm text-muted-foreground">
              <li><a href="#resources" className="hover:text-primary transition-colors">{t("nav.footerResources")}</a></li>
              {site.sections.blog && <li><Link href="/blog" className="hover:text-primary transition-colors">{t("nav.blog")}</Link></li>}
              {site.sections.workshops && <li><Link href="/workshops" className="hover:text-primary transition-colors">{t("nav.footerWorkshops")}</Link></li>}
              {site.sections.learningPass && <li><Link href="/learning-pass" className="hover:text-primary transition-colors">{t("nav.learningPass")}</Link></li>}
            </ul>
          </div>

          {site.externalLinks.length > 0 && (
            <div>
              <h4 className="font-medium text-foreground mb-4">{t("nav.footerExternal")}</h4>
              <ul className="space-y-3 text-sm text-muted-foreground">
                {site.externalLinks.map((link) => (
                  <li key={link.href}>
                    <a href={link.href} target="_blank" rel="noopener noreferrer" className="hover:text-foreground transition-colors">{pick(link.label)}</a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <Separator className="mb-8 border-border/60" />

        <div className="flex flex-col md:flex-row justify-between items-center gap-4 text-sm text-muted-foreground">
          <p>{t("nav.copyright", { year: new Date().getFullYear(), owner: site.owner })}</p>
          <div className="flex gap-6">
            <Link href="/kebijakan-privasi" className="hover:text-foreground transition-colors">{t("nav.privacy")}</Link>
            <Link href="/syarat-ketentuan" className="hover:text-foreground transition-colors">{t("nav.terms")}</Link>
          </div>
          <label className="flex items-center gap-2">
            <span>{t("common.language")}</span>
            <select
              value={locale}
              onChange={(e) => setLocale(e.target.value as Locale)}
              className="rounded-md border border-border bg-background px-2 py-1 text-foreground"
              data-testid="language-select"
            >
              {LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
            </select>
          </label>
        </div>
      </div>
    </footer>
  )
}
