import Link from "next/link";
import { notFound } from "next/navigation";
import { BadgeCheck, BookOpen, ExternalLink, MapPin, RefreshCw } from "lucide-react";
import Header from "@/components/Header";
import { getDb, institutionSelect } from "@/lib/db";

type LinkItem = {
  title: string | null;
  url: string | null;
  detail?: string | null;
  sourceUrl?: string | null;
  extractedAt?: string | null;
  verificationStatus?: string | null;
  academicPeriod?: string | null;
  temporalStatus?: string | null;
  imageUrl?: string | null;
};

const schoolSections = [
  { label: "Начало", categories: ["overview"] },
  { label: "Контакти", categories: ["contact"] },
  { label: "Извънкласни дейности", categories: ["extracurricular", "studentActivities"] },
  { label: "Педагогически персонал", categories: ["teachers"] },
  { label: "Свободни работни позиции", categories: ["jobVacancies"] },
  { label: "Прием и свободни места за ученици", categories: ["admissions", "places"] },
  { label: "Учебници и литература", categories: ["textbooks"] },
  { label: "Седмично разписание", categories: ["timetable"] },
  { label: "Класни ръководители и кабинети", categories: ["classTeachers"] },
  { label: "Правилници", categories: ["regulations"] },
  { label: "Служебни бележки и официални образци", categories: ["documents"] },
  { label: "Учебни планове", categories: ["studyPlans"] },
  { label: "Галерия", categories: ["galleries"] },
  { label: "График за консултации", categories: ["consultations"] },
  { label: "Стипендии и ученическо подпомагане", categories: ["scholarships"] },
  { label: "Специалности", categories: ["specialty"] },
  { label: "Профили", categories: ["profile"] },
];

const universitySections = [
  { label: "Начало", categories: ["overview"] },
  { label: "Факултети и катедри", categories: ["faculty", "departments"] },
  { label: "Специалности", categories: ["specialty"] },
  { label: "Кандидатстване и прием", categories: ["admissions"] },
  { label: "Преподавателски състав", categories: ["teachers"] },
  { label: "Учебни планове", categories: ["studyPlans"] },
  { label: "Учебни програми", categories: ["studyPrograms"] },
  { label: "Академичен календар", categories: ["academicCalendar"] },
  { label: "Разписания и графици", categories: ["timetable"] },
  { label: "Изпитни сесии", categories: ["examSessions"] },
  { label: "Такси за обучение", categories: ["tuitionFees"] },
  { label: "Правилници и нормативни документи", categories: ["regulations", "documents"] },
  { label: "Стипендии и студентско подпомагане", categories: ["scholarships"] },
  { label: "Международни програми и Erasmus+", categories: ["internationalPrograms"] },
  { label: "Студентски организации и дейности", categories: ["studentActivities", "extracurricular"] },
  { label: "Контакти на факултети и административни звена", categories: ["contact"] },
  { label: "Галерия и университетски събития", categories: ["galleries"] },
];

const presentationProfiles = {
  "mg-baba-tonka": {
    monogram: "МГ",
    style: "school",
    summary: "Проверена информация за профилите в VIII клас, свободните места и последните училищни новини.",
  },
  "rusenski-universitet-angel-kanchev": {
    monogram: "РУ",
    style: "university",
    summary: "Проверена информация за кандидатстването, специалностите, академичния живот и международната мобилност.",
  },
} as const;

