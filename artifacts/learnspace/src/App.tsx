import { type ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  ClerkProvider,
  Show,
  SignIn,
  SignUp,
  useAuth,
  useClerk,
} from '@clerk/react';
import { publishableKeyFromHost } from '@clerk/react/internal';
import { shadcn } from '@clerk/themes';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import NotFound from '@/pages/not-found';
import Home from '@/pages/home';
import Catalogue from '@/pages/learn';
import CourseOverview from '@/pages/course';
import LessonReader from '@/pages/lesson';
import CreatorDashboard from '@/pages/creator/dashboard';
import AdminUsersPage from '@/pages/admin/users';
import AdminCourseAnnouncementsPage from '@/pages/admin/course-announcements';
import AdminMemberMessagesPage from '@/pages/admin/member-messages';
import ManualPassGrants from '@/pages/creator/manual-pass-grants';
import CreatorEditor from '@/pages/creator/editor';
import PaymentResult from '@/pages/payment-result';
import Workshops from '@/pages/workshops';
import WorkshopDetail from '@/pages/workshop';
import Webinars from '@/pages/webinars';
import WebinarDetail from '@/pages/webinar';
import Blog from '@/pages/blog';
import BlogPost from '@/pages/blog-post';
import CreatorBlogDashboard from '@/pages/creator/blog-dashboard';
import CreatorBlogEditor from '@/pages/creator/blog-editor';
import CreatorWorkshopDashboard from '@/pages/creator/workshop-dashboard';
import CreatorWorkshopEditor from '@/pages/creator/workshop-editor';
import LearningPassPage from '@/pages/learning-pass';
import { PrivacyPage, TermsPage } from '@/pages/legal';
import ProfilePage from '@/pages/profile';
import CommunityPage from '@/pages/community';
import AdminDiscordPage from '@/pages/admin/discord';
import { ProgressProvider } from '@/hooks/use-progress';
import { getSafeReturnTo } from '@/lib/safe-return-to';
import { RequireAuth } from '@/components/require-auth';
import { site } from '@workspace/site-config';
import { getLocale, t } from '@/i18n';

import {
  Route,
  Redirect,
  Switch,
  useLocation,
  Router as WouterRouter,
} from 'wouter';

const queryClient = new QueryClient();
const clerkPubKey = publishableKeyFromHost(
  window.location.hostname,
  import.meta.env.VITE_CLERK_PUBLISHABLE_KEY,
);
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;
const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');

if (!clerkPubKey) {
  throw new Error(t('common.missingClerkKey'));
}

function stripBase(path: string): string {
  return basePath && path.startsWith(basePath)
    ? path.slice(basePath.length) || '/'
    : path;
}

const clerkAppearance = {
  theme: shadcn,
  cssLayerName: 'clerk',
  options: {
    logoPlacement: 'inside' as const,
    logoLinkUrl: basePath || '/',
    logoImageUrl: `${window.location.origin}${basePath}/${site.logo.path}?v=${site.logo.version}`,
  },
  variables: {
    colorPrimary: '#bf5a46',
    colorForeground: '#1f1f1d',
    colorMutedForeground: '#746f68',
    colorDanger: '#b42318',
    colorBackground: '#fffdf9',
    colorInput: '#fffaf4',
    colorInputForeground: '#1f1f1d',
    colorNeutral: '#e2ddd1',
    fontFamily: 'DM Sans, sans-serif',
    borderRadius: '0.75rem',
  },
  elements: {
    rootBox: 'w-full flex justify-center',
    cardBox: 'bg-card rounded-2xl w-[440px] max-w-full overflow-hidden',
    card: '!shadow-none !border-0 !bg-transparent !rounded-none',
    footer: '!shadow-none !border-0 !bg-transparent !rounded-none',
    headerTitle: 'text-foreground',
    headerSubtitle: 'text-muted-foreground',
    socialButtonsBlockButtonText: 'text-foreground',
    formFieldLabel: 'text-foreground',
    footerActionLink: 'text-primary',
    footerActionText: 'text-muted-foreground',
    dividerText: 'text-muted-foreground',
    identityPreviewEditButton: 'text-primary',
    formFieldSuccessText: 'text-green-700',
    alertText: 'text-foreground',
    logoBox: 'mb-2',
    logoImage: 'max-h-10',
    socialButtonsBlockButton: 'border-border bg-background hover:bg-muted',
    formButtonPrimary: 'bg-primary text-primary-foreground hover:bg-primary/90',
    formFieldInput: 'border-border bg-background text-foreground',
    footerAction: 'text-muted-foreground',
    dividerLine: 'bg-border',
    alert: 'border-border bg-muted',
    otpCodeFieldInput: 'border-border bg-background text-foreground',
    formFieldRow: 'text-foreground',
    main: 'bg-transparent',
  },
};

