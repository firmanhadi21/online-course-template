import { useAuth } from "@clerk/react"
import { useLocation } from "wouter"
import { useStartWorkshopCheckout } from "@workspace/api-client-react"
import { Button } from "@/components/ui/button"
import { toast } from "@/hooks/use-toast"
import { t } from "@/i18n"

export function WorkshopCheckoutButton({
  slug,
  label = t("events.workshop.checkoutLabel"),
  className,
  size = "lg",
}: {
  slug: string
  label?: string
  className?: string
  size?: "default" | "sm" | "lg"
}) {
  const { isLoaded, userId } = useAuth()
  const [, setLocation] = useLocation()
  const checkout = useStartWorkshopCheckout()

  const startCheckout = () => {
    const returnTo = `${window.location.pathname}${window.location.search}`
    if (!userId) {
      setLocation(`/sign-in?returnTo=${encodeURIComponent(returnTo)}`)
      return
    }

    checkout.mutate(
      { slug },
      {
        onSuccess: ({ redirectUrl }) => {
          window.sessionStorage.setItem("workshop-return-to", returnTo)
          window.location.assign(redirectUrl)
        },
        onError: () => {
          toast({
            title: t("events.common.checkoutErrorTitle"),
            description: t("events.common.checkoutErrorBody"),
            variant: "destructive",
          })
        },
      },
    )
  }

  return (
    <Button
      size={size}
      className={className}
      disabled={!isLoaded || checkout.isPending}
      onClick={startCheckout}
    >
      {!isLoaded
        ? t("events.common.loading")
        : checkout.isPending
          ? t("events.common.openingPayment")
          : userId
            ? label
            : t("events.common.signInToRegister")}
    </Button>
  )
}
