import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

// UX-level guard only: redirects anonymous users away from app pages.
// The real authorization boundary is in Convex functions (convex/lib/auth.ts).
const isProtectedRoute = createRouteMatcher(["/tools(.*)", "/me(.*)", "/admin(.*)"]);

export default clerkMiddleware(
  async (auth, req) => {
    if (isProtectedRoute(req)) await auth.protect();
  },
  { signInUrl: "/sign-in", signUpUrl: "/sign-up" },
);

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