function SignInPage() {
  const returnTo = getSafeReturnTo(window.location.search);
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background px-4">
      <SignIn
        routing="path"
        path={`${basePath}/sign-in`}
        signUpUrl={`${basePath}/sign-up`}
        fallbackRedirectUrl={returnTo}
      />
    </div>
  );
}

function SignUpPage() {
  const returnTo = getSafeReturnTo(window.location.search);
  const isInvitation = new URLSearchParams(window.location.search).has('__clerk_ticket');
  const { isLoaded, isSignedIn } = useAuth();
  const { signOut } = useClerk();
  const [switchingAccount, setSwitchingAccount] = useState(false);
  const [switchError, setSwitchError] = useState('');

  async function continueInvitation() {
    setSwitchingAccount(true);
    setSwitchError('');
    try {
      // Keep Clerk's one-time invitation ticket on the destination URL.
      await signOut({ redirectUrl: window.location.href });
    } catch {
      setSwitchError(t('common.auth.signOutFailed'));
      setSwitchingAccount(false);
    }
  }

  if (isInvitation && !isLoaded) {
    return <div className="flex min-h-[100dvh] items-center justify-center bg-background px-4">{t('common.auth.preparingInvitation')}</div>;
  }

  if (isInvitation && isSignedIn) {
    return (
      <main className="flex min-h-[100dvh] items-center justify-center bg-background px-4">
        <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8">
          <h1 className="text-2xl font-semibold text-foreground">{t('common.auth.invitationTitle')}</h1>
          <p className="mt-3 text-muted-foreground">
            {t('common.auth.invitationOtherAccount')}
          </p>
          {switchError && <p role="alert" className="mt-4 text-sm text-destructive">{switchError}</p>}
          <button
            type="button"
            disabled={switchingAccount}
            onClick={() => void continueInvitation()}
            className="mt-6 w-full rounded-xl bg-primary px-4 py-3 font-medium text-primary-foreground disabled:opacity-60"
          >
            {switchingAccount ? t('common.auth.switchingAccount') : t('common.auth.signOutAndContinue')}
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="flex min-h-[100dvh] flex-col items-center justify-center bg-background px-4 py-8">
      {isInvitation && (
        <div className="mb-5 w-[440px] max-w-full text-center">
          <h1 className="text-2xl font-semibold text-foreground">{t('common.auth.invitationTitle')}</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {t('common.auth.invitationHint')}
          </p>
        </div>
      )}
      <SignUp
        routing="path"
        path={`${basePath}/sign-up`}
        signInUrl={`${basePath}/sign-in`}
        fallbackRedirectUrl={returnTo}
      />
    </main>
  );
}

function ClerkQueryClientCacheInvalidator() {
  const { addListener } = useClerk();
  const previousUserId = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    const unsubscribe = addListener(({ user }) => {
      const userId = user?.id ?? null;
      if (
        previousUserId.current !== undefined &&
        previousUserId.current !== userId
      ) {
        queryClient.clear();
      }
      previousUserId.current = userId;
    });
    return unsubscribe;
  }, [addListener]);

  return null;
}

function HomeRedirect() {
  return (
    <>
      <Show when="signed-in">
        <Redirect to="/learn" />
      </Show>
      <Show when="signed-out">
        <Home />
      </Show>
    </>
  );
}

function ProtectedRoute({ component: Component, ...rest }: { component: React.ElementType, path?: string }) {
  return (
    <Route {...rest}>
      {(params) => (
        <RequireAuth>
          <Component {...params} />
        </RequireAuth>
      )}
    </Route>
  );
}

