import { useRef, useState, type FormEvent } from "react"
import { useAuth } from "@clerk/react"
import { Link, useLocation } from "wouter"
import { useQuoteLearningPass, useStartLearningPassCheckout, type LearningPassQuote } from "@workspace/api-client-react"
import { site } from "@workspace/site-config"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Check, Compass, MessagesSquare, Video, Wrench } from "lucide-react"
import { LEARNING_PASS_PRICE_LABEL, formatIDR } from "@/lib/workshop-labels"
import { useLearningPassAccess } from "@/hooks/use-learning-pass-access"
import { useFeatureFlags } from "@/hooks/use-feature-flags"
import { toast } from "@/hooks/use-toast"
import { getSafeReturnTo } from "@/lib/safe-return-to"
import { formatNumber, t } from "@/i18n"

/** Promo codes are offered only when site.config.ts sets one; the server refuses codes otherwise. */
const PROMO_ENABLED = site.learningPass.promoCode.trim().length > 0

export function LearningPassCheckoutButton({
  label = t("pass.checkout.buy"),
  className,
  promoCode,
  disabled = false,
}: {
  label?: string
  className?: string
  promoCode?: string
  disabled?: boolean
}) {
  const { isLoaded, userId } = useAuth()
  const { hasAccess, isAccessResolved } = useLearningPassAccess()
  const [, setLocation] = useLocation()
  const checkout = useStartLearningPassCheckout()
  const { payments } = useFeatureFlags()

  if (userId && (!isAccessResolved || hasAccess)) {
    return null
  }

  if (!payments) {
    return (
      <Button size="lg" className={className} disabled data-testid="button-checkout-unavailable">
        {t("pass.checkout.paymentsOff")}
      </Button>
    )
  }

  const startCheckout = () => {
    const currentPath = `${window.location.pathname}${window.location.search}${window.location.hash}`
    // Course and lesson calls-to-action first visit the purchase page so a promo can be applied.
    if (window.location.pathname !== "/learning-pass") {
      setLocation(`/learning-pass?returnTo=${encodeURIComponent(currentPath)}`)
      return
    }
    const returnTo = new URLSearchParams(window.location.search).has("returnTo")
      ? getSafeReturnTo(window.location.search)
      : "/learn"
    if (!userId) {
      setLocation(`/sign-in?returnTo=${encodeURIComponent(currentPath)}`)
      return
    }

    checkout.mutate({ data: promoCode ? { promoCode } : {} }, {
      onSuccess: ({ redirectUrl }) => {
        window.sessionStorage.setItem("learning-pass-return-to", returnTo)
        window.location.assign(redirectUrl)
      },
      onError: () => {
        toast({
          title: t("pass.checkout.errorTitle"),
          description: t("pass.checkout.errorBody"),
          variant: "destructive",
        })
      },
    })
  }

  return (
    <Button
      size="lg"
      className={className}
      disabled={disabled || !isLoaded || checkout.isPending}
      onClick={startCheckout}
    >
      {!isLoaded
        ? t("pass.checkout.loading")
        : checkout.isPending
          ? t("pass.checkout.opening")
          : userId
            ? label
            : t("pass.checkout.signInToBuy")}
    </Button>
  )
}

