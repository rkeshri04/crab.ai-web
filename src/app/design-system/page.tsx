import { notFound } from "next/navigation";
import { DesignSystemShowcase } from "@/components/dev/DesignSystemShowcase";

export const metadata = { title: "Design system · Crab.ai", robots: { index: false } };

/** Dev-only design system page (see DesignSystemShowcase). Never served in production builds. */
export default function DesignSystemPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <DesignSystemShowcase />;
}
