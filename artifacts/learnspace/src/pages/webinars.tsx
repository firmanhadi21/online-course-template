import { useEffect } from "react";
import { Footer } from "@/components/footer";
import { Navbar } from "@/components/navbar";
import { WebinarsList } from "@/components/webinars-list";
import { site } from "@workspace/site-config";
import { t } from "@/i18n";

export default function Webinars() {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = t("events.webinars.docTitle", { site: site.name });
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
            <h1 className="font-serif text-4xl md:text-6xl text-balance">{t("events.webinars.title")}</h1>
            <p className="mx-auto mt-6 max-w-2xl text-lg leading-relaxed text-muted-foreground md:text-xl text-pretty">
              {site.sections.learningPass ? t("events.webinars.intro") : t("events.webinars.introNoPass")}
            </p>
          </div>
        </section>
        <div className="bg-foreground text-background">
          <WebinarsList />
        </div>
      </main>
      <Footer />
    </div>
  );
}