function Router() {
  return (
    <RoutedErrorBoundary>
      <Switch>
        <Route path="/" component={HomeRedirect} />
        <Route path="/sign-in/*?" component={SignInPage} />
        <Route path="/sign-up/*?" component={SignUpPage} />
        <ProtectedRoute path="/checkout/result" component={PaymentResult} />

        <Route path="/learn" component={Catalogue} />
        <Route path="/blog" component={Blog} />
        <Route path="/blog/:slug" component={BlogPost} />
        <Route path="/training">
          <Redirect to="/workshops" />
        </Route>
        <Route path="/workshops" component={Workshops} />
        <Route path="/workshops/:workshopSlug" component={WorkshopDetail} />
        <Route path="/webinars" component={Webinars} />
        <Route path="/webinars/:webinarSlug" component={WebinarDetail} />
        <Route path="/learning-pass" component={LearningPassPage} />
        <Route path="/kebijakan-privasi" component={PrivacyPage} />
        <Route path="/syarat-ketentuan" component={TermsPage} />
        <ProtectedRoute path="/profile/*?" component={ProfilePage} />
        <ProtectedRoute path="/community" component={CommunityPage} />
        <ProtectedRoute path="/admin/discord" component={AdminDiscordPage} />
        <ProtectedRoute path="/admin/users" component={AdminUsersPage} />
        <ProtectedRoute path="/admin/course-announcements" component={AdminCourseAnnouncementsPage} />
        <ProtectedRoute path="/admin/member-messages" component={AdminMemberMessagesPage} />
        <ProtectedRoute path="/creator" component={CreatorDashboard} />
        <ProtectedRoute path="/creator/learning-pass" component={ManualPassGrants} />
        <ProtectedRoute path="/creator/blog" component={CreatorBlogDashboard} />
        <ProtectedRoute path="/creator/blog/:slug" component={CreatorBlogEditor} />
        <ProtectedRoute path="/creator/workshops" component={CreatorWorkshopDashboard} />
        <ProtectedRoute path="/creator/workshops/:slug" component={CreatorWorkshopEditor} />
        <ProtectedRoute path="/creator/:slug" component={CreatorEditor} />
        <Route path="/course/:courseSlug" component={CourseOverview} />
        <ProtectedRoute path="/course/:courseSlug/lesson/:lessonSlug" component={LessonReader} />

        <Route component={NotFound} />
      </Switch>
    </RoutedErrorBoundary>
  );
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function ClerkProviderWithRoutes() {
  const [, setLocation] = useLocation();

  return (
    <ClerkProvider
      publishableKey={clerkPubKey}
      proxyUrl={clerkProxyUrl}
      appearance={clerkAppearance}
      signInUrl={`${basePath}/sign-in`}
      signUpUrl={`${basePath}/sign-up`}
      // Clerk's widgets are English by default; this hand-written Indonesian set applies only in Indonesian.
      // (@clerk/localizations is not installed, so there is no packaged idID/enGB to switch between.)
      localization={getLocale() !== 'id' ? undefined : {
        locale: 'id-ID',
        backButton: 'Kembali',
        formButtonPrimary: 'Lanjutkan',
        formFieldLabel__emailAddress: 'Alamat email',
        formFieldLabel__emailAddresses: 'Alamat email',
        formFieldLabel__password: 'Kata sandi',
        formFieldLabel__firstName: 'Nama depan',
        formFieldLabel__lastName: 'Nama belakang',
        formFieldLabel__username: 'Nama pengguna',
        formFieldInputPlaceholder__emailAddress: 'Masukkan alamat email',
        formFieldInputPlaceholder__password: 'Masukkan kata sandi',
        formFieldInputPlaceholder__firstName: 'Masukkan nama depan',
        formFieldInputPlaceholder__lastName: 'Masukkan nama belakang',
        formFieldInputPlaceholder__username: 'Masukkan nama pengguna',
        dividerText: 'atau',
        socialButtonsBlockButton: 'Lanjutkan dengan {{provider|titleize}}',
        socialButtonsBlockButtonManyInView: '{{provider|titleize}}',
        lastAuthenticationStrategy: 'Terakhir digunakan',
        footerActionLink__useAnotherMethod: 'gunakan metode lain',
        formFieldAction__forgotPassword: 'Lupa kata sandi?',
        formFieldError__notMatchingPasswords: 'Kata sandi tidak cocok.',
        formFieldError__matchingPasswords: 'Kata sandi harus berbeda.',
        formFieldError__verificationLinkExpired: 'Tautan verifikasi telah kedaluwarsa.',
        formFieldHintText__optional: 'Opsional',
        formButtonPrimary__verify: 'Verifikasi',
        signInEnterPasswordTitle: 'Masukkan kata sandi Anda',
        formFieldLabel__phoneNumber: 'Nomor telepon',
        formFieldLabel__emailAddress_username: 'Email atau nama pengguna',
        formFieldLabel__currentPassword: 'Kata sandi saat ini',
        formFieldLabel__newPassword: 'Kata sandi baru',
        formFieldLabel__confirmPassword: 'Konfirmasi kata sandi',
        formFieldLabel__backupCode: 'Kode cadangan',
        formFieldInputPlaceholder__phoneNumber: 'Masukkan nomor telepon',
        formFieldInputPlaceholder__emailAddress_username: 'Masukkan email atau nama pengguna',
        formFieldInputPlaceholder__signUpPassword: 'Buat kata sandi',
        formFieldInputPlaceholder__backupCode: 'Masukkan kode cadangan',
        signIn: {
          start: {
            title: 'Selamat datang kembali',
            subtitle: 'Masuk untuk melanjutkan belajar',
            actionText: 'Belum punya akun?',
            actionLink: 'Daftar',
          },
          password: {
            title: 'Masukkan kata sandi',
            subtitle: 'Masukkan kata sandi yang terkait dengan akun Anda',
            actionLink: 'Gunakan metode lain',
          },
          forgotPassword: {
            title: 'Lupa kata sandi?',
            subtitle: 'Atur ulang kata sandi untuk melanjutkan',
            subtitle_email: 'Kode akan dikirim ke {{identifier}}',
            subtitle_phone: 'Kode akan dikirim ke {{identifier}}',
            formTitle: 'Kode pengaturan ulang',
            resendButton: 'Kirim ulang kode',
          },
          resetPassword: {
            title: 'Atur ulang kata sandi',
            formButtonPrimary: 'Atur ulang kata sandi',
            successMessage: 'Kata sandi berhasil diubah.',
            requiredMessage: 'Masukkan kata sandi baru.',
          },
          emailCode: {
            title: 'Periksa email Anda',
            subtitle: 'Masukkan kode yang dikirim ke {{identifier}}',
            formTitle: 'Kode verifikasi',
            resendButton: 'Kirim ulang kode',
          },
          alternativeMethods: {
            title: 'Gunakan metode lain',
            subtitle: 'Pilih metode untuk masuk',
            actionText: 'Tidak menemukan metode yang sesuai?',
            actionLink: 'Dapatkan bantuan',
            blockButton__emailLink: 'Kirim tautan ke {{identifier}}',
            blockButton__emailCode: 'Kirim kode ke {{identifier}}',
            blockButton__phoneCode: 'Kirim kode ke {{identifier}}',
            blockButton__password: 'Masuk dengan kata sandi',
            blockButton__passkey: 'Masuk dengan kunci sandi',
            blockButton__totp: 'Gunakan aplikasi autentikator',
            blockButton__backupCode: 'Gunakan kode cadangan',
          },
        },
        signUp: {
          start: {
            title: 'Buat akun Anda',
            subtitle: 'Simpan progres belajar Anda',
            actionText: 'Sudah punya akun?',
            actionLink: 'Masuk',
          },
          continue: {
            title: 'Lengkapi data yang belum diisi',
            subtitle: 'Isi data yang diperlukan untuk melanjutkan',
            actionText: 'Sudah punya akun?',
            actionLink: 'Masuk',
          },
          emailCode: {
            title: 'Verifikasi email Anda',
            subtitle: 'Masukkan kode verifikasi untuk melanjutkan',
            formTitle: 'Kode verifikasi',
            formSubtitle: 'Kode telah dikirim ke {{identifier}}',
            resendButton: 'Kirim ulang kode',
          },
        },
      }}

      routerPush={(to) => setLocation(stripBase(to))}
      routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
    >
      <QueryClientProvider client={queryClient}>
        <ClerkQueryClientCacheInvalidator />
        <TooltipProvider>
          <ProgressProvider>
            <Router />
          </ProgressProvider>
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    </ClerkProvider>
  );
}

function App() {
  return (
    <WouterRouter base={basePath}>
      <ClerkProviderWithRoutes />
    </WouterRouter>
  );
}

export default App;
