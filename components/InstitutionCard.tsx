import Link from "next/link";
import { ArrowUpRight, MapPin } from "lucide-react";
import type { Institution } from "@/lib/db";

export default function InstitutionCard({ institution }: { institution: Institution }) {
  const href = `/oblast/${institution.region_slug}/${institution.category_slug}/${institution.slug}`;
  return (
    <Link href={href} className="institution-card">
      <div className="institution-logo">{institution.name.charAt(0)}</div>
      <div className="institution-info">
        <span className="institution-type">{institution.category}</span>
        <h3>{institution.name}</h3>
        <p><MapPin size={14} /> {institution.municipality}, област {institution.region}</p>
      </div>
      <span className="card-arrow"><ArrowUpRight size={18} /></span>
    </Link>
  );
}
