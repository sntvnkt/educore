import type { MetadataRoute } from "next";
import { institutionSelect } from "@/lib/db";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = process.env.NEXT_PUBLIC_SITE_URL ?? "https://portal.bg";
  const institutions = institutionSelect("");
  return [
    { url: base, lastModified: new Date(), changeFrequency: "daily", priority: 1 },
    { url: `${base}/search`, changeFrequency: "daily", priority: 0.8 },
    { url: `${base}/orientir`, changeFrequency: "monthly", priority: 0.7 },
    ...institutions.map((institution) => ({
      url: `${base}/oblast/${institution.region_slug}/${institution.category_slug}/${institution.slug}`,
      lastModified: institution.updated_at ? new Date(institution.updated_at) : new Date(),
      changeFrequency: "daily" as const,
      priority: 0.7,
    })),
  ];
}
