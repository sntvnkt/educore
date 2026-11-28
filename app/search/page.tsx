import Header from "@/components/Header";
import InstitutionCard from "@/components/InstitutionCard";
import { getRegions, institutionSelect } from "@/lib/db";

export default async function SearchPage({
  searchParams,
}: { searchParams: Promise<{ q?: string; oblast?: string; category?: string }> }) {
  const { q = "", oblast = "", category = "" } = await searchParams;
  const term = q.trim();
  const regions = getRegions();
  let institutions = institutionSelect(
    "ORDER BY i.name COLLATE NOCASE ASC"
  );
  if (category) institutions = institutions.filter((item) => item.category_slug === category);
  if (term) {
    const normalized = term.toLocaleLowerCase("bg-BG");
    institutions = institutions.filter((item) =>
      [item.name, item.region, item.municipality, item.category, item.description]
        .filter(Boolean).some((value) => value!.toLocaleLowerCase("bg-BG").includes(normalized))
    );
  }
  if (oblast) institutions = institutions.filter((item) => item.region_slug === oblast);

  return (
    <>
      <Header />
      <main className="inner-page">
        <div className="page-title-row">
          <div><span className="eyebrow">ГЛОБАЛНО ТЪРСЕНЕ</span><h1>{term ? `Резултати за „${term}“` : "Всички учебни заведения"}</h1></div>
          <span className="result-count">{institutions.length} резултата</span>
        </div>
        <form className="list-toolbar" action="/search" method="get">
          <input name="q" defaultValue={term} placeholder="Име, град, област или специалност" />
          <select name="oblast" defaultValue={oblast} aria-label="Област">
            <option value="">Всички области</option>
            {regions.map((item) => <option key={item.slug} value={item.slug}>{item.name}</option>)}
          </select>
          <select name="category" defaultValue={category} aria-label="Категория">
            <option value="">Всички категории</option>
            <option value="uchilishta">Училища</option>
            <option value="universiteti">Университети</option>
          </select>
        </form>
        {institutions.length ? (
          <div className="institution-grid">{institutions.map((institution) => <InstitutionCard key={institution.id} institution={institution} />)}</div>
        ) : (
          <div className="empty-state"><h3>Няма намерени учебни заведения.</h3><p>Промени критериите за търсене.</p></div>
        )}
      </main>
    </>
  );
}
