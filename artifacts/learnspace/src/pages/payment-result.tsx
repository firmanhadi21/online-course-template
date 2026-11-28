import { useEffect } from "react"
import { Link } from "wouter"
import { useQueryClient } from "@tanstack/react-query"
import { CheckCircle2, Clock3, XCircle } from "lucide-react"
import {
  getGetLearningPassPaymentQueryKey,
  getGetWorkshopPaymentQueryKey,
  useGetLearningPassPayment,
  useGetWorkshopPayment,
} from "@workspace/api-client-react"
import { Navbar } from "@/components/navbar"
import { Footer } from "@/components/footer"
import { ContentError, ContentLoading } from "@/components/content-state"
import { Button } from "@/components/ui/button"
import { formatIDR } from "@/lib/workshop-labels"
import { t } from "@/i18n"

function courseQueryPredicate(query: { queryKey: readonly unknown[] }) {
  return (
    typeof query.queryKey[0] === "string" &&
    query.queryKey[0].startsWith("/api/courses")
  )
}

function workshopQueryPredicate(query: { queryKey: readonly unknown[] }) {
  return (
    typeof query.queryKey[0] === "string" &&
    query.queryKey[0].startsWith("/api/workshops")
  )
}

function LearningPassResult({ orderId }: { orderId: string }) {
  const queryClient = useQueryClient()
  const paymentQuery = useGetLearningPassPayment(orderId, {
    query: {
      enabled: orderId.length > 0,
      queryKey: getGetLearningPassPaymentQueryKey(orderId),
      refetchInterval: (query) =>
        query.state.data?.status === "pending" ? 2_500 : false,
    },
  })
  const payment = paymentQuery.data

  useEffect(() => {
    if (payment?.status === "paid" && payment.hasAccess) {
      void queryClient.invalidateQueries({ predicate: courseQueryPredicate })
    }
  }, [payment?.hasAccess, payment?.status, queryClient])

  const savedReturnTo = window.sessionStorage.getItem("learning-pass-return-to")
  const continueTo =
    savedReturnTo && savedReturnTo.startsWith("/") ? savedReturnTo : "/learn"

  if (paymentQuery.isLoading) {
    return <ContentLoading label={t("pass.payment.checking")} />
  }

  if (paymentQuery.isError || !payment) {
    return <ContentError onRetry={() => void paymentQuery.refetch()} />
  }

  const isPaid = payment.status === "paid" && payment.hasAccess
  const isPending = payment.status === "pending"

  return (
    <section className="w-full max-w-xl rounded-3xl border border-border/60 bg-card p-8 text-center shadow-sm md:p-12">
      {isPaid ? (
        <CheckCircle2 className="mx-auto mb-6 h-14 w-14 text-emerald-600" />
      ) : isPending ? (
        <Clock3 className="mx-auto mb-6 h-14 w-14 text-amber-600" />
      ) : (
        <XCircle className="mx-auto mb-6 h-14 w-14 text-destructive" />
      )}
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">{t("pass.title")}</p>
      <h1 className="mt-3 font-serif text-3xl md:text-4xl">
        {isPaid
          ? t("pass.payment.passActive")
          : isPending
            ? t("pass.payment.pending")
            : t("pass.payment.failed")}
      </h1>
      <p className="mx-auto mt-4 max-w-md text-muted-foreground">
        {isPaid
          ? t("pass.payment.passPaidBody")
          : isPending
            ? t("pass.payment.pendingBody")
            : t("pass.payment.passFailedBody")}
      </p>
      <Link href={isPaid ? continueTo : "/learn"}>
        <Button className="mt-8" size="lg">
          {isPaid ? t("pass.payment.continueLearning") : isPending ? t("pass.payment.backToCatalog") : t("pass.payment.retry")}
        </Button>
      </Link>
    </section>
  )
}

function WorkshopResult({ orderId }: { orderId: string }) {
  const queryClient = useQueryClient()
  const paymentQuery = useGetWorkshopPayment(orderId, {
    query: {
      enabled: orderId.length > 0,
      queryKey: getGetWorkshopPaymentQueryKey(orderId),
      refetchInterval: (query) =>
        query.state.data?.status === "pending" ? 2_500 : false,
    },
  })
  const payment = paymentQuery.data

  useEffect(() => {
    if (payment?.status === "paid") {
      void queryClient.invalidateQueries({ predicate: workshopQueryPredicate })
    }
  }, [payment?.status, queryClient])

  const savedReturnTo = window.sessionStorage.getItem("workshop-return-to")
  const continueTo =
    savedReturnTo && savedReturnTo.startsWith("/") ? savedReturnTo : "/workshops"

  if (paymentQuery.isLoading) {
    return <ContentLoading label={t("pass.payment.checking")} />
  }

  if (paymentQuery.isError || !payment) {
    return <ContentError onRetry={() => void paymentQuery.refetch()} />
  }

  const isPaid = payment.status === "paid"
  const isPending = payment.status === "pending"

  return (
    <section className="w-full max-w-xl rounded-3xl border border-border/60 bg-card p-8 text-center shadow-sm md:p-12">
      {isPaid ? (
        <CheckCircle2 className="mx-auto mb-6 h-14 w-14 text-emerald-600" />
      ) : isPending ? (
        <Clock3 className="mx-auto mb-6 h-14 w-14 text-amber-600" />
      ) : (
        <XCircle className="mx-auto mb-6 h-14 w-14 text-destructive" />
      )}
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">{t("pass.payment.workshopKicker")}</p>
      <h1 className="mt-3 font-serif text-3xl md:text-4xl">
        {isPaid
          ? t("pass.payment.workshopPaid")
          : isPending
            ? t("pass.payment.pending")
            : t("pass.payment.failed")}
      </h1>
      <p className="mx-auto mt-4 max-w-md text-muted-foreground">
        {isPaid
          ? t("pass.payment.workshopPaidBody", { title: payment.workshopTitle, amount: formatIDR(payment.amount) })
          : isPending
            ? t("pass.payment.pendingBody")
            : t("pass.payment.workshopFailedBody")}
      </p>
      <Link href={isPaid ? continueTo : "/workshops"}>
        <Button className="mt-8" size="lg">
          {isPaid ? t("pass.payment.back") : isPending ? t("pass.payment.backToWorkshop") : t("pass.payment.retry")}
        </Button>
      </Link>
    </section>
  )
}

export default function PaymentResult() {
  const orderId = new URLSearchParams(window.location.search).get("order_id") ?? ""
  const isWorkshopOrder = orderId.startsWith("WS-")

  if (!orderId) {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <Navbar />
        <main className="flex flex-1 items-center justify-center px-4 pt-16">
          <div className="max-w-md text-center">
            <XCircle className="mx-auto mb-5 h-12 w-12 text-destructive" />
            <h1 className="font-serif text-3xl">{t("pass.payment.notFoundTitle")}</h1>
            <p className="mt-3 text-muted-foreground">{t("pass.payment.notFoundBody")}</p>
            <Link href="/learn"><Button className="mt-7">{t("pass.payment.openCatalog")}</Button></Link>
          </div>
        </main>
        <Footer />
      </div>
    )
  }

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />
      <main className="flex flex-1 items-center justify-center px-4 py-24">
        {isWorkshopOrder ? <WorkshopResult orderId={orderId} /> : <LearningPassResult orderId={orderId} />}
      </main>
      <Footer />
    </div>
  )
}
