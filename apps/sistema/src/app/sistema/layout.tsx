import type { ReactNode } from "react";
import { AdminShell } from "../../components/admin/AdminShell";
import { AuthGate } from "../../components/admin/AuthGate";
import { AppLinkNavigator } from "../../components/admin/AppLinkNavigator";
import { isLocalPreviewEnabled } from "../../lib/auth/localPreview";

export default function SistemaLayout({
  children,
}: {
  children: ReactNode;
}): JSX.Element {
  return (
    <AuthGate>
      <AppLinkNavigator />
      <AdminShell previewMode={isLocalPreviewEnabled()}>{children}</AdminShell>
    </AuthGate>
  );
}
