import Link from "next/link";
import { ArrowRight, Compass, GraduationCap, School, Search } from "lucide-react";
import Header from "@/components/Header";
import InstitutionCard from "@/components/InstitutionCard";
import { getRegions, institutionSelect } from "@/lib/db";

export default function Home() {
  const institutions = institutionSelect("ORDER BY i.updated_at DESC LIMIT 6");
  const regions = getRegions();

  return (
    <>
      <Header />
      <main>
        <section className="hero">
          <div className="hero-glow hero-glow-one" />
          <div className="hero-glow hero-glow-two" />
          <div className="hero-content">
            <span className="eyebrow">НАЦИОНАЛЕН ОБРАЗОВАТЕЛЕН ПОРТАЛ</span>
            <h1>Цялото образование на България <span>на едно място.</span></h1>
            <p>Намери официална информация за училища и университети по бърз и лесен начин.</p>
            <form className="search-panel" action="/search" method="get">
              <label className="search-field">
                <Search size={20} />
                <input name="q" placeholder="Име на учебно заведение..." aria-label="Търсене" />
              </label>
              <label className="region-field">
                <select name="oblast" aria-label="Област" defaultValue="">
                  <option value="" disabled>Избери област</option>
                  {regions.map(({ name, slug }) => <option value={slug} key={slug}>{name}</option>)}
                </select>
              </label>
              <button type="submit">Търси <ArrowRight size={18} /></button>
            </form>
            <Link href="/orientir" className="orientation-cta"><Compass size={17} /> Не знаеш откъде да започнеш? Направи кратък ориентир <ArrowRight size={16} /></Link>
          </div>
        </section>

        <section className="category-section">
          <div className="section-heading">
            <div><span className="eyebrow">РАЗГЛЕДАЙ ПО КАТЕГОРИЯ</span><h2>Къде да търсите?</h2></div>
          </div>
          <div className="category-grid">
            <Link href="/search?category=uchilishta" className="category-card schools">
              <div className="category-icon"><School size={32} /></div>
              <div><h3>Училища</h3><p>Държавни, общински и частни училища от I до XII клас</p></div>
              <span className="category-arrow"><ArrowRight size={20} /></span>
            </Link>
            <Link href="/search?category=universiteti" className="category-card universities">
              <div className="category-icon"><GraduationCap size={34} /></div>
              <div><h3>Университети</h3><p>Акредитирани държавни и частни висши училища</p></div>
              <span className="category-arrow"><ArrowRight size={20} /></span>
            </Link>
          </div>
        </section>

        <section className="institutions-section">
          <div className="section-heading">
            <div><span className="eyebrow">ПОРТАЛЪТ</span><h2>Учебни заведения</h2></div>
            <Link href="/search" className="text-link">Виж всички <ArrowRight size={16} /></Link>
          </div>
          {institutions.length ? (
            <div className="institution-grid">
              {institutions.map((institution) => <InstitutionCard key={institution.id} institution={institution} />)}
            </div>
          ) : (
            <div className="empty-state">Все още няма добавени учебни заведения.</div>
          )}
        </section>

        <section className="region-section">
          <div className="section-heading">
            <div><span className="eyebrow">ИЗБЕРИ ОБЛАСТ</span><h2>Областен каталог</h2></div>
          </div>
          <div className="region-grid">
            {regions.map(({ name, slug }) => (
              <Link key={slug} href={`/search?oblast=${slug}`}><span>{name}</span><ArrowRight size={16} /></Link>
            ))}
          </div>
        </section>
      </main>
    </>
  );
}