function ItemList({ items }: { items: LinkItem[] }) {
  if (items.length === 0) {
    return <p className="no-data">Няма намерено и качествено проверено съдържание за тази категория.</p>;
  }
  return (
    <ul className="institution-data-list">
      {items.map((item, index) => (
        <li key={`${item.title ?? item.url}-${index}`}>
          {item.imageUrl && (
            <a href={item.sourceUrl ?? item.imageUrl} target="_blank" rel="noreferrer">
              <img src={item.imageUrl} alt={item.title ?? "Официална снимка"} loading="lazy" />
            </a>
          )}
          <strong>
            {item.url
              ? <a href={item.url} target="_blank" rel="noreferrer">{item.title || "Официален източник"}</a>
              : item.title || "Официална информация"}
          </strong>
          {item.detail && <p>{item.detail}</p>}
          {(item.academicPeriod || item.temporalStatus) && (
            <p>
              {item.academicPeriod && <>Учебен период: {item.academicPeriod}. </>}
              {item.temporalStatus === "current" && "Актуален период."}
              {item.temporalStatus === "upcoming" && "Предстоящ период."}
              {item.temporalStatus === "historical" && "Историческа информация."}
              {item.temporalStatus === "undated" && "Не е установен период."}
            </p>
          )}
          {(item.sourceUrl || item.extractedAt) && (
            <p>
              {item.sourceUrl && <>Източник: <a href={item.sourceUrl} target="_blank" rel="noreferrer">официална страница</a>. </>}
              {item.extractedAt && <>Извлечено: {new Date(item.extractedAt).toLocaleDateString("bg-BG")}. </>}
              {item.verificationStatus !== "verified" && "Автоматично извлечено; не е ръчно проверено."}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

export default async function InstitutionPage({
  params,
}: { params: Promise<{ region: string; category: string; slug: string }> }) {
  const { region, category, slug } = await params;
  const institutions = institutionSelect(
    "WHERE r.slug = ? AND c.slug = ? AND i.slug = ?",
    [region, category, slug],
  );
  const institution = institutions[0];
  if (!institution) notFound();

  const sections = category === "universiteti" ? universitySections : schoolSections;
  const presentationProfile = presentationProfiles[
    institution.slug as keyof typeof presentationProfiles
  ];
  const isPresentationProfile = presentationProfile !== undefined;
  const db = getDb();
  const institutionId = institution.id;
  const news = db.prepare(`
    SELECT title, summary, url, published_at, source_url, verification_status
    FROM news
    WHERE institution_id = ? AND quality_status = 'sufficient_content'
      AND verification_status = 'verified'
      AND summary IS NOT NULL AND TRIM(summary) != ''
    ORDER BY published_at DESC, id DESC LIMIT 8
  `).all(institutionId) as { title: string; summary: string | null; url: string | null; published_at: string | null; source_url: string | null; verification_status: string }[];
  const contentRows = db.prepare(`
    SELECT c.category, p.title, c.cleaned_content AS detail, c.source_url AS "sourceUrl",
      c.extraction_timestamp AS "extractedAt", c.verification_status AS "verificationStatus",
      c.academic_period AS "academicPeriod", c.temporal_status AS "temporalStatus"
    FROM institution_content c
    JOIN institution_pages p ON p.id = c.source_page_id
    WHERE c.institution_id = ? AND c.quality_status = 'sufficient_content'
      AND c.verification_status = 'verified' AND p.verification_status = 'verified'
      AND p.quality_status = 'sufficient_content'
      AND p.category = c.category
      AND p.content_hash = c.content_hash AND p.published_content_hash = c.content_hash
    ORDER BY c.extraction_timestamp DESC
  `).all(institutionId) as (LinkItem & { category: string })[];
  const contentByCategory = new Map<string, LinkItem[]>();
  for (const row of contentRows) {
    const items = contentByCategory.get(row.category) ?? [];
    items.push({ ...row, title: row.title || "Официална информация", url: null });
    contentByCategory.set(row.category, items);
  }
  const documentRows = db.prepare(`
    SELECT title, document_url AS url, source_url AS "sourceUrl",
      CASE WHEN length(extracted_text) > 1200
        THEN substr(extracted_text, 1, 1200) || '…'
        ELSE extracted_text
      END AS detail, extraction_timestamp AS "extractedAt",
      verification_status AS "verificationStatus", category,
      academic_period AS "academicPeriod", temporal_status AS "temporalStatus"
    FROM documents
    WHERE institution_id = ? AND quality_status = 'sufficient_content'
      AND verification_status = 'verified'
      AND extracted_text IS NOT NULL AND TRIM(extracted_text) != ''
    ORDER BY extraction_timestamp DESC
  `).all(institutionId) as (LinkItem & { category: string })[];
  for (const document of documentRows) {
    const items = contentByCategory.get(document.category) ?? [];
    const filename = new URL(document.url!).pathname.split("/").pop()?.replace(/\.[^.]+$/, "") ?? "";
    const genericTitle = /^(?:тук|here|download|file)$/i.test(document.title ?? "");
    items.push({
      ...document,
      title: genericTitle ? filename.replace(/[_-]+/g, " ") || "Официален документ" : document.title,
    });
    contentByCategory.set(document.category, items);
  }
  const galleryRows = db.prepare(`
    SELECT caption AS title, image_url AS url, image_url AS "imageUrl",
      source_url AS "sourceUrl", extracted_at AS "extractedAt",
      quality_status AS "verificationStatus"
    FROM galleries
    WHERE institution_id = ? AND quality_status = 'sufficient_content'
    ORDER BY extracted_at DESC, id DESC
  `).all(institutionId) as LinkItem[];
  contentByCategory.set("galleries", galleryRows);
  const itemsFor = (...keys: string[]) => keys.flatMap((key) => contentByCategory.get(key) ?? []);
  const sectionItems = (section: (typeof sections)[number]) => itemsFor(...section.categories);
  const detailSections = isPresentationProfile
    ? sections.slice(1).filter((section) => sectionItems(section).length > 0)
    : sections.slice(1);
  const navigationSections = isPresentationProfile
    ? [sections[0], ...detailSections]
    : sections;
  const sectionId = (section: (typeof sections)[number]) => `section-${sections.indexOf(section)}`;
  const verifiedTopics = new Set(contentRows.map((item) => item.category)).size;
  const hasVerifiedContactContent = (contentByCategory.get("contact")?.length ?? 0) > 0;

  return (
    <>
      <Header />
      <main className={`detail-page${isPresentationProfile ? ` showcase-detail showcase-${presentationProfile.style}` : ""}`}>
        <aside className="institution-sidebar">
          {isPresentationProfile && <span className="showcase-label">Представен профил</span>}
          <div className="detail-logo">{presentationProfile?.monogram ?? institution.name.charAt(0)}</div>
          <h2>{institution.name}</h2>
          {isPresentationProfile && (
            <a className="showcase-source-link" href={institution.website ?? undefined} target="_blank" rel="noreferrer">
              Официален сайт <ExternalLink size={14} />
            </a>
          )}
          <nav>
            {navigationSections.map((section) => (
              <a href={`#${sectionId(section)}`} key={section.label}>{section.label}</a>
            ))}
          </nav>
        </aside>
        <article className="institution-detail">
          <div className="breadcrumbs"><Link href="/">Начало</Link><span>/</span><Link href={`/oblast/${region}/${category}`}>{institution.category}</Link><span>/</span><strong>{institution.name}</strong></div>
          <section className={`detail-hero${isPresentationProfile ? " showcase-hero" : ""}`} id={sectionId(sections[0])}>
            <span className="eyebrow">{institution.category?.toUpperCase()}</span>
            <h1>{institution.name}</h1>
            {presentationProfile && <p className="showcase-summary">{presentationProfile.summary}</p>}
            {institution.description && <p>{institution.description}</p>}
            {(!isPresentationProfile || sectionItems(sections[0]).length > 0) && (
              <ItemList items={sectionItems(sections[0])} />
            )}
            {isPresentationProfile && (
              <div className="showcase-metrics" aria-label="Профил на институцията">
                <span><BadgeCheck size={17} /> Проверен профил</span>
                <span><BookOpen size={17} /> {verifiedTopics} проверени теми</span>
                <span><MapPin size={17} /> {institution.municipality}</span>
              </div>
            )}
            <div className="detail-meta">
              <span><MapPin size={16} /> {institution.municipality}, област {institution.region}</span>
              {!hasVerifiedContactContent && institution.address && <span>{institution.address}</span>}
              {!hasVerifiedContactContent && institution.phone && <a href={`tel:${institution.phone}`}>{institution.phone}</a>}
              {!hasVerifiedContactContent && institution.email && <a href={`mailto:${institution.email}`}>{institution.email}</a>}
            </div>
            {(!isPresentationProfile || news.length > 0) && (
              <div className="latest-news">
                <h2>Последни новини</h2>
                <ItemList items={news.map((item) => ({
                  title: item.title,
                  url: item.url,
                  sourceUrl: item.source_url,
                  detail: [item.published_at, item.summary].filter(Boolean).join(" · ") || null,
                  verificationStatus: item.verification_status,
                }))} />
              </div>
            )}
          </section>

          <div className={`detail-grid${isPresentationProfile ? " showcase-data-grid" : ""}`}>
            {detailSections.map((section) => (
              <section className="detail-section" id={sectionId(section)} key={section.label}>
                <h2>{section.label}</h2>
                <ItemList items={sectionItems(section)} />
              </section>
            ))}
          </div>
          <div className="update-status"><RefreshCw size={15} /> Последна актуализация: <strong>{institution.last_scraped_at ? new Date(institution.last_scraped_at).toLocaleDateString("bg-BG") : "Не е извършено автоматично извличане"}</strong></div>
        </article>
      </main>
    </>
  );
}
