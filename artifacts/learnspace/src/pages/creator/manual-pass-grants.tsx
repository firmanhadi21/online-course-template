import { useEffect, useState, type FormEvent } from "react"
import { Link, useLocation } from "wouter"
import { useQueryClient } from "@tanstack/react-query"
import { ArrowLeft, ArrowRight, Check, Clock3, MailPlus, RefreshCw, ShieldAlert, Ticket } from "lucide-react"
import { getListManualPassGrantsQueryKey, useCreateManualPassGrant, useListManualPassGrants, type ManualPassGrant } from "@workspace/api-client-react"
import { site } from "@workspace/site-config"
import { Button } from "@/components/ui/button"
import { useProgress } from "@/hooks/use-progress"
import { t, intlLocale } from "@/i18n"

function statusOf(error: unknown) {
  return typeof error === "object" && error !== null && "status" in error
    ? Number((error as { status: unknown }).status) : undefined
}

function dateLabel(value: string | null) {
  if (!value) return t("creator.passGrants.notActivated")
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? t("creator.passGrants.dateUnavailable") : new Intl.DateTimeFormat(intlLocale(), { dateStyle: "medium", timeStyle: "short" }).format(date)
}

function GrantRow({ grant }: { grant: ManualPassGrant }) {
  const active = grant.status === "active"
  return (
    <li className="flex flex-col gap-4 border-b border-white/10 px-5 py-5 last:border-0 sm:flex-row sm:items-center sm:justify-between sm:px-7">
      <div className="min-w-0">
        <p className="break-all font-medium text-[#F3F2E9]">{grant.email}</p>
        <p className="mt-1 text-xs text-[#A7A69C]">{t("creator.passGrants.created", { date: dateLabel(grant.createdAt) })} <span className="mx-1">·</span> #{grant.id}</p>
      </div>
      <div className="flex shrink-0 items-center gap-3 sm:text-right">
        <div>
          <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${active ? "bg-[#46684F]/25 text-[#A8D9AD]" : "bg-[#AB7747]/20 text-[#EAC398]"}`}>
            {active ? <Check className="h-3.5 w-3.5" /> : <Clock3 className="h-3.5 w-3.5" />}
            {active ? t("creator.passGrants.active") : t("creator.passGrants.pending")}
          </span>
          <p className="mt-1 text-xs text-[#A7A69C]">{active ? t("creator.passGrants.activeSince", { date: dateLabel(grant.activatedAt) }) : t("creator.passGrants.waitingVerification")}</p>
        </div>
      </div>
    </li>
  )
}

export default function ManualPassGrants() {
  const { isAuthLoading, isAuthenticated } = useProgress()
  const [, setLocation] = useLocation()
  const queryClient = useQueryClient()
  const [email, setEmail] = useState("")
  const [errorMessage, setErrorMessage] = useState("")
  const [created, setCreated] = useState<ManualPassGrant | null>(null)
  const grantsQuery = useListManualPassGrants({ query: { enabled: isAuthenticated && !isAuthLoading, queryKey: getListManualPassGrantsQueryKey() } })
  const createGrant = useCreateManualPassGrant()

  useEffect(() => {
    if (!isAuthLoading && !isAuthenticated) setLocation("/sign-in?returnTo=/creator/learning-pass")
  }, [isAuthLoading, isAuthenticated, setLocation])

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!email.trim()) {
      setErrorMessage(t("creator.passGrants.emailRequired"))
      return
    }
    setErrorMessage("")
    setCreated(null)
    createGrant.mutate({ data: { email: email.trim().toLowerCase() } }, {
      onSuccess: (grant) => {
        setCreated(grant)
        setEmail("")
        void queryClient.invalidateQueries({ queryKey: getListManualPassGrantsQueryKey() })
      },
      onError: (error) => {
        const status = statusOf(error)
        setErrorMessage(status === 403 ? t("creator.passGrants.error403") : status === 409 ? t("creator.passGrants.error409") : status === 400 ? t("creator.passGrants.error400") : status === 503 ? t("creator.passGrants.error503") : t("creator.passGrants.errorGeneric"))
      },
    })
  }

  return (
    <div className="min-h-[100dvh] bg-[#1F201C] text-[#F3F2E9]">
      <header className="border-b border-white/10 bg-[#1F201C]/95">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4">
          <Link href="/creator" className="font-serif text-xl font-semibold tracking-tight hover:text-[#E5836D]">{site.name} <span className="text-[#BF5A46]">{t("creator.passGrants.brandSuffix")}</span></Link>
          <Link href="/learning-pass" className="text-sm text-[#A7A69C] transition-colors hover:text-[#F3F2E9]">{t("creator.passGrants.viewPublic")} <ArrowRight className="ml-1 inline h-4 w-4" /></Link>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 pb-24 pt-10">
        <Link href="/creator" className="inline-flex items-center gap-2 text-sm text-[#A7A69C] hover:text-[#F3F2E9]"><ArrowLeft className="h-4 w-4" /> {t("creator.passGrants.backToCollection")}</Link>
        <div className="mt-10 border-b border-white/10 pb-10">
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#E5836D]">{t("creator.passGrants.eyebrow")}</p>
          <h1 className="mt-3 font-serif text-4xl leading-tight sm:text-5xl">{t("creator.passGrants.title")}</h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-[#A7A69C]">{t("creator.passGrants.subtitle")}</p>
        </div>

        {isAuthLoading ? <div className="mt-10 h-52 animate-pulse rounded-2xl bg-[#282924]" /> : grantsQuery.isError && statusOf(grantsQuery.error) === 403 ? (
          <div className="mt-10 max-w-xl rounded-2xl border border-[#BF5A46]/30 bg-[#BF5A46]/10 p-8">
            <ShieldAlert className="mb-5 h-8 w-8 text-[#E5836D]" />
            <h2 className="font-serif text-2xl">{t("creator.passGrants.restrictedTitle")}</h2>
            <p className="mt-2 text-[#C4C1B7]">{t("creator.passGrants.restrictedBody")}</p>
            <Link href="/creator" className="mt-6 inline-flex items-center gap-2 text-sm text-[#E5836D] hover:underline">{t("creator.passGrants.backToWorkspace")} <ArrowRight className="h-4 w-4" /></Link>
          </div>
        ) : (
          <div className="mt-10 grid items-start gap-8 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
            <section className="rounded-2xl border border-white/10 bg-[#282924] p-6 sm:p-8" aria-labelledby="grant-heading">
              <div className="mb-7 flex h-11 w-11 items-center justify-center rounded-full bg-[#BF5A46]/15 text-[#E5836D]"><MailPlus className="h-5 w-5" /></div>
              <h2 id="grant-heading" className="font-serif text-2xl">{t("creator.passGrants.grantTitle")}</h2>
              <p className="mt-2 text-sm leading-relaxed text-[#A7A69C]">{t("creator.passGrants.grantBody", { site: site.name })}</p>
              <form onSubmit={submit} className="mt-7 space-y-4">
                <div>
                  <label htmlFor="grant-email" className="mb-2 block text-sm font-medium">{t("creator.passGrants.emailLabel")}</label>
                  <input id="grant-email" type="email" required maxLength={320} autoComplete="email" placeholder={t("creator.passGrants.emailPlaceholder")} value={email} onChange={(event) => { setEmail(event.target.value); setErrorMessage(""); setCreated(null) }} aria-invalid={Boolean(errorMessage)} aria-describedby={errorMessage ? "grant-error" : undefined} className="w-full rounded-xl border border-white/15 bg-[#1F201C] px-4 py-3 text-[#F3F2E9] placeholder:text-[#77786F] outline-none focus-visible:ring-2 focus-visible:ring-[#E5836D]" />
                </div>
                {errorMessage && <p id="grant-error" role="alert" className="rounded-lg bg-[#BF5A46]/15 px-4 py-3 text-sm text-[#F5B19F]">{errorMessage}</p>}
                {created && <p role="status" className="rounded-lg bg-[#46684F]/25 px-4 py-3 text-sm text-[#B8DABD]">{created.status === "active" ? t("creator.passGrants.createdActive", { email: created.email }) : t("creator.passGrants.createdPending", { email: created.email })}</p>}
                <Button type="submit" disabled={createGrant.isPending} className="h-12 w-full rounded-xl border-0 bg-[#BF5A46] text-[#FFF8F2] hover:bg-[#A94C39]">{createGrant.isPending ? t("creator.passGrants.submitting") : t("creator.passGrants.submit")}</Button>
              </form>
            </section>

            <section aria-labelledby="grant-list-heading">
              <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
                <div><p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#E5836D]">{t("creator.passGrants.historyEyebrow")}</p><h2 id="grant-list-heading" className="mt-2 font-serif text-2xl">{t("creator.passGrants.historyTitle")}</h2></div>
                <button type="button" onClick={() => void grantsQuery.refetch()} disabled={grantsQuery.isFetching} className="inline-flex items-center gap-2 rounded-full border border-white/15 px-4 py-2 text-sm text-[#C4C1B7] transition-colors hover:bg-white/5 hover:text-[#F3F2E9] disabled:opacity-50"><RefreshCw className="h-4 w-4" /> {t("creator.passGrants.reload")}</button>
              </div>
              {grantsQuery.isLoading ? <div className="space-y-2" aria-label={t("creator.passGrants.loadingList")}>{[1, 2, 3].map((n) => <div key={n} className="h-20 animate-pulse rounded-xl bg-[#282924]" />)}</div>
                : grantsQuery.isError ? <div className="rounded-2xl border border-[#BF5A46]/30 bg-[#BF5A46]/10 p-7"><p role="alert" className="text-[#F5B19F]">{t("creator.passGrants.listFailed")}</p><Button type="button" variant="outline" onClick={() => void grantsQuery.refetch()} className="mt-5 border-white/20 bg-transparent text-[#F3F2E9] hover:bg-white/10">{t("creator.passGrants.retry")}</Button></div>
                : !grantsQuery.data?.length ? <div className="rounded-2xl border border-dashed border-white/15 bg-[#282924]/50 px-8 py-14 text-center"><Ticket className="mx-auto mb-5 h-9 w-9 text-[#E5836D]" /><h3 className="font-serif text-xl">{t("creator.passGrants.emptyTitle")}</h3><p className="mx-auto mt-2 max-w-sm text-sm text-[#A7A69C]">{t("creator.passGrants.emptyBody")}</p></div>
                : <ul className="overflow-hidden rounded-2xl border border-white/10 bg-[#282924]">{grantsQuery.data.map((grant) => <GrantRow key={grant.id} grant={grant} />)}</ul>}
            </section>
          </div>
        )}
      </main>
    </div>
  )
}
