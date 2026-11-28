import { Fragment, type ReactNode } from "react";
import { Link } from "wouter";
import { site } from "@workspace/site-config";
import { Footer } from "@/components/footer";
import { Navbar } from "@/components/navbar";
import { formatDate, t, type MessageKey } from "@/i18n";

/** Date the current version of both documents takes effect (YYYY-MM-DD). Update it whenever you change the text. */
const EFFECTIVE_DATE = "2026-11-28";

const brand = { site: site.name, owner: site.owner };
const hasEvents = site.sections.workshops || site.sections.webinars;
const hasAnalytics = Boolean(site.googleAnalyticsId);

/** Inline elements a legal string may reference as {name}. */
function token(name: string): ReactNode {
  switch (name) {
    case "contact":
      return <a href={`mailto:${site.contactEmail}`}>{site.contactEmail}</a>;
    case "privacyLink":
      return <Link href="/kebijakan-privasi">{t("legal.privacyLinkText")}</Link>;
    case "termsLink":
      return <Link href="/syarat-ketentuan">{t("legal.termsLinkText")}</Link>;
    case "passLink":
      return <Link href="/learning-pass">{t("legal.passLinkText")}</Link>;
    default:
      return `{${name}}`;
  }
}

/** Translate a legal string and render its **bold** and {token} markers. */
function R({ k }: { k: MessageKey }) {
  const parts = t(k, brand).split(/(\*\*[^*]+\*\*|\{\w+\})/);
  return (
    <>
      {parts.map((part, i) => {
        if (part.startsWith("**") && part.endsWith("**")) return <strong key={i}>{part.slice(2, -2)}</strong>;
        const match = /^\{(\w+)\}$/.exec(part);
        return <Fragment key={i}>{match ? token(match[1]) : part}</Fragment>;
      })}
    </>
  );
}

function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />
      <main className="flex-1 pt-16">
        <article className="container mx-auto max-w-3xl px-4 py-10 md:py-16">
          <p
            role="note"
            data-testid="legal-template-notice"
            className="mb-8 rounded-xl border border-primary/30 bg-primary/10 px-4 py-3 text-sm text-foreground"
          >
            {t("legal.templateNotice")}
          </p>
          <h1 className="font-serif text-4xl font-medium text-foreground">{title}</h1>
          <p className="mt-3 text-sm text-muted-foreground">
            {t("legal.effectiveSince", { date: formatDate(EFFECTIVE_DATE, { day: "numeric", month: "long", year: "numeric" }) })}
          </p>
          <div className="prose prose-stone dark:prose-invert prose-headings:font-serif prose-a:text-primary mt-10 max-w-none">
            {children}
          </div>
        </article>
      </main>
      <Footer />
    </div>
  );
}

export function PrivacyPage() {
  return (
    <LegalPage title={t("legal.privacy.title")}>
      <p><R k="legal.privacy.intro" /></p>

      <h2>{t("legal.privacy.collectHeading")}</h2>
      <ul>
        <li><R k="legal.privacy.collectAccount" /></li>
        <li><R k="legal.privacy.collectProgress" /></li>
        <li><R k="legal.privacy.collectPayments" /></li>
        {hasEvents && <li><R k="legal.privacy.collectEvents" /></li>}
        <li><R k="legal.privacy.collectDiscord" /></li>
        <li><R k="legal.privacy.collectEmail" /></li>
        {hasAnalytics && <li><R k="legal.privacy.collectAnalytics" /></li>}
      </ul>

      <h2>{t("legal.privacy.useHeading")}</h2>
      <ul>
        <li><R k="legal.privacy.use1" /></li>
        <li><R k="legal.privacy.use2" /></li>
        <li><R k="legal.privacy.use3" /></li>
        <li><R k="legal.privacy.use4" /></li>
      </ul>
      <p><R k="legal.privacy.noSale" /></p>

      <h2>{t("legal.privacy.processorsHeading")}</h2>
      <ul>
        <li><R k="legal.privacy.procClerk" /></li>
        <li><R k="legal.privacy.procMidtrans" /></li>
        <li><R k="legal.privacy.procResend" /></li>
        <li><R k="legal.privacy.procDiscord" /></li>
        <li><R k="legal.privacy.procHosting" /></li>
        {hasAnalytics && <li><R k="legal.privacy.procAnalytics" /></li>}
        <li><R k="legal.privacy.procEmbeds" /></li>
      </ul>
      <p><R k="legal.privacy.transfers" /></p>

      <h2>{t("legal.privacy.retentionHeading")}</h2>
      <p><R k="legal.privacy.retention" /></p>

      <h2>{t("legal.privacy.rightsHeading")}</h2>
      <p>
        <R k="legal.privacy.rights" />
        {hasAnalytics && <> <R k="legal.privacy.rightsAnalytics" /></>}
      </p>

      <h2>{t("legal.privacy.securityHeading")}</h2>
      <p><R k="legal.privacy.security" /></p>

      <h2>{t("legal.privacy.changesHeading")}</h2>
      <p><R k="legal.privacy.changes" /></p>
    </LegalPage>
  );
}

export function TermsPage() {
  return (
    <LegalPage title={t("legal.terms.title")}>
      <p><R k="legal.terms.intro" /></p>

      <h2>{t("legal.terms.accountHeading")}</h2>
      <p><R k="legal.terms.account" /></p>

      <h2>{t("legal.terms.freeHeading")}</h2>
      <p><R k="legal.terms.free" /></p>

      {site.sections.learningPass && (
        <>
          <h2>{t("legal.terms.passHeading")}</h2>
          <ul>
            <li><R k="legal.terms.pass1" /></li>
            <li><R k="legal.terms.pass2" /></li>
            <li><R k="legal.terms.pass3" /></li>
            <li><R k="legal.terms.pass4" /></li>
          </ul>
        </>
      )}

      {hasEvents && (
        <>
          <h2>{t("legal.terms.eventsHeading")}</h2>
          <p><R k="legal.terms.events" /></p>
        </>
      )}

      <h2>{t("legal.terms.paymentsHeading")}</h2>
      <p><R k="legal.terms.payments" /></p>

      <h2>{t("legal.terms.communityHeading")}</h2>
      <p><R k="legal.terms.community" /></p>

      <h2>{t("legal.terms.contentHeading")}</h2>
      <p><R k="legal.terms.content" /></p>

      <h2>{t("legal.terms.liabilityHeading")}</h2>
      <p><R k="legal.terms.liability" /></p>

      <h2>{t("legal.terms.changesHeading")}</h2>
      <p><R k="legal.terms.changes" /></p>
    </LegalPage>
  );
}
