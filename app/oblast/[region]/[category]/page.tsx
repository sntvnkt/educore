import Link from "next/link";
import { notFound } from "next/navigation";
import Header from "@/components/Header";
import InstitutionCard from "@/components/InstitutionCard";
import { getDb, institutionSelect } from "@/lib/db";

export default async function CategoryPage({
  params,
  searchParams,
}: { params: Promise<{ region: string; category: string }>; searchParams: Promise<{ q?: string }> }) {
  const { region, category } = await params;
  const { q = "" } = await searchParams;
  const db = getDb();
  const regionRow = db.prepare("SELECT * FROM regions WHERE slug = ?").get(region) as { name: string } | undefined;
  const categoryRow = db.prepare("SELECT * FROM institution_categories WHERE slug = ?").get(category) as { name: string } | undefined;
  if (!regionRow || !categoryRow) notFound();
  const matchingInstitutions = institutionSelect(
    "WHERE r.slug = ? AND c.slug = ? ORDER BY i.name COLLATE NOCASE ASC",
    [region, category]
  );
  const query = q.trim().toLocaleLowerCase("bg-BG");
  const institutions = query
    ? matchingInstitutions.filter((item) => item.name.toLocaleLowerCase("bg-BG").includes(query))
    : matchingInstitutions;
  return (
    <>
      <Header />
      <main className="inner-page">
        <div className="breadcrumbs"><Link href="/">Начало</Link><span>/</span><span>{regionRow.name}</span><span>/</span><strong>{categoryRow.name}</strong></div>
        <div className="page-title-row">
          <div><span className="eyebrow">{regionRow.name.toUpperCase()}</span><h1>{categoryRow.name}</h1></div>
          <span className="result-count">{institutions.length} резултата</span>
        </div>
        <form className="list-toolbar" action={`/oblast/${region}/${category}`} method="get">
          <input name="q" placeholder="Търсене по име" aria-label="Търсене по име" />
          <select name="sort" defaultValue="name" aria-label="Сортиране">
            <option value="name">Сортирай: Азбучен ред</option>
          </select>
        </form>
        {institutions.length ? (
          <div className="institution-grid">{institutions.map((institution) => <InstitutionCard key={institution.id} institution={institution} />)}</div>
        ) : (
          <div className="empty-state">
            <h3>Няма публикувана информация от учебното заведение.</h3>
            <p>За област {regionRow.name} няма съвпадащи записи в тази категория.</p>
          </div>
        )}
      </main>
    </>
  );
}
