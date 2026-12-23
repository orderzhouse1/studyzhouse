import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";

import { AUTH_ACCESS_COOKIE_NAME } from "@studyhouse/shared";

import { verifyAccessTokenFromCookie } from "@/lib/edge-access-token";

/**
 * Drops cached public pages so a saved price shows at once instead of after
 * PUBLIC_PAGES_REVALIDATE. It lives under /admin because Nginx sends /api to
 * Express; middleware guards the prefix and the role is checked again here.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const auth = await verifyAccessTokenFromCookie(
    request.cookies.get(AUTH_ACCESS_COOKIE_NAME)?.value,
  );
  if (auth?.role !== "ADMIN" && auth?.role !== "SUPER_ADMIN") {
    return NextResponse.json({ success: false }, { status: 403 });
  }
  revalidatePath("/", "layout");
  return NextResponse.json({ success: true });
}
