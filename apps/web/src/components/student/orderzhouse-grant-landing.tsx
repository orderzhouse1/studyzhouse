"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { saveGrantTokenFromHash } from "@/lib/orderzhouse-grant";

/**
 * Public entry for links issued by OrderzHouse. The token arrives in the URL fragment (never sent to a server or
 * written to access logs); it is kept for this tab only, removed from the address bar, and confirmed after sign-in.
 */
export function OrderzhouseGrantLanding(): React.ReactElement {
  const router = useRouter();
  const done = useRef(false);
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    const ok = saveGrantTokenFromHash(window.location.hash);
    window.history.replaceState(null, "", window.location.pathname);
    if (ok) router.replace("/student/orderzhouse");
    else setInvalid(true);
  }, [router]);
  return (
    <main className="flex min-h-[60vh] items-center justify-center px-4 text-center" dir="rtl">
      {invalid ? (
        <div className="max-w-md space-y-2">
          <h1 className="text-xl font-bold text-heading">الرابط غير صالح</h1>
          <p className="text-sm text-muted-foreground">ارجع إلى حسابك في OrderzHouse وافتح رابط التأهيل من هناك مرة أخرى.</p>
        </div>
      ) : (
        <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> جارٍ فتح صفحة التأكيد…
        </p>
      )}
    </main>
  );
}