function PurchasePanel() {
  const [input, setInput] = useState("")
  const inputRef = useRef("")
  const [quote, setQuote] = useState<LearningPassQuote | null>(null)
  const [promoError, setPromoError] = useState("")
  const [needsSignIn, setNeedsSignIn] = useState(false)
  const quoteMutation = useQuoteLearningPass()
  const { isLoaded, userId } = useAuth()
  const { hasAccess, isAccessResolved } = useLearningPassAccess()

  const changePromo = (value: string) => {
    inputRef.current = value
    setInput(value)
    setQuote(null)
    setPromoError("")
    setNeedsSignIn(false)
    quoteMutation.reset()
  }

  const applyPromo = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const code = input.trim()
    if (!code) {
      setPromoError(t("pass.promo.enterFirst"))
      return
    }
    if (!userId) {
      setNeedsSignIn(true)
      setPromoError(t("pass.promo.signInToCheck"))
      return
    }
    setQuote(null)
    setPromoError("")
    quoteMutation.mutate({ data: { promoCode: code } }, {
      onSuccess: (result) => {
        if (inputRef.current.trim() !== code) return
        if (!result.promoCode || result.promoCode.toLowerCase() !== code.toLowerCase()) {
          setPromoError(t("pass.promo.notApplicable"))
          return
        }
        setQuote(result)
      },
      onError: (error) => {
        if (inputRef.current.trim() === code) {
          const unauthorized = typeof error === "object" && error !== null && "status" in error && Number(error.status) === 401
          setNeedsSignIn(unauthorized)
          setPromoError(unauthorized ? t("pass.promo.sessionExpired") : t("pass.promo.invalid"))
        }
      },
    })
  }

  if (userId && !isAccessResolved) {
    return <div className="space-y-4 py-8" aria-label={t("pass.panel.checkingStatus")}><div className="h-6 w-3/4 animate-pulse rounded bg-muted" /><div className="h-12 w-full animate-pulse rounded bg-muted" /></div>
  }
  if (hasAccess) {
    return <div className="py-4 text-center"><div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-primary/10 text-primary"><Check className="h-7 w-7" strokeWidth={2.5} /></div><h3 className="font-serif text-3xl">{t("pass.panel.activeTitle")}</h3><p className="mt-3 text-muted-foreground">{t("pass.panel.activeBody")}</p></div>
  }

  const needsApplication = PROMO_ENABLED && input.trim().length > 0 && !quote
  const price = (amount: number) => quote?.currency === site.currency || !quote ? formatIDR(amount) : `${quote.currency} ${formatNumber(amount)}`
  return (
    <>
      <div className="mb-7">
        <span className="text-sm font-medium uppercase tracking-[0.2em] text-primary">{t("pass.panel.feeLabel")}</span>
        {quote && quote.discountAmount > 0 && <span className="mt-3 block text-base text-muted-foreground line-through">{price(quote.standardAmount)}</span>}
        <span className="mt-3 block font-serif text-4xl tracking-tight" aria-live="polite">{quote ? price(quote.amount) : LEARNING_PASS_PRICE_LABEL}</span>
        <span className="mt-2 block text-lg text-muted-foreground">{t("pass.panel.oneTime")}</span>
        {quote && <p className="mt-3 rounded-lg bg-primary/10 px-4 py-3 text-sm text-primary" role="status">{t("pass.promo.applied", { code: quote.promoCode ?? "", amount: price(quote.discountAmount) })}</p>}
        <p className="mt-4 text-sm leading-relaxed text-muted-foreground">{t("pass.panel.feeNote")}</p>
      </div>
      {PROMO_ENABLED && (
        <form onSubmit={applyPromo} className="mb-6 min-w-0">
          <label htmlFor="learning-pass-promo" className="mb-2 block text-sm font-medium">{t("pass.promo.label")}</label>
          <div className="flex min-w-0 flex-wrap gap-2 min-[360px]:flex-nowrap">
            <input id="learning-pass-promo" type="text" autoComplete="off" maxLength={32} value={input} onChange={(event) => changePromo(event.target.value)} placeholder={t("pass.promo.placeholder")} aria-invalid={Boolean(promoError)} aria-describedby={promoError ? "learning-pass-promo-error" : undefined} className="min-w-0 flex-1 rounded-xl border border-border bg-background px-4 py-3 text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary" />
            <Button type="submit" variant="outline" disabled={!isLoaded || quoteMutation.isPending || !input.trim()} className="h-auto shrink-0 rounded-xl">{quoteMutation.isPending ? t("pass.promo.checking") : t("pass.promo.apply")}</Button>
          </div>
          {promoError && <p id="learning-pass-promo-error" role="alert" className="mt-2 text-sm text-destructive">{promoError}</p>}
          {isLoaded && input.trim() && (needsSignIn || !userId) && <Link href={`/sign-in?returnTo=${encodeURIComponent(`${window.location.pathname}${window.location.search}${window.location.hash}`)}`} className="mt-2 inline-block text-sm font-medium text-primary underline underline-offset-4">{t("pass.promo.signInLink")}</Link>}
          {needsApplication && !promoError && <p className="mt-2 text-xs text-muted-foreground">{t("pass.promo.applyFirst")}</p>}
        </form>
      )}
      <LearningPassCheckoutButton promoCode={quote?.promoCode ?? undefined} disabled={needsApplication || quoteMutation.isPending} className="h-14 w-full rounded-xl text-lg shadow-md transition-transform hover:scale-[1.02] active:scale-[0.98]" />
      <p className="mt-4 text-center text-sm text-muted-foreground">{t("pass.panel.secure")}</p>
    </>
  )
}

// `id` keeps the data-testid values stable across languages.
const differentiators = [
  { id: "dibuat", icon: Compass, title: t("pass.why.learnersTitle"), description: t("pass.why.learnersBody", { site: site.name }) },
  { id: "kemampuan", icon: Wrench, title: t("pass.why.skillsTitle"), description: t("pass.why.skillsBody") },
  { id: "mandiri", icon: MessagesSquare, title: t("pass.why.communityTitle"), description: t("pass.why.communityBody") },
  { id: "zoom", icon: Video, title: t("pass.why.liveTitle"), description: t("pass.why.liveBody") },
]

const features = [
  t("pass.features.topics"),
  t("pass.features.discussion"),
  t("pass.features.live"),
  t("pass.features.exclusive"),
  t("pass.features.code"),
  t("pass.features.notes"),
  t("pass.features.earlyAccess"),
  ...(site.sections.workshops && site.learningPass.workshopDiscountPercent > 0 ? [t("pass.features.workshopDiscount", { percent: site.learningPass.workshopDiscountPercent })] : []),
]

export function LearningPass() {
  return (
    <section id="learning-pass" className="py-24 md:py-32 relative">
      <div className="container mx-auto max-w-5xl min-w-0 px-4">
        <div className="grid min-w-0 grid-cols-1 items-center gap-10 md:grid-cols-2 md:gap-12 lg:gap-24">
          <div className="min-w-0">
            <h2 className="text-4xl md:text-5xl font-serif mb-6">{t("pass.title")}</h2>
            <p className="text-xl text-muted-foreground mb-8 leading-relaxed text-pretty">
              {t("pass.intro")}
            </p>
            <ul className="space-y-4 mb-10">
              {features.map((feature, i) => (
                 <li key={i} className="flex min-w-0 items-start gap-3">
                   <div className="mt-1 shrink-0 bg-primary/10 text-primary rounded-full p-1">
                    <Check className="w-4 h-4" strokeWidth={3} />
                  </div>
                   <span className="min-w-0 break-words text-lg text-foreground/90">{feature}</span>
                </li>
              ))}
            </ul>
          </div>

           <div className="relative min-w-0">
            {/* Background offset card for depth */}
             <div className="absolute inset-0 -z-10 translate-x-2 translate-y-2 rounded-2xl bg-secondary md:translate-x-4 md:translate-y-4" />
             <Card className="relative z-10 min-w-0 border-border bg-card p-5 shadow-xl min-[360px]:p-6 md:p-10">
              <PurchasePanel />
            </Card>
          </div>
        </div>

        <div className="mt-24 md:mt-32" data-testid="section-why-pass">
          <div className="mx-auto mb-12 max-w-2xl md:text-center">
            <h3 className="mb-5 font-serif text-3xl text-balance md:text-4xl">
              {t("pass.why.title", { site: site.name })}
            </h3>
            <p className="text-lg leading-relaxed text-pretty text-muted-foreground">
              {t("pass.why.body", { price: LEARNING_PASS_PRICE_LABEL })}
            </p>
          </div>

          <div className="grid gap-6 sm:grid-cols-2">
            {differentiators.map((item) => {
              const ItemIcon = item.icon
              return (
                <div
                  key={item.id}
                  className="rounded-2xl border border-border/60 bg-card/40 p-6 md:p-8"
                  data-testid={`card-why-pass-${item.id}`}
                >
                  <div className="mb-5 flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <ItemIcon className="size-5" />
                  </div>
                  <h4 className="mb-3 font-serif text-2xl text-balance">{item.title}</h4>
                  <p className="leading-relaxed text-pretty text-muted-foreground">
                    {item.description}
                  </p>
                </div>
              )
            })}
          </div>
        </div>
      </div>

    </section>
  )
}
